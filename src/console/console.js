// FlowPilot Console — the separate admin page (FlowPilot's own origin, not embedded in any app).
// Google sign-in → pick a connected app (tenant) → policy, documents, learning (scan / live teaching /
// record + interview, all run in the app's own tab through the bridge), Flow Card library, usage, audit.
// Everything is stored in Firestore; embedded widgets read it and cache it locally.
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'firebase/auth';
import { initAI, getFirebaseApp } from '../flowpilot/ai.js';
import { myTenants, createTenant, saveTenant, fetchTenant, fetchTenantAdmin, listDocs, putDoc, dropDoc, usageDays, auditLog, createSession, closeSession, listResults } from '../flowpilot/store.js';
import { interviewer, generateFlowCard, draftFromForm } from '../flowpilot/learn.js';
import { SEED_FLOWS } from '../flowpilot/seed-flows.js';

const DEFAULT_SETTINGS = { policy: 'sponsored', cloudCallsPerUserPerDay: 20, costPerCloudCallUSD: 0.0005, largeView: false, autoFill: true };
const main = document.getElementById('fc-main');
const $ = (q, el = document) => el.querySelector(q);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (n) => `<span class="bp6-icon bp6-icon-standard bp6-icon-${n}" aria-hidden="true"></span>`;
const btn = (cls, ic, label, extra = '') => `<button class="bp6-button ${cls}" ${extra}>${ic ? icon(ic) : ''}<span class="bp6-button-text">${label}</span></button>`;
const tag = (t, intent = 'primary') => `<span class="bp6-tag bp6-minimal${intent === 'none' ? '' : ` bp6-intent-${intent}`}">${esc(t)}</span>`;
function toast(msg, intent = 'success') {
  const t = $('#fc-toast');
  t.innerHTML = `<div class="bp6-toast bp6-intent-${intent} bp6-overlay-content">${icon(intent === 'danger' ? 'error' : 'tick')}<span class="bp6-toast-message">${esc(msg)}</span></div>`;
  t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 3500);
}

initAI();
const auth = getAuth(getFirebaseApp());
let user = null; let tenants = []; let current = null; let docsCache = [];

// DEV only: ?preview=<tenant> renders a tenant read-only without signing in (UI checks/screenshots).
const PREVIEW = import.meta.env.DEV ? new URLSearchParams(location.search).get('preview') : null;
if (PREVIEW) queueMicrotask(async () => { user = { email: 'preview@localhost', displayName: 'Preview (read-only)' }; showAccount(user); tenants = [{ id: PREVIEW, ...((await fetchTenant(PREVIEW)) || {}) }]; openTenant(PREVIEW); });

