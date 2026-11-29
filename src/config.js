/**
 * Centralised, validated configuration read from environment variables.
 * Secrets (GEMINI_API_KEY) are only ever read here and never logged.
 */

/**
 * Parse an integer environment variable, falling back when missing or out of range.
 * @param {string | undefined} raw
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 */
const intInRange = (raw, fallback, min, max) => {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

const LOG_LEVELS = Object.freeze(['debug', 'info', 'warn', 'error', 'silent']);
const MODEL_NAME = /^[a-z0-9][a-z0-9.\-]{1,63}$/;

/** @param {NodeJS.ProcessEnv} [env] */
export function loadConfig(env = process.env) {
  const model = (env.GEMINI_MODEL ?? '').trim();
  return Object.freeze({
    port: intInRange(env.PORT, 8080, 1, 65535),
    host: (env.HOST ?? '').trim() || '0.0.0.0',
    logLevel: LOG_LEVELS.find((level) => level === env.LOG_LEVEL) ?? 'info',
    geminiApiKey: (env.GEMINI_API_KEY ?? '').trim(),
    geminiModel: MODEL_NAME.test(model) ? model : 'gemini-2.5-flash',
    trustProxy: env.TRUST_PROXY === 'true',
    upstreamTimeoutMs: intInRange(env.UPSTREAM_TIMEOUT_MS, 8000, 1000, 30_000),
    aiTimeoutMs: intInRange(env.AI_TIMEOUT_MS, 20_000, 2000, 60_000),
    rateLimitPerMinute: intInRange(env.RATE_LIMIT_PER_MINUTE, 60, 1, 10_000),
    aiRateLimitPerMinute: intInRange(env.AI_RATE_LIMIT_PER_MINUTE, 10, 1, 1000),
  });
}
