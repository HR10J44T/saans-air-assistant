#!/usr/bin/env node
/**
 * Build a fully static version of Saans for GitHub Pages into ./dist (or the given directory).
 *
 *  - Copies public/ (the UI) as-is.
 *  - Copies the browser-safe server modules (src/ai, src/domain, src/services, src/utils)
 *    to dist/lib so the page runs the same tested engine without a backend.
 *  - Marks the page as static mode and adds a Content-Security-Policy <meta> tag, since
 *    GitHub Pages cannot send custom security headers.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
// Optional first argument: output directory (used by tests); defaults to ./dist.
const dist = process.argv[2] ? resolve(process.argv[2]) : join(root, 'dist');
const SHARED_MODULE_DIRS = ['ai', 'domain', 'services', 'utils'];

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  'connect-src https://air-quality-api.open-meteo.com https://geocoding-api.open-meteo.com https://generativelanguage.googleapis.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(root, 'public'), dist, { recursive: true });
for (const dir of SHARED_MODULE_DIRS) {
  cpSync(join(root, 'src', dir), join(dist, 'lib', dir), { recursive: true });
}
// Type-only module referenced by JSDoc in the shared code (no runtime effect).
cpSync(join(root, 'src', 'types.js'), join(dist, 'lib', 'types.js'));

const indexPath = join(dist, 'index.html');
const html = readFileSync(indexPath, 'utf8');
const HTML_TAG = /<html lang="en">/;
const CHARSET_TAG = /<meta charset="utf-8"\s*\/?>/i;
if (!HTML_TAG.test(html) || !CHARSET_TAG.test(html)) {
  throw new Error('index.html markers not found; static build would be invalid');
}
const staticHtml = html
  .replace(HTML_TAG, '<html lang="en" data-mode="static">')
  .replace(
    CHARSET_TAG,
    (tag) =>
      `${tag}\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`,
  );
writeFileSync(indexPath, staticHtml);

// Serve files as-is (no Jekyll processing).
writeFileSync(join(dist, '.nojekyll'), '');

if (!existsSync(join(dist, 'lib', 'services', 'advisor.js'))) {
  throw new Error('shared modules missing from build');
}
process.stdout.write(`Static site built in ${dist}\n`);