// ---------- account menu (avatar, top-right) ----------
const initials = (u) => (u.displayName || u.email || '?').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';
function showAccount(u) {
  $('.fc-account').hidden = !u;
  if (!u) return;
  for (const a of document.querySelectorAll('.fc-avatar')) {
    a.innerHTML = u.photoURL ? `<img src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : esc(initials(u));
  }
  $('.fc-account-name').textContent = u.displayName || u.email.split('@')[0];
  $('.fc-account-email').textContent = u.email;
}
function popover(trigger, menu) {
  const set = (open) => { menu.hidden = !open; trigger.setAttribute('aria-expanded', String(open)); };
  trigger.addEventListener('click', (e) => { e.stopPropagation(); set(menu.hidden); });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
}
popover($('button.fc-avatar'), $('.fc-account-menu'));

onAuthStateChanged(auth, async (u) => {
  if (PREVIEW) return;
  user = u;
  showAccount(u);
  if (!u) return renderSignIn();
  await loadTenants(new URLSearchParams(location.search).get('tenant'));
});
$('.fc-signout').addEventListener('click', () => signOut(auth));

function renderSignIn() {
  main.innerHTML = `<div class="fc-hero">
    <p class="fc-eyebrow">FlowPilot console · admins</p>
    <h1>Teach your apps once.<br>Run them on-device.</h1>
    <p>Show FlowPilot how your company works — screens, documents, experts. Every employee then gets guided, auto-filled workflows served by Gemini Nano on their own machine.</p>
    <div class="fc-signin-box">
      ${btn('bp6-intent-primary bp6-large fc-signin', 'log-in', 'Sign in with Google')}
      <div class="fc-or"><span>or with a username and password</span></div>
      <form class="fc-pw-form">
        <input class="bp6-input" type="email" name="email" placeholder="Username (email)" autocomplete="username" required>
        <input class="bp6-input" type="password" name="password" placeholder="Password" autocomplete="current-password" required>
        <button class="bp6-button bp6-large fc-pw-go" type="submit"><span class="bp6-button-text">Sign in</span></button>
      </form>
      <p class="fc-small">Admins only — employees never sign in here. Hackathon judges: use the test account from the Devpost testing instructions.</p>
    </div>
    <div class="fc-hero-points">
      <div><b>Learn in the cloud</b>Site scan, live teaching and SOPs become Flow Cards.</div>
      <div><b>Run on-device</b>Requests stay on the machine; the cloud is an optional fallback.</div>
      <div><b>Stay in control</b>Tenants, allowed domains and admin-only teaching sessions.</div>
    </div></div>`;
  $('.fc-pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try { await signInWithEmailAndPassword(auth, String(f.get('email')).trim(), String(f.get('password'))); }
    catch (err) { toast(/invalid|wrong|not-found|credential/.test(err.code || '') ? 'Wrong username or password.' : err.message, 'danger'); }
  });
  $('.fc-signin').addEventListener('click', async () => {
    try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (err) { toast(err.code === 'auth/configuration-not-found' || err.code === 'auth/operation-not-allowed' ? 'Enable Google sign-in in Firebase Authentication first.' : err.message, 'danger'); }
  });
}

async function loadTenants(prefer) {
  try { tenants = await myTenants(user.email); } catch (err) { main.innerHTML = `<div class="bp6-callout bp6-intent-danger">${esc(err.message)}</div>`; return; }
  if (!tenants.length) return renderConnect();
  openTenant(tenants.find((t) => t.id === prefer)?.id || tenants[0].id);
}

// ------------------------------------------------------------------ create a tenant
const slug = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'app';
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
function parseOrigins(text) {
  const out = []; const bad = [];
  for (const line of text.split(/[\s,]+/).filter(Boolean)) { try { const u = new URL(line); if (!/^https?:$/.test(u.protocol)) throw 0; out.push(u.origin); } catch { bad.push(line); } }
  return { origins: [...new Set(out)], bad };
}

function renderConnect() {
  main.innerHTML = `<div class="bp6-card bp6-elevation-1 fc-card fc-narrow fc-tint-green">
    ${tenants.length ? `<a href="#" class="fc-back">← Back to ${esc(current?.name || 'tenants')}</a>` : ''}
    <p class="fc-eyebrow">New tenant</p>
    <h3 class="bp6-heading">Connect an app</h3>
    <p class="bp6-text-muted">One tenant per web app (your ERP, Odoo, an admin panel…). FlowPilot generates the embed line; you paste it into the app and FlowPilot learns it from there.</p>
    <div class="bp6-form-group"><label class="bp6-label" for="cn-name">App name</label><input class="bp6-input bp6-fill" id="cn-name" placeholder="Acme ERP"></div>
    <div class="bp6-form-group"><label class="bp6-label" for="cn-origins">Allowed domains <span class="bp6-text-muted">(one per line — the widget runs only there; leave empty to allow any domain)</span></label>
      <textarea class="bp6-input bp6-fill" id="cn-origins" rows="3" placeholder="https://erp.acme.com&#10;http://localhost:8070"></textarea></div>
    <details class="fc-adv"><summary class="bp6-text-muted">Advanced</summary>
      <div class="bp6-form-group"><label class="bp6-label" for="cn-id">Custom tenant ID <span class="bp6-text-muted">(default: generated)</span></label><input class="bp6-input bp6-fill" id="cn-id" placeholder="acme-demo"></div>
      <label class="bp6-control bp6-checkbox"><input type="checkbox" id="cn-seed"><span class="bp6-control-indicator"></span>Start with the Acme ERP example Flow Cards (bundled demo only)</label>
    </details>
    <div class="fc-actions">${btn('bp6-intent-primary cn-go', 'tick', 'Create tenant & embed line')}</div></div>`;
  $('.fc-back')?.addEventListener('click', (e) => { e.preventDefault(); openTenant(current?.id || tenants[0].id); });
  $('.cn-go').addEventListener('click', async () => {
    const name = $('#cn-name').value.trim();
    if (!name) return toast('Give the app a name.', 'danger');
    const { origins, bad } = parseOrigins($('#cn-origins').value);
    if (bad.length) return toast(`Not a valid http(s) URL: ${bad.join(', ')}`, 'danger');
    const id = $('#cn-id').value.trim() || `${slug(name)}-${rand()}`;
    if (!/^[a-z0-9-]{3,40}$/.test(id)) return toast('Tenant ID: 3-40 lowercase letters, digits or dashes.', 'danger');
    try {
      if (await fetchTenantAdmin(id)) return toast('That tenant ID is already taken.', 'danger');
      await createTenant(id, { name, allowedOrigins: origins, email: user.email, settings: DEFAULT_SETTINGS, flows: $('#cn-seed').checked ? SEED_FLOWS : [] });
      toast(`${name} created — copy the embed line`); await loadTenants(id);
    } catch (err) { toast(err.message, 'danger'); }
  });
}

// ------------------------------------------------------------------ tenant page
async function openTenant(id) {
  current = { id, ...((PREVIEW ? await fetchTenant(id) : await fetchTenantAdmin(id)) || {}) };
  if (!PREVIEW) history.replaceState(null, '', `?tenant=${encodeURIComponent(id)}`);
  const s = { ...DEFAULT_SETTINGS, ...current.settings };
  const embed = `<script type="module" src="${location.origin}/embed.js" data-tenant="${id}" data-user="{{ current_user.name }}"></script>`;
  current.allowedOrigins ||= [];
  main.innerHTML = `
  <div class="fc-layout">
    <aside class="fc-side bp6-card">
      <div class="fc-ws">
        <button class="fc-ws-btn" aria-haspopup="menu" aria-expanded="false">
          <span class="fc-ws-logo">${esc((current.name || id)[0].toUpperCase())}</span>
          <span class="fc-ws-text"><b>${esc(current.name || id)}</b><small>${esc(id)}</small></span>
          ${icon('chevron-down')}
        </button>
        <div class="fc-popover fc-ws-menu" role="menu" hidden>
          <small class="fc-popover-label">Tenants</small>
          ${tenants.map((t) => `<button class="fc-menu-row${t.id === id ? ' fc-current' : ''}" role="menuitem" data-tenant="${esc(t.id)}"><span class="fc-ws-logo fc-ws-logo-sm">${esc((t.name || t.id)[0].toUpperCase())}</span><span class="fc-ws-text"><b>${esc(t.name || t.id)}</b><small>${esc(t.id)}</small></span>${t.id === id ? icon('tick') : ''}</button>`).join('')}
          <div class="fc-popover-sep"></div>
          <button class="fc-menu-row fc-new-tenant" role="menuitem">${icon('plus')}Connect an app</button>
        </div>
      </div>
      <ul class="bp6-menu">${[['overview', 'dashboard', 'Overview'], ['policy', 'shield', 'Policy'], ['docs', 'document', 'Documents'], ['learn', 'learning', 'Teach FlowPilot'], ['library', 'th-list', 'Flow Cards'], ['audit', 'history', 'Audit']]
        .map(([k, i, l]) => `<li><a class="bp6-menu-item" href="#${k}">${icon(i)}<span class="bp6-text-overflow-ellipsis bp6-fill">${l}</span></a></li>`).join('')}</ul>
    </aside>
    <div class="fc-content">
      <section id="overview" class="bp6-card bp6-elevation-1 fc-card fc-tint-green">
        <p class="fc-eyebrow">Tenant</p>
        <h3 class="bp6-heading">${esc(current.name)} ${tag(id)}</h3>
        <div class="fc-usage"></div>
        <label class="bp6-label">Embed line <span class="bp6-text-muted">— paste it into the app's layout template, before &lt;/body&gt;. Pass the signed-in user's display name in data-user; add data-admin="true" for admins to get a ⚙ shortcut to this console.</span></label>
        <div class="fc-embed"><pre class="fc-code" id="fc-embed-code">${esc(embed)}</pre>${btn('bp6-small fc-copy', 'duplicate', 'Copy')}</div>
        <label class="bp6-label">Allowed domains <span class="bp6-text-muted">— the widget stays hidden anywhere else</span></label>
        <div class="fc-origins"></div>
        <div class="bp6-control-group fc-origin-add"><input class="bp6-input bp6-fill" id="fc-origin" placeholder="https://erp.example.com">${btn('fc-origin-btn', 'add', 'Add domain')}</div>
      </section>

      <section id="policy" class="bp6-card bp6-elevation-1 fc-card fc-tint-sand">
        <p class="fc-eyebrow">Policy</p>
        <h4 class="bp6-heading">Who gets the assistant?</h4>
        ${[['sponsored', 'Sponsor everyone', 'on-device when possible; the company pays cloud fallback for weaker devices'], ['capable-only', 'Capable devices only', 'show FlowPilot only where Gemini Nano runs; zero cloud cost for daily use'], ['cloud-only', 'Cloud only', 'for testing / benchmarking']]
          .map(([v, t, d]) => `<label class="bp6-control bp6-radio"><input type="radio" name="policy" value="${v}" ${s.policy === v ? 'checked' : ''}><span class="bp6-control-indicator"></span><b>${t}</b> — ${d}</label>`).join('')}
        <div class="fc-grid">
          <div class="bp6-form-group"><label class="bp6-label" for="pl-cap">Cloud calls per sponsored user / day</label><input class="bp6-input bp6-fill" id="pl-cap" type="number" min="0" value="${s.cloudCallsPerUserPerDay}"></div>
          <div class="bp6-form-group"><label class="bp6-label" for="pl-cost">Est. cost per cloud call (USD)</label><input class="bp6-input bp6-fill" id="pl-cost" type="number" step="0.0001" min="0" value="${s.costPerCloudCallUSD}"></div>
        </div>
        <label class="bp6-control bp6-switch"><input type="checkbox" id="pl-large" ${s.largeView ? 'checked' : ''}><span class="bp6-control-indicator"></span>Large view by default (accessibility)</label>
        <label class="bp6-control bp6-switch"><input type="checkbox" id="pl-fill" ${s.autoFill ? 'checked' : ''}><span class="bp6-control-indicator"></span>Auto-fill forms (off = guide-only, the employee types)</label>
        <div class="fc-actions">${btn('bp6-intent-primary pl-save', 'floppy-disk', 'Save policy')}</div>
      </section>

      <section id="docs" class="bp6-card bp6-elevation-1 fc-card fc-tint-blue">
        <p class="fc-eyebrow">Knowledge</p>
        <h4 class="bp6-heading">Company documents ${tag('SOPs · user manuals · policies')}</h4>
        <p class="bp6-text-muted">Cloud Gemini reads these when it drafts Flow Cards. Employees' daily requests never send them anywhere.</p>
        <ul class="fc-docs"></ul>
        <label class="bp6-file-input"><input type="file" id="dc-file" accept=".pdf,.md,.txt,application/pdf,text/plain,text/markdown" multiple><span class="bp6-file-upload-input">Upload PDF, Markdown or text…</span></label>
      </section>

      <section id="learn" class="bp6-card bp6-elevation-1 fc-card fc-tint-violet">
        <p class="fc-eyebrow">Learning</p>
        <h4 class="bp6-heading">Teach FlowPilot ${tag('cloud Gemini — once per workflow')}</h4>
        <p class="bp6-text-muted">Only admins can teach. Create a <b>teaching session</b>: you get a private link (valid 2 hours, one method) that opens the app in teaching mode — use it yourself or send it to the expert. Without a session nobody can teach FlowPilot.</p>
        <div class="fc-grid">
          <div class="bp6-form-group"><label class="bp6-label" for="ts-url">Open the app at</label><input class="bp6-input bp6-fill" id="ts-url" placeholder="https://erp.example.com/"></div>
          <div class="bp6-form-group"><label class="bp6-label" for="ts-ttl">Link valid for</label><div class="bp6-html-select bp6-fill"><select id="ts-ttl"><option value="30">30 minutes</option><option value="120" selected>2 hours</option><option value="480">8 hours</option></select>${icon('double-caret-vertical')}</div></div>
        </div>
        <div class="fc-methods">
          <div class="bp6-card fc-method fc-m-blue"><h5 class="bp6-heading">${icon('search-around')} Scan the app</h5><p>Opens every menu (dropdowns too), finds entry forms and drafts a Flow Card for each using your documents.</p>${btn('bp6-intent-primary', 'link', 'Create scan session', 'data-mode="scan"')}</div>
          <div class="bp6-card fc-method fc-m-violet"><h5 class="bp6-heading">${icon('mobile-video')} Live teaching</h5><p>The expert shares the app tab and talks. FlowPilot listens on-device, watches, asks questions out loud, then drafts every workflow shown.</p>${btn('bp6-intent-primary', 'link', 'Create live session', 'data-mode="live"')}</div>
          <div class="bp6-card fc-method fc-m-amber"><h5 class="bp6-heading">${icon('record')} Record + interview</h5><p>The expert does the workflow once in the app; then you answer Gemini's questions here about fields, defaults and rules.</p>${btn('bp6-intent-primary', 'link', 'Create recording session', 'data-mode="record"')}</div>
        </div>
        <div class="fc-session" hidden></div>
        <div class="fc-progress bp6-text-muted"></div>
        <div class="fc-interview" hidden>
          <div class="fc-chatlog"></div>
          <div class="bp6-control-group fc-chatform"><input class="bp6-input bp6-fill" placeholder="Your answer…">${btn('fc-chat-send', 'send-message', 'Send')}</div>
          <div class="fc-actions">${btn('lr-interview', 'chat', 'Start interview')}${btn('bp6-intent-primary lr-generate', 'build', 'Generate Flow Card', 'disabled')}</div>
        </div>
        <div class="fc-drafts"></div>
      </section>

      <section id="library" class="bp6-card bp6-elevation-1 fc-card fc-tint-green">
        <p class="fc-eyebrow">Library</p>
        <h4 class="bp6-heading">Flow Card library ${tag('served on-device', 'success')}</h4>
        <div class="fc-flows"></div>
        <div class="fc-actions fc-left">${btn('lb-export', 'export', 'Export JSON')}<label class="bp6-button">${icon('import')}<span class="bp6-button-text">Import JSON</span><input type="file" class="lb-import" accept=".json,application/json" hidden></label></div>
      </section>

      <section id="audit" class="bp6-card bp6-elevation-1 fc-card fc-tint-sand">
        <p class="fc-eyebrow">Compliance</p>
        <h4 class="bp6-heading">Operation audit ${tag('metadata only — no input values', 'none')}</h4>
        <div class="fc-audit"></div>
        <div class="fc-actions fc-left">${btn('au-refresh', 'refresh', 'Refresh')}</div>
      </section>
    </div>
  </div>`;
  popover($('.fc-ws-btn'), $('.fc-ws-menu'));
  main.querySelectorAll('[data-tenant]').forEach((b) => b.addEventListener('click', () => openTenant(b.dataset.tenant)));
  $('.fc-new-tenant').addEventListener('click', () => renderConnect());
  const links = [...main.querySelectorAll('.fc-side .bp6-menu-item')];
  const mark = () => { let cur = links[0]; for (const a of links) { const sec = $(a.getAttribute('href')); if (sec && sec.getBoundingClientRect().top < 140) cur = a; } links.forEach((a) => a.classList.toggle('fc-active', a === cur)); };
  window.onscroll = mark; mark();
  bindPolicy(); bindOverview(); drawDocs(); drawFlows(); drawUsage(); drawAudit(); bindLearn(); restoreSession();
}

// ------------------------------------------------------------------ policy / usage / audit
function bindPolicy() {
  $('.pl-save').addEventListener('click', async () => {
    const settings = { policy: $('input[name=policy]:checked').value, cloudCallsPerUserPerDay: +$('#pl-cap').value, costPerCloudCallUSD: +$('#pl-cost').value, largeView: $('#pl-large').checked, autoFill: $('#pl-fill').checked };
    await saveTenant(current.id, { settings }); current.settings = settings; pushSync(); toast('Policy saved — apps pick it up on next load');
  });
}
async function drawUsage() {
  try {
    const days = await usageDays(current.id);
    const t = days.reduce((a, d) => ({ on: a.on + (d.on_device || 0), cl: a.cl + (d.in_cloud || 0), ms: a.ms + (d.msOnDevice || 0), mc: a.mc + (d.msCloud || 0) }), { on: 0, cl: 0, ms: 0, mc: 0 });
    const pct = t.on + t.cl ? Math.round((t.on / (t.on + t.cl)) * 100) : 0;
    const cost = current.settings?.costPerCloudCallUSD ?? 0.0005;
    $('.fc-usage').innerHTML = `<div class="fc-kpis">
      <div class="fc-kpi"><span class="bp6-text-muted">On-device requests</span><b>${t.on}</b>${tag(`${pct}%`, 'success')}</div>
      <div class="fc-kpi"><span class="bp6-text-muted">Cloud requests</span><b>${t.cl}</b>${tag(`avg ${t.cl ? Math.round(t.mc / t.cl) : 0} ms`, 'primary')}</div>
      <div class="fc-kpi"><span class="bp6-text-muted">Avg on-device latency</span><b>${t.on ? Math.round(t.ms / t.on) : 0} ms</b>${tag('Gemini Nano', 'success')}</div>
      <div class="fc-kpi"><span class="bp6-text-muted">Cloud spend avoided</span><b>$${(t.on * cost).toFixed(4)}</b>${tag(`last ${days.length || 0} day(s)`, 'none')}</div></div>
      <div class="bp6-progress-bar bp6-intent-success bp6-no-stripes fc-bar"><div class="bp6-progress-meter" style="width:${pct}%"></div></div>`;
  } catch (err) { $('.fc-usage').innerHTML = `<div class="bp6-callout bp6-intent-warning">${esc(err.message)}</div>`; }
}
async function drawAudit() {
  try {
    const rows = await auditLog(current.id);
    $('.fc-audit').innerHTML = rows.length ? `<table class="bp6-html-table bp6-compact bp6-html-table-striped fc-table"><thead><tr><th>Time</th><th>Event</th><th>Where</th><th>Details</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(String(r.at).replace('T', ' ').slice(5, 19))}</td><td>${esc(r.event)}</td><td>${esc(r.origin)}</td><td><small>${esc(Object.entries(JSON.parse(r.meta || '{}')).map(([k, v]) => `${k}=${v}`).join(' · '))}</small></td></tr>`).join('')}</tbody></table>`
      : '<p class="bp6-text-muted">No operations recorded yet.</p>';
  } catch (err) { $('.fc-audit').innerHTML = `<div class="bp6-callout bp6-intent-warning">${esc(err.message)}</div>`; }
}
document.addEventListener('click', (e) => { if (e.target.closest('.au-refresh')) { drawAudit(); drawUsage(); } });

