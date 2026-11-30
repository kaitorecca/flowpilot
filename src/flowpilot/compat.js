// Cross-app compatibility layer. FlowPilot must work on apps it has never seen, so instead of
// per-app adapters it relies on patterns most web UIs share (the approach of BrowserSkill-style
// agents): ARIA roles, dropdown toggles, comboboxes, history-based routing and "New/Save" buttons.
import { selectorFor, isVisible, isCombobox, labelOf, menuPathOf } from './dom-index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (el) => String(el?.innerText || el?.textContent || el?.getAttribute?.('aria-label') || el?.getAttribute?.('title') || '').replace(/\s+/g, ' ').trim();

/** Fire cb whenever the route changes: hash routers, history.pushState SPAs and full page apps. */
export function onRouteChange(cb, win = window) {
  let last = win.location.href;
  const check = () => { if (win.location.href !== last) { last = win.location.href; cb(last); } };
  win.addEventListener('hashchange', check);
  win.addEventListener('popstate', check);
  win.navigation?.addEventListener?.('navigatesuccess', check);
  const t = setInterval(check, 400); // pushState without the Navigation API
  return () => { clearInterval(t); win.removeEventListener('hashchange', check); win.removeEventListener('popstate', check); win.navigation?.removeEventListener?.('navigatesuccess', check); };
}

/** Wait until the DOM stops changing (SPA finished rendering) — or maxMs. */
export function settle(doc = document, { quietMs = 350, maxMs = 5000 } = {}) {
  return new Promise((resolve) => {
    let t = setTimeout(done, quietMs);
    const obs = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, quietMs); });
    obs.observe(doc.documentElement, { childList: true, subtree: true, attributes: true });
    const cap = setTimeout(done, maxMs);
    function done() { obs.disconnect(); clearTimeout(t); clearTimeout(cap); resolve(); }
  });
}

/** Wait for a selector in a given document (each step of a multi-click navigation). */
export async function waitForIn(doc, selector, timeout = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const el = doc.querySelector(selector);
    if (el && isVisible(el)) return el;
    await sleep(120);
  }
  return null;
}

