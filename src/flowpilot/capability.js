// Detects whether this browser/device can run Gemini Nano (Chrome built-in Prompt API).
// Result drives the admin policy: show the assistant to capable devices only, or sponsor cloud fallback.

/** @returns {Promise<'available'|'downloadable'|'downloading'|'unavailable'>} */
export async function onDeviceAvailability() {
  try {
    if (!('LanguageModel' in self)) return 'unavailable';
    return await self.LanguageModel.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] });
  } catch {
    return 'unavailable';
  }
}

export function describeAvailability(a) {
  return {
    available: 'Gemini Nano ready on this device',
    downloadable: 'This device supports Gemini Nano — model not downloaded yet',
    downloading: 'Gemini Nano is downloading…',
    unavailable: 'This device/browser cannot run Gemini Nano (needs desktop Chrome with enough GPU/RAM & disk)',
  }[a] || a;
}
