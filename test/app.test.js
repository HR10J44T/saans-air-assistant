import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { request } from 'node:http';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { silentLogger } from '../src/utils/logger.js';
import {
  geminiResponse,
  geocodeFixture,
  jsonResponse,
  mockFetch,
  openMeteoFixture,
  rawProfile,
} from './helpers.js';

/**
 * Start an app on an ephemeral port with mocked upstreams.
 * @param {Record<string, string>} env
 * @param {ReturnType<typeof mockFetch>} [fetchImpl]
 */
async function start(env = {}, fetchImpl = defaultFetch()) {
  const { server } = createApp({
    config: loadConfig({ LOG_LEVEL: 'silent', ...env }),
    logger: silentLogger,
    fetchImpl,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, fetchImpl };
}

function defaultFetch(geminiText) {
  return mockFetch({
    'air-quality-api.open-meteo.com': () => jsonResponse(openMeteoFixture({ pm25: 180 })),
    'geocoding-api.open-meteo.com': () => jsonResponse(geocodeFixture),
    'generativelanguage.googleapis.com': () =>
      jsonResponse(
        geminiResponse(
          geminiText ??
            JSON.stringify({
              summary: 'Gemini summary',
              routine: [{ time: '13:00', activity: 'Walk', reason: 'Clean window' }],
            }),
        ),
      ),
  });
}

const post = (base, path, body, headers = {}) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

/** Raw request (lets us send paths fetch would normalise, like "/../"). */
function rawGet(base, path) {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path, method: 'GET' }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('HTTP API (AI disabled)', () => {
  let ctx;
  before(async () => {
    ctx = await start();
  });
  after(() => ctx.server.close());

  it('GET /api/health reports status and AI availability', async () => {
    const res = await fetch(`${ctx.base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(await res.json()).sort(), [
      'aiEnabled',
      'status',
      'uptimeSeconds',
    ]);
  });

  it('sets security headers on every response', async () => {
    for (const path of ['/', '/api/health', '/missing']) {
      const res = await fetch(`${ctx.base}${path}`);
      assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    }
  });

  it('serves the app shell with caching headers and gzip', async () => {
    const res = await fetch(`${ctx.base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(await res.text(), /<html lang="en">/);

    const etag = res.headers.get('etag');
    const cached = await fetch(`${ctx.base}/`, { headers: { 'if-none-match': etag } });
    assert.equal(cached.status, 304);

    const { hostname, port } = new URL(ctx.base);
    const encoding = await new Promise((resolve) => {
      request(
        { hostname, port, path: '/styles.css', headers: { 'accept-encoding': 'gzip' } },
        (r) => {
          r.resume();
          resolve(r.headers['content-encoding']);
        },
      ).end();
    });
    assert.equal(encoding, 'gzip');
  });

  it('blocks path traversal and unknown files', async () => {
    assert.equal(await rawGet(ctx.base, '/../server.js'), 404);
    assert.equal(await rawGet(ctx.base, '/%2e%2e/package.json'), 404);
    assert.equal(await rawGet(ctx.base, '/.env'), 404);
  });

  it('returns 404 / 405 for unknown API routes and wrong methods', async () => {
    assert.equal((await fetch(`${ctx.base}/api/nope`)).status, 404);
    const res = await fetch(`${ctx.base}/api/plan`);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
    assert.equal((await post(ctx.base, '/', {})).status, 405);
  });

  it('GET /api/geocode validates and returns places', async () => {
    const res = await fetch(`${ctx.base}/api/geocode?q=Gurugram`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).results[0].name, 'Gurugram');
    assert.equal((await fetch(`${ctx.base}/api/geocode?q=%3Cscript%3E`)).status, 400);
    assert.equal((await fetch(`${ctx.base}/api/geocode`)).status, 400);
  });

  it('GET /api/air-quality returns data plus assessment', async () => {
    const res = await fetch(`${ctx.base}/api/air-quality?lat=28.46&lon=77.03&standard=in`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.air.current.pm2_5, 180);
    assert.equal(body.assessment.aqi.category, 'Very Poor');
    assert.ok(body.assessment.bestWindow);
    assert.equal((await fetch(`${ctx.base}/api/air-quality?lat=100&lon=0`)).status, 400);
  });

  it('POST /api/plan builds a rule-based plan', async () => {
    const res = await post(ctx.base, '/api/plan', { profile: rawProfile() });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.equal(body.plan.source, 'rules');
    assert.ok(body.recommendations.some((r) => r.id === 'unsafe-heating'));
    assert.ok(body.plan.routine.length >= 4);
    assert.equal(body.location.name, 'Gurugram, Haryana, India');
  });

  it('POST /api/plan rejects bad input with field-level details', async () => {
    const res = await post(ctx.base, '/api/plan', {
      profile: rawProfile({ commute: { mode: 'rocket' } }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'BAD_REQUEST');
    assert.equal(body.error.details[0].field, 'commute.mode');

    assert.equal((await post(ctx.base, '/api/plan', '{oops')).status, 400);
    assert.equal((await post(ctx.base, '/api/plan', '')).status, 400);
    assert.equal(
      (await post(ctx.base, '/api/plan', {}, { 'content-type': 'text/plain' })).status,
      415,
    );
    assert.equal(
      (await post(ctx.base, '/api/plan', { profile: rawProfile(), pad: 'x'.repeat(20_000) }))
        .status,
      413,
    );
  });

  it('POST /api/chat answers with the rule engine', async () => {
    const res = await post(ctx.base, '/api/chat', {
      profile: rawProfile(),
      message: 'What mask should my kids wear?',
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.source, 'rules');
    assert.match(body.answer, /AQI/);
    assert.equal(
      (await post(ctx.base, '/api/chat', { profile: rawProfile(), message: '' })).status,
      400,
    );
    assert.equal((await post(ctx.base, '/api/chat', [1])).status, 400);
  });

  it('compresses large JSON responses when requested', async () => {
    const { hostname, port } = new URL(ctx.base);
    const payload = JSON.stringify({ profile: rawProfile() });
    const { encoding, body } = await new Promise((resolve, reject) => {
      const req = request(
        {
          hostname,
          port,
          path: '/api/plan',
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'accept-encoding': 'gzip',
            'content-length': Buffer.byteLength(payload),
          },
        },
        (r) => {
          const chunks = [];
          r.on('data', (c) => chunks.push(c));
          r.on('end', () =>
            resolve({ encoding: r.headers['content-encoding'], body: Buffer.concat(chunks) }),
          );
        },
      );
      req.on('error', reject);
      req.end(payload);
    });
    assert.equal(encoding, 'gzip');
    assert.ok(JSON.parse(gunzipSync(body).toString()).recommendations);
  });
});

describe('HTTP API (AI enabled)', () => {
  it('uses Gemini for the plan without exposing the key', async () => {
    const ctx = await start({ GEMINI_API_KEY: 'test-key' });
    try {
      const res = await post(ctx.base, '/api/plan', { profile: rawProfile() });
      const text = await res.text();
      const body = JSON.parse(text);
      assert.equal(body.plan.source, 'gemini');
      assert.equal(body.plan.summary, 'Gemini summary');
      assert.ok(!text.includes('test-key'));
      const health = await (await fetch(`${ctx.base}/api/health`)).json();
      assert.equal(health.aiEnabled, true);
    } finally {
      ctx.server.close();
    }
  });

  it('falls back gracefully when Gemini returns garbage', async () => {
    const ctx = await start({ GEMINI_API_KEY: 'k' }, defaultFetch('this is not json'));
    try {
      const body = await (await post(ctx.base, '/api/plan', { profile: rawProfile() })).json();
      assert.equal(body.plan.source, 'rules');
      assert.ok(body.plan.notice);
    } finally {
      ctx.server.close();
    }
  });
});

describe('HTTP API resilience', () => {
  it('returns 502 with a friendly message when air data is unavailable', async () => {
    const ctx = await start(
      {},
      mockFetch({ 'air-quality-api.open-meteo.com': () => jsonResponse({}, 503) }),
    );
    try {
      const res = await post(ctx.base, '/api/plan', { profile: rawProfile() });
      assert.equal(res.status, 502);
      const body = await res.json();
      assert.equal(body.error.code, 'UPSTREAM_ERROR');
      assert.equal(body.error.details, undefined, 'no upstream internals leaked');
    } finally {
      ctx.server.close();
    }
  });

  it('rate-limits AI endpoints per client', async () => {
    const ctx = await start({ AI_RATE_LIMIT_PER_MINUTE: '2' });
    try {
      const statuses = [];
      for (let i = 0; i < 3; i += 1) {
        statuses.push((await post(ctx.base, '/api/plan', { profile: rawProfile() })).status);
      }
      assert.deepEqual(statuses, [200, 200, 429]);
      const limited = await post(ctx.base, '/api/plan', { profile: rawProfile() });
      assert.ok(Number(limited.headers.get('retry-after')) >= 1);
    } finally {
      ctx.server.close();
    }
  });

  it('only trusts X-Forwarded-For when configured', async () => {
    const ctx = await start({ RATE_LIMIT_PER_MINUTE: '1' });
    try {
      assert.equal(
        (await fetch(`${ctx.base}/api/health`, { headers: { 'x-forwarded-for': '1.1.1.1' } }))
          .status,
        200,
      );
      // Spoofing a different XFF must not bypass the limit when the proxy is not trusted.
      assert.equal(
        (await fetch(`${ctx.base}/api/health`, { headers: { 'x-forwarded-for': '2.2.2.2' } }))
          .status,
        429,
      );
    } finally {
      ctx.server.close();
    }

    const trusted = await start({ RATE_LIMIT_PER_MINUTE: '1', TRUST_PROXY: 'true' });
    try {
      assert.equal(
        (await fetch(`${trusted.base}/api/health`, { headers: { 'x-forwarded-for': '1.1.1.1' } }))
          .status,
        200,
      );
      assert.equal(
        (await fetch(`${trusted.base}/api/health`, { headers: { 'x-forwarded-for': '2.2.2.2' } }))
          .status,
        200,
      );
    } finally {
      trusted.server.close();
    }
  });
});