// ------------------------------------------------------------------ documents
async function drawDocs() {
  docsCache = await listDocs(current.id).catch(() => []);
  $('.fc-docs').innerHTML = docsCache.length ? docsCache.map((d) => `<li>${icon('document')} <b>${esc(d.name)}</b> <span class="bp6-text-muted">${Math.round(d.size / 1024)} KB</span> <a href="#" data-rm="${esc(d.id)}">remove</a></li>`).join('')
    : `<li class="bp6-text-muted">No documents yet. Try <a href="/samples/acme-finance-sop.md" download>the sample Acme Finance SOP</a>.</li>`;
  main.querySelectorAll('[data-rm]').forEach((a) => a.addEventListener('click', async (e) => { e.preventDefault(); await dropDoc(current.id, a.dataset.rm); drawDocs(); }));
  $('#dc-file').onchange = async (e) => {
    for (const f of e.target.files) {
      if (f.size > 700_000) { toast(`${f.name}: keep documents under 700 KB`, 'danger'); continue; }
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
      await putDoc(current.id, { name: f.name, mimeType: f.type === 'application/pdf' ? 'application/pdf' : 'text/plain', size: f.size, data, at: new Date().toISOString() });
    }
    e.target.value = ''; drawDocs(); toast('Document uploaded');
  };
}

