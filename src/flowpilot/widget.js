import { ICON } from './icons.js';
// The end-user assistant: floating button + panel. Type, speak or attach a document; FlowPilot finds
// the workflow, navigates, highlights, pre-fills, asks for anything missing and waits for you to review.
import { onDeviceAvailability, describeAvailability } from './capability.js';
import { prepareOnDevice, warmUpOnDevice, fileToPart } from './ai.js';
import { classify, extract, pickNavTarget, cloudHelp, answerQuestion, assistMode, PolicyError } from './brain.js';
import { plan, navigate, fill, guide, openLink, openSteps, escapeHtml } from './engine.js';
import { missingFields } from './rules.js';
import { indexNavigation, isVisible } from './dom-index.js';

/** Menu items on screen + the site map learned by the scanner (menus that only render when opened). */
function navIndex(fp) {
  const live = indexNavigation();
  const known = new Set(live.map((x) => x.path));
  const extra = (fp.siteMap?.() || []).filter((m) => !known.has(m.path)).map((m, k) => ({ i: live.length + k, path: m.path, steps: m.steps }));
  return [...live, ...extra];
}
const openTarget = (hit) => (hit.el && (isVisible(hit.el) || hit.el.closest('details')) ? openLink(hit.el, hit.path) : hit.steps ? openSteps(hit.steps, hit.path) : openLink(hit.el, hit.path));
import { setLargeView, clear } from './spotlight.js';
import { stats } from './stats.js';
import { isRecording, stopRecording } from './recorder.js';
import { speechSupported, speechMode, installLocalSpeech, listen } from './speech.js';
import { audit } from './audit.js';

const SRC = { on_device: `<span class="fp-badge fp-dev">${ICON.bolt}on-device</span>`, in_cloud: `<span class="fp-badge fp-cloud">${ICON.cloud}cloud</span>` };
const IMAGE_TYPES = ['image/png', 'image/jpeg'];

