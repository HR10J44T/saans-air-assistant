import { AppError } from '../utils/errors.js';

/**
 * Fixed-window, per-key rate limiter kept in memory. Adequate for a single Cloud Run
 * instance; for multi-instance deployments a shared store (e.g. Redis) would be needed.
 *
 * @param {{ windowMs: number, max: number, now?: () => number, maxKeys?: number }} options
 */
export function createRateLimiter({ windowMs, max, now = Date.now, maxKeys = 10_000 }) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const hits = new Map();

  function prune(at = now()) {
    for (const [key, entry] of hits) if (at >= entry.resetAt) hits.delete(key);
  }

  /** @param {string} key */
  function check(key) {
    const at = now();
    let entry = hits.get(key);
    if (!entry || at >= entry.resetAt) {
      if (hits.size >= maxKeys) prune(at);
      entry = { count: 0, resetAt: at + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    return {
      allowed: entry.count <= max,
      limit: max,
      remaining: Math.max(0, max - entry.count),
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - at) / 1000)),
    };
  }

  return {
    check,
    prune,
    get size() {
      return hits.size;
    },
  };
}

/**
 * Check a limiter for `key`, set standard RateLimit headers, and throw 429 when exceeded.
 * @param {ReturnType<typeof createRateLimiter>} limiter
 * @param {string} key
 * @param {import('node:http').ServerResponse} res
 */
export function enforceRateLimit(limiter, key, res) {
  const result = limiter.check(key);
  res.setHeader('ratelimit-limit', result.limit);
  res.setHeader('ratelimit-remaining', result.remaining);
  if (!result.allowed) {
    res.setHeader('retry-after', result.retryAfterSeconds);
    throw new AppError(
      429,
      'RATE_LIMITED',
      'Too many requests. Please wait a moment and try again.',
    );
  }
}
