// Static server. Phones only allow camera access over HTTPS, so `--https`
// creates a self-signed certificate (needs openssl) for use on your own Wi-Fi.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secure = process.argv.includes('--https');
const port = Number(process.env.PORT) || 8080;
const PUBLIC = /^\/(index\.html|watch\.html|sw\.js|manifest\.webmanifest|icon\.svg|icon-\d+\.png|apple-touch-icon\.png|(js|css)\/[\w-]+\.(js|css)|vendor\/[\w.-]+\.js|fonts\/[\w-]+\.woff2)$/;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

async function handle(req, res) {
  let url = req.url.split('?')[0];
  if (url === '/') url = '/index.html';
  if (!PUBLIC.test(url)) { res.writeHead(404).end('Not found'); return; }
  try {
    const body = await readFile(path.join(root, url));
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(url)], 'Cache-Control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

let server;
if (secure) {
  const dir = path.join(root, '.cert');
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  if (!existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-subj', '/CN=dart-cam', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  }
  server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, handle);
} else server = http.createServer(handle);

server.listen(port, secure ? '0.0.0.0' : '127.0.0.1', () => {
  const scheme = secure ? 'https' : 'http';
  console.log(`Dart-Cam: ${scheme}://localhost:${port}`);
  if (secure) {
    for (const list of Object.values(networkInterfaces())) {
      for (const i of list) if (i.family === 'IPv4' && !i.internal) console.log(`On your phone: https://${i.address}:${port}`);
    }
  }
});
