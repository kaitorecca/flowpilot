// Teach mode: an expert performs a workflow once; we record navigation clicks and field edits.
// The recording (no typed values for sensitive fields) + interview transcript go to cloud Gemini,
// which writes a Flow Card.
import { selectorFor, labelOf, menuPathOf, isSensitive } from './dom-index.js';

const KEY = 'flowpilot.recording';
let state = null;

export function isRecording() { return !!state; }

export function startRecording(rootToIgnore) {
  state = { steps: [], startedAt: Date.now(), rootToIgnore };
  document.addEventListener('click', onClick, true);
  document.addEventListener('change', onChange, true);
}

export function stopRecording() {
  if (!state) return loadRecording();
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('change', onChange, true);
  const rec = { steps: dedupe(state.steps), url: location.href, at: new Date().toISOString() };
  state = null;
  sessionStorage.setItem(KEY, JSON.stringify(rec));
  return rec;
}

export function loadRecording() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}
export function clearRecording() { sessionStorage.removeItem(KEY); }

function ignored(el) { return state?.rootToIgnore?.contains(el) || el.closest?.('.driver-popover'); }

function onClick(e) {
  const el = e.target.closest('a[href], button, [role="menuitem"], [role="link"]');
  if (!el || ignored(el)) return;
  const nav = el.closest('nav, [role="navigation"]');
  state.steps.push({
    kind: el.type === 'submit' ? 'submit' : 'click',
    selector: selectorFor(el),
    label: nav ? [...menuPathOf(el, nav), labelOf(el)].join(' › ') : labelOf(el),
  });
}

function onChange(e) {
  const el = e.target;
  if (!el.matches?.('input, select, textarea') || ignored(el)) return;
  const sensitive = isSensitive(el);
  state.steps.push({
    kind: 'field',
    selector: selectorFor(el),
    label: labelOf(el),
    inputType: el.tagName === 'SELECT' ? 'select' : el.type || 'text',
    options: el.tagName === 'SELECT' ? [...el.options].filter((o) => o.value).map((o) => ({ value: o.value, label: o.text })) : undefined,
    sample: sensitive ? '[redacted]' : String(el.value).slice(0, 60),
    sensitive,
  });
}

function dedupe(steps) {
  const out = [];
  for (const s of steps) {
    if (s.kind === 'field') { const i = out.findIndex((x) => x.kind === 'field' && x.selector === s.selector); if (i >= 0) { out[i] = s; continue; } }
    out.push(s);
  }
  return out;
}

/** Steps captured so far (live teach session reads them turn by turn). */
export function peekSteps(from = 0) { return state ? state.steps.slice(from) : []; }
