import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadConfig } from '../src/config.js';
import { createRateLimiter } from '../src/http/rateLimit.js';
import { TtlCache } from '../src/utils/cache.js';
import { createLogger } from '../src/utils/logger.js';

describe('TtlCache', () => {
  it('expires entries after the TTL', () => {
    let now = 0;
    const cache = new TtlCache({ ttlMs: 100, now: () => now });
    cache.set('a', 1);
    assert.equal(cache.get('a'), 1);
    now = 100;
    assert.equal(cache.get('a'), undefined);
  });

  it('evicts the least recently used entry', () => {
    const cache = new TtlCache({ ttlMs: 1000, maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.get('a'), 1);
    assert.equal(cache.size, 2);
  });

  it('de-duplicates concurrent loads and does not cache failures', async () => {
    const cache = new TtlCache({ ttlMs: 1000 });
    let calls = 0;
    const loader = async () => {
      calls += 1;
      return 'v';
    };
    const [a, b] = await Promise.all([cache.getOrLoad('k', loader), cache.getOrLoad('k', loader)]);
    assert.deepEqual([a, b, calls], ['v', 'v', 1]);

    await assert.rejects(
      cache.getOrLoad('bad', async () => {
        throw new Error('boom');
      }),
      /boom/,
    );
    assert.equal(await cache.getOrLoad('bad', async () => 'ok'), 'ok');
  });

  it('rejects invalid TTL', () => {
    assert.throws(() => new TtlCache({ ttlMs: 0 }), RangeError);
  });
});

describe('rate limiter', () => {
  it('allows up to max per window, then blocks until reset', () => {
    let now = 0;
    const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => now });
    assert.equal(limiter.check('ip').allowed, true);
    assert.equal(limiter.check('ip').allowed, true);
    const blocked = limiter.check('ip');
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 1);
    assert.equal(limiter.check('other').allowed, true, 'keys are independent');
    now = 1000;
    assert.equal(limiter.check('ip').allowed, true);
  });

  it('prunes expired keys', () => {
    let now = 0;
    const limiter = createRateLimiter({ windowMs: 10, max: 1, now: () => now });
    limiter.check('a');
    limiter.check('b');
    now = 20;
    limiter.prune();
    assert.equal(limiter.size, 0);
  });
});

describe('config', () => {
  it('uses safe defaults', () => {
    const c = loadConfig({});
    assert.equal(c.port, 8080);
    assert.equal(c.geminiApiKey, '');
    assert.equal(c.geminiModel, 'gemini-2.5-flash');
    assert.equal(c.trustProxy, false);
  });

  it('parses and bounds values, and rejects unsafe model names', () => {
    const c = loadConfig({
      PORT: '3000',
      GEMINI_API_KEY: ' key ',
      GEMINI_MODEL: '../../evil',
      RATE_LIMIT_PER_MINUTE: '-5',
      TRUST_PROXY: 'true',
    });
    assert.equal(c.port, 3000);
    assert.equal(c.geminiApiKey, 'key');
    assert.equal(c.geminiModel, 'gemini-2.5-flash');
    assert.equal(c.rateLimitPerMinute, 60);
    assert.equal(c.trustProxy, true);
    assert.ok(Object.isFrozen(c));
  });
});

describe('logger', () => {
  it('writes structured JSON at or above the threshold', () => {
    const lines = [];
    const logger = createLogger({ level: 'warn', sink: (l) => lines.push(l) });
    logger.info('hidden');
    logger.warn('shown', { code: 'X' });
    assert.equal(lines.length, 1);
    const entry = JSON.parse(lines[0]);
    assert.equal(entry.severity, 'WARN');
    assert.equal(entry.code, 'X');
  });
});
