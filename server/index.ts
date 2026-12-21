// HTTP entry point. Serves /api/v1 and, after `npm run build`, the site itself.
import './env.ts';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './app.ts';

const PORT = Number(process.env.PORT || 8787), HOST = process.env.HOST || '127.0.0.1', MAX_BODY = 256 * 1024;
const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  const send = (status: number, body: string | Buffer, type: string, extra = {}) => {
    res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  const json = (status: number, v: unknown) => send(status, v === null ? '' : JSON.stringify(v), 'application/json', { 'cache-control': 'no-store' });
  const fail = (status: number, code: string, message: string) => json(status, { ok: false, error: { code, message } });
  try {
    const url = new URL(req.url || '/', 'http://x');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!url.pathname.startsWith('/api/v1/')) return fail(404, 'not_found', 'The API lives under /api/v1.');
      const chunks: Buffer[] = [];
      let size = 0, body: unknown;
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) { res.setHeader('connection', 'close'); return fail(413, 'too_large', 'The request body is limited to 256 KB.'); }
        chunks.push(c);
      }
      if (size) try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return fail(400, 'invalid_json', 'The request body is not valid JSON.'); }
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
      // Only trust the forwarded address when a proxy you control sets it.
      const ip = (process.env.TRUST_PROXY === '1' && headers['x-forwarded-for']?.split(',').at(-1)?.trim()) || req.socket.remoteAddress || '';
      const r = await handle({ method: req.method || 'GET', path: url.pathname, query: url.searchParams, headers, body, ip });
      return json(r.status, r.body);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'method_not_allowed', 'Method not allowed.');
    let file: string;
    try { file = normalize(join(DIST, decodeURIComponent(url.pathname))); } catch { return fail(400, 'invalid_request', 'Malformed URL.'); }
    const asset = url.pathname.startsWith('/assets/');
    if (file.startsWith(DIST + sep) && extname(file)) {
      const data = await readFile(file).catch(() => null);
      if (data) return send(200, data, TYPES[extname(file)] || 'application/octet-stream', asset ? { 'cache-control': 'public, max-age=31536000, immutable' } : {});
    }
    if (asset) return send(404, 'Not found', 'text/plain');
    const html = await readFile(join(DIST, 'index.html')).catch(() => null);
    return html ? send(200, html, TYPES['.html'], { 'cache-control': 'no-cache' }) : send(404, 'Run "npm run build" first.', 'text/plain');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) fail(500, 'internal', 'Something went wrong on the server.'); else res.end();
  }
});

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `API port ${PORT} is already in use. Set API_PORT (dev) or PORT (start) to another value.` : e);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`Nokio API on http://${HOST}:${PORT}/api/v1`));
process.on('disconnect', () => process.exit(0)); // started by the dev server: stop with it
