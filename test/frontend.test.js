import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { addHours, inWindow } from '../public/js/chart.js';
import {
  HOUSEHOLD,
  NUMBER_FIELDS,
  isValidLocation,
  numberFieldError,
} from '../public/js/profileForm.js';
import { loadProfile, saveProfile } from '../public/js/storage.js';

describe('chart helpers', () => {
  it('adds hours across day and month boundaries without timezone drift', () => {
    assert.equal(addHours('2026-11-29T23:00', 2), '2026-11-30T01:00');
    assert.equal(addHours('2026-11-30T22:00', 3), '2026-12-01T01:00');
  });

  it('detects whether an hour is inside a 2-hour window', () => {
    const win = { startTime: '2026-11-29T13:00' };
    assert.equal(inWindow('2026-11-29T13:00', win), true);
    assert.equal(inWindow('2026-11-29T14:00', win), true);
    assert.equal(inWindow('2026-11-29T15:00', win), false);
    assert.equal(inWindow('2026-11-29T12:00', win), false);
    assert.equal(inWindow('2026-11-29T13:00', null), false);
  });
});

describe('profile form validation', () => {
  const [distance, days, room] = NUMBER_FIELDS;

  it('accepts values inside the allowed range', () => {
    assert.equal(numberFieldError(distance, '12.5'), '');
    assert.equal(numberFieldError(days, '7'), '');
    assert.equal(numberFieldError(room, '4'), '');
  });

  it('explains empty, non-numeric, out-of-range and fractional values', () => {
    assert.equal(numberFieldError(distance, ''), 'Distance must be a number.');
    assert.equal(numberFieldError(distance, 'abc'), 'Distance must be a number.');
    assert.equal(numberFieldError(days, '8'), 'Days per week must be between 0 and 7.');
    assert.equal(numberFieldError(room, '3'), 'Bedroom size must be between 4 and 200.');
    assert.equal(numberFieldError(days, '2.5'), 'Days per week must be a whole number.');
  });

  it('mirrors the server-side household keys', () => {
    assert.deepEqual([...HOUSEHOLD], ['children', 'elderly', 'respiratory', 'heart', 'pregnant']);
  });

  it('accepts only complete saved locations', () => {
    assert.equal(isValidLocation({ name: 'Delhi', lat: 28.6, lon: 77.2 }), true);
    assert.equal(isValidLocation({ name: 'Delhi', lat: 'x', lon: 77.2 }), false);
    assert.equal(isValidLocation(null), false);
  });
});

describe('profile storage', () => {
  const original = globalThis.window;
  after(() => {
    globalThis.window = original;
  });

  it('round-trips a profile through localStorage', () => {
    const store = new Map();
    globalThis.window = /** @type {any} */ ({
      localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    });
    saveProfile({ standard: 'in' });
    assert.deepEqual(loadProfile(), { standard: 'in' });
  });

  it('degrades gracefully when storage is blocked or corrupted', () => {
    globalThis.window = /** @type {any} */ ({
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('QuotaExceeded');
        },
      },
    });
    assert.doesNotThrow(() => saveProfile({ a: 1 }));
    assert.equal(loadProfile(), null);

    globalThis.window = /** @type {any} */ ({
      localStorage: { getItem: () => '{not json', setItem: () => {} },
    });
    assert.equal(loadProfile(), null);
  });
});

describe('GitHub Pages static build', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let out;

  before(() => {
    out = mkdtempSync(join(tmpdir(), 'saans-pages-'));
    execFileSync(process.execPath, [join(root, 'scripts', 'build-pages.mjs'), out], {
      stdio: 'pipe',
    });
  });
  after(() => rmSync(out, { recursive: true, force: true }));

  it('marks the page as static and adds a restrictive CSP', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    assert.match(html, /<html lang="en" data-mode="static">/);
    const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.ok(csp);
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
    assert.match(
      csp,
      /connect-src https:\/\/air-quality-api\.open-meteo\.com https:\/\/geocoding-api\.open-meteo\.com https:\/\/generativelanguage\.googleapis\.com/,
    );
  });

  it('uses relative asset paths so it works under a /<repo>/ subpath', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /(href|src)="\//);
  });

  it('ships the shared engine and no server-only code', () => {
    for (const file of [
      'lib/services/advisor.js',
      'lib/domain/recommendations.js',
      'lib/ai/gemini.js',
      'js/local-api.js',
      '.nojekyll',
    ]) {
      assert.ok(existsSync(join(out, file)), file);
    }
    assert.equal(existsSync(join(out, 'lib', 'app.js')), false);
    assert.equal(existsSync(join(out, 'lib', 'http')), false);
    assert.equal(existsSync(join(out, 'lib', 'config.js')), false);
  });

  it('produces modules that load and compute correctly', async () => {
    const { computeAqi } = await import(pathToFileURL(join(out, 'lib', 'domain', 'aqi.js')).href);
    assert.equal(computeAqi({ pm2_5: 35.4 }, 'us').value, 100);
  });
});
