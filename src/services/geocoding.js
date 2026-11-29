import { TtlCache } from '../utils/cache.js';
import { fetchJson } from './http.js';

export const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

/** @typedef {{ name: string, region: string, country: string, lat: number, lon: number }} Place */
/** @typedef {{ name: string, latitude: number, longitude: number, admin1?: unknown, country?: unknown }} RawPlace */

/**
 * Narrow one upstream result to a usable place.
 * @param {unknown} r
 * @returns {r is RawPlace}
 */
function isRawPlace(r) {
  if (r === null || typeof r !== 'object') return false;
  const candidate = /** @type {Record<string, unknown>} */ (r);
  return (
    typeof candidate.name === 'string' &&
    Number.isFinite(candidate.latitude) &&
    Number.isFinite(candidate.longitude)
  );
}

/**
 * Place-name search backed by the Open-Meteo geocoding API (no key required).
 * @param {{ fetchImpl?: typeof fetch, baseUrl?: string, timeoutMs?: number, cache?: TtlCache }} [options]
 */
export function createGeocodingService({
  fetchImpl = globalThis.fetch,
  baseUrl = GEOCODING_URL,
  timeoutMs = 6000,
  cache = new TtlCache({ ttlMs: 24 * 60 * 60_000, maxEntries: 1000 }),
} = {}) {
  /**
   * @param {string} query
   * @returns {Promise<Place[]>}
   */
  async function load(query) {
    const url = new URL(baseUrl);
    url.search = new URLSearchParams({
      name: query,
      count: '5',
      language: 'en',
      format: 'json',
    }).toString();
    const data = await fetchJson(fetchImpl, url, { timeoutMs, label: 'Location search' });
    /** @type {unknown[]} */
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.filter(isRawPlace).map((r) => ({
      name: r.name,
      region: typeof r.admin1 === 'string' ? r.admin1 : '',
      country: typeof r.country === 'string' ? r.country : '',
      lat: r.latitude,
      lon: r.longitude,
    }));
  }

  return {
    /**
     * @param {string} query already validated
     * @returns {Promise<Place[]>}
     */
    search(query) {
      return cache.getOrLoad(query.toLowerCase(), () => load(query));
    },
  };
}
