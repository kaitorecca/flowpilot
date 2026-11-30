// FlowPilot drop-in entry — the only line a site owner adds:
//   <script type="module" src="https://<flowpilot-host>/embed.js" data-tenant="acme-demo" data-user="Jordan Miller"></script>
// Optional: data-admin="true" shows a ⚙ button that opens the separate FlowPilot console.
// Configuration (Flow Cards, policy, site map) is managed in the console and read from Firestore;
// a local cache keeps the assistant working offline and every request still runs on-device.
import css from './flowpilot.css?inline'; // injected by the script itself, so one <script> tag is all a host adds
import { initAI } from './ai.js';
import { loadSettings, saveSettings } from './settings.js';
import { loadFlows, saveFlows } from './flows.js';
import { mountWidget } from './widget.js';
import { clear } from './spotlight.js';
import { SCAN_FRAME_NAME } from './scan.js';
import { onRouteChange } from './compat.js';
import { resumeTeachSession } from './teach-session.js';
import { stats } from './stats.js';

if (!document.getElementById('flowpilot-css')) {
  const st = document.createElement('style'); st.id = 'flowpilot-css'; st.textContent = css; document.head.appendChild(st);
}

// Config: data-* on the <script> tag, or <meta name="flowpilot:tenant|user|admin"> for hosts whose bundler
// rewrites script tags (e.g. the Vite-built Acme demo).
const tag = document.currentScript || document.querySelector('script[data-tenant]');
const meta = (k) => document.querySelector(`meta[name="flowpilot:${k}"]`)?.content;
const script = { dataset: { tenant: tag?.dataset.tenant || meta('tenant'), user: tag?.dataset.user || meta('user'), admin: tag?.dataset.admin || meta('admin') } };
const tenant = script.dataset.tenant || 'default';
const ORIGIN = new URL(import.meta.url).origin;
const mapKey = `flowpilot.sitemap.${tenant}`;

const fp = {
  tenant,
  user: script?.dataset.user || 'the signed-in user', // host passes the display name (no DOM scraping)
  consoleUrl: script?.dataset.admin === 'true' ? `${ORIGIN}/admin.html?tenant=${encodeURIComponent(tenant)}` : null,
  settings: loadSettings(tenant),
  flows: () => loadFlows(tenant),
  siteMap: () => { try { return JSON.parse(localStorage.getItem(mapKey) || '[]'); } catch { return []; } },
  connected: false,
};
window.FlowPilot = fp;

/** Pull the tenant's config from the console store into the local cache.
 *  @returns tenant doc, null if the tenant does not exist, undefined if offline (cache is used). */
fp.sync = async () => {
  try {
    const { fetchTenant } = await import('./store.js');
    const t = await Promise.race([fetchTenant(tenant), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]);
    if (!t) return null;
    fp.connected = true;
    if (Array.isArray(t.flows)) saveFlows(tenant, t.flows);
    if (t.settings) { saveSettings(tenant, { ...loadSettings(tenant), ...t.settings }); fp.settings = loadSettings(tenant); }
    if (Array.isArray(t.siteMap)) localStorage.setItem(mapKey, JSON.stringify(t.siteMap));
    try { localStorage.setItem(`flowpilot.origins.${tenant}`, JSON.stringify(t.allowedOrigins || [])); } catch {}
    window.dispatchEvent(new CustomEvent('flowpilot:config', { detail: { flows: t.flows?.length || 0 } }));
    return t;
  } catch (err) {
    console.warn('FlowPilot: using cached configuration —', err.message);
    return undefined;
  }
};

/** Domain whitelist set by the admin in the console (the bundled Acme demo also runs unconnected). */
function allowedHere(t) {
  let origins = t?.allowedOrigins;
  if (t === undefined) { try { origins = JSON.parse(localStorage.getItem(`flowpilot.origins.${tenant}`) || 'null'); } catch {} }
  if (t === null) return tenant === 'acme-demo';
  return !origins?.length || origins.includes(location.origin);
}

function setupNotice(msg) {
  const d = document.createElement('div');
  d.className = 'fp-setup';
  d.textContent = `FlowPilot: ${msg}`;
  document.body.appendChild(d);
}

// Inside the site-scanner iframe FlowPilot stays dormant (no widget, no AI calls).
if (window.name !== SCAN_FRAME_NAME) {
  try {
    initAI();
    const t = await fp.sync();
    if (!allowedHere(t)) {
      // Stay invisible to employees; tell the developer why in the console.
      console.warn(`FlowPilot: ${t === null ? `unknown tenant "${tenant}" — create it in the FlowPilot console` : `${location.origin} is not in this tenant's allowed domains`}`);
    } else {
      await mountWidget(fp);
      resumeTeachSession(fp);
    }
  } catch (err) {
    console.error(err);
    setupNotice(err.message);
  }
  onRouteChange(() => clear()); // drop stale spotlights when the user navigates (hash, history or reload)

  // Usage + operation audit go to the console (metadata only) once the app is connected.
  let lastAt = stats.data.last?.at;
  stats.subscribe(async (d) => {
    if (!fp.connected || !d.last || d.last.at === lastAt) return;
    lastAt = d.last.at;
    (await import('./store.js')).recordUsage(tenant, d.last.source, d.last.ms);
  });
  window.addEventListener('flowpilot:audit', async (e) => { if (fp.connected) (await import('./store.js')).appendAudit(tenant, e.detail); });
}
