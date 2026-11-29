import { LEVEL } from './aqi.js';
import { inhaledDoseUg } from './exposure.js';

/**
 * Indicative per-passenger factors for urban travel (India-leaning defaults).
 *  - co2GPerKm: lifecycle-free tailpipe/grid CO₂ in grams per passenger-km
 *  - pm25MgPerKm: tailpipe PM2.5 in mg per passenger-km (non-exhaust dust not included)
 *  - speedKmh: typical door-to-door urban speed, used to estimate time spent travelling
 *  - exposureFactor: in-transit PM2.5 relative to ambient (closed car < 1, open road > 1)
 *  - activity: breathing-rate class while travelling
 * Values are approximations for comparing options, not measurements (see README).
 */
/**
 * @typedef {{ label: string, co2GPerKm: number, pm25MgPerKm: number, speedKmh: number,
 *   exposureFactor: number, activity: import('./exposure.js').Activity }} CommuteMode
 */

/** @type {Readonly<Record<'car_petrol'|'car_diesel'|'car_ev'|'two_wheeler'|'auto_cng'|'bus'|'metro'|'bicycle'|'walk'|'work_from_home', CommuteMode>>} */
export const COMMUTE_MODES = Object.freeze({
  car_petrol: {
    label: 'Petrol car',
    co2GPerKm: 170,
    pm25MgPerKm: 4,
    speedKmh: 22,
    exposureFactor: 0.7,
    activity: 'rest',
  },
  car_diesel: {
    label: 'Diesel car',
    co2GPerKm: 180,
    pm25MgPerKm: 30,
    speedKmh: 22,
    exposureFactor: 0.7,
    activity: 'rest',
  },
  car_ev: {
    label: 'Electric car',
    co2GPerKm: 100,
    pm25MgPerKm: 0,
    speedKmh: 22,
    exposureFactor: 0.7,
    activity: 'rest',
  },
  two_wheeler: {
    label: 'Motorbike / scooter',
    co2GPerKm: 50,
    pm25MgPerKm: 10,
    speedKmh: 25,
    exposureFactor: 1.2,
    activity: 'rest',
  },
  auto_cng: {
    label: 'CNG auto-rickshaw',
    co2GPerKm: 60,
    pm25MgPerKm: 3,
    speedKmh: 20,
    exposureFactor: 1.2,
    activity: 'rest',
  },
  bus: {
    label: 'Bus',
    co2GPerKm: 30,
    pm25MgPerKm: 3,
    speedKmh: 16,
    exposureFactor: 0.9,
    activity: 'rest',
  },
  metro: {
    label: 'Metro / train',
    co2GPerKm: 25,
    pm25MgPerKm: 0,
    speedKmh: 32,
    exposureFactor: 0.6,
    activity: 'rest',
  },
  bicycle: {
    label: 'Bicycle',
    co2GPerKm: 0,
    pm25MgPerKm: 0,
    speedKmh: 13,
    exposureFactor: 1.0,
    activity: 'cycling',
  },
  walk: {
    label: 'Walking',
    co2GPerKm: 0,
    pm25MgPerKm: 0,
    speedKmh: 4.5,
    exposureFactor: 1.0,
    activity: 'walking',
  },
  work_from_home: {
    label: 'Work / study from home',
    co2GPerKm: 0,
    pm25MgPerKm: 0,
    speedKmh: 0,
    exposureFactor: 0,
    activity: 'rest',
  },
});

/** @type {readonly import('../types.js').CommuteModeId[]} */
export const HIGH_EMISSION_MODES = Object.freeze([
  'car_petrol',
  'car_diesel',
  'car_ev',
  'two_wheeler',
  'auto_cng',
]);
/** @type {readonly import('../types.js').CommuteModeId[]} */
export const OPEN_AIR_MODES = Object.freeze(['two_wheeler', 'auto_cng', 'bicycle', 'walk']);
/** @type {readonly import('../types.js').CommuteModeId[]} */
export const CAR_MODES = Object.freeze(['car_petrol', 'car_diesel', 'car_ev']);

/** @param {number} n */
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Weekly footprint and personal exposure of a commute (round trip).
 * @param {{ mode: keyof typeof COMMUTE_MODES, distanceKm: number, daysPerWeek: number }} commute
 * @param {number} ambientPm25 µg/m³
 */
export function weeklyCommute({ mode, distanceKm, daysPerWeek }, ambientPm25) {
  const spec = COMMUTE_MODES[mode];
  if (!spec) throw new RangeError(`Unknown commute mode: ${mode}`);
  const weeklyKm = mode === 'work_from_home' ? 0 : distanceKm * 2 * daysPerWeek;
  const weeklyHours = spec.speedKmh > 0 ? weeklyKm / spec.speedKmh : 0;
  return {
    mode,
    label: spec.label,
    weeklyKm: round1(weeklyKm),
    weeklyHours: round1(weeklyHours),
    co2Kg: round1((weeklyKm * spec.co2GPerKm) / 1000),
    tailpipePm25G: round1((weeklyKm * spec.pm25MgPerKm) / 1000),
    inhaledPm25Ug: Math.round(
      inhaledDoseUg(ambientPm25 * spec.exposureFactor, spec.activity, weeklyHours),
    ),
  };
}

/**
 * Choose a lower-emission alternative for a commute, aware of smog severity:
 * on Unhealthy+ days (level ≥ 3) active travel raises the inhaled dose, so enclosed
 * public transport is preferred over cycling/walking for anything but very short trips.
 *
 * @param {keyof typeof COMMUTE_MODES} mode
 * @param {number} distanceKm one way
 * @param {number} level AQI level 0–5
 * @returns {keyof typeof COMMUTE_MODES | null}
 */
export function suggestAlternative(mode, distanceKm, level) {
  if (!HIGH_EMISSION_MODES.includes(mode) || distanceKm <= 0) return null;
  if (distanceKm <= 1.5) return 'walk';
  if (level >= LEVEL.UNHEALTHY) return 'metro';
  if (distanceKm <= 6) return 'bicycle';
  return 'metro';
}

/**
 * Compare current commute with an alternative.
 * @param {{ mode: keyof typeof COMMUTE_MODES, distanceKm: number, daysPerWeek: number }} commute
 * @param {keyof typeof COMMUTE_MODES} alternative
 * @param {number} ambientPm25
 */
export function compareCommute(commute, alternative, ambientPm25) {
  const current = weeklyCommute(commute, ambientPm25);
  const alt = weeklyCommute({ ...commute, mode: alternative }, ambientPm25);
  return {
    current,
    alternative: alt,
    co2SavedKg: round1(current.co2Kg - alt.co2Kg),
    co2SavedKgPerYear: Math.round((current.co2Kg - alt.co2Kg) * 52),
    tailpipePm25SavedG: round1(current.tailpipePm25G - alt.tailpipePm25G),
    inhaledChangeUg: alt.inhaledPm25Ug - current.inhaledPm25Ug,
  };
}
