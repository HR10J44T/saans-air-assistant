import { AppError } from '../utils/errors.js';
import { TtlCache } from '../utils/cache.js';
import { fetchJson } from './http.js';

export const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';

const CURRENT_VARS = Object.freeze({
  pm2_5: 'pm2_5',
  pm10: 'pm10',
  no2: 'nitrogen_dioxide',
  o3: 'ozone',
  co: 'carbon_monoxide',
  so2: 'sulphur_dioxide',
});

/**
 * @typedef {{ time: string, pm2_5: number, pm10: number|null, no2: number|null, o3: number|null,
 *   co: number|null, so2: number|null }} CurrentAir
 * @typedef {{ time: string, pm2_5: number, pm10: number|null }} HourlyAir
 * @typedef {{ timezone: string, current: CurrentAir, hourly: HourlyAir[], source: string }} AirData
 */

/**
 * @param {unknown} v
 * @returns {number | null}
 */
const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Convert an Open-Meteo air-quality response into the app's internal shape.
 * Keeps at most 48 hourly points starting from the current hour.
 * @param {any} data
 * @returns {AirData}
 */
export function normalizeAirQuality(data) {
  const current = data?.current;
  if (!current || typeof current.time !== 'string' || numOrNull(current.pm2_5) === null) {
    throw new AppError(
      502,
      'UPSTREAM_INVALID',
      'Air quality data is not available for this location.',
    );
  }

  const times = Array.isArray(data.hourly?.time) ? data.hourly.time : [];
  const pm25 = Array.isArray(data.hourly?.pm2_5) ? data.hourly.pm2_5 : [];
  const pm10 = Array.isArray(data.hourly?.pm10) ? data.hourly.pm10 : [];
  const currentHour = current.time.slice(0, 13);

  const hourly = [];
  for (let i = 0; i < times.length && hourly.length < 48; i += 1) {
    const time = times[i];
    if (typeof time !== 'string' || time.slice(0, 13) < currentHour) continue;
    const value = numOrNull(pm25[i]);
    if (value === null) continue;
    hourly.push({ time, pm2_5: value, pm10: numOrNull(pm10[i]) });
  }

  return {
    timezone: typeof data.timezone === 'string' ? data.timezone : 'UTC',
    current: /** @type {CurrentAir} */ ({
      time: current.time,
      ...Object.fromEntries(
        Object.entries(CURRENT_VARS).map(([key, upstream]) => [key, numOrNull(current[upstream])]),
      ),
    }),
    hourly,
    source: 'Open-Meteo Air Quality API (CAMS)',
  };
}

/**
 * Air-quality client with a 10-minute cache keyed by ~1 km grid cell.
 * @param {{ fetchImpl?: typeof fetch, baseUrl?: string, timeoutMs?: number, cache?: TtlCache }} [options]
 */
export function createAirQualityService({
  fetchImpl = globalThis.fetch,
  baseUrl = AIR_QUALITY_URL,
  timeoutMs = 8000,
  cache = new TtlCache({ ttlMs: 10 * 60_000, maxEntries: 1000 }),
} = {}) {
  /**
   * @param {number} lat
   * @param {number} lon
   * @returns {Promise<AirData>}
   */
  async function load(lat, lon) {
    const url = new URL(baseUrl);
    url.search = new URLSearchParams({
      latitude: lat.toFixed(2),
      longitude: lon.toFixed(2),
      current: Object.values(CURRENT_VARS).join(','),
      hourly: 'pm2_5,pm10',
      timezone: 'auto',
      forecast_days: '3',
    }).toString();
    const data = await fetchJson(fetchImpl, url, { timeoutMs, label: 'Air quality' });
    return normalizeAirQuality(data);
  }

  return {
    /**
     * @param {number} lat
     * @param {number} lon
     * @returns {Promise<AirData>}
     */
    get(lat, lon) {
      // Rounding to 2 decimals (~1 km) improves cache hits without losing model resolution (~11 km).
      return cache.getOrLoad(`${lat.toFixed(2)},${lon.toFixed(2)}`, () => load(lat, lon));
    },
  };
}
