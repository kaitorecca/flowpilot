// Learning phase (cloud Gemini): interview the expert + turn a teach-mode recording into a Flow Card.
import { cloudJSON, startInterviewChat } from './ai.js';
import { docParts, docText } from './docs.js';

export function interviewer(recording, docs = []) {
  const sys = `You are FlowPilot's business analyst. You interview a domain expert to learn ONE workflow in their company's web app, so that later a small on-device model can guide employees and pre-fill the form correctly.
Ask ONE short question at a time (max 6 questions total). Cover: the goal of the workflow and typical phrasings employees use; what each field means and its default; business rules (e.g. which account to use when, thresholds, required approvals, mandatory fields in special cases).
${recording ? `The expert already demonstrated the workflow. Recorded steps (JSON):\n${JSON.stringify(recording.steps).slice(0, 6000)}\nRefer to fields by their labels.` : 'No demonstration was recorded yet; ask which menu/screen is used.'}
${docs.length ? `Company documents already describe some rules — do not ask about what they answer:\n${docText(docs, 4000)}` : ''}
When you have enough information, reply with a 2-3 line summary and end with the word READY.`;
  return startInterviewChat(sys);
}

const FLOW_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'snake_case id' },
    name: { type: 'string' },
    description: { type: 'string' },
    examples: { type: 'array', items: { type: 'string' }, description: '4-6 ways employees might phrase the request, incl. Vietnamese if used' },
    nav: { type: 'array', items: { type: 'object', properties: { action: { type: 'string', enum: ['click'] }, selector: { type: 'string' }, label: { type: 'string' } }, required: ['action', 'selector', 'label'] } },
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' }, label: { type: 'string' }, selector: { type: 'string' },
          type: { type: 'string', enum: ['string', 'number', 'date', 'time', 'enum'] },
          required: { type: 'boolean' }, hint: { type: 'string' },
          derived: { type: 'boolean', description: 'true if computed by a rule rather than taken from the user request' },
          virtual: { type: 'boolean', description: 'true if not a form field, only an input to rules (e.g. payment method)' },
          options: { type: 'array', items: { type: 'object', properties: { value: { type: 'string' }, label: { type: 'string' } }, required: ['value', 'label'] } },
        },
        required: ['key', 'label', 'type'],
      },
    },
    rules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['map', 'range', 'const', 'template', 'addDays', 'notEqual', 'requiredIf', 'min', 'max'] },
          from: { type: 'string' }, target: { type: 'string' }, a: { type: 'string' }, b: { type: 'string' },
          value: { type: 'string' }, template: { type: 'string' }, why: { type: 'string' }, message: { type: 'string' },
          mapPairs: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] } },
          ranges: { type: 'array', items: { type: 'object', properties: { max: { type: 'number' }, value: { type: 'string' } }, required: ['value'] } },
          whenField: { type: 'string' }, whenContains: { type: 'array', items: { type: 'string' } },
          days: { type: 'number', description: 'addDays only' },
        },
        required: ['type'],
      },
    },
    knowledge: { type: 'string', description: 'Short policy notes shown to the employee at review time' },
  },
  required: ['id', 'name', 'description', 'examples', 'nav', 'fields', 'rules', 'knowledge'],
};

