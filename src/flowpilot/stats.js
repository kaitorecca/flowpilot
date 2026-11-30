// Usage counter: how many requests ran on-device vs in the cloud, and the estimated cloud spend avoided.
const KEY = 'flowpilot.stats.v1';
const listeners = new Set();

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || { on_device: 0, in_cloud: 0, msOnDevice: 0, msCloud: 0, last: null }; }
  catch { return { on_device: 0, in_cloud: 0, msOnDevice: 0, msCloud: 0, last: null }; }
}

export const stats = {
  data: load(),
  record({ source, ms, task }) {
    const d = this.data;
    if (source === 'on_device') { d.on_device++; d.msOnDevice += ms; }
    else { d.in_cloud++; d.msCloud += ms; }
    d.last = { source, ms, task, at: Date.now() };
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {}
    listeners.forEach((fn) => fn(d));
  },
  reset() {
    this.data = { on_device: 0, in_cloud: 0, msOnDevice: 0, msCloud: 0, last: null };
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch {}
    listeners.forEach((fn) => fn(this.data));
  },
  subscribe(fn) { listeners.add(fn); fn(this.data); return () => listeners.delete(fn); },
};

/** Cloud calls a sponsored user made today (for the per-user daily cap). */
export function cloudCallsToday() {
  try {
    const k = 'flowpilot.cloudToday';
    const v = JSON.parse(localStorage.getItem(k) || '{}');
    return v.day === new Date().toDateString() ? v.n : 0;
  } catch { return 0; }
}
export function bumpCloudToday() {
  try {
    const k = 'flowpilot.cloudToday';
    const n = cloudCallsToday() + 1;
    localStorage.setItem(k, JSON.stringify({ day: new Date().toDateString(), n }));
  } catch {}
}
