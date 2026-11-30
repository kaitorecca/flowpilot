// FlowPilot AI layer — every model call goes through Firebase AI Logic.
//  • Daily assist  → hybrid model (Gemini Nano in Chrome, cloud fallback if the admin sponsors it)
//  • Learn / interview → cloud Gemini (smart, multi-turn)
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from 'firebase/ai';
import { stats } from './stats.js';

const CLOUD_MODEL = import.meta.env.VITE_CLOUD_MODEL || 'gemini-3.5-flash';
const LITE_MODEL = import.meta.env.VITE_CLOUD_LITE_MODEL || 'gemini-3.5-flash-lite';

let ai = null;

export function firebaseConfigFromEnv() {
  // Reference each key explicitly: `import.meta.env` as a whole object would inline every VITE_ var.
  return {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
}

let firebaseApp = null;
/** The shared Firebase app (App Check attached) — also used by the tenant store and the console. */
export function getFirebaseApp() { initAI(); return firebaseApp; }

export function initAI(config = firebaseConfigFromEnv()) {
  if (ai) return ai;
  if (!config.apiKey || !config.appId) throw new Error('FlowPilot: missing Firebase config (see .env.example)');
  const app = initializeApp(config, 'flowpilot');
  firebaseApp = app;

  // App Check (required by Firebase AI Logic). Debug token on localhost, reCAPTCHA in production.
  // The debug token is referenced ONLY inside the DEV branch so it is never inlined into production bundles.
  if (import.meta.env.DEV) self.FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
  if (siteKey || self.FIREBASE_APPCHECK_DEBUG_TOKEN) {
    const provider = import.meta.env.VITE_RECAPTCHA_ENTERPRISE === 'true'
      ? new ReCaptchaEnterpriseProvider(siteKey || 'debug')
      : new ReCaptchaV3Provider(siteKey || 'debug');
    initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
  }

  ai = getAI(app, { backend: new GoogleAIBackend() });
  return ai;
}

/** Map admin policy → Firebase AI Logic inference mode. */
export function modeForPolicy(policy) {
  if (policy === 'capable-only') return InferenceMode.ONLY_ON_DEVICE;
  if (policy === 'cloud-only') return InferenceMode.ONLY_IN_CLOUD;
  return InferenceMode.PREFER_ON_DEVICE; // 'sponsored'
}

const modelCache = new Map();
function hybridModel(mode, schema, systemInstruction, withImage = false) {
  const key = mode + JSON.stringify(schema || null) + (systemInstruction || '') + withImage;
  if (modelCache.has(key)) return modelCache.get(key);
  const generationConfig = schema
    ? { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 }
    : { temperature: 0.2 };
  const m = getGenerativeModel(initAI(), {
    mode,
    inCloudParams: { model: LITE_MODEL, generationConfig, ...(systemInstruction ? { systemInstruction } : {}) },
    onDeviceParams: {
      createOptions: {
        temperature: 0, topK: 1,
        expectedInputs: [{ type: 'text', languages: ['en'] }, ...(withImage ? [{ type: 'image' }] : [])],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
      ...(schema ? { promptOptions: { responseConstraint: schema } } : {}),
    },
  });
  modelCache.set(key, m);
  return m;
}

/** Warm up / download Gemini Nano. Must be called from a user gesture. */
export async function prepareOnDevice(onProgress) {
  const m = hybridModel(InferenceMode.PREFER_ON_DEVICE, null);
  if (typeof m.initializeDeviceModel === 'function') await m.initializeDeviceModel(onProgress);
}

/**
 * Gemini Nano's first prompt after a page load pays a one-off model load (~10 s on a mid-range GPU);
 * later prompts take ~1 s. Pre-load it in the background so the employee's first request is fast.
 * Uses Chrome's Prompt API directly so the warm-up is not counted as an assist call.
 */
let warm = null;
export function warmUpOnDevice() {
  if (warm || typeof LanguageModel === 'undefined') return warm;
  warm = (async () => {
    const t0 = performance.now();
    const s = await LanguageModel.create({ expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] });
    await s.prompt('Reply with OK.');
    s.destroy?.();
    return Math.round(performance.now() - t0);
  })().catch(() => (warm = null));
  return warm;
}

/** Read a File/Blob as an inlineData part (JPEG/PNG for Nano; PDFs/text only for cloud). */
export async function fileToPart(file) {
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  return { inlineData: { mimeType: file.type || 'application/octet-stream', data } };
}

/**
 * Run one structured (JSON) request on the hybrid model (optionally with one image part).
 * Returns { data, source: 'on_device' | 'in_cloud', ms }.
 */
export async function runJSON({ prompt, schema, mode, task, image }) {
  const t0 = performance.now();
  const res = await hybridModel(mode, schema, undefined, !!image).generateContent(image ? [prompt, image] : prompt);
  const r = res.response;
  const source = r.inferenceSource || (mode === InferenceMode.ONLY_IN_CLOUD ? InferenceSource.IN_CLOUD : 'unknown');
  const ms = Math.round(performance.now() - t0);
  stats.record({ source, ms, task });
  let data;
  try { data = JSON.parse(stripFence(r.text())); } catch { throw new Error('Model returned invalid JSON: ' + r.text().slice(0, 200)); }
  return { data, source, ms };
}

/** Overloaded / rate-limited cloud model → retry once on the lite model. */
const isBusy = (e) => /high demand|overloaded|unavailable|503|429|resource exhausted/i.test(String(e?.message || e));

/** Cloud-only structured call (learning phase, hard fallback). */
export async function cloudJSON({ prompt, schema, task, systemInstruction, parts = [] }) {
  const t0 = performance.now();
  const make = (model) => getGenerativeModel(initAI(), {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0.2 },
    ...(systemInstruction ? { systemInstruction } : {}),
  });
  let res;
  const req = parts.length ? [prompt, ...parts] : prompt;
  // Bounded: a stalled request falls back to the lite model instead of hanging the learning flow.
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { timeout: true })), ms))]);
  try { res = await within(make(CLOUD_MODEL).generateContent(req), 50000); }
  catch (e) { if (!isBusy(e) && !e.timeout) throw e; res = await within(make(LITE_MODEL).generateContent(req), 60000); }
  const ms = Math.round(performance.now() - t0);
  stats.record({ source: InferenceSource.IN_CLOUD, ms, task });
  return { data: JSON.parse(stripFence(res.response.text())), source: InferenceSource.IN_CLOUD, ms };
}

