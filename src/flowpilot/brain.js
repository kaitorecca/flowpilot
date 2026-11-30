// Decides WHAT the user wants and WHAT to fill — small, well-scoped prompts that Gemini Nano
// handles well (pick-one-of-N + fill-a-schema). Enterprise knowledge comes from Flow Cards,
// so the on-device model never has to "know" the business; it only has to match and extract.
import { InferenceMode } from 'firebase/ai';
import { runJSON, modeForPolicy } from './ai.js';
import { cloudCallsToday, bumpCloudToday } from './stats.js';
import { fitsOnDevice, estimateTokens } from './tokens.js';
import { audit } from './audit.js';

export class PolicyError extends Error {}

/** Resolve the inference mode for an assist request, enforcing the admin's policy + daily cap. */
export function assistMode(settings, availability) {
  const mode = modeForPolicy(settings.policy);
  if (settings.policy === 'sponsored' && availability !== 'available' && cloudCallsToday() >= settings.cloudCallsPerUserPerDay) {
    throw new PolicyError('Daily cloud allowance reached. Ask your admin, or use a device that supports on-device AI.');
  }
  return mode;
}

async function call(args, settings) {
  let { mode } = args;
  // Hybrid routing rule: prompts beyond Gemini Nano's context budget go to the cloud.
  if (mode !== InferenceMode.ONLY_IN_CLOUD && !fitsOnDevice(args.prompt)) {
    if (settings.policy === 'capable-only') throw new PolicyError('This request is too large for on-device AI. Try a shorter request.');
    mode = InferenceMode.ONLY_IN_CLOUD;
    audit('route.cloud', { reason: 'token-budget', task: args.task, tokens: estimateTokens(args.prompt) });
  }
  const r = await runJSON({ ...args, mode });
  if (r.source === 'in_cloud' && settings.policy === 'sponsored') bumpCloudToday();
  audit('ai.call', { task: args.task, source: r.source, ms: r.ms });
  return r;
}

export async function classify(request, flows, ctx, { image } = {}) {
  const ids = flows.map((f) => f.id);
  const schema = {
    type: 'object',
    properties: { intent: { type: 'string', enum: [...ids, 'navigate', 'question', 'none'] } },
    required: ['intent'],
  };
  const list = flows.map((f) => `- ${f.id}: ${f.name}. ${f.description} Examples: ${f.examples.slice(0, 3).join(' | ')}`).join('\n');
  const prompt = `You route an employee's request inside a company ERP to exactly one option.
Options:
${list}
- navigate: the user wants to find, open, view or check something (e.g. "where is", "open", "show me", "view my balance").
- question: the user asks about a company rule or policy (e.g. "what is the approval limit", "which account", "do I need", "how many days ahead").
- none: none of the above.
Pick a workflow ONLY when the user wants to create, submit, book, record or request something (an attached document or image to record counts).

Request: """${request}"""${image ? '\nAn image of a business document is attached; pick the workflow that records it.' : ''}
Answer with JSON {"intent": "<option id>"}.`;
  return call({ prompt, schema, mode: ctx.mode, task: 'classify', image }, ctx.settings);
}

export async function extract(request, flow, ctx, { image, only } = {}) {
  const askable = flow.fields.filter((f) => !f.derived && (!only || only.includes(f.key)));
  const properties = {};
  for (const f of askable) {
    properties[f.key] = f.type === 'enum' && f.options
      ? { type: 'string', enum: [...f.options.map((o) => o.value), ''] }
      : { type: 'string' };
  }
  const schema = { type: 'object', properties, required: askable.map((f) => f.key) };
  const autoHint = (f) => (image && f.type === 'number' ? `${f.hint ? `${f.hint} ` : ''}Copy the number exactly as printed, keeping its thousands separators and decimals (e.g. "12,500.00").` : '') || f.hint || (f.type === 'date' ? 'YYYY-MM-DD; resolve relative words; default today for posting/document dates' : f.type === 'time' ? '24h HH:MM' : f.type === 'number' ? 'digits only, no currency symbol, expand "k"/"million"' : '');
  const lines = askable.map((f) => {
    const opts = f.type === 'enum' && f.options ? `; one of: ${f.options.map((o) => (o.label && o.label !== o.value ? `${o.value} (${o.label})` : o.value)).join(', ')}` : '';
    const h = autoHint(f);
    return `- ${f.key} (${f.label}${opts}${h ? `; ${h}` : ''})`;
  }).join('\n');
  const prompt = `Extract form values for the workflow "${flow.name}" from the employee's request.
Today is ${ctx.today} (${new Date(ctx.today + 'T12:00').toLocaleDateString('en-US', { weekday: 'long' })}). Signed-in user: ${ctx.user}.
Fields:
${lines}
Use "" for anything not stated and not covered by a field hint. Do not invent values.${image ? '\nThe attached image is a business document (e.g. an invoice): read the values from it.' : ''}

Request: """${request}"""
Answer with JSON only.`;
  return call({ prompt, schema, mode: ctx.mode, task: image ? 'extract-image' : 'extract', image }, ctx.settings);
}

