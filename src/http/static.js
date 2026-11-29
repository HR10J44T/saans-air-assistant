import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

/** @type {Readonly<Record<string, string>>} */
const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
});
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.webmanifest', '.txt']);

/**
 * Load every file under `dir` into memory once at startup, with a strong ETag and a
 * pre-computed gzip variant. Requests are served by exact map lookup, so path traversal
 * (e.g. "/../server.js") cannot reach files outside the public directory.
 *
 * @param {string} dir
 * @returns {Map<string, { body: Buffer, gzip?: Buffer, type: string, etag: string, cacheControl: string }>}
 */
export function loadStaticAssets(dir) {
  const assets = new Map();
  for (const relative of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const fullPath = join(dir, relative);
    if (!statSync(fullPath).isFile()) continue;
    const ext = extname(fullPath).toLowerCase();
    const type = MIME_TYPES[ext];
    if (!type) continue;

    const body = readFileSync(fullPath);
    const urlPath = `/${relative.split(sep).join('/')}`;
    assets.set(urlPath, {
      body,
      gzip: COMPRESSIBLE.has(ext) && body.length > 512 ? gzipSync(body, { level: 9 }) : undefined,
      type,
      etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`,
      cacheControl: ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
  }
  return assets;
}

/**
 * Serve a pre-loaded asset. Returns false when no asset matches.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} pathname
 * @param {ReturnType<typeof loadStaticAssets>} assets
 */
export function serveStatic(req, res, pathname, assets) {
  const asset = assets.get(pathname === '/' ? '/index.html' : pathname);
  if (!asset) return false;

  res.setHeader('etag', asset.etag);
  res.setHeader('cache-control', asset.cacheControl);
  res.setHeader('vary', 'accept-encoding');
  if (req.headers['if-none-match'] === asset.etag) {
    res.writeHead(304).end();
    return true;
  }

  const useGzip = asset.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
  const payload = useGzip && asset.gzip ? asset.gzip : asset.body;
  res.writeHead(200, {
    'content-type': asset.type,
    'content-length': payload.length,
    ...(useGzip ? { 'content-encoding': 'gzip' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : payload);
  return true;
}