// ------------------------------------------------------------------ flow cards
function drawFlows() {
  const flows = current.flows || [];
  $('.fc-flows').innerHTML = flows.length ? `<table class="bp6-html-table bp6-html-table-striped fc-table"><thead><tr><th>Workflow</th><th>Fields / rules</th><th>Source</th><th></th></tr></thead><tbody>
    ${flows.map((f) => `<tr><td><b>${esc(f.name)}</b><br><small class="bp6-text-muted">${esc(f.id)}</small></td><td>${f.fields.length} / ${f.rules.length}</td><td><small>${esc(f.source || '')}</small></td><td>${btn('bp6-small bp6-minimal bp6-intent-danger', 'trash', 'Delete', `data-del="${esc(f.id)}"`)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="bp6-text-muted">No Flow Cards yet — teach FlowPilot a workflow above.</p>';
  main.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => saveFlows(flows.filter((f) => f.id !== b.dataset.del))));
  $('.lb-export').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(flows, null, 2)], { type: 'application/json' })); a.download = `flowpilot-${current.id}.json`; a.click(); };
  $('.lb-import').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const list = JSON.parse(await f.text()); const cards = (Array.isArray(list) ? list : [list]).filter((c) => c && typeof c.id === 'string' && Array.isArray(c.fields) && Array.isArray(c.rules)); cards.forEach(upsert); toast(`Imported ${cards.length} Flow Card(s)`); } catch (err) { toast(err.message, 'danger'); }
  };
}
async function saveFlows(flows) { await saveTenant(current.id, { flows }); current.flows = flows; drawFlows(); pushSync(); }
function upsert(flow) { const flows = (current.flows || []).filter((f) => f.id !== flow.id); flows.push(flow); return saveFlows(flows); }

