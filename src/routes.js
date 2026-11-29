import { assessAir } from './domain/assessment.js';
import {
  validateChatMessage,
  validateCoordinates,
  validatePlaceQuery,
  validateProfile,
  validateStandard,
} from './domain/validation.js';
import { readJsonBody } from './http/body.js';
import { enforceRateLimit } from './http/rateLimit.js';
import { sendJson } from './http/respond.js';
import { badRequest } from './utils/errors.js';

/**
 * @typedef {{ req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse,
 *   url: URL, ip: string }} RouteContext
 * @typedef {(ctx: RouteContext) => Promise<void> | void} RouteHandler
 */

/**
 * API route table, keyed by "METHOD /path". Every handler validates its input with the
 * domain validators before touching any service.
 *
 * @param {{ airQuality: { get: (lat: number, lon: number) => Promise<any> },
 *   geocoder: { search: (q: string) => Promise<any[]> },
 *   advisor: ReturnType<typeof import('./services/advisor.js').createAdvisor>,
 *   aiLimiter: ReturnType<typeof import('./http/rateLimit.js').createRateLimiter>,
 *   aiEnabled: boolean, startedAt: number }} deps
 * @returns {Record<string, RouteHandler>}
 */
export function createRoutes({ airQuality, geocoder, advisor, aiLimiter, aiEnabled, startedAt }) {
  return {
    'GET /api/health': ({ req, res }) => {
      const uptimeSeconds = Math.round((Date.now() - startedAt) / 1000);
      sendJson(req, res, 200, { status: 'ok', aiEnabled, uptimeSeconds });
    },

    'GET /api/geocode': async ({ req, res, url }) => {
      const query = validatePlaceQuery(url.searchParams.get('q') ?? undefined);
      sendJson(req, res, 200, { results: await geocoder.search(query) });
    },

    'GET /api/air-quality': async ({ req, res, url }) => {
      const params = url.searchParams;
      const { lat, lon } = validateCoordinates(
        params.get('lat') ?? undefined,
        params.get('lon') ?? undefined,
      );
      const standard = validateStandard(params.get('standard') ?? undefined);
      const air = await airQuality.get(lat, lon);
      sendJson(req, res, 200, { air, assessment: assessAir(air, standard) });
    },

    'POST /api/plan': async ({ req, res, ip }) => {
      enforceRateLimit(aiLimiter, ip, res);
      const body = await readJsonBody(req);
      const profile = validateProfile(body?.profile);
      sendJson(req, res, 200, await advisor.buildPlan(profile));
    },

    'POST /api/chat': async ({ req, res, ip }) => {
      enforceRateLimit(aiLimiter, ip, res);
      const body = await readJsonBody(req);
      if (body === null || typeof body !== 'object') {
        throw badRequest('Request body must be a JSON object.');
      }
      const profile = validateProfile(body.profile);
      const message = validateChatMessage(body.message);
      sendJson(req, res, 200, await advisor.answer(profile, message));
    },
  };
}

/**
 * Methods registered for a path, e.g. ["POST"] for "/api/plan"; empty if the path is unknown.
 * @param {Record<string, RouteHandler>} routes
 * @param {string} pathname
 */
export function allowedMethods(routes, pathname) {
  return Object.keys(routes)
    .filter((key) => key.endsWith(` ${pathname}`))
    .map((key) => key.split(' ')[0]);
}
