// Privacy-preserving operation audit (pattern from Tencent/BrowserSkill's "operation audit", MIT).
// Records WHAT FlowPilot did, never the values: no input values, page text or screenshots.
// Demo storage: localStorage ring buffer. Production: append-only server log per tenant.
const KEY = 'flowpilot.audit.v1';
const MAX = 200;

export function audit(event, meta = {}) {
  const safe = {};
  for (const [k, v] of Object.entries(meta)) {
    if (['value', 'values', 'text', 'request'].includes(k)) continue; // never persist user content
    safe[k] = typeof v === 'string' ? v.slice(0, 80) : v;
  }
  const rec = { id: crypto.randomUUID(), at: new Date().toISOString(), event, origin: location.origin, ...safe };
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    list.push(rec);
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {}
  window.dispatchEvent(new CustomEvent('flowpilot:audit', { detail: rec }));
  return rec;
}

export function readAudit() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function clearAudit() { localStorage.removeItem(KEY); }