function draftCard(flow, meta = '') {
  const card = document.createElement('div'); card.className = 'bp6-card fc-draft';
  card.innerHTML = `<div class="fc-draft-head"><b>${esc(flow.name)}</b> <span class="bp6-text-muted">${flow.fields.length} fields · ${flow.rules.length} rules ${esc(meta)}</span></div>
    <ul>${flow.rules.slice(0, 8).map((r) => `<li><small>${tag(r.type, 'none')} ${esc(r.why || r.message || r.target || '')}</small></li>`).join('')}</ul>
    <details><summary>Flow Card JSON</summary><pre class="fc-code">${esc(JSON.stringify(flow, null, 2))}</pre></details>
    <div class="fc-actions fc-left">${btn('bp6-intent-success fc-save', 'floppy-disk', 'Save to library')}</div>`;
  $('.fc-save', card).addEventListener('click', async (e) => { await upsert(flow); e.currentTarget.disabled = true; e.currentTarget.querySelector('.bp6-button-text').textContent = 'Saved ✓'; toast(`${flow.name} saved — live in the app`); });
  $('.fc-drafts').prepend(card);
  return card;
}

// ------------------------------------------------------------------ overview: embed + domains
function bindOverview() {
  $('.fc-copy').addEventListener('click', async () => { await navigator.clipboard.writeText($('#fc-embed-code').textContent); toast('Embed line copied'); });
  const draw = () => {
    const list = current.allowedOrigins || [];
    $('.fc-origins').innerHTML = list.length ? list.map((o) => `<span class="bp6-tag bp6-large bp6-minimal fc-origin">${esc(o)}<button class="bp6-tag-remove" data-o="${esc(o)}" aria-label="Remove ${esc(o)}"></button></span>`).join(' ')
      : `<div class="bp6-callout bp6-intent-warning fc-small-callout">No domains yet — the widget would run on any site that copies the embed line. Add your app's domain.</div>`;
    main.querySelectorAll('[data-o]').forEach((b) => b.addEventListener('click', () => save(list.filter((x) => x !== b.dataset.o))));
    if (!$('#ts-url').value && list[0]) $('#ts-url').value = `${list[0]}/`;
  };
  const save = async (list) => { await saveTenant(current.id, { allowedOrigins: list }); current.allowedOrigins = list; draw(); toast('Allowed domains saved'); };
  $('.fc-origin-btn').addEventListener('click', () => {
    const { origins, bad } = parseOrigins($('#fc-origin').value);
    if (bad.length || !origins.length) return toast('Enter a full http(s) URL, e.g. https://erp.example.com', 'danger');
    $('#fc-origin').value = ''; save([...new Set([...(current.allowedOrigins || []), ...origins])]);
  });
  draw();
}

