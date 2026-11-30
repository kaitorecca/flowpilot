// Tenant store (Cloud Firestore, App Check protected). One document per connected app:
//   tenants/{tenant}            { name, allowedOrigins[], admins[], settings{}, flows[], siteMap[], updatedAt } — admins only
//   tenants/{tenant}/public/config  the subset widgets need (no admin emails) — readable by anyone
//   tenants/{tenant}/sessions/{id}         teaching sessions created by an admin (random id, expires)
//   tenants/{tenant}/sessions/{id}/results  what the app tab sends back (scan, recording, drafts)
//   tenants/{tenant}/docs/{id}  company documents (SOPs / manuals) — admins only
//   tenants/{tenant}/usage/{day} on-device vs cloud counters (widgets increment, admins read)
//   tenants/{tenant}/audit/{id} metadata-only operation log (widgets append, admins read)
// The widget only READS the tenant doc and caches it locally, so daily use keeps working offline and
// every employee request is still answered on-device. Writes come from the separate admin console.
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, addDoc, query, where, orderBy, limit, increment, serverTimestamp } from 'firebase/firestore/lite';
import { getFirebaseApp } from './ai.js';

let db = null;
const fs = () => (db ||= getFirestore(getFirebaseApp()));
const day = () => new Date().toISOString().slice(0, 10);

// ---------- widget side (read config, append metrics) ----------
const PUBLIC_KEYS = ['name', 'allowedOrigins', 'settings', 'flows', 'siteMap'];
/** Widget: the public config only. */
export async function fetchTenant(tenant) {
  const snap = await getDoc(doc(fs(), 'tenants', tenant, 'public', 'config'));
  return snap.exists() ? snap.data() : null;
}
/** Console: the full (admin-only) tenant document. 'taken' when it exists but belongs to someone else. */
export async function fetchTenantAdmin(tenant) {
  try {
    const snap = await getDoc(doc(fs(), 'tenants', tenant));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    if (err.code === 'permission-denied') return 'taken';
    throw err;
  }
}
const publicPart = (data) => Object.fromEntries(Object.entries(data).filter(([k]) => PUBLIC_KEYS.includes(k)));

const pending = { on_device: 0, in_cloud: 0, msOnDevice: 0, msCloud: 0 };
let flushTimer = null;
/** Batched usage counters (one write every few seconds at most). */
export function recordUsage(tenant, source, ms) {
  if (source === 'on_device') { pending.on_device++; pending.msOnDevice += Math.round(ms); } else { pending.in_cloud++; pending.msCloud += Math.round(ms); }
  clearTimeout(flushTimer);
  flushTimer = setTimeout(async () => {
    const d = { ...pending }; Object.keys(pending).forEach((k) => (pending[k] = 0));
    const inc = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, increment(v)]));
    try { await setDoc(doc(fs(), 'tenants', tenant, 'usage', day()), inc, { merge: true }); } catch { /* offline: best effort */ }
  }, 3000);
}

export async function appendAudit(tenant, rec) {
  const { event, at, origin, ...meta } = rec;
  delete meta.id;
  try { await addDoc(collection(fs(), 'tenants', tenant, 'audit'), { event, at, origin, meta: JSON.stringify(meta).slice(0, 500) }); } catch { /* best effort */ }
}

// ---------- console side (admins) ----------
export async function myTenants(email) {
  const q = query(collection(fs(), 'tenants'), where('admins', 'array-contains', email));
  return (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function createTenant(id, { name, allowedOrigins = [], email, settings, flows = [] }) {
  const data = { name, allowedOrigins, settings, flows, siteMap: [] };
  await setDoc(doc(fs(), 'tenants', id), { ...data, admins: [email], updatedAt: serverTimestamp() });
  await setDoc(doc(fs(), 'tenants', id, 'public', 'config'), { ...data, updatedAt: serverTimestamp() });
}

// ---------- teaching sessions (admin creates; the app tab that opens the link may run it) ----------
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
export async function createSession(tenant, { mode, origin, createdBy, docs = [], ttlMinutes = 120 }) {
  const id = randomId();
  await setDoc(doc(fs(), 'tenants', tenant, 'sessions', id), { mode, origin, createdBy, docs, status: 'open', createdAt: Date.now(), expiresAt: Date.now() + ttlMinutes * 60_000 });
  return id;
}
export async function fetchSession(tenant, id) {
  const snap = await getDoc(doc(fs(), 'tenants', tenant, 'sessions', id));
  return snap.exists() ? { id, ...snap.data() } : null;
}
export async function closeSession(tenant, id) { await updateDoc(doc(fs(), 'tenants', tenant, 'sessions', id), { status: 'closed' }); }
export async function addResult(tenant, id, type, payload) {
  await addDoc(collection(fs(), 'tenants', tenant, 'sessions', id, 'results'), { type, payload: JSON.stringify(payload), at: Date.now() });
}
export async function listResults(tenant, id) {
  const q = query(collection(fs(), 'tenants', tenant, 'sessions', id, 'results'), orderBy('at', 'asc'));
  return (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data(), payload: JSON.parse(d.data().payload) }));
}
export async function saveTenant(id, patch) {
  await updateDoc(doc(fs(), 'tenants', id), { ...patch, updatedAt: serverTimestamp() });
  const pub = publicPart(patch);
  if (Object.keys(pub).length) await setDoc(doc(fs(), 'tenants', id, 'public', 'config'), { ...pub, updatedAt: serverTimestamp() }, { merge: true });
}
export async function listDocs(tenant) {
  return (await getDocs(collection(fs(), 'tenants', tenant, 'docs'))).docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function putDoc(tenant, d) {
  const ref = await addDoc(collection(fs(), 'tenants', tenant, 'docs'), d);
  return ref.id;
}
export async function dropDoc(tenant, id) { await deleteDoc(doc(fs(), 'tenants', tenant, 'docs', id)); }
export async function usageDays(tenant, n = 14) {
  // Day ids sort lexically; sorting here avoids needing a descending __name__ index.
  const rows = (await getDocs(collection(fs(), 'tenants', tenant, 'usage'))).docs.map((d) => ({ day: d.id, ...d.data() }));
  return rows.sort((a, b) => b.day.localeCompare(a.day)).slice(0, n);
}
export async function auditLog(tenant, n = 30) {
  const q = query(collection(fs(), 'tenants', tenant, 'audit'), orderBy('at', 'desc'), limit(n));
  return (await getDocs(q)).docs.map((d) => d.data());
}
