// Deterministic executor: the LLM never clicks freely. It only chose a Flow Card and extracted values;
// navigation selectors, derived values and validation come from the Flow Card + rule engine.
// Safety: never submits, never touches password / payment / OTP fields, user always reviews.
import { reveal, waitFor, isSensitive } from './dom-index.js';
import { fillField, findSubmit, waitForIn, settle } from './compat.js';
import { ICON } from './icons.js';
import { spotlight, tour, clear } from './spotlight.js';
import { applyRules, validate, normalize, warnings } from './rules.js';
import { audit } from './audit.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Merge model-extracted values with Flow Card rules → final plan. */
export function plan(flow, extracted) {
  const clean = Object.fromEntries(Object.entries(extracted || {}).filter(([, v]) => v !== '' && v != null));
  const { values, notes } = applyRules(normalize(clean, flow.fields), flow.rules);
  const finalValues = normalize(values, flow.fields);
  const errors = validate(finalValues, flow.fields, flow.rules);
  for (const w of warnings(finalValues, flow.rules)) notes.push(`⚠ ${w}`);
  return { values: finalValues, notes, errors };
}

export async function navigate(flow, { speed = 1 } = {}) {
  for (const step of flow.nav || []) {
    // Multi-step menus (open a dropdown, then pick an item) render lazily: wait for each element.
    const el = (await waitForIn(document, step.selector, 6000)) || document.querySelector(step.selector);
    if (!el) throw new Error(`Menu item not found: ${step.label || step.selector}`);
    reveal(el);
    await sleep(250 * speed);
    spotlight(el, { title: 'Opening', text: step.label });
    await sleep(1100 * speed);
    clear();
    el.click();
  }
  const first = flow.fields.find((f) => f.selector);
  if (first) await waitFor(first.selector, 8000);
  await settle(document, { quietMs: 500, maxMs: 4000 }); // SPA forms keep initialising (defaults, onchange) after they appear
  audit('navigate', { flow: flow.id, steps: (flow.nav || []).length });
}

/** Replay a learned multi-click path (site map) to reach a screen whose menu is not rendered yet. */
export async function openSteps(steps, label) {
  for (const [i, sel] of steps.entries()) {
    const el = await waitForIn(document, sel, 6000);
    if (!el) throw new Error(`Menu item not found: ${label}`);
    reveal(el);
    if (i === steps.length - 1) { spotlight(el, { title: 'Here it is', text: label }); await sleep(1100); clear(); }
    el.click();
    await sleep(450);
  }
  audit('open-link', { target: label, steps: steps.length });
}

export async function openLink(el, label) {
  reveal(el);
  await sleep(250);
  spotlight(el, { title: 'Here it is', text: label });
  await sleep(1300);
  clear();
  el.click();
  audit('open-link', { target: label });
}

/** Auto-fill (with a visible highlight per field), then spotlight Submit for the user to review. */
export async function fill(flow, p, { speed = 1, only } = {}) {
  const filled = [];
  for (const f of flow.fields) {
    if (!f.selector || f.virtual) continue;
    if (only && !only.includes(f.key)) continue;
    const v = p.values[f.key];
    if (v == null || v === '') continue;
    const el = document.querySelector(f.selector);
    if (!el || isSensitive(el)) continue;
    spotlight(el, { title: f.label, text: String(optionLabel(f, v)) });
    await sleep(380 * speed);
    await fillField(el, v, { type: f.type, optionLabel: optionLabel(f, v) });
    filled.push(f.key);
    await sleep(220 * speed);
  }
  clear();
  audit('fill', { flow: flow.id, fields: filled.join(','), ruleNotes: p.notes.length, errors: p.errors.length });
  reviewSubmit(flow, p);
  return filled;
}

/** Guide-only: walk the user through each field with the suggested value; user types it. */
export function guide(flow, p, onDone) {
  const steps = flow.fields
    .filter((f) => f.selector && !f.virtual && document.querySelector(f.selector))
    .map((f) => ({
      el: document.querySelector(f.selector),
      title: f.label,
      text: p.values[f.key] ? `Suggested: <b>${escapeHtml(optionLabel(f, p.values[f.key]))}</b>${f.hint ? `<br><small>${escapeHtml(f.hint)}</small>` : ''}` : (f.hint ? escapeHtml(f.hint) : 'Fill this field'),
    }));
  const submit = findSubmit();
  if (submit) steps.push({ el: submit, title: 'Review & submit', text: 'Check everything, then save or submit it yourself.' });
  audit('guide', { flow: flow.id, steps: steps.length });
  tour(steps, onDone);
}

function reviewSubmit(flow, p) {
  const submit = findSubmit();
  if (!submit) return;
  const notes = p.notes.length ? `<ul class="fp-notes">${p.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : '';
  const errs = p.errors.length ? `<div class="fp-errs">${p.errors.map((e) => `<div>${ICON.warn}${escapeHtml(e)}</div>`).join('')}</div>` : '';
  const k = flow.knowledge ? `<div class="fp-know">${ICON.info}${escapeHtml(flow.knowledge)}</div>` : '';
  // The assistant panel sits bottom-right: open the review note on the left of the button so it stays visible.
  spotlight(submit, { title: 'Review, then save or submit it yourself', text: `${notes}${errs}${k}`, buttons: true, side: 'left', align: 'end' });
}

function optionLabel(f, v) {
  return f.options?.find((o) => o.value === v)?.label ? `${f.options.find((o) => o.value === v).label}` : v;
}
export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