// ---------------------------------------------------------------- menus
const TOGGLES = '[aria-haspopup="true"], [aria-haspopup="menu"], [aria-expanded="false"], .dropdown-toggle';
const LINKS = 'a[href], [role="menuitem"], [role="link"]';
const isNavLink = (el) => { const h = el.getAttribute('href'); return !h || !/^(mailto:|tel:|javascript:|#$)/.test(h); };

/** All visible link-like elements in a document (excluding FlowPilot's own UI). */
function visibleLinks(doc) {
  return [...doc.querySelectorAll(LINKS)].filter((el) => !el.closest('.fp-root') && isVisible(el) && text(el) && isNavLink(el));
}

/**
 * Discover menu entries that only exist after opening a dropdown/popover (they are often rendered
 * outside the nav, in an overlay container): click each toggle, collect links that newly appeared.
 * Returns [{ path:[...labels], steps:[selectors], href }].
 */
export async function expandMenus(doc, { root, prefix = [], prefixSteps = [], maxToggles = 12 } = {}) {
  const scope = root || doc.querySelector('nav, [role="navigation"], header') || doc.body;
  const entries = [];
  const seen = new Set();
  const add = (labels, steps, el) => {
    const key = steps.at(-1);
    if (seen.has(key)) return; seen.add(key);
    entries.push({ path: [...prefix, ...labels], steps: [...prefixSteps, ...steps], href: el.getAttribute('href') || null });
  };
  for (const el of [...scope.querySelectorAll(LINKS)].filter((x) => text(x) && isNavLink(x) && !x.closest('.fp-root'))) {
    if (isVisible(el)) add([text(el)], [selectorFor(el)], el);
    else if (el.closest('details')) add([...menuPathOf(el, scope), text(el)], [selectorFor(el)], el); // collapsed tree menus: reveal() opens them
  }

  const toggles = [...scope.querySelectorAll(TOGGLES)].filter((t) => isVisible(t) && !t.closest('.fp-root')).slice(0, maxToggles);
  for (const t of toggles) {
    const label = text(t) || t.getAttribute('title') || '';
    if (!label || /notification|message|activit|profile|account|user|search|help|language/i.test(label)) continue;
    const before = new Set(visibleLinks(doc));
    t.click();
    await settle(doc, { quietMs: 250, maxMs: 1500 });
    for (const el of visibleLinks(doc).filter((x) => !before.has(x))) add([label, text(el)], [selectorFor(t), selectorFor(el)], el);
    // close it again (Escape for popovers, re-click for disclosure widgets)
    doc.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (t.getAttribute('aria-expanded') === 'true' || (t.tagName === 'SUMMARY' && t.parentElement.open)) t.click();
    await settle(doc, { quietMs: 150, maxMs: 800 });
  }
  return entries;
}

// ---------------------------------------------------------------- buttons
const CREATE_RX = /^(\+\s*)?(new|create|add)\b/i;
const SAVE_RX = /^(save|submit|create|confirm order|send request|book|post)\b/i;
const DANGER_RX = /delete|remove|archive|cancel|discard|void|pay\b|validate|approve/i;

/** A "New / Create" button on a list screen (never destructive actions). */
export function findCreateButton(doc = document) {
  return [...doc.querySelectorAll('button, a[role="button"], [role="button"]')]
    .filter((b) => !b.closest('.fp-root, nav') && isVisible(b) && CREATE_RX.test(text(b)) && !DANGER_RX.test(text(b)) && !b.disabled)[0] || null;
}

/** The control the user presses to save/submit the current form — FlowPilot only highlights it. */
export function findSubmit(doc = document, { anyVisibility = false } = {}) {
  const real = [...doc.querySelectorAll('form [type="submit"]')].find((b) => !b.closest('.fp-root'));
  if (real && (anyVisibility || isVisible(real))) return real;
  return [...doc.querySelectorAll('button, [role="button"], input[type="button"]')]
    .filter((b) => !b.closest('.fp-root') && (anyVisibility || isVisible(b)) && (SAVE_RX.test(text(b) || b.value || '') || /save/i.test(b.getAttribute('aria-label') || b.getAttribute('data-tooltip') || '')))[0] || null;
}

// ---------------------------------------------------------------- filling
const nativeSet = (el, v) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter ? setter.call(el, v) : (el.value = v);
};

/** ISO date → what a text date picker expects (locale order from the page language). */
function formatDateFor(el, iso) {
  if (el.type === 'date' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const lang = el.ownerDocument.documentElement.lang || navigator.language || 'en-US';
  return new Date(y, m - 1, d).toLocaleDateString(lang.replace('_', '-'), { year: 'numeric', month: '2-digit', day: '2-digit' });
}

/**
 * Set a field like a user would. Handles native inputs/selects (React/Vue controlled too), text date
 * pickers and comboboxes (type, wait for the suggestion list, pick the best match).
 * @returns {Promise<boolean>} whether the value was committed
 */
export async function fillField(el, value, field = {}) {
  let v = String(value);
  if (field.type === 'date') v = formatDateFor(el, v);
  el.focus();
  if (el.tagName === 'SELECT') {
    const opt = [...el.options].find((o) => o.value === v) || [...el.options].find((o) => o.text.trim().toLowerCase() === v.toLowerCase())
      || [...el.options].find((o) => o.value === JSON.stringify(v));
    if (opt) nativeSet(el, opt.value);
  } else {
    nativeSet(el, v);
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  if (isCombobox(el)) {
    // Pick from the suggestion list, then make sure the app kept it (some re-render right after).
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) { el.focus(); nativeSet(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }
      const ok = await pickSuggestion(el, field.optionLabel || v);
      await sleep(400);
      if (ok && el.value) return true;
    }
    return false;
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.blur();
  return true;
}

async function pickSuggestion(el, wanted) {
  const doc = el.ownerDocument;
  const want = String(wanted).toLowerCase();
  for (let i = 0; i < 64; i++) { // suggestions come from the server: allow ~8 s on slow links
    await sleep(125);
    const opts = [...doc.querySelectorAll('[role="option"], [role="listbox"] li, .o-autocomplete--dropdown-item, .dropdown-menu .dropdown-item, .ui-menu-item')]
      .filter((o) => isVisible(o) && text(o) && !/search more|create and edit|start typing/i.test(text(o)));
    if (!opts.length) continue;
    const pick = opts.find((o) => text(o).toLowerCase() === want) || opts.find((o) => text(o).toLowerCase().startsWith(want))
      || opts.find((o) => text(o).toLowerCase().includes(want)) || null;
    if (!pick) continue; // the list often renders in two passes (placeholder first): keep waiting
    (pick.querySelector('a, button') || pick).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    (pick.querySelector('a, button') || pick).click();
    await sleep(150);
    return true;
  }
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return false;
}

export { labelOf };
