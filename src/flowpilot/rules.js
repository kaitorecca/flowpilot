// Declarative business-rule engine for Flow Cards.
// Rules are DATA, never code: the cloud model may author them during the learning phase, so we
// only support a small, safe vocabulary (no eval). Unknown rule types are ignored.

const num = (v) => (v === '' || v == null ? NaN : Number(String(v).replace(/[,_\s$]/g, '')));

// Tokens the rule author (an LLM, during learning) may use for dynamic defaults.
const today = () => new Date().toLocaleDateString('en-CA');
const token = (x) => (typeof x === 'string' ? x.replace(/\{today\}/gi, today()).replace(/^today$/i, today()) : x);

export function applyRules(values, rules = []) {
  const v = { ...values };
  const notes = [];
  for (const r of rules) {
    switch (r.type) {
      case 'map': { // target = map[from]
        const key = String(v[r.from] ?? '').toLowerCase();
        if (r.map && key in r.map && !v[r.target]) { v[r.target] = r.map[key]; notes.push(r.why || `${r.target} ← ${r.from}`); }
        break;
      }
      case 'range': { // target chosen by numeric thresholds of `from`
        const n = num(v[r.from]);
        if (!Number.isNaN(n) && !v[r.target]) {
          const hit = (r.ranges || []).find((x) => x.max == null || n <= x.max);
          if (hit) { v[r.target] = hit.value; notes.push(r.why || `${r.target} by ${r.from}`); }
        }
        break;
      }
      case 'const': if (!v[r.target]) { v[r.target] = token(r.value); notes.push(r.why || `${r.target} default`); } break;
      case 'template': { // e.g. "Service fee – {party}"
        if (!v[r.target]) {
          v[r.target] = token(String(r.template)).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
          notes.push(r.why || `${r.target} composed`);
        }
        break;
      }
      case 'addDays': { // e.g. due date = invoice date + 30 days
        const base = /^\d{4}-\d{2}-\d{2}$/.test(v[r.from] || '') ? new Date(`${v[r.from]}T12:00:00`) : null;
        if (base && !v[r.target] && Number.isFinite(Number(r.days))) {
          base.setDate(base.getDate() + Number(r.days));
          v[r.target] = base.toLocaleDateString('en-CA');
          notes.push(r.why || `${r.target} = ${r.from} + ${r.days} days`);
        }
        break;
      }
      default: break;
    }
  }
  return { values: v, notes };
}

export function validate(values, fields = [], rules = []) {
  const errors = [];
  for (const f of fields) {
    const val = values[f.key];
    if (f.required && (val == null || val === '')) errors.push(`${f.label || f.key} is required`);
    if (f.type === 'enum' && val && f.options && !f.options.some((o) => o.value === val)) errors.push(`${f.label}: "${val}" is not an allowed value`);
    if (f.type === 'number' && val !== '' && val != null && Number.isNaN(num(val))) errors.push(`${f.label} must be a number`);
  }
  for (const r of rules) {
    if (r.type === 'notEqual' && values[r.a] && values[r.a] === values[r.b]) errors.push(r.message || `${r.a} must differ from ${r.b}`);
    if (r.type === 'requiredIf') {
      const src = String(values[r.when?.field] ?? '').toLowerCase();
      const hit = (r.when?.contains || []).some((w) => src.includes(String(w).toLowerCase()));
      if (hit && !values[r.target]) errors.push(r.message || `${r.target} is required`);
    }
    if (r.type === 'min' && num(values[r.target]) < r.value) errors.push(r.message || `${r.target} must be ≥ ${r.value}`);
  }
  return errors;
}

/** Fields still missing after extraction + rules (required, or required by a triggered requiredIf rule). */
export function missingFields(values, fields = [], rules = []) {
  const empty = (k) => values[k] == null || values[k] === '';
  const keys = new Set(fields.filter((f) => f.required && !f.virtual && empty(f.key)).map((f) => f.key));
  for (const r of rules) {
    if (r.type !== 'requiredIf' || !empty(r.target)) continue;
    const src = String(values[r.when?.field] ?? '').toLowerCase();
    if ((r.when?.contains || []).some((w) => src.includes(String(w).toLowerCase()))) keys.add(r.target);
  }
  return fields.filter((f) => keys.has(f.key));
}

/** Soft checks: shown to the user at review time but never block (e.g. "above 100M needs CFO approval"). */
export function warnings(values, rules = []) {
  const out = [];
  for (const r of rules) {
    if (r.type === 'max' && num(values[r.target]) > Number(r.value)) out.push(r.message || `${r.target} is above ${r.value}`);
  }
  return out;
}

export function normalize(values, fields = []) {
  const v = { ...values };
  for (const f of fields) {
    if (v[f.key] == null) continue;
    if (f.type === 'number') { const n = num(v[f.key]); v[f.key] = Number.isNaN(n) ? v[f.key] : String(n); }
    if (f.type === 'time' && /^\d{1,2}$/.test(v[f.key])) v[f.key] = v[f.key].padStart(2, '0') + ':00';
    if (f.type === 'enum' && f.options) {
      const s = String(v[f.key]).toLowerCase();
      const hit = f.options.find((o) => o.value.toLowerCase() === s || o.label?.toLowerCase() === s);
      if (hit) v[f.key] = hit.value;
    }
  }
  return v;
}
