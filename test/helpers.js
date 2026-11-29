import { validateProfile } from '../src/domain/validation.js';

/**
 * Build an Open-Meteo-shaped air quality response.
 * PM2.5 follows a winter-smog-like daily cycle: lowest mid-afternoon, highest early morning.
 * @param {{ pm25?: number, startHour?: number, hours?: number, amplitude?: number }} [options]
 */
export function openMeteoFixture({ pm25 = 180, startHour = 10, hours = 72, amplitude = 70 } = {}) {
  const time = [];
  const pm2_5 = [];
  const pm10 = [];
  const start = Date.UTC(2026, 10, 29, startHour);
  for (let i = -2; i < hours; i += 1) {
    const t = new Date(start + i * 3_600_000);
    const hour = t.getUTCHours();
    const value =
      Math.round((pm25 - amplitude * Math.sin(((hour - 9) / 24) * 2 * Math.PI)) * 10) / 10;
    time.push(t.toISOString().slice(0, 16));
    pm2_5.push(Math.max(1, value));
    pm10.push(Math.round(Math.max(1, value) * 1.6));
  }
  return {
    timezone: 'Asia/Kolkata',
    current: {
      time: new Date(start).toISOString().slice(0, 16),
      pm2_5: pm25,
      pm10: Math.round(pm25 * 1.6),
      nitrogen_dioxide: 62.1,
      ozone: 18.4,
      carbon_monoxide: 1450,
      sulphur_dioxide: 14.2,
    },
    hourly: { time, pm2_5, pm10 },
  };
}

export const geocodeFixture = {
  results: [
    {
      name: 'Gurugram',
      admin1: 'Haryana',
      country: 'India',
      latitude: 28.4595,
      longitude: 77.0266,
    },
    { name: 'Gurgaon Rural', country: 'India', latitude: 28.3, longitude: 76.9 },
    { name: 'broken', latitude: 'x', longitude: 1 },
  ],
};

/** Minimal Response-like object. */
export const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Gemini generateContent response wrapping `text`. */
export const geminiResponse = (text) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
});

/**
 * Fetch mock that routes by hostname and records calls.
 * @param {Record<string, (url: URL, init?: RequestInit) => Response | Promise<Response>>} routes
 */
export function mockFetch(routes) {
  const calls = [];
  const fn = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const handler = routes[url.hostname];
    if (!handler) throw new TypeError(`fetch failed: no mock for ${url.hostname}`);
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

/** A valid, fully specified raw profile (as the browser would send it). */
export const rawProfile = (overrides = {}) => ({
  location: { name: 'Gurugram, Haryana, India', lat: 28.4595, lon: 77.0266 },
  standard: 'in',
  household: { children: true, elderly: false, respiratory: true, heart: false, pregnant: false },
  commute: { mode: 'car_diesel', distanceKm: 12, daysPerWeek: 5 },
  home: {
    cookingFuel: 'lpg',
    heating: 'coal',
    hasAirPurifier: false,
    smokingIndoors: false,
    roomAreaM2: 12,
  },
  exerciseTime: 'morning',
  ...overrides,
});

export const profile = (overrides) => validateProfile(rawProfile(overrides));
