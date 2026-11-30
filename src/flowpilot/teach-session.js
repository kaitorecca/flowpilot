// Teaching sessions. Only an admin can create one, in the FlowPilot console: it has a random,
// unguessable id, one method (scan / live / record), one allowed origin and an expiry. The console
// gives a link (app URL + ?fp_session=<id>); whoever opens it — the admin or an expert they send it
// to — sees a confirmation banner in the app and can teach. Without a valid session nobody can.
// Results go to Firestore (tenants/{t}/sessions/{id}/results) and appear in the console.
import { scanSite, pendingScan } from './scan.js';
import { startRecording, isRecording, loadRecording, clearRecording } from './recorder.js';
import { startLiveTeach, liveTeachSupported } from './live-teach.js';
import { escapeHtml } from './engine.js';
import { audit } from './audit.js';

const KEY = 'flowpilot.teach.session';
const MODES = {
  scan: ['Scan this app', 'FlowPilot opens every menu and screen (in a hidden frame, or visibly in this tab if the app forbids framing) and reads the structure of forms — never their values. Nothing is saved.'],
  record: ['Record a demonstration', 'Do the workflow once as usual, then press "Stop & send". Menu clicks and fields are recorded — passwords never are.'],
  live: ['Live teaching', 'Share THIS tab and talk FlowPilot through your most common workflows. Screenshots and the transcript go to cloud Gemini for learning only.'],
};

function sessionIdFromUrl() {
  // SPAs often rewrite the URL on boot (Odoo turns /odoo?x=… into /odoo/discuss), so also look at the
  // URL this page was originally navigated to.
  const nav = performance.getEntriesByType?.('navigation')?.[0]?.name;
  for (const href of [location.href, nav].filter(Boolean)) {
    const u = new URL(href);
    const id = u.searchParams.get('fp_session') || (u.hash.match(/[?&#]fp_session=([a-z0-9]+)/) || [])[1];
    if (id) return id;
  }
  return null;
}

export async function resumeTeachSession(fp) {
  const sid = sessionIdFromUrl() || sessionStorage.getItem(KEY);
  if (!sid) return;
  const { fetchSession, addResult } = await import('./store.js');
  let s = null;
  try { s = await fetchSession(fp.tenant, sid); } catch { /* not readable = closed or expired */ }
  if (!s || s.status !== 'open' || s.expiresAt < Date.now()) {
    sessionStorage.removeItem(KEY);
    return banner(fp, 'This teaching link has expired or was closed. Ask your FlowPilot admin for a new one.');
  }
  if (s.origin && s.origin !== location.origin) return banner(fp, 'This teaching link belongs to another domain.');
  sessionStorage.setItem(KEY, sid); // survives page loads and SPA navigation for the life of the tab

  const send = (type, payload = {}) => addResult(fp.tenant, sid, type, payload).catch(() => {});
  const end = () => { sessionStorage.removeItem(KEY); fp.teachSession = null; };
  fp.teachSession = { id: sid, mode: s.mode, send, end };

  // Continue work that a page load interrupted.
  if (s.mode === 'scan' && pendingScan()) return runScan(fp, pendingScan());
  if (s.mode === 'record' && isRecording()) { fp.onRecordingStopped = () => { send('recording', { recording: loadRecording() }); end(); }; return; }

  const [title, text] = MODES[s.mode] || [];
  if (!title) return;
  const ok = await confirm(fp, title, text, s);
  if (!ok) { end(); return; }
  audit('teach.session', { mode: s.mode });
  try {
    if (s.mode === 'scan') await runScan(fp);
    else if (s.mode === 'record') {
      clearRecording();
      startRecording(fp.root);
      window.dispatchEvent(new CustomEvent('flowpilot:recording', { detail: true }));
      fp.onRecordingStopped = () => { send('recording', { recording: loadRecording() }); end(); banner(fp, 'Recording sent to the FlowPilot console.'); };
    } else if (s.mode === 'live') {
      if (!liveTeachSupported()) throw new Error('Screen sharing is not available in this browser.');
      await startLiveTeach(fp, { docs: s.docs || [] });
    }
  } catch (err) {
    send('error', { message: err.name === 'NotAllowedError' ? 'Screen sharing was cancelled.' : err.message });
  }
}

async function runScan(fp, resume = null) {
  const { send, end } = fp.teachSession;
  let last = 0;
  const r = await scanSite({ flows: fp.flows(), resume, onProgress: (m) => { if (Date.now() - last > 1500) { last = Date.now(); send('progress', { message: m }); } } });
  await send('scan-result', r);
  end();
  banner(fp, `Scan finished: ${r.forms.length} form(s) sent to the FlowPilot console.`);
}

function confirm(fp, title, text, s) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'fp-console-ask';
    const until = new Date(s.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    box.innerHTML = `<b><span class="fp-orb fp-orb-sm"></span>Teaching session · ${escapeHtml(title)}</b><p>${escapeHtml(text)}</p>
      <p class="fp-ca-meta">Created by ${escapeHtml(s.createdBy || 'an admin')} · valid until ${escapeHtml(until)}</p>
      <div><button class="fp-ca-go">Start</button> <button class="fp-ca-no">Not now</button></div>`;
    fp.root.appendChild(box);
    box.querySelector('.fp-ca-go').addEventListener('click', () => { box.remove(); resolve(true); });
    box.querySelector('.fp-ca-no').addEventListener('click', () => { box.remove(); resolve(false); });
  });
}

function banner(fp, msg) {
  const box = document.createElement('div');
  box.className = 'fp-console-ask';
  box.innerHTML = `<b><span class="fp-orb fp-orb-sm"></span>FlowPilot</b><p>${escapeHtml(msg)}</p><div><button class="fp-ca-no">OK</button></div>`;
  box.querySelector('button').addEventListener('click', () => box.remove());
  fp.root.appendChild(box);
}