/** Multi-turn cloud chat for the expert interview (falls back to the lite model when busy). */
export function startInterviewChat(systemInstruction) {
  const history = [];
  const make = (model) => getGenerativeModel(initAI(), { model, systemInstruction, generationConfig: { temperature: 0.4 } });
  return {
    async send(text) {
      const t0 = performance.now();
      let res;
      try { res = await make(CLOUD_MODEL).startChat({ history }).sendMessage(text); }
      catch (e) { if (!isBusy(e)) throw e; res = await make(LITE_MODEL).startChat({ history }).sendMessage(text); }
      const reply = res.response.text();
      history.push({ role: 'user', parts: [{ text }] }, { role: 'model', parts: [{ text: reply }] });
      stats.record({ source: InferenceSource.IN_CLOUD, ms: Math.round(performance.now() - t0), task: 'interview' });
      return reply;
    },
  };
}

function stripFence(s) { return s.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim(); }

/**
 * Multimodal cloud chat for the live teach session: each turn may carry screenshots of the shared
 * screen. Only the latest turn keeps its images (older ones are replaced by a placeholder) so the
 * request stays small. Note: we use turn-based generateContent rather than the Gemini Live API
 * because the Live WebSocket in this SDK version does not carry the App Check token, and we keep
 * App Check enforced.
 */
export function startTeachChat(systemInstruction, firstParts = []) {
  const history = [];
  const make = (model) => getGenerativeModel(initAI(), { model, systemInstruction, generationConfig: { temperature: 0.4 } });
  let first = true;
  return {
    async send(text, images = []) {
      const t0 = performance.now();
      const parts = [{ text }, ...(first ? firstParts : []), ...images];
      first = false;
      // Conversational turns need low latency → lite model first, with a timeout; full model as fallback.
      const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
      let res;
      try { res = await withTimeout(make(LITE_MODEL).startChat({ history }).sendMessage(parts), 25000); }
      catch { res = await make(CLOUD_MODEL).startChat({ history }).sendMessage(parts); }
      const reply = res.response.text();
      const keep = parts.map((p) => (p.inlineData?.mimeType?.startsWith('image/') ? { text: '[screenshot shown earlier]' } : p));
      history.push({ role: 'user', parts: keep }, { role: 'model', parts: [{ text: reply }] });
      stats.record({ source: InferenceSource.IN_CLOUD, ms: Math.round(performance.now() - t0), task: 'teach-live' });
      return reply;
    },
  };
}
