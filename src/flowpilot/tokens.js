// Rough token estimate used to route prompts: Gemini Nano in Chrome has a ~9k-token context,
// so oversized prompts (huge menus, long requests) go to the cloud instead of failing on-device.
// Idea adapted from Tencent/BrowserSkill's observation budgets (MIT); this is a much simpler estimator.

export const ON_DEVICE_TOKEN_BUDGET = 6000; // leave headroom under the ~9216 limit for schema + output

export function estimateTokens(text) {
  let t = 0;
  for (const piece of String(text).match(/\p{L}+|\p{N}{1,3}|[^\s\p{L}\p{N}]+|\s+/gu) || []) {
    if (/^\s+$/.test(piece)) t += 0.3;
    else if (/^\p{N}+$/u.test(piece)) t += 1;
    else if (/^[A-Za-z]+$/.test(piece)) t += Math.max(1, piece.length / 4.5);
    else if (/\p{L}/u.test(piece)) t += Math.max(1, piece.length / 2.2); // accented / non-Latin text costs more
    else t += Math.ceil(piece.length / 2);
  }
  return Math.ceil(t * 1.1);
}

export const fitsOnDevice = (prompt) => estimateTokens(prompt) <= ON_DEVICE_TOKEN_BUDGET;