export async function generateFlowCard({ recording, transcript, docs = [] }) {
  const prompt = `Create a FlowPilot Flow Card (JSON) for this workflow.
Rules for the card:
- nav: the menu clicks needed to reach the form, using the recorded selectors exactly.
- fields: one per recorded form field, using recorded selectors exactly; for <select> use type "enum" with the recorded options.
- Mark a field derived=true when the expert said it is determined by a rule/default; add the matching rule.
- Add virtual fields for facts that drive rules but are not on the form (e.g. payment method).
- Rule vocabulary: map(from,target,mapPairs), range(from,target,ranges by max), const(target,value), template(target,template with {fieldKey}), addDays(from,target,days), notEqual(a,b,message), requiredIf(target,whenField,whenContains,message), min(target,value,message), max(target,value,message) = soft warning only. Always fill "why" with the business reason.
- Capture EVERY rule the expert mentioned: defaults, account mappings, mandatory fields (required=true), text formats (template), thresholds/approvals (max).
- For "defaults to today" use const with value "{today}". Examples must be in English.
- Never include sensitive fields (passwords, card numbers, OTP).

Recorded demonstration:
${JSON.stringify(recording?.steps || [], null, 1).slice(0, 8000)}

Expert interview transcript:
${transcript.map((m) => `${m.role.toUpperCase()}: ${m.text}`).join('\n').slice(0, 8000)}
${docs.length ? `\nAttached company documents (${docs.map((d) => d.name).join(', ')}) also define rules for this workflow — apply the relevant ones.` : ''}`;
  const { data, ms } = await cloudJSON({ prompt, schema: FLOW_SCHEMA, task: 'learn', parts: docParts(docs) });
  return { flow: fromModel(data, 'interview + demo' + (docs.length ? ' + docs' : '')), ms };
}

/** Draft a Flow Card for a form found by the site scanner, using the company's SOPs for business rules. */
export async function draftFromForm({ form, docs = [] }) {
  const prompt = `Create a FlowPilot Flow Card (JSON) for a form discovered by scanning the company's web app.
Screen: "${form.title}" reached via menu "${form.path}".
- nav: [] (FlowPilot fills in the recorded menu clicks itself).
- fields: one per form field below, using the selectors exactly; <select> → type "enum" with exactly the listed options; date inputs (or date-like labels) → "date"; number inputs → "number"; inputType "combobox" (autocomplete pickers, e.g. customer/vendor/product) → type "string" whose value is the record's display name.
- examples: 4-6 natural requests an employee might type to start this workflow, in English only.
- Rules: find the document section(s) about this screen and turn EVERY numbered item into a rule (use a field hint only when no rule type fits). Approval thresholds ("more than N … require approval") MUST become a max rule on that field with the approval in the message. Text formats ("<X> – <Y>") MUST become a template rule. For "defaults to today" use const with value "{today}". Rule types: defaults (const), mappings (map; add a virtual field if the rule depends on something not on the form), thresholds/approvals (max = soft warning), mandatory fields (required=true), text formats (template), date offsets (addDays), conflicts (notEqual), conditional requirements (requiredIf). Always fill "why" with the business reason and cite the document.
- If the documents say nothing about this screen, add only obvious rules (e.g. notEqual for from/to pairs) and set knowledge to "".
- knowledge: 1-2 short policy notes for the employee at review time.
- Never include sensitive fields.
Rule vocabulary: map(from,target,mapPairs), range(from,target,ranges by max), const(target,value), template(target,template with {fieldKey}), addDays(from,target,days), notEqual(a,b,message), requiredIf(target,whenField,whenContains,message), min(target,value,message), max(target,value,message).

Form fields (JSON):
${JSON.stringify(form.fields, null, 1).slice(0, 7000)}
${docs.length ? `\nAttached company documents: ${docs.map((d) => d.name).join(', ')}.` : '\nNo company documents were provided.'}`;
  const { data, ms } = await cloudJSON({ prompt, schema: FLOW_SCHEMA, task: 'learn-scan', parts: docParts(docs) });
  const flow = fromModel(data, 'site scan' + (docs.length ? ' + docs' : ''));
  const steps = form.navSteps || [form.navSelector];
  flow.nav = steps.map((selector, i) => ({ action: 'click', selector, label: i === steps.length - 1 ? form.path : `${form.path} (step ${i + 1})` }));
  return { flow, ms };
}

/**
 * Live teach session → several Flow Cards. Selectors must come from what was actually observed in
 * this tab (recorded steps, form snapshots, the menu map); screenshots and speech give the meaning.
 */
