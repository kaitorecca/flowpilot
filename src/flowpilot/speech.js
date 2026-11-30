// Voice input, hybrid like the rest of FlowPilot:
//  • Chrome's on-device speech recognition (SpeechRecognition.processLocally) when the language pack
//    is available → audio never leaves the machine;
//  • otherwise Chrome's standard Web Speech service.
// Returns null when the browser has no speech recognition at all (the mic button is then hidden).

const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const LANG = 'en-US';

export const speechSupported = () => !!SR;

/** 'local' | 'downloadable' | 'cloud' | 'none' */
export async function speechMode() {
  if (!SR) return 'none';
  if (typeof SR.available !== 'function') return 'cloud';
  try {
    const a = await SR.available({ langs: [LANG], processLocally: true });
    if (a === 'available') return 'local';
    if (a === 'downloadable' || a === 'downloading') return 'downloadable';
  } catch { /* older Chrome: fall through */ }
  return 'cloud';
}

/** One-time download of the on-device speech pack (needs a user gesture). */
export async function installLocalSpeech() {
  if (typeof SR?.install !== 'function') return false;
  try { return await SR.install({ langs: [LANG], processLocally: true }); } catch { return false; }
}

/**
 * Listen once. onInterim(text) streams partial results; resolves with the final transcript.
 * @returns {{ done: Promise<string>, stop: () => void, local: boolean }}
 */
export function listen({ local, onInterim } = {}) {
  const r = new SR();
  r.lang = LANG;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  if (local) { try { r.processLocally = true; } catch { /* ignore */ } }
  let text = '';
  const done = new Promise((resolve, reject) => {
    r.onresult = (e) => {
      text = [...e.results].map((x) => x[0].transcript).join(' ').trim();
      onInterim?.(text);
    };
    r.onerror = (e) => (e.error === 'no-speech' || e.error === 'aborted' ? resolve(text) : reject(new Error(`Speech: ${e.error}`)));
    r.onend = () => resolve(text);
  });
  r.start();
  return { done, stop: () => r.stop(), local: !!local };
}
