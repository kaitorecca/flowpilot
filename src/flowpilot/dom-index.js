// Compact, model-friendly snapshot of a page's navigation + interactive elements.
// Approach inspired by open-source browser agents (browser-use's buildDomTree, Nanobrowser, Brow's
// "semantic snapshots"): index only interactive elements, give each a short numeric id and a
// human-readable label/path, and never send raw DOM to the model. Re-implemented from scratch here.

const INTERACTIVE = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="menuitem"], [contenteditable="true"]';

export function isSensitive(el) {
  return el.matches?.('input[type="password"], [data-fp-sensitive], [autocomplete^="cc-"], [autocomplete="one-time-code"]');
}

export function labelOf(el) {
  if (el.id) {
    const l = (el.ownerDocument || document).querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (l) return clean(l.innerText || l.textContent);
  }
  const wrap = el.closest('label');
  if (wrap) return clean(wrap.innerText);
  return clean(el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.innerText || el.textContent || el.value || el.name || '');
}

/** Ancestor menu path (e.g. "Finance › General Ledger") using <details>/<summary>, ARIA menus or nav lists. */
export function menuPathOf(el, root) {
  const parts = [];
  for (let p = el.parentElement; p && p !== root && p !== document.body; p = p.parentElement) {
    if (p.tagName === 'DETAILS') { const s = p.querySelector(':scope > summary'); if (s) parts.unshift(clean(s.innerText || s.textContent)); }
    else if (p.getAttribute?.('role') === 'menu' && p.getAttribute('aria-label')) parts.unshift(p.getAttribute('aria-label'));
  }
  return parts;
}

/** Every navigation target, including ones hidden inside collapsed menus. */
export function indexNavigation(root = document.querySelector('nav, [role="navigation"]') || document.body) {
  const links = [...root.querySelectorAll('a[href], [role="menuitem"], [role="link"]')];
  return links.map((el, i) => ({
    i,
    el,
    label: labelOf(el),
    path: [...menuPathOf(el, root), labelOf(el)].join(' › '),
  })).filter((x) => x.label);
}

/** If a modal is open, only its content is actionable (layer idea from BrowserSkill's VOM). */
export function activeLayer() {
  const modals = [...document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]:not([hidden])')]
    .filter((m) => m.getBoundingClientRect().width > 0 && !m.closest('.fp-root, .driver-popover'));
  return modals.at(-1) || document.body;
}

function roleOf(el) {
  const r = el.getAttribute('role');
  if (r) return r;
  const t = el.tagName;
  if (t === 'A') return 'link';
  if (t === 'BUTTON' || (t === 'INPUT' && /^(submit|button|reset)$/.test(el.type))) return 'button';
  if (t === 'SELECT') return 'combobox';
  if (t === 'TEXTAREA') return 'textbox';
  if (t === 'SUMMARY') return 'disclosure';
  if (t === 'INPUT') return el.type === 'checkbox' ? 'checkbox' : el.type === 'radio' ? 'radio' : 'textbox';
  return t.toLowerCase();
}

function inputStateOf(el) {
  if (!('value' in el) || el.tagName === 'BUTTON' || el.tagName === 'A') return undefined;
  if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'checked' : 'unchecked';
  return el.value ? 'filled' : 'empty';
}

function nearbyTextOf(el) {
  const box = el.closest('div, td, li, fieldset');
  const hint = box?.querySelector('.hint, small, [aria-describedby]');
  return hint && hint !== el ? clean(hint.innerText) : undefined;
}

/**
 * Semantic snapshot of actionable elements in the active layer (page or open modal).
 * Fields mirror BrowserSkill's VOM node: role, name, inputState, options, sensitive, disabled.
 * Values of sensitive fields are never read.
 */