// ------------------------------------------------------------------ teaching sessions
const progress = (html) => { $('.fc-progress').innerHTML = html; };
let session = null; let poll = null; let seen = new Set();
let recording = null; const transcript = []; let chat = null;
const pushSync = () => {}; // apps re-read the tenant config on their next page load

async function startSession(mode) {
  const url = $('#ts-url').value.trim();
  let target;
  try { target = new URL(url); } catch { return toast('Enter the app URL to open (e.g. https://erp.example.com/)', 'danger'); }
  const list = current.allowedOrigins || [];
  if (list.length && !list.includes(target.origin)) return toast(`${target.origin} is not an allowed domain of this tenant`, 'danger');
  if (session) await closeSession(current.id, session.id).catch(() => {});
  const docs = mode === 'live' ? docsCache.map(({ name, mimeType, data, size }) => ({ name, mimeType, data, size })) : [];
  const ttl = +$('#ts-ttl').value;
  const id = await createSession(current.id, { mode, origin: target.origin, createdBy: user.displayName || 'your FlowPilot admin', docs, ttlMinutes: ttl });
  target.searchParams.set('fp_session', id);
  session = { id, mode, link: target.href, expiresAt: Date.now() + ttl * 60_000 };
  seen = new Set();
  try { sessionStorage.setItem(`fc.session.${current.id}`, JSON.stringify(session)); } catch {}
  showSession(mode);
}