/** Lexical pre-filter: keep the menu items sharing the most words with the request (fewer tokens, better picks). */
export function shortlist(request, nav, k = 15) {
  const words = (s) => new Set(String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const q = words(request);
  const scored = nav.map((x) => {
    const w = words(x.path);
    let s = 0;
    for (const t of q) for (const u of w) if (u === t) s += 3; else if (u.startsWith(t) || t.startsWith(u)) s += 1;
    return { x, s };
  }).sort((a, b) => b.s - a.s);
  return scored[0]?.s > 0 ? scored.slice(0, k).map((y) => y.x) : nav;
}

export async function pickNavTarget(request, nav, ctx, { allowNone = false } = {}) {
  const items = shortlist(request, nav).slice(0, 120);
  const ids = items.map((x) => String(x.i));
  const schema = { type: 'object', properties: { target: { type: 'string', enum: allowNone ? [...ids, 'none'] : ids } }, required: ['target'] };
  const prompt = `An employee wants to open a screen in the ERP. Pick the single best menu item.
Menu items:
${items.map((x) => `[${x.i}] ${x.path}`).join('\n')}${allowNone ? '\nAnswer "none" only if no menu item is related to the request.' : ''}

Request: """${request}"""
Answer with JSON {"target": "<number>"}.`;
  return call({ prompt, schema, mode: ctx.mode, task: 'navigate' }, ctx.settings);
}

/**
 * Policy Q&A from the learned knowledge (Flow Card rules + notes) — small enough for Gemini Nano,
 * so "what's the approval limit?" costs nothing and never leaves the device.
 */
export async function answerQuestion(request, flows, ctx) {
  const kb = flows.map((f) => `## ${f.name}\n${f.description}\n${(f.rules || []).filter((r) => r.why || r.message).map((r) => `- ${r.why || r.message}`).join('\n')}${f.knowledge ? `\n- ${f.knowledge}` : ''}`).join('\n\n');
  const schema = {
    type: 'object',
    properties: { answer: { type: 'string' }, found: { type: 'boolean' }, workflow: { type: 'string', enum: [...flows.map((f) => f.id), ''] } },
    required: ['answer', 'found', 'workflow'],
  };
  const prompt = `Answer the employee's question using ONLY the company knowledge below. Reply in 1-2 short sentences.
If the knowledge does not contain the answer, set found=false and answer "".
Set workflow to the related workflow id, or "".

Company knowledge:
${kb}

Question: """${request}"""`;
  return call({ prompt, schema, mode: ctx.mode, task: 'qa' }, ctx.settings);
}

/** Last resort for requests no Flow Card covers — cloud only, and only if the admin sponsors it. */
export async function cloudHelp(request, flows, nav, ctx) {
  if (ctx.settings.policy === 'capable-only') throw new PolicyError('This request is not covered by a learned workflow. Ask your admin to teach FlowPilot this task.');
  const schema = {
    type: 'object',
    properties: {
      answer: { type: 'string' },
      navTarget: { type: 'string' },
    },
    required: ['answer', 'navTarget'],
  };
  const prompt = `You are FlowPilot, an assistant inside the company's ERP. Help the employee in 1-3 short sentences.
If a menu item below is relevant, return its number in navTarget, else "".
Known workflows: ${flows.map((f) => f.name).join('; ')}.
Menu:
${nav.slice(0, 150).map((x) => `[${x.i}] ${x.path}`).join('\n')}

Request: """${request}"""`;
  return call({ prompt, schema, mode: InferenceMode.ONLY_IN_CLOUD, task: 'cloud-help' }, ctx.settings);
}