export function indexInteractive(root = activeLayer(), { skip } = {}) {
  const out = [];
  for (const el of root.querySelectorAll(INTERACTIVE)) {
    if (el.closest('.fp-root, .driver-popover')) continue;
    if (skip && skip(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const sensitive = isSensitive(el);
    out.push({
      i: out.length,
      el,
      role: roleOf(el),
      label: labelOf(el),
      inputState: sensitive ? 'hidden' : inputStateOf(el),
      options: el.tagName === 'SELECT' ? [...el.options].filter((o) => o.value).slice(0, 12).map((o) => o.text) : undefined,
      nearby: nearbyTextOf(el),
      disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
      sensitive,
    });
  }
  return out;
}

/** Compact one-line-per-element rendering for prompts. */
export function toPromptLines(items, max = 160) {
  return items.slice(0, max).map((x) => {
    if (x.path) return `[${x.i}] ${x.path}`;
    const bits = [`[${x.i}] ${x.role} "${x.label}"`];
    if (x.inputState) bits.push(x.inputState);
    if (x.options) bits.push(`options: ${x.options.join(' | ')}`);
    if (x.nearby) bits.push(`(${x.nearby})`);
    if (x.disabled) bits.push('disabled');
    return bits.join(' · ');
  }).join('\n');
}

// Attributes apps add for testing/automation or routing — far more stable than DOM position.
const STABLE_ATTRS = ['data-testid', 'data-test', 'data-cy', 'data-qa', 'data-menu-xmlid', 'data-menu', 'data-section', 'name', 'aria-label', 'title'];

/** Stable-ish CSS selector for recording (teach mode). */
export function selectorFor(el) {
  if (el.id && !/\d{3,}|_\d+$/.test(el.id)) return `#${CSS.escape(el.id)}`; // skip auto-generated ids (e.g. "name_0", ":r12:")
  const tag = el.tagName.toLowerCase();
  for (const a of STABLE_ATTRS) {
    const v = el.getAttribute(a);
    if (v && el.ownerDocument.querySelectorAll(`${tag}[${a}="${CSS.escape(v)}"]`).length === 1) return `${tag}[${a}="${CSS.escape(v)}"]`;
  }
  if (el.tagName === 'A' && el.getAttribute('href') && !el.getAttribute('href').startsWith('javascript')) return `a[href="${el.getAttribute('href')}"]`;
  // Field widgets often carry the stable name on a wrapper: <div name="partner_id"><input id="partner_id_0">
  for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) {
    for (const a of ['data-testid', 'data-test', 'data-cy', 'name']) {
      const v = p.getAttribute(a);
      if (!v) continue;
      const sel = `${p.tagName.toLowerCase()}[${a}="${CSS.escape(v)}"] ${tag}`;
      if (el.ownerDocument.querySelectorAll(sel).length === 1) return sel;
    }
  }
  if (el.id) return `#${CSS.escape(el.id)}`;
  // Semantic class names (not utility/layout classes) are usually stable across releases.
  for (const c of el.classList) {
    if (/\d|^(btn|d-|p[xytblr]?-|m[xytblr]?-|text-|bg-|col|row|flex|gap|w-|h-|active|show|fa|oi|o_|bp6-button$)/.test(c) && !/^o_[a-z_]+_(add|new|create|save)/.test(c)) continue;
    const sel = `${tag}.${CSS.escape(c)}`;
    if (el.ownerDocument.querySelectorAll(sel).length === 1) return sel;
  }
  if (el.name) return `${el.tagName.toLowerCase()}[name="${el.name}"]`;
  const parts = [];
  for (let p = el; p && p !== el.ownerDocument.body; p = p.parentElement) {
    const tag = p.tagName.toLowerCase();
    const sibs = [...(p.parentElement?.children || [])].filter((c) => c.tagName === p.tagName);
    parts.unshift(sibs.length > 1 ? `${tag}:nth-of-type(${sibs.indexOf(p) + 1})` : tag);
    if (p.id) { parts[0] = `#${CSS.escape(p.id)}`; break; }
  }
  return parts.join(' > ');
}

/** Reveal an element hidden in collapsed menus. */
export function reveal(el) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.tagName === 'DETAILS' && !p.open) p.open = true;
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** Set a value the way a user would (works with React/Vue controlled inputs too). */
export function setValue(el, value) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  el.focus();
  setter ? setter.call(el, value) : (el.value = value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.blur();
}

