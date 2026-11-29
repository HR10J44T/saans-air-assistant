import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import { createGeminiClient } from './ai/gemini.js';
import { createRateLimiter, enforceRateLimit } from './http/rateLimit.js';
import { createErrorResponder } from './http/respond.js';
import { applySecurityHeaders, clientIp } from './http/security.js';
import { loadStaticAssets, serveStatic } from './http/static.js';
import { allowedMethods, createRoutes } from './routes.js';
import { createAdvisor } from './services/advisor.js';
import { createAirQualityService } from './services/airQuality.js';
import { createGeocodingService } from './services/geocoding.js';
import { AppError } from './utils/errors.js';
import { createLogger } from './utils/logger.js';

export const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

const RATE_LIMIT_WINDOW_MS = 60_000;
const SERVER_TIMEOUTS = Object.freeze({ headersMs: 15_000, requestMs: 60_000, keepAliveMs: 5_000 });

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */

/**
 * Log one structured line per request once the response has been sent.
 * Only method, path, status and duration are recorded — never bodies or query strings.
 * @param {import('./types.js').Logger} logger
 * @param {Request} req
 * @param {Response} res
 * @param {string} pathname
 */
function logRequest(logger, req, res, pathname) {
  const start = performance.now();
  res.on('finish', () => {
    logger.info('request', {
      method: req.method,
      path: pathname,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - start),
    });
  });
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
  const gemini = createGeminiClient({
    apiKey: config.geminiApiKey,
    model: config.geminiModel,
    fetchImpl,
    timeoutMs: config.aiTimeoutMs,
  });
  const advisor = createAdvisor({ airQuality, gemini, logger });
  const apiLimiter = createRateLimiter({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: config.rateLimitPerMinute,
  });
  const aiLimiter = createRateLimiter({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: config.aiRateLimitPerMinute,
  });
  const routes = createRoutes({
    airQuality,
    geocoder,
    advisor,
    aiLimiter,
    aiEnabled: gemini.enabled,
    startedAt: Date.now(),
  });
  const respondWithError = createErrorResponder(logger);

  /**
   * @param {Request} req
   * @param {Response} res
   * @param {URL} url
   */
  async function handleApi(req, res, url) {
    const ip = clientIp(req, config.trustProxy);
    enforceRateLimit(apiLimiter, ip, res);
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const route = routes[`${method} ${url.pathname}`];
    if (route) {
      await route({ req, res, url, ip });
      return;
    }
    const allowed = allowedMethods(routes, url.pathname);
    if (allowed.length === 0) throw new AppError(404, 'NOT_FOUND', 'API endpoint not found.');
    res.setHeader('allow', allowed.join(', '));
    throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }

  /**
   * @param {Request} req
   * @param {Response} res
   * @param {URL} url
   */
  function handleStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('allow', 'GET, HEAD');
      throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
    }
    if (!serveStatic(req, res, url.pathname, assets)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  }

  /**
   * @param {Request} req
   * @param {Response} res
   */
  async function handle(req, res) {
    applySecurityHeaders(res);
    const url = new URL(req.url ?? '/', 'http://localhost');
    logRequest(logger, req, res, url.pathname);
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else handleStatic(req, res, url);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => respondWithError(req, res, err));
  });
  server.headersTimeout = SERVER_TIMEOUTS.headersMs;
  server.requestTimeout = SERVER_TIMEOUTS.requestMs;
  server.keepAliveTimeout = SERVER_TIMEOUTS.keepAliveMs;

  const pruneTimer = setInterval(() => {
    apiLimiter.prune();
    aiLimiter.prune();
  }, RATE_LIMIT_WINDOW_MS);
  pruneTimer.unref();
  server.on('close', () => clearInterval(pruneTimer));

  return { server, aiEnabled: gemini.enabled };
}
