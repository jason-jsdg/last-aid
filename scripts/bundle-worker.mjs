// Packs dist/ into a single Worker script that serves the files from memory.
// Used instead of Workers static assets because the asset upload step uses
// its own short-lived auth, which some proxies (like Claude Code cloud
// sessions) overwrite. The app is small (well under the Worker size limit).
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const DIST = 'dist';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = {};
for (const p of walk(DIST)) {
  const path = '/' + relative(DIST, p).split('\\').join('/');
  if (path === '/_headers') continue;
  const type = TYPES[extname(p)] ?? 'application/octet-stream';
  const text = type.startsWith('text/') || type.includes('json') || type.includes('svg');
  files[path] = { type, body: text ? readFileSync(p, 'utf8') : readFileSync(p).toString('base64'), b64: !text };
}

const worker = `import { handleApi } from '../worker/api.js';
const FILES = ${JSON.stringify(files)};
function cacheFor(path) {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  return 'no-cache';
}
function bytes(f) {
  if (!f.b64) return f.body;
  const bin = atob(f.body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    let f = FILES[path];
    if (!f) { path = '/index.html'; f = FILES[path]; }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    return new Response(request.method === 'HEAD' ? null : bytes(f), {
      headers: {
        'content-type': f.type,
        'cache-control': cacheFor(path),
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      },
    });
  },
};
`;
mkdirSync('build', { recursive: true });
writeFileSync('build/worker.js', worker);
console.log(`Bundled ${Object.keys(files).length} files, ${(worker.length / 1024).toFixed(0)} KB`);