export function waitFor(selector, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const found = document.querySelector(selector);
    if (found) return resolve(found);
    const obs = new MutationObserver(() => {
      const el = document.querySelector(selector);
      if (el) { obs.disconnect(); resolve(el); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); reject(new Error(`Timed out waiting for ${selector}`)); }, timeout);
  });
}

/**
 * Describe the fields of a form (used by the site scanner). Values are never read — only structure:
 * selector, label, type, options, nearby hint, required, sensitive.
 */
export function snapshotForm(form) {
  const fields = [];
  for (const el of form.querySelectorAll('input, select, textarea')) {
    if (/^(hidden|submit|button|reset|image|file)$/.test(el.type)) continue;
    if (el.closest('.fp-root') || !isVisible(el)) continue;
    const label = (labelOf(el) || fieldContainerLabel(el)).replace(/\s*\(.*?\)\s*$/, '').replace(/\s*\?$/, '');
    if (/^[\d/.\-: ]+$/.test(label)) continue; // a value, not a label (e.g. a pre-filled date)
    fields.push({
      selector: selectorFor(el),
      label,
      inputType: el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : isCombobox(el) ? 'combobox' : el.type,
      options: el.tagName === 'SELECT' ? [...el.options].filter((o) => o.value).slice(0, 30).map((o) => ({ value: o.value, label: clean(o.text) })) : undefined,
      hint: clean(el.closest('div, td, li')?.querySelector('.hint, small')?.textContent || el.getAttribute('placeholder') || '') || undefined,
      required: el.required || undefined,
      sensitive: isSensitive(el) || undefined,
    });
  }
  return fields;
}

export const isVisible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden'; };
/** Autocomplete / many-to-one pickers (ARIA combobox pattern, used by most UI kits). */
export const isCombobox = (el) => el.tagName === 'INPUT' && (el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-autocomplete') || el.getAttribute('aria-haspopup') === 'listbox' || !!el.closest('[role="combobox"], .o-autocomplete'));

/** Label for inputs without <label for>: the nearest preceding label-ish text in the same row/cell. */
function fieldContainerLabel(el) {
  for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
    const l = p.querySelector('label, .label, [class*="label"]');
    if (l && !l.contains(el) && clean(l.textContent)) return clean(l.textContent);
    const prev = p.previousElementSibling;
    if (prev && clean(prev.textContent) && clean(prev.textContent).length < 40) return clean(prev.textContent);
  }
  return el.getAttribute('aria-label') || el.placeholder || el.name || '';
}

/**
 * Find "forms" the way a user sees them: real <form>s, or — for apps that render fields in plain
 * divs (Odoo, many React/Angular admin UIs) — the smallest container holding ≥2 labelled inputs.
 */
export function findForms(doc = document) {
  const real = [...doc.querySelectorAll('form')].filter((f) => !f.closest('.fp-root') && f.querySelectorAll('input:not([type=hidden]), select, textarea').length >= 1 && isVisible(f));
  if (real.some((f) => f.querySelectorAll('input:not([type=hidden]), select, textarea').length >= 2)) return real;
  const inputs = [...doc.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea')]
    .filter((el) => !el.closest('.fp-root, nav, header, [role="search"], .o_searchview') && isVisible(el));
  if (inputs.length < 2) return real;
  const box = doc.querySelector('[role="main"] .o_form_view, .o_form_view, [role="form"]') || commonAncestor(inputs) || doc.body;
  return [box];
}
function commonAncestor(els) {
  let a = els[0].parentElement;
  while (a && !els.every((e) => a.contains(e))) a = a.parentElement;
  return a;
}

function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80); }