function showSession(mode) {
  const box = $('.fc-session'); box.hidden = false;
  box.innerHTML = `<div class="bp6-callout bp6-intent-primary">
      <h5 class="bp6-heading">${icon('time')} ${esc({ scan: 'Scan', live: 'Live teaching', record: 'Recording' }[mode])} session · valid until ${new Date(session.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</h5>
      <div class="fc-embed"><pre class="fc-code" id="fc-link">${esc(session.link)}</pre>${btn('bp6-small fc-link-copy', 'duplicate', 'Copy link')}</div>
      <div class="fc-actions fc-left">${btn('bp6-intent-primary fc-link-open', 'share', 'Open the app now')}${btn('bp6-intent-danger bp6-minimal fc-link-close', 'cross', 'End session')}</div></div>`;
  $('.fc-link-copy').addEventListener('click', async () => { await navigator.clipboard.writeText(session.link); toast('Teaching link copied — send it to the expert'); });
  $('.fc-link-open').addEventListener('click', () => window.open(session.link, `flowpilot-teach-${current.id}`));
  $('.fc-link-close').addEventListener('click', async () => { await closeSession(current.id, session.id); stopPolling(); box.hidden = true; progress('Session ended — the link no longer works.'); session = null; });
  if (mode === 'record') { $('.fc-interview').hidden = false; recording = null; }
  progress('Waiting for the app tab… (sign in to the app there if asked, then press <b>Start</b> on the FlowPilot banner)');
  stopPolling(); poll = setInterval(pollResults, 3000);
}

