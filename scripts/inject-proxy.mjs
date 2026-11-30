// Integration-test helper: put FlowPilot into ANY web app without touching its code.
// Reverse-proxies the target app and adds the one-line FlowPilot <script> to every HTML page,
// exactly what a site owner would paste into their layout template.
//
//   node scripts/inject-proxy.mjs --target http://localhost:8069 --port 8070 \
//        --tenant odoo-demo --user "Mitchell Admin" [--admin true] [--embed http://localhost:5173/src/flowpilot/embed.js]
//        [--block /web/database,/xmlrpc/2/db]   (paths refused — default blocks Odoo's database manager)
//
// Local testing only: binds to 127.0.0.1, forwards WebSocket upgrades, never logs bodies.
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const target = new URL(arg('target', 'http://localhost:8069'));
const port = Number(arg('port', 8070));
const embed = arg('embed', 'http://localhost:5173/src/flowpilot/embed.js');
const tenant = arg('tenant', 'demo');
const user = arg('user', '');
const admin = arg('admin', '') === 'true';
// Paths never exposed through the proxy (e.g. when it sits behind a public tunnel): DB managers etc.
const blocked = (arg('block', '/web/database,/xmlrpc/2/db') || '').split(',').filter(Boolean); // show FlowPilot's ⚙ admin button (test as an admin user)

const esc = (s) => String(s).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]));
const tag = `<script type="module" src="${esc(embed)}" data-tenant="${esc(tenant)}"${user ? ` data-user="${esc(user)}"` : ''}${admin ? ' data-admin="true"' : ''}></script>`;

const server = http.createServer((req, res) => {
  if (blocked.some((b) => req.url.startsWith(b))) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Blocked by FlowPilot test proxy'); return; }
  const headers = { ...req.headers, host: target.host, 'accept-encoding': 'gzip, identity' };
  const up = http.request({ host: target.hostname, port: target.port || 80, method: req.method, path: req.url, headers }, (r) => {
    const type = r.headers['content-type'] || '';
    if (!type.includes('text/html')) { res.writeHead(r.statusCode, r.headers); r.pipe(res); return; }
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => {
      let body = Buffer.concat(chunks);
      if (r.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body);
      let html = body.toString('utf8');
      html = html.includes('</body>') ? html.replace('</body>', `${tag}</body>`) : html + tag;
      const h = { ...r.headers };
      delete h['content-encoding']; delete h['content-length'];
      // Allow the embed's own origin if the app sends a CSP (test setup only).
      for (const k of ['content-security-policy', 'content-security-policy-report-only']) delete h[k];
      res.writeHead(r.statusCode, h);
      res.end(html);
    });
  });
  up.on('error', (e) => { res.writeHead(502); res.end(`proxy error: ${e.message}`); });
  req.pipe(up);
});

// WebSocket / long-polling upgrades (e.g. Odoo's bus) pass straight through.
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(target.port || 80, target.hostname, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries({ ...req.headers, host: target.host }).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
    up.write(head); socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
});

server.listen(port, '127.0.0.1', () => console.log(`FlowPilot inject proxy: http://localhost:${port} → ${target.origin} (tenant ${tenant})`));
