// Company reference documents (SOPs, user manuals, policies) the business owner uploads so the
// learning phase (cloud Gemini) can turn written rules into Flow Card rules.
// Kept per tenant in localStorage when small; larger files live only for this admin session.
const KEY = (t) => `flowpilot.docs.${t}`;
const LIMIT = 2_500_000; // ~2.5 MB of base64 in localStorage
const session = new Map();

export const DOC_TYPES = ['application/pdf', 'text/plain', 'text/markdown'];

export function loadDocs(tenant) {
  let stored = [];
  try { stored = JSON.parse(localStorage.getItem(KEY(tenant)) || '[]'); } catch { /* ignore */ }
  return [...stored, ...(session.get(tenant) || [])];
}

export async function addDoc(tenant, file) {
  const mimeType = file.type === 'application/pdf' ? 'application/pdf' : 'text/plain'; // .md → text/plain for Gemini
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
  const doc = { name: file.name, mimeType, size: file.size, data, at: new Date().toISOString() };
  const stored = loadDocs(tenant).filter((d) => !session.get(tenant)?.includes(d) && d.name !== file.name);
  const total = stored.reduce((n, d) => n + d.data.length, 0) + data.length;
  if (total <= LIMIT) localStorage.setItem(KEY(tenant), JSON.stringify([...stored, doc]));
  else session.set(tenant, [...(session.get(tenant) || []).filter((d) => d.name !== file.name), { ...doc, sessionOnly: true }]);
  return doc;
}

export function removeDoc(tenant, name) {
  try { localStorage.setItem(KEY(tenant), JSON.stringify(JSON.parse(localStorage.getItem(KEY(tenant)) || '[]').filter((d) => d.name !== name))); } catch { /* ignore */ }
  session.set(tenant, (session.get(tenant) || []).filter((d) => d.name !== name));
}

/** inlineData parts for a cloud Gemini request. */
export const docParts = (docs) => docs.map((d) => ({ inlineData: { mimeType: d.mimeType, data: d.data } }));

/** Plain-text excerpt of text documents (for prompts that cannot take files, e.g. the interview chat). */
export function docText(docs, max = 6000) {
  return docs.filter((d) => d.mimeType === 'text/plain').map((d) => {
    try { return `# ${d.name}\n${new TextDecoder().decode(Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0)))}`; } catch { return ''; }
  }).join('\n\n').slice(0, max);
}