/** After a console reload, pick up the tenant's last session (results live in Firestore). */
function restoreSession() {
  try {
    const s = JSON.parse(sessionStorage.getItem(`fc.session.${current.id}`) || 'null');
    if (!s || Date.now() > s.expiresAt + 3600_000) return;
    session = s; seen = new Set(); showSession(s.mode);
    if (s.mode === 'record') $('.fc-interview').hidden = false;
    progress('Resumed the last teaching session…');
    stopPolling(); poll = setInterval(pollResults, 3000); pollResults();
  } catch { /* ignore */ }
}
function stopPolling() { clearInterval(poll); poll = null; }

async function pollResults() {
  if (!session) return stopPolling();
  if (Date.now() > session.expiresAt) { stopPolling(); progress('Session expired.'); return; }
  let rows = [];
  try { rows = await listResults(current.id, session.id); } catch { return; }
  for (const r of rows) {
    if (seen.has(r.id)) continue; seen.add(r.id);
    const d = r.payload;
    if (r.type === 'progress') progress(esc(d.message));
    else if (r.type === 'error') progress(`<span class="bp6-text-danger">${esc(d.message)}</span>`);
    else if (r.type === 'scan-result') {
      stopPolling();
      progress(`Visited <b>${d.visited}</b> screens${d.mode === 'tab' ? ' (in the app tab — it forbids framing)' : ''} · menu map <b>${d.siteMap.length}</b> entries · found <b>${d.forms.length}</b> new form(s)${d.skipped.length ? ` · skipped ${d.skipped.length}` : ''}`);
      await saveTenant(current.id, { siteMap: d.siteMap }); current.siteMap = d.siteMap;
      const queue = [...d.forms];
      const worker = async () => {
        for (let form = queue.shift(); form; form = queue.shift()) {
          const card = document.createElement('div'); card.className = 'bp6-card fc-draft';
          card.innerHTML = `<b>${esc(form.title)}</b> <span class="bp6-text-muted">${esc(form.path)} · ${form.fields.length} fields — drafting with cloud Gemini${docsCache.length ? ` + ${docsCache.length} document(s)` : ''}…</span>`;
          $('.fc-drafts').prepend(card);
          let done = false;
          for (let attempt = 0; attempt < 2 && !done; attempt++) {
            try { const { flow, ms } = await draftFromForm({ form, docs: docsCache }); card.remove(); draftCard(flow, `· ${form.path} · ${ms} ms`); done = true; }
            catch (err) { if (attempt) card.innerHTML += `<div class="bp6-text-danger">${esc(err.message)}</div>`; }
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]); // 4 drafts in parallel
      progress(`Drafted Flow Cards for <b>${d.forms.length}</b> form(s) — review and save the ones you want.`);
    } else if (r.type === 'recording') {
      stopPolling(); recording = d.recording;
      progress(`Recorded <b>${recording?.steps?.length || 0}</b> steps in the app. Now answer a few questions below.`);
      $('.fc-interview').hidden = false;
    } else if (r.type === 'teach-drafts') {
      stopPolling(); progress(`Live teaching drafted <b>${d.flows.length}</b> Flow Card(s).`);
      d.flows.forEach((f) => draftCard(f, '· live teaching'));
    }
  }
}

function bindLearn() {
  main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => startSession(b.dataset.mode).catch((err) => toast(err.message, 'danger'))));
  const log = $('.fc-chatlog');
  const bubble = (role, text) => { transcript.push({ role, text }); const b = document.createElement('div'); b.className = `fc-bubble fc-${role}`; b.textContent = text; log.appendChild(b); log.scrollTop = log.scrollHeight; };
  async function ask(text) {
    const wait = document.createElement('div'); wait.className = 'fc-bubble fc-ai'; wait.textContent = '…'; log.appendChild(wait);
    try { const reply = await chat.send(text); wait.remove(); bubble('ai', reply); if (/READY\s*$/.test(reply.trim()) || transcript.length >= 4) $('.lr-generate').disabled = false; }
    catch (err) { wait.textContent = `Error: ${err.message}`; }
  }
  $('.lr-interview').addEventListener('click', async () => { log.innerHTML = ''; transcript.length = 0; chat = interviewer(recording, docsCache); await ask('Hello, I am ready to describe the workflow.'); });
  const form = $('.fc-chatform');
  const submit = async () => { const inp = $('input', form); const t = inp.value.trim(); if (!t || !chat) return; inp.value = ''; bubble('expert', t); await ask(t); };
  $('.fc-chat-send', form).addEventListener('click', submit);
  $('input', form).addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  $('.lr-generate').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; progress('Generating the Flow Card with cloud Gemini…');
    try { const { flow, ms } = await generateFlowCard({ recording, transcript, docs: docsCache }); draftCard(flow, `· interview · ${ms} ms`); progress('Draft ready — review it below.'); }
    catch (err) { progress(`<span class="bp6-text-danger">${esc(err.message)}</span>`); }
    b.disabled = false;
  });
}
