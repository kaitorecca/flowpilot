// Flow Card store (per tenant). Demo: localStorage + bundled seeds.
// Production: Firestore tenants/{tenant}/flows/{id} — Flow Cards describe internal processes,
// so they are tenant-isolated and only admins may write them.
import { SEED_FLOWS } from './seed-flows.js';

const key = (t) => `flowpilot.flows.${t}`;

export function loadFlows(tenant) {
  try {
    const saved = JSON.parse(localStorage.getItem(key(tenant)) || 'null');
    if (Array.isArray(saved)) return saved;
  } catch {}
  // Example Flow Cards belong to the bundled Acme demo only; any other app starts empty and learns its own.
  return tenant === 'acme-demo' ? structuredClone(SEED_FLOWS) : [];
}

export function saveFlows(tenant, flows) {
  localStorage.setItem(key(tenant), JSON.stringify(flows));
  window.dispatchEvent(new CustomEvent('flowpilot:flows', { detail: flows }));
}

export function upsertFlow(tenant, flow) {
  const flows = loadFlows(tenant).filter((f) => f.id !== flow.id);
  flows.push(flow);
  saveFlows(tenant, flows);
}

export function deleteFlow(tenant, id) {
  saveFlows(tenant, loadFlows(tenant).filter((f) => f.id !== id));
}

export function resetFlows(tenant) {
  localStorage.removeItem(key(tenant));
  window.dispatchEvent(new CustomEvent('flowpilot:flows', { detail: loadFlows(tenant) }));
}