export async function mountWidget(fp) {
  const root = document.createElement('div');
  root.className = 'fp-root';
  root.innerHTML = `
    <button class="fp-fab" aria-expanded="false" aria-controls="fp-panel"><span class="fp-orb" aria-hidden="true"></span>Ask FlowPilot</button>
    <div class="fp-rec" hidden><span class="fp-rec-dot"></span>Recording workflow <button class="fp-rec-stop">Stop &amp; send</button></div>
    <section class="fp-panel" id="fp-panel" hidden aria-label="FlowPilot assistant">
      <header><span class="fp-orb" aria-hidden="true"></span><span class="fp-title"><b>FlowPilot</b><span class="fp-dev-status"></span></span>
        <button class="fp-icon fp-admin-open" title="Open the FlowPilot console" aria-label="Open the FlowPilot console" hidden>${ICON.settings}</button>
        <button class="fp-icon fp-large" title="Large view" aria-label="Large view" aria-pressed="false">${ICON.textSize}</button>
        <button class="fp-icon fp-close" title="Close" aria-label="Close">${ICON.close}</button></header>
      <div class="fp-log" aria-live="polite"></div>
      <div class="fp-download" hidden><button class="fp-dl">Enable on-device AI (one-time download)</button><progress max="1" value="0" hidden></progress></div>
      <form class="fp-ask">
        <div class="fp-attach-chip" hidden></div>
        <textarea rows="2" placeholder="What do you need to do?"></textarea>
        <div class="fp-ask-row">
          <label class="fp-switch"><input type="checkbox" class="fp-guide-only"><span></span>Guide me</label>
          <span class="fp-tools">
            <input type="file" class="fp-file" accept="image/png,image/jpeg" hidden>
            <button type="button" class="fp-icon fp-attach" title="Attach an invoice / document photo (read on-device)" aria-label="Attach image">${ICON.attach}</button>
            <button type="button" class="fp-icon fp-mic" title="Speak your request" aria-label="Voice input" aria-pressed="false" hidden>${ICON.mic}</button>
            <button type="submit" class="fp-send" aria-label="Send">${ICON.send}</button>
          </span>
        </div></form>
      <footer class="fp-stats"></footer>
    </section>`;
  document.body.appendChild(root);
  fp.root = root;

  const $ = (s) => root.querySelector(s);
  const log = $('.fp-log');
  const panel = $('#fp-panel');
  const fab = $('.fp-fab');
  const ta = $('.fp-ask textarea');
  const example = fp.flows()[0]?.examples?.[0];
  if (example) ta.placeholder = `What do you need to do? e.g. “${example}”`;
  if (fp.consoleUrl) { $('.fp-admin-open').hidden = false; $('.fp-admin-open').addEventListener('click', () => window.open(fp.consoleUrl, 'flowpilot-console')); }

  // ----- device capability vs. admin policy -----
  let availability = await onDeviceAvailability();
  let warmState = 'cold';
  const applyPolicy = () => {
    const s = fp.settings;
    const hide = s.policy === 'capable-only' && availability === 'unavailable';
    fab.hidden = hide; if (hide) panel.hidden = true;
    $('.fp-dev-status').innerHTML = availability === 'available' ? (warmState === 'warming' ? '<i class="fp-dot fp-dot-warm"></i>Nano warming up…' : '<i class="fp-dot fp-dot-on"></i>Gemini Nano ready')
      : s.policy === 'sponsored' ? '<i class="fp-dot fp-dot-cloud"></i>Cloud (sponsored)' : s.policy === 'cloud-only' ? '<i class="fp-dot fp-dot-cloud"></i>Cloud' : '<i class="fp-dot"></i>On-device AI needs a download';
    $('.fp-dev-status').title = describeAvailability(availability);
    $('.fp-download').hidden = !(availability === 'downloadable' || availability === 'downloading');
    $('.fp-guide-only').checked = !s.autoFill;
    setLargeView(!!fp.largeView, root);
  };
  const warmUp = () => {
    if (availability !== 'available' || fp.settings.policy === 'cloud-only' || warmState !== 'cold') return;
    warmState = 'warming'; applyPolicy();
    Promise.resolve(warmUpOnDevice()).then((ms) => { warmState = 'warm'; applyPolicy(); if (ms) audit('nano.warmup', { ms }); });
  };
  fp.largeView = fp.settings.largeView;
  applyPolicy();
  (globalThis.requestIdleCallback || setTimeout)(warmUp);
  window.addEventListener('flowpilot:settings', () => { fp.largeView = fp.settings.largeView; applyPolicy(); });

  stats.subscribe((d) => {
    const saved = (d.on_device * fp.settings.costPerCloudCallUSD).toFixed(4);
    $('.fp-stats').innerHTML = `<span>${ICON.bolt}<b>${d.on_device}</b> on-device</span><span>${ICON.cloud}<b>${d.in_cloud}</b> cloud</span><span class="fp-saved">≈ $${saved} saved</span>`;
  });

  // ----- UI wiring -----
  const toggle = (open = panel.hidden) => { panel.hidden = !open; fab.setAttribute('aria-expanded', String(open)); if (open) { ta.focus(); warmUp(); } };
  fab.addEventListener('click', () => toggle());
  $('.fp-close').addEventListener('click', () => { toggle(false); clear(); });
  $('.fp-large').addEventListener('click', (e) => {
    fp.largeView = !fp.largeView; setLargeView(fp.largeView, root);
    e.currentTarget.setAttribute('aria-pressed', String(fp.largeView));
  });
  $('.fp-dl').addEventListener('click', async () => {
    const bar = $('.fp-download progress'); bar.hidden = false;
    try {
      await prepareOnDevice((v) => { bar.value = v; });
      availability = await onDeviceAvailability(); applyPolicy(); warmUp();
      say('Gemini Nano is ready — requests now run privately on this device.');
    } catch (err) { say(`Download failed: ${escapeHtml(err.message)}`, 'err'); }
  });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('.fp-ask').requestSubmit(); } });
  $('.fp-ask').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    const file = attached;
    if (!text && !file) return;
    ta.value = ''; setAttachment(null);
    await handle(text, { guideOnly: $('.fp-guide-only').checked, file });
  });

  // ----- attachment (invoice photo → read by Gemini Nano on-device) -----
  let attached = null;
  const chip = $('.fp-attach-chip');
  function setAttachment(file) {
    attached = file;
    chip.hidden = !file;
    chip.innerHTML = file ? `${ICON.attach}${escapeHtml(file.name)} <button type="button" aria-label="Remove attachment">${ICON.close}</button>` : '';
    chip.querySelector('button')?.addEventListener('click', () => setAttachment(null));
  }
  $('.fp-attach').addEventListener('click', () => $('.fp-file').click());
  $('.fp-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (!IMAGE_TYPES.includes(f.type)) { say('Please attach a PNG or JPEG image.', 'err'); return; }
    setAttachment(f); ta.focus();
  });
  fp.attach = setAttachment; // used by the demo / tests

  // ----- voice input (on-device speech when Chrome has the language pack) -----
  const mic = $('.fp-mic');
  mic.hidden = !speechSupported();
  let session = null;
  mic.addEventListener('click', async () => {
    if (session) { session.stop(); return; }
    let mode = await speechMode();
    if (mode === 'downloadable' && await installLocalSpeech()) mode = 'local';
    mic.setAttribute('aria-pressed', 'true'); ta.placeholder = 'Listening…';
    try {
      session = listen({ local: mode === 'local', onInterim: (t) => { ta.value = t; } });
      const text = await session.done;
      audit('voice', { engine: mode === 'local' ? 'on-device' : 'chrome-service', chars: text.length });
      if (text) {
        say(`${ICON.mic} <small>${mode === 'local' ? 'on-device speech recognition' : 'Chrome speech service'}</small>`, 'fp-note');
        ta.value = text; $('.fp-ask').requestSubmit();
      }
    } catch (err) { say(escapeHtml(err.message), 'err'); }
    session = null; mic.setAttribute('aria-pressed', 'false'); ta.placeholder = 'What do you need to do?';
  });

  // teach-mode stop bar
  const recBar = $('.fp-rec');
  window.addEventListener('flowpilot:recording', (e) => { recBar.hidden = !e.detail; if (e.detail) toggle(false); });
  $('.fp-rec-stop').addEventListener('click', () => {
    stopRecording(); recBar.hidden = true;
    window.dispatchEvent(new CustomEvent('flowpilot:recording', { detail: false }));
    fp.onRecordingStopped?.(); // hands the recording to the console that asked for it
  });
  if (isRecording()) recBar.hidden = false;

  function say(html, cls = '') {
    const d = document.createElement('div'); d.className = `fp-msg ${cls}`; d.innerHTML = html;
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }

  const planTable = (fields, values) => `<table class="fp-plan">${fields.filter((f) => values[f.key]).map((f) => `<tr><td>${escapeHtml(f.label)}</td><td>${escapeHtml(values[f.key])}${f.derived ? ' <span class="fp-rule" title="From learned business rule">rule</span>' : ''}</td></tr>`).join('')}</table>`;

  // ----- slot filling: ask for what is still missing instead of only reporting an error -----
  let pending = null; // { flow, values, missing: Field[], guideOnly }
  function askMissing(flow, p, guideOnly) {
    const missing = missingFields(p.values, flow.fields, flow.rules);
    if (!missing.length) { pending = null; return false; }
    pending = { flow, values: p.values, missing, guideOnly };
    const why = flow.rules?.find((r) => r.type === 'requiredIf' && missing.some((m) => m.key === r.target))?.message;
    say(`${ICON.question} I still need: <b>${missing.map((m) => escapeHtml(m.label)).join(', ')}</b>${why ? `<br><small>${escapeHtml(why)}</small>` : ''}<br><small>Type or say it — or “skip”.</small>`, 'fp-ask-missing');
    ta.focus();
    return true;
  }
  async function continuePending(text, ctx) {
    const { flow, values, missing, guideOnly } = pending;
    if (/^(skip|cancel|no|never ?mind)\b/i.test(text)) { pending = null; say('OK — leaving it for you to complete.'); return true; }
    const x = await extract(text, flow, ctx, { only: missing.map((m) => m.key) });
    const got = Object.fromEntries(Object.entries(x.data).filter(([, v]) => v !== '' && v != null));
    if (!Object.keys(got).length) { pending = null; return false; } // not an answer → handle as a new request
    const p = plan(flow, { ...values, ...got });
    say(`<div>Added ${SRC[x.source] || ''} <small>${x.ms} ms</small></div>${planTable(flow.fields.filter((f) => got[f.key]), p.values)}`);
    if (guideOnly) guide(flow, p); else await fill(flow, p, { only: Object.keys(got) });
    askMissing(flow, p, guideOnly);
    return true;
  }

  // ----- main loop -----
  async function handle(text, { guideOnly, file } = {}) {
    say(`${escapeHtml(text)}${file ? `${text ? '<br>' : ''}<img class="fp-thumb" alt="attachment" src="${URL.createObjectURL(file)}">` : ''}`, 'fp-user');
    const thinking = say(`<span class="fp-dots">${file ? 'Reading the document' : 'Thinking'}</span>`);
    $('.fp-send').disabled = true;
    try {
      const s = fp.settings;
      const ctx = { settings: s, mode: assistMode(s, availability), today: new Date().toLocaleDateString('en-CA') /* local date, not UTC */, user: fp.user };
      if (pending && !file && await continuePending(text, ctx)) { thinking.remove(); return; }

      const image = file ? await fileToPart(file) : undefined;
      const request = text || 'Record the business document in the attached image.';
      const flows = fp.flows();
      // The typed text usually names the task ("record this invoice") — only show Nano the image when it doesn't.
      const c = await classify(request, flows, ctx, { image: text ? undefined : image });
      const intent = c.data.intent;

      if (intent === 'navigate') {
        const nav = navIndex(fp);
        const t = await pickNavTarget(request, nav, ctx);
        thinking.remove();
        const hit = nav.find((x) => String(x.i) === t.data.target);
        say(`Opening <b>${escapeHtml(hit?.path || '?')}</b> ${SRC[t.source] || ''} <small>${c.ms + t.ms} ms</small>`);
        if (hit) await openTarget(hit);
        return;
      }

      if (intent === 'question') {
        const a = await answerQuestion(request, flows, ctx);
        if (a.data.found && a.data.answer) {
          thinking.remove();
          const wf = flows.find((f) => f.id === a.data.workflow);
          say(`${escapeHtml(a.data.answer)} ${SRC[a.source] || ''} <small>${c.ms + a.ms} ms</small>${wf ? `<br><small>From the learned “${escapeHtml(wf.name)}” workflow.</small>` : ''}`);
          return;
        }
      }

      const flow = flows.find((f) => f.id === intent);
      if (!flow) {
        const nav = navIndex(fp);
        // Small on-device models often answer "none" for find/open requests: give the free on-device
        // menu picker a chance before spending a (sponsored) cloud call.
        if (intent !== 'question') {
          const t = await pickNavTarget(request, nav, ctx, { allowNone: true });
          const near = nav.find((x) => String(x.i) === t.data.target);
          if (near) {
            thinking.remove();
            say(`Opening <b>${escapeHtml(near.path)}</b> ${SRC[t.source] || ''} <small>${c.ms + t.ms} ms</small>`);
            await openTarget(near);
            return;
          }
        }
        const h = await cloudHelp(request, flows, nav, ctx);
        thinking.remove();
        say(`${escapeHtml(h.data.answer)} ${SRC[h.source] || ''}`);
        const hit = nav.find((x) => String(x.i) === h.data.navTarget);
        if (hit) await openTarget(hit);
        return;
      }

      const x = await extract(request, flow, ctx, { image });
      thinking.remove();
      const p = plan(flow, x.data);
      const missing = missingFields(p.values, flow.fields, flow.rules);
      const isMissingMsg = (e) => /is required/i.test(e) || flow.rules?.some((r) => r.type === 'requiredIf' && r.message === e && missing.some((m) => m.key === r.target));
      const otherErrors = p.errors.filter((e) => !isMissingMsg(e));
      say(`<div><b>${escapeHtml(flow.name)}</b> ${SRC[c.source] || ''}${x.source !== c.source ? SRC[x.source] || '' : ''} <small>${c.ms + x.ms} ms${image ? ' · read from image' : ''}</small></div>
        ${planTable(flow.fields, p.values)}
        ${otherErrors.length ? `<div class="fp-errs">${otherErrors.map((e) => `<div>${ICON.warn}${escapeHtml(e)}</div>`).join('')}</div>` : ''}`);
      await navigate(flow);
      if (guideOnly) guide(flow, p);
      else await fill(flow, p);
      askMissing(flow, p, guideOnly);
    } catch (err) {
      thinking.remove();
      console.error(err);
      say(err instanceof PolicyError ? `🔒 ${escapeHtml(err.message)}` : `Sorry — ${escapeHtml(err.message || String(err))}`, 'err');
    } finally {
      $('.fp-send').disabled = false;
    }
  }

  fp.ask = (t, o = {}) => { toggle(true); return handle(t, o); };
  return root;
}
