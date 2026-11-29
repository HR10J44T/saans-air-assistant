import { TtlCache } from '../utils/cache.js';
import { fetchJson } from './http.js';

export const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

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
  async function load(query) {
    const url = new URL(baseUrl);
    url.search = new URLSearchParams({
      name: query,
      count: '5',
      language: 'en',
      format: 'json',
    }).toString();
    const data = await fetchJson(fetchImpl, url, { timeoutMs, label: 'Location search' });
    const results = Array.isArray(data?.results) ? data.results : [];
    return results
      .filter(
        (r) =>
          Number.isFinite(r?.latitude) &&
          Number.isFinite(r?.longitude) &&
          typeof r?.name === 'string',
      )
      .map((r) => ({
        name: r.name,
        region: typeof r.admin1 === 'string' ? r.admin1 : '',
        country: typeof r.country === 'string' ? r.country : '',
        lat: r.latitude,
        lon: r.longitude,
      }));
  }

  return {
    /** @param {string} query already validated */
    search(query) {
      return cache.getOrLoad(query.toLowerCase(), () => load(query));
    },
  };
}
