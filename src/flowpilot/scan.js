// Site scanner (learning phase), app-agnostic. It walks the app like a curious new employee: opens
// menus (including dropdowns/popovers that render lazily), visits each screen, and when a screen is a
// list it presses "New" to see the entry form (never saves). It snapshots form STRUCTURE only
// (labels, types, options) — never values — and skips sensitive forms.
//
// Where it runs: a hidden same-origin iframe when the app allows framing; otherwise (X-Frame-Options /
// frame-ancestors, e.g. Odoo) right in the app tab the console opened, resuming across page reloads.
// Cloud Gemini then drafts a Flow Card per form, using the company's documents for the rules.
import { snapshotForm, findForms, selectorFor } from './dom-index.js';
import { expandMenus, settle, waitForIn, findCreateButton, findSubmit } from './compat.js';
import { audit } from './audit.js';

export const SCAN_FRAME_NAME = 'flowpilot-scan';
const STATE_KEY = 'flowpilot.scan.state';
const SKIP_RX = /log ?out|sign ?out|delete|uninstall|reset|import|export|print|install|upgrade|developer|debug|apps$/i;

export function pendingScan() { try { return JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null'); } catch { return null; } }
const saveState = (st) => sessionStorage.setItem(STATE_KEY, JSON.stringify(st));
const sameUrl = (a, b) => a.replace(/[?#]$/, '') === b.replace(/[?#]$/, '');

// ---------------------------------------------------------------- browsers
function frameBrowser() {
  const frame = document.createElement('iframe');
  frame.name = SCAN_FRAME_NAME; // embed.js does not mount FlowPilot inside the scanner frame
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:900px;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = () => { try { return frame.contentDocument; } catch { return null; } };
  return {
    mode: 'frame', doc,
    async load(url) {
      const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }));
      const cur = doc()?.URL || '';
      if (cur && url.includes('#') && sameUrl(cur.split('#')[0], url.split('#')[0])) frame.contentWindow.location.hash = url.split('#')[1];
      else { frame.src = url; await Promise.race([loaded, new Promise((r) => setTimeout(r, 15000))]); }
      if (!doc()?.body) throw Object.assign(new Error('framing blocked'), { blocked: true });
      await settle(doc(), { quietMs: 400, maxMs: 6000 });
    },
    close() { frame.remove(); },
  };
}

function tabBrowser(st) {
  return {
    mode: 'tab', doc: () => document,
    async load(url) {
      const u = new URL(url, location.href);
      if (sameUrl(u.href, location.href)) { await settle(document, { quietMs: 400, maxMs: 4000 }); return; }
      if (u.origin === location.origin && u.pathname === location.pathname && u.search === location.search && u.hash) {
        location.hash = u.hash; await settle(document, { quietMs: 400, maxMs: 5000 }); return;
      }
      // SPA: let the app's own router handle a matching link (works even if its menu is closed)
      const a = [...document.querySelectorAll('a[href]')].find((x) => !x.closest('.fp-root') && sameUrl(new URL(x.getAttribute('href'), location.href).href, u.href));
      if (a) { a.click(); await settle(document, { quietMs: 450, maxMs: 6000 }); if (location.pathname === u.pathname) return; }
      // full navigation: persist and continue after the reload (embed.js resumes)
      saveState(st); location.assign(u.href); await new Promise(() => {});
    },
    close() {},
  };
}

// ---------------------------------------------------------------- scan
/**
 * @param {{ flows?: object[], onProgress?: (msg: string) => void, maxPages?: number, resume?: object }} opts
 * @returns {Promise<{ forms: object[], visited: number, skipped: string[], siteMap: object[], mode: string }>}
 */
export async function scanSite({ flows = [], onProgress = () => {}, maxPages = 40, resume = null }) {
  // The app's own sessionStorage (e.g. Odoo's current action) is restored afterwards: visiting dozens of
  // screens in the app tab must not leave the app in a state it cannot boot from.
  const hostSession = () => Object.fromEntries(Object.keys(sessionStorage).filter((k) => !k.startsWith('flowpilot.')).map((k) => [k, sessionStorage.getItem(k)]));
  const st = resume || { hostSession: hostSession(), root: location.href.split('#')[0], covered: flows.flatMap((f) => (f.nav || []).map((n) => n.selector)), queue: null, seen: [], forms: [], siteMap: [], skipped: [], visited: 0, mode: null, current: null };
  sessionStorage.removeItem(STATE_KEY);
  let b = st.mode === 'tab' ? tabBrowser(st) : frameBrowser();
  try {
    if (st.mode !== 'tab') {
      try { await b.load(st.root); st.mode = 'frame'; }
      catch (err) {
        if (!err.blocked) throw err;
        b.close(); onProgress('This app blocks framing — scanning in this tab instead (you can watch).');
        st.mode = 'tab'; b = tabBrowser(st);
        await b.load(st.root);
      }
    }
    const doc = b.doc;
    const seen = new Set(st.seen);
    if (!st.queue) st.queue = await expandMenus(doc());

    // A page reload interrupted the previous entry: finish it now.
    if (st.current) { const e = st.current; st.current = null; await visitHere(e); }

    while (st.queue.length && st.visited < maxPages) {
      const e = st.queue.shift();
      const key = e.href || e.steps.join('>');
      const label = e.path.join(' › ');
      if (seen.has(key)) continue;
      seen.add(key); st.seen = [...seen];
      if (SKIP_RX.test(label)) { st.skipped.push(`${label} (not visited)`); continue; }
      st.siteMap.push({ path: label, steps: e.steps });
      if (st.covered.includes(e.steps.at(-1))) { st.skipped.push(`${label} (already learned)`); continue; }

      onProgress(`Scanning ${label}…`);
      st.current = e; // survives a full page load in tab mode
      const direct = e.href && !/^javascript:/i.test(e.href) ? new URL(e.href, st.root).href : null;
      // In the app tab, click through the menu like a user (SPA routing, no reload); fall back to the URL.
      const clicked = b.mode === 'tab' ? await replay(e.steps) : false;
      if (!clicked) {
        if (direct && direct.startsWith(location.origin)) await b.load(direct);
        else if (!(await replay(e.steps))) { st.current = null; continue; }
      }
      st.current = null;
      await visitHere(e);
    }

    async function replay(steps) {
      if (b.mode === 'frame') await b.load(st.root);
      for (const sel of steps) {
        const el = await waitForIn(doc(), sel, b.mode === 'tab' ? 2500 : 5000);
        if (!el) return false;
        el.click();
        await settle(doc(), { quietMs: 350, maxMs: 5000 });
      }
      return true;
    }

    async function visitHere(e) {
      st.visited++;
      const label = e.path.join(' › ');
      // menus that exist only inside this screen/app (e.g. an app's own top bar)
      if (e.path.length < 3) for (const n of await expandMenus(doc(), { prefix: e.path, prefixSteps: e.steps })) st.queue.push(n);
      let found = findForms(doc());
      let steps = e.steps;
      if (!found.length) {
        const create = findCreateButton(doc());
        if (create) {
          const sel = selectorFor(create);
          create.click();
          await settle(doc(), { quietMs: 400, maxMs: 5000 });
          found = findForms(doc());
          steps = [...e.steps, sel];
        }
      }
      if (found.length && !findSubmit(doc(), { anyVisibility: true })) found = []; // dashboards, chat boxes, filters: not data entry
      for (const form of found) {
        const fields = snapshotForm(form).filter((f) => f.label);
        if (fields.length < 2) continue;
        if (fields.every((f) => f.sensitive)) { st.skipped.push(`${label} (sensitive form — never automated)`); continue; }
        const title = (doc().querySelector('h1, .o_breadcrumb .active, [aria-current="page"], h2')?.textContent || e.path.at(-1)).trim().slice(0, 60);
        st.forms.push({ path: label, navSteps: steps, navSelector: steps.at(-1), title, fields: fields.filter((f) => !f.sensitive) });
        break; // one form per screen is enough
      }
    }
  } finally {
    b.close();
    if (st.mode === 'tab' && st.hostSession) {
      for (const k of Object.keys(sessionStorage)) if (!k.startsWith('flowpilot.')) sessionStorage.removeItem(k);
      for (const [k, v] of Object.entries(st.hostSession)) sessionStorage.setItem(k, v);
    }
  }
  audit('scan', { visited: st.visited, forms: st.forms.length, skipped: st.skipped.length, menu: st.siteMap.length, mode: st.mode });
  return { forms: st.forms, visited: st.visited, skipped: st.skipped, siteMap: st.siteMap, mode: st.mode };
}
