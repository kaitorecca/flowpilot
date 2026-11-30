// Deploy ./dist to Firebase Hosting through the Hosting REST API (no firebase-tools needed).
// Usage: FIREBASE_TOKEN="$(gcloud auth print-access-token)" node scripts/deploy-hosting.mjs <project-id> [site-id]
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash as sha } from 'node:crypto';

const [project, site = project] = process.argv.slice(2);
const token = process.env.FIREBASE_TOKEN;
if (!project || !token) { console.error('usage: FIREBASE_TOKEN=... node scripts/deploy-hosting.mjs <project-id> [site-id]'); process.exit(1); }
const API = 'https://firebasehosting.googleapis.com/v1beta1';
const H = { Authorization: `Bearer ${token}`, 'x-goog-user-project': project, 'Content-Type': 'application/json' };

async function api(method, path, body) {
  const r = await fetch(`${API}/${path}`, { method, headers: H, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j)}`);
  return j;
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out;
}

const root = 'dist';
const files = {}; const blobs = {};
for (const f of await walk(root)) {
  const gz = gzipSync(await readFile(f), { level: 9 });
  const hash = sha('sha256').update(gz).digest('hex');
  files['/' + relative(root, f).split('\\').join('/')] = hash;
  blobs[hash] = gz;
}

const version = await api('POST', `sites/${site}/versions`, {
  config: {
    headers: [
      { glob: '**', headers: { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)' } },
      { glob: '/assets/**', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
      // The widget is embedded cross-origin as an ES module: its entry + chunks need CORS.
      { glob: '/embed.js', headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' } },
      { glob: '/assets/**', headers: { 'Access-Control-Allow-Origin': '*' } },
    ],
    rewrites: [{ glob: '**', path: '/index.html' }],
  },
});
console.log('version', version.name);
const pop = await api('POST', `${version.name}:populateFiles`, { files });
for (const h of pop.uploadRequiredHashes || []) {
  const r = await fetch(`${pop.uploadUrl}/${h}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': project, 'Content-Type': 'application/octet-stream' }, body: blobs[h] });
  if (!r.ok) throw new Error(`upload ${h} → ${r.status} ${await r.text()}`);
}
console.log(`uploaded ${(pop.uploadRequiredHashes || []).length}/${Object.keys(files).length} files`);
await api('PATCH', `${version.name}?update_mask=status`, { status: 'FINALIZED' });
const rel = await api('POST', `sites/${site}/releases?versionName=${encodeURIComponent(version.name)}`, {});
console.log('released', rel.name, `→ https://${site}.web.app`);
