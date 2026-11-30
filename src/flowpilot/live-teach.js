// Live teach session (learning phase, cloud Gemini). Deliberately turn-based — NOT the Gemini Live API:
// streaming audio/video continuously costs far more; here one keyframe + a short transcript are sent
// only when the expert pauses, and speech-to-text runs on-device.
// the domain expert shares the app screen and
// talks; FlowPilot listens (on-device speech recognition when available), watches (keyframes from
// the shared screen + clicks/forms in this tab) and interviews them turn by turn with spoken
// questions. At the end, Gemini turns the whole session — transcript, screenshots, recorded
// selectors, the site map and the uploaded user manual/SOPs — into draft Flow Cards.
import { startTeachChat } from './ai.js';
import { docParts, loadDocs } from './docs.js';
import { indexNavigation, snapshotForm, findForms, selectorFor } from './dom-index.js';
import { startRecording, stopRecording, peekSteps } from './recorder.js';
import { speechMode, installLocalSpeech } from './speech.js';
import { generateFlowCardsFromSession } from './learn.js';
import { escapeHtml } from './engine.js';
import { onRouteChange } from './compat.js';
import { ICON } from './icons.js';
import { audit } from './audit.js';

const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const MAX_KEYFRAMES = 30;
const SILENCE_MS = 1800;

const SYSTEM = `You are FlowPilot's business analyst running a LIVE interview with a domain expert.
The expert is sharing their screen of the company's web app and talking to you. Each turn you get what they said (speech transcript), the clicks they made, the screen they are on, and screenshots.
Goal: learn the MOST COMMON workflows employees perform, and for each one: where it is in the menu, what each field means, defaults, and business rules (which account/option when, thresholds and approvals, mandatory fields, text formats, date rules).
Company documents (user manual / SOPs) may be attached: do not ask about what they already answer; ask only to confirm gaps or conflicts.
Your replies are READ ALOUD: one short question or confirmation, at most 2 sentences, plain text, no markdown, no lists.
Start by asking which two or three workflows employees do most often, then ask the expert to open the first one on screen and walk you through it.
When a form is on screen, ask about the fields and rules you cannot infer from the screenshot or the documents.
When a workflow is covered, confirm it in one sentence and move to the next. When all are covered, say: I have enough, press Finish.`;

export function liveTeachSupported() {
  return !!navigator.mediaDevices?.getDisplayMedia;
}

/**
 * Start a session. The panel lives inside the plugin root so it survives in-app navigation and is
 * ignored by the recorder.
 */
