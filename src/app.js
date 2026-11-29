import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { createGeminiClient } from './ai/gemini.js';
import { assessAir } from './domain/assessment.js';
import { validateChatMessage, validateCoordinates, validatePlaceQuery, validateProfile, validateStandard } from './domain/validation.js';
import { readJsonBody } from './http/body.js';
import { createRateLimiter } from './http/rateLimit.js';
import { applySecurityHeaders, clientIp } from './http/security.js';
import { loadStaticAssets, serveStatic } from './http/static.js';
import { createAdvisor } from './services/advisor.js';
import { createAirQualityService } from './services/airQuality.js';
import { createGeocodingService } from './services/geocoding.js';
import { AppError, badRequest } from './utils/errors.js';
import { createLogger } from './utils/logger.js';

export const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const GZIP_THRESHOLD_BYTES = 1024;

/**
 * Send a JSON response, gzip-compressed when the client supports it and it is worth it.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} payload
 */
function sendJson(req, res, status, payload) {
  let body = Buffer.from(JSON.stringify(payload));
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding' };
  if (body.length > GZIP_THRESHOLD_BYTES && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    body = gzipSync(body);
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = body.length;
  res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : body);
}

/**
 * Build the HTTP application. All external dependencies are injectable for testing.
 * @param {{ config: ReturnType<typeof import('./config.js').loadConfig>, logger?: ReturnType<typeof createLogger>,
 *   fetchImpl?: typeof fetch, publicDir?: string }} options
 */
export function createApp({
  config,
  logger = createLogger({ level: config.logLevel }),
  fetchImpl = globalThis.fetch,
  publicDir = DEFAULT_PUBLIC_DIR,
}) {
  const assets = loadStaticAssets(publicDir);
  const airQuality = createAirQualityService({ fetchImpl, timeoutMs: config.upstreamTimeoutMs });
  const geocoder = createGeocodingService({ fetchImpl, timeoutMs: config.upstreamTimeoutMs });
  const gemini = createGeminiClient({ apiKey: config.geminiApiKey, model: config.geminiModel, fetchImpl, timeoutMs: config.aiTimeoutMs });
  const advisor = createAdvisor({ airQuality, gemini, logger });
  const apiLimiter = createRateLimiter({ windowMs: 60_000, max: config.rateLimitPerMinute });
  const aiLimiter = createRateLimiter({ windowMs: 60_000, max: config.aiRateLimitPerMinute });
  const startedAt = Date.now();

  /** Enforce a limiter and set standard RateLimit headers; throws 429 when exceeded. */
  function enforce(limiter, key, res) {
    const result = limiter.check(key);
    res.setHeader('ratelimit-limit', result.limit);
    res.setHeader('ratelimit-remaining', result.remaining);
    if (!result.allowed) {
      res.setHeader('retry-after', result.retryAfterSeconds);
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment and try again.');
    }
  }

  /** @type {Record<string, (ctx: { req: any, res: any, url: URL, ip: string }) => Promise<void> | void>} */
  const routes = {
    'GET /api/health': ({ req, res }) =>
      sendJson(req, res, 200, { status: 'ok', aiEnabled: gemini.enabled, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) }),

    'GET /api/geocode': async ({ req, res, url }) => {
      const query = validatePlaceQuery(url.searchParams.get('q') ?? undefined);
      sendJson(req, res, 200, { results: await geocoder.search(query) });
    },

    'GET /api/air-quality': async ({ req, res, url }) => {
      const { lat, lon } = validateCoordinates(url.searchParams.get('lat') ?? undefined, url.searchParams.get('lon') ?? undefined);
      const standard = validateStandard(url.searchParams.get('standard') ?? undefined);
      const air = await airQuality.get(lat, lon);
      sendJson(req, res, 200, { air, assessment: assessAir(air, standard) });
    },

    'POST /api/plan': async ({ req, res, ip }) => {
      enforce(aiLimiter, ip, res);
      const body = await readJsonBody(req);
      const profile = validateProfile(body?.profile);
      sendJson(req, res, 200, await advisor.buildPlan(profile));
    },

    'POST /api/chat': async ({ req, res, ip }) => {
      enforce(aiLimiter, ip, res);
      const body = await readJsonBody(req);
      if (body === null || typeof body !== 'object') throw badRequest('Request body must be a JSON object.');
      const profile = validateProfile(body.profile);
      const message = validateChatMessage(body.message);
      sendJson(req, res, 200, await advisor.answer(profile, message));
    },
  };
  const apiPaths = new Set(Object.keys(routes).map((key) => key.split(' ')[1]));

  function sendError(req, res, err) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (err instanceof AppError) {
      if (err.status >= 500) logger.warn('upstream or server error', { code: err.code, status: err.status });
      sendJson(req, res, err.status, {
        error: { code: err.code, message: err.message, ...(err.details && err.status < 500 ? { details: err.details } : {}) },
      });
      return;
    }
    logger.error('unhandled error', { error: err?.message, stack: err?.stack });
    sendJson(req, res, 500, { error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } });
  }

  async function handle(req, res) {
    applySecurityHeaders(res);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const start = performance.now();
    res.on('finish', () => {
      logger.info('request', {
        method: req.method,
        path: url.pathname,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - start),
      });
    });

    if (url.pathname.startsWith('/api/')) {
      const ip = clientIp(req, config.trustProxy);
      enforce(apiLimiter, ip, res);
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      const route = routes[`${method} ${url.pathname}`];
      if (!route) {
        if (apiPaths.has(url.pathname)) {
          const allowed = Object.keys(routes)
            .filter((k) => k.endsWith(` ${url.pathname}`))
            .map((k) => k.split(' ')[0]);
          res.setHeader('allow', allowed.join(', '));
          throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
        }
        throw new AppError(404, 'NOT_FOUND', 'API endpoint not found.');
      }
      await route({ req, res, url, ip });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('allow', 'GET, HEAD');
      throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
    }
    if (!serveStatic(req, res, url.pathname, assets)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => sendError(req, res, err));
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 60_000;
  server.keepAliveTimeout = 5_000;

  const pruneTimer = setInterval(() => {
    apiLimiter.prune();
    aiLimiter.prune();
  }, 60_000);
  pruneTimer.unref();
  server.on('close', () => clearInterval(pruneTimer));

  return { server, aiEnabled: gemini.enabled };
}