export async function generateFlowCardsFromSession({ transcript, steps, snapshots, nav, docs = [], frames = [] }) {
  const prompt = `You observed a LIVE teaching session: a domain expert shared their screen of the company web app and explained, by voice, the workflows employees do most often, while an analyst asked questions.
Create one FlowPilot Flow Card (JSON) for EACH distinct workflow that was demonstrated or clearly described, most common first.
Hard rules:
- Selectors MUST be copied from the observed data below (form snapshots, recorded steps, menu map). Never invent selectors. If a workflow's form was never observed, skip that workflow.
- nav: the menu click(s) to reach the form, using menu-map selectors.
- fields: from the form snapshot of that screen; <select> → type "enum" with exactly the observed options; dates → "date"; numbers → "number". Mark derived=true for fields the expert said are determined by a rule/default.
- Turn EVERY rule the expert said (and the matching rules in the attached user manual/SOPs) into rules: defaults (const, "{today}" for today), mappings (map; add virtual fields for facts not on the form), thresholds/approvals (max = soft warning), mandatory (required=true), text formats (template), date offsets (addDays), conflicts (notEqual), conditional requirements (requiredIf). Fill "why" citing "expert" or the document.
- examples: 4-6 natural English requests per workflow. knowledge: 1-2 short policy notes.
- Never include sensitive fields.
Rule vocabulary: map(from,target,mapPairs), range(from,target,ranges by max), const(target,value), template(target,template with {fieldKey}), addDays(from,target,days), notEqual(a,b,message), requiredIf(target,whenField,whenContains,message), min(target,value,message), max(target,value,message).

TRANSCRIPT (t = seconds from start):
${transcript.map((m) => `[${Math.round(m.t / 1000)}s] ${m.role.toUpperCase()}${m.screen ? ` @ ${m.screen}` : ''}: ${m.text}`).join('\n').slice(0, 12000)}

FORM SNAPSHOTS (per screen):
${JSON.stringify(snapshots, null, 1).slice(0, 12000)}

RECORDED STEPS:
${JSON.stringify(steps).slice(0, 5000)}

MENU MAP:
${nav.map((x) => `${x.selector}  ${x.path}`).join('\n').slice(0, 6000)}

SCREENSHOTS attached in order: ${frames.map((f, i) => `#${i + 1} ${f.screen}`).join('; ') || 'none'}.
${docs.length ? `COMPANY DOCUMENTS attached: ${docs.map((d) => d.name).join(', ')}.` : ''}`;
  const schema = { type: 'object', properties: { flows: { type: 'array', items: FLOW_SCHEMA } }, required: ['flows'] };
  const { data, ms } = await cloudJSON({ prompt, schema, task: 'learn-live', parts: [...frames.map((f) => f.part), ...docParts(docs)] });
  const known = new Set([...snapshots.flatMap((x) => x.fields.map((f) => f.selector)), ...steps.map((x) => x.selector), ...nav.map((x) => x.selector)]);
  const flows = (data.flows || []).map((d) => {
    const flow = fromModel(d, 'live session: voice + screen share' + (docs.length ? ' + docs' : ''));
    flow.fields = flow.fields.filter((f) => !f.selector || known.has(f.selector)); // drop anything not actually observed
    flow.nav = (flow.nav || []).filter((n) => known.has(n.selector));
    return flow;
  }).filter((f) => f.nav.length && f.fields.length);
  return { flows, ms };
}

/** Convert the model's schema-friendly shape into the runtime Flow Card shape. */
function fromModel(d, how = 'interview + demo') {
  const rules = (d.rules || []).map((r) => {
    const out = { ...r };
    if (r.mapPairs) { out.map = Object.fromEntries(r.mapPairs.map((p) => [String(p.key).toLowerCase(), p.value])); delete out.mapPairs; }
    if (r.type === 'requiredIf') { out.when = { field: r.whenField, contains: r.whenContains || [] }; delete out.whenField; delete out.whenContains; }
    if (r.type === 'min' || r.type === 'max') out.value = Number(r.value);
    if (r.type !== 'addDays') delete out.days;
    for (const [k, val] of Object.entries(out)) if (val === '' || val == null) delete out[k];
    for (const k of ['ranges', 'whenContains', 'mapPairs']) if (Array.isArray(out[k]) && !out[k].length) delete out[k];
    return out;
  });
  const fields = (d.fields || []).filter((f) => !/password|card|otp|cvv/i.test(`${f.key} ${f.label}`));
  return { ...d, fields, rules, source: `learned ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (${how})` };
}
