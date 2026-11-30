// Tenant-level admin policy (set by the business owner in "FlowPilot admin").
// Demo persistence: localStorage. Production: Firestore doc tenants/{tenant}/settings, admin-only write rules.

const DEFAULTS = {
  // 'sponsored'    – on-device when possible; company pays cloud fallback for weaker devices
  // 'capable-only' – show assistant only on devices that can run Gemini Nano; never calls cloud for assist
  // 'cloud-only'   – everything in cloud (testing / benchmarking)
  policy: 'sponsored',
  cloudCallsPerUserPerDay: 20, // cap for sponsored cloud fallback
  costPerCloudCallUSD: 0.0005, // estimate used by the savings counter
  largeView: false, // accessibility: enlarge app + spotlight popovers by default
  autoFill: true, // false = guide-only (highlight fields, user types)
};

export function loadSettings(tenant) {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(`flowpilot.settings.${tenant}`) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}

export function saveSettings(tenant, s) {
  localStorage.setItem(`flowpilot.settings.${tenant}`, JSON.stringify(s));
  window.dispatchEvent(new CustomEvent('flowpilot:settings', { detail: s }));
}