export async function startLiveTeach(fp, { docs: givenDocs } = {}) {
  if (fp.liveTeach) return fp.liveTeach;
  const docs = givenDocs || loadDocs(fp.tenant); // the console sends the tenant's documents
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 2, width: { ideal: 1920 } }, audio: false,
    preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'include',
  });
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
  await video.play();

  const s = {
    transcript: [], // { role: 'expert'|'ai', text, t, screen? }
    keyframes: [], // { t, data, screen }
    snapshots: new Map(), // screen path → { title, fields }
    heard: '', lastTurnAt: Date.now(), busy: false, ended: false, speaking: false,
    voice: true, listening: true, stepCursor: 0,
  };
  const t0 = Date.now();
  const screenName = () => `${document.querySelector('[aria-label="breadcrumb"], .breadcrumb, .bp6-breadcrumbs, .crumbs')?.textContent?.trim() || ''} ${document.querySelector('main h1, h1')?.textContent?.trim() || ''}`.trim() || location.pathname + location.hash;

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'fp-teach';
  panel.setAttribute('aria-label', 'FlowPilot live teaching');
  panel.innerHTML = `
    <header><span class="fp-teach-dot"></span><b>Live teaching</b><small class="fp-teach-meta"></small></header>
    <div class="fp-teach-log" aria-live="polite"></div>
    <div class="fp-teach-heard" hidden></div>
    <form class="fp-teach-form"><input placeholder="Type an answer (or just talk)…" aria-label="Answer"><button>Send</button></form>
    <div class="fp-teach-ctrl">
      <button type="button" class="fp-teach-mic" aria-pressed="true" title="Microphone">${ICON.mic}<span>Mic on</span></button>
      <button type="button" class="fp-teach-voice" aria-pressed="true" title="Read questions aloud">${ICON.speaker}<span>Voice on</span></button>
      <button type="button" class="fp-teach-finish primary">Finish &amp; draft Flow Cards</button>
      <button type="button" class="fp-teach-cancel">Cancel</button>
    </div>`;
  fp.root.appendChild(panel);
  const $ = (q) => panel.querySelector(q);
  const logEl = $('.fp-teach-log');
  const line = (role, text) => {
    const d = document.createElement('div'); d.className = `fp-teach-${role}`; d.textContent = text;
    logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight; return d;
  };
  const meta = () => { $('.fp-teach-meta').textContent = ` · ${s.keyframes.length} screens · ${s.transcript.filter((x) => x.role === 'expert').length} answers${s.listening && rec ? ' · listening' : ''}`; };

  // ---------- watch: keyframes from the shared screen ----------
  const small = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
  const sctx = small.getContext('2d', { willReadFrequently: true });
  let prev = null; let lastKeyAt = 0;
  function grab(maxW = 1280) {
    const w = Math.min(maxW, video.videoWidth || maxW); const h = Math.round(w * (video.videoHeight || 720) / (video.videoWidth || 1280));
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.7).split(',')[1];
  }
  const sampler = setInterval(() => {
    if (!video.videoWidth) return;
    sctx.drawImage(video, 0, 0, 64, 36);
    const px = sctx.getImageData(0, 0, 64, 36).data;
    let diff = 0;
    if (prev) for (let i = 0; i < px.length; i += 4) diff += Math.abs(px[i] - prev[i]) + Math.abs(px[i + 1] - prev[i + 1]) + Math.abs(px[i + 2] - prev[i + 2]);
    prev = px;
    const changed = !prev || diff / (64 * 36 * 3) > 6;
    if ((changed && Date.now() - lastKeyAt > 1500) || Date.now() - lastKeyAt > 15000) {
      lastKeyAt = Date.now();
      s.keyframes.push({ t: Date.now() - t0, data: grab(), screen: screenName() });
      if (s.keyframes.length > MAX_KEYFRAMES) s.keyframes.splice(1 + Math.floor(Math.random() * (MAX_KEYFRAMES - 2)), 1); // keep first + recent spread
      meta();
    }
  }, 1000);
  // Only a shared *tab of this app* gives FlowPilot real selectors; warn if a window/screen was shared.
  const surface = stream.getVideoTracks()[0].getSettings?.().displaySurface;
  if (surface && surface !== 'browser') line('sys', `You are sharing a ${surface === 'monitor' ? 'whole screen' : 'window'}. For best results share only this app's tab — FlowPilot can learn selectors only from this tab, and other apps on screen would be sent to the cloud.`);
  stream.getVideoTracks()[0].addEventListener('ended', () => { if (!s.ended) line('sys', 'Screen sharing stopped — press Finish when you are done.'); });

  // ---------- watch: clicks + forms in this tab (gives real selectors) ----------
  startRecording(fp.root);
  const snap = () => setTimeout(() => {
    const fields = findForms(document).flatMap((f) => snapshotForm(f)).filter((f) => !f.sensitive && f.label);
    if (fields.length) s.snapshots.set(screenName(), { title: document.querySelector('main h1, h1, h2')?.textContent?.trim(), url: location.pathname + location.hash, fields });
  }, 500);
  const offRoute = onRouteChange(snap); snap();

  // ---------- listen: speech → text (on-device when Chrome has the pack) ----------
  let rec = null; let silenceTimer = null;
  const mode = await speechMode();
  const local = mode === 'local' || (mode === 'downloadable' && await installLocalSpeech());
  function startListening() {
    if (!SR || rec || !s.listening || s.speaking || s.ended) return;
    rec = new SR();
    rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
    if (local) { try { rec.processLocally = true; } catch { /* ignore */ } }
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) s.heard = `${s.heard} ${r[0].transcript}`.trim(); else interim += r[0].transcript;
      }
      $('.fp-teach-heard').hidden = !(s.heard || interim);
      $('.fp-teach-heard').textContent = `${s.heard} ${interim}`.trim();
      clearTimeout(silenceTimer);
      if (s.heard) silenceTimer = setTimeout(() => turn(), SILENCE_MS);
    };
    rec.onerror = () => {};
    rec.onend = () => { rec = null; setTimeout(startListening, 300); };
    try { rec.start(); } catch { rec = null; }
    meta();
  }
  function stopListening() { const r = rec; rec = null; try { r?.abort(); } catch { /* ignore */ } }

  // ---------- speak ----------
  function speak(text) {
    if (!s.voice || !globalThis.speechSynthesis) return;
    stopListening(); s.speaking = true;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = 1.05;
    u.onend = u.onerror = () => { s.speaking = false; startListening(); };
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  // ---------- interview turns ----------
  const chat = startTeachChat(SYSTEM, docs.length ? [{ text: `Company documents attached: ${docs.map((d) => d.name).join(', ')}` }, ...docParts(docs)] : []);
  async function turn(typed) {
    if (s.busy || s.ended) return;
    const said = (typed ?? s.heard).trim();
    s.heard = ''; $('.fp-teach-heard').hidden = true; clearTimeout(silenceTimer);
    const first = !s.transcript.length;
    if (!said && !first) return;
    if (said) { s.transcript.push({ role: 'expert', text: said, t: Date.now() - t0, screen: screenName() }); line('expert', said); }
    const steps = peekSteps(s.stepCursor);
    s.stepCursor += steps.length;
    s.busy = true;
    const wait = line('ai', '…');
    try {
      const fresh = video.videoWidth ? [{ inlineData: { mimeType: 'image/jpeg', data: grab(1024) } }] : [];
      const msg = first
        ? `The session starts now. Current screen: ${screenName()}. Greet the expert in one short sentence and ask your first question.`
        : `EXPERT SAID: "${said}"\nCURRENT SCREEN: ${screenName()}${steps.length ? `\nCLICKS/FIELDS SINCE LAST TURN: ${steps.map((x) => `${x.kind} ${x.label}${x.sample && x.kind === 'field' ? `=${x.sample}` : ''}`).join('; ').slice(0, 800)}` : ''}\nScreenshot of the shared screen attached. Reply with your next question.`;
      const reply = (await chat.send(msg, fresh)).replace(/[*#_`]/g, '').trim();
      wait.textContent = reply;
      s.transcript.push({ role: 'ai', text: reply, t: Date.now() - t0 });
      speak(reply);
    } catch (err) { wait.textContent = `(${err.message})`; wait.className = 'fp-teach-sys'; }
    s.busy = false; s.lastTurnAt = Date.now(); meta();
  }

  // ---------- controls ----------
  $('.fp-teach-form').addEventListener('submit', (e) => { e.preventDefault(); const i = $('.fp-teach-form input'); const v = i.value.trim(); i.value = ''; if (v) turn(v); });
  $('.fp-teach-mic').addEventListener('click', (e) => {
    s.listening = !s.listening; e.currentTarget.setAttribute('aria-pressed', String(s.listening)); e.currentTarget.querySelector('span').textContent = s.listening ? 'Mic on' : 'Mic off';
    s.listening ? startListening() : stopListening(); meta();
  });
  $('.fp-teach-voice').addEventListener('click', (e) => {
    s.voice = !s.voice; e.currentTarget.setAttribute('aria-pressed', String(s.voice)); e.currentTarget.querySelector('span').textContent = s.voice ? 'Voice on' : 'Voice off';
    if (!s.voice) speechSynthesis?.cancel();
  });

  function teardown() {
    s.ended = true; clearInterval(sampler); clearTimeout(silenceTimer); stopListening();
    globalThis.speechSynthesis?.cancel();
    stream.getTracks().forEach((t) => t.stop());
    offRoute();
    fp.liveTeach = null;
  }
  $('.fp-teach-cancel').addEventListener('click', () => { teardown(); stopRecording(); panel.remove(); audit('teach.live', { outcome: 'cancelled' }); });
  $('.fp-teach-finish').addEventListener('click', async () => {
    if (s.busy) return;
    if (s.heard) await turn();
    const recording = stopRecording();
    teardown();
    panel.querySelector('.fp-teach-form').remove(); panel.querySelector('.fp-teach-ctrl').remove();
    const status = line('sys', 'Drafting Flow Cards with cloud Gemini (transcript + screenshots + recorded steps + documents)…');
    try {
      const nav = [...indexNavigation().map((x) => ({ path: x.path, selector: selectorFor(x.el) })),
        ...(fp.siteMap?.() || []).map((m) => ({ path: m.path, selector: m.steps.at(-1) }))];
      const { flows, ms } = await generateFlowCardsFromSession({
        transcript: s.transcript, steps: recording?.steps || [], snapshots: [...s.snapshots].map(([screen, v]) => ({ screen, ...v })),
        nav, docs, frames: pickFrames(s.keyframes, 8),
      });
      fp.teachDrafts = flows;
      audit('teach.live', { outcome: 'drafted', flows: flows.length, frames: s.keyframes.length, answers: s.transcript.filter((x) => x.role === 'expert').length, ms });
      status.innerHTML = `Drafted <b>${flows.length}</b> Flow Card(s) in ${Math.round(ms / 1000)} s: ${flows.map((f) => escapeHtml(f.name)).join(', ')}. Sent to the FlowPilot console — review and save them there.`;
      window.dispatchEvent(new CustomEvent('flowpilot:teach-drafts', { detail: flows }));
      await fp.teachSession?.send('teach-drafts', { flows });
      fp.teachSession?.end();
    } catch (err) { status.textContent = `Drafting failed: ${err.message}`; }
    const close = document.createElement('button'); close.textContent = 'Close'; close.className = 'fp-teach-close';
    close.addEventListener('click', () => panel.remove()); panel.appendChild(close);
  });

  meta();
  startListening();
  turn(); // AI opens the interview
  fp.liveTeach = { turn, stop: () => $('.fp-teach-cancel').click(), state: s };
  return fp.liveTeach;
}

/** Up to n keyframes spread across the session, preferring one per distinct screen. */
function pickFrames(frames, n) {
  const byScreen = new Map();
  for (const f of frames) byScreen.set(f.screen, f); // last frame of each screen (form usually filled in)
  let out = [...byScreen.values()];
  if (out.length > n) out = out.filter((_, i) => i % Math.ceil(out.length / n) === 0);
  return out.slice(0, n).map((f) => ({ screen: f.screen, part: { inlineData: { mimeType: 'image/jpeg', data: f.data } } }));
}
