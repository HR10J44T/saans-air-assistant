/**
 * Simple, explainable exposure models. All constants are approximations chosen to make
 * the *relative* effect of a choice understandable; they are documented in the README.
 */

/** @typedef {'rest' | 'walking' | 'cycling' | 'running'} Activity */

/** Approximate breathing (ventilation) rates in m³ of air per hour for an adult. */
export const VENTILATION_M3_PER_HOUR = Object.freeze({
  rest: 0.5,
  walking: 1.2,
  cycling: 2.0,
  running: 3.0,
});

/** WHO 2021 air quality guideline for 24-hour mean PM2.5, µg/m³. */
export const WHO_PM25_24H_GUIDELINE = 15;

/** Berkeley Earth rule of thumb: 22 µg/m³ PM2.5 for 24 h ≈ the PM2.5 from smoking one cigarette. */
export const PM25_PER_CIGARETTE_DAY = 22;

/** Typical ceiling height in metres used to turn floor area into room volume. */
export const DEFAULT_CEILING_M = 2.7;

/**
 * PM2.5 mass inhaled (µg) for a concentration, activity and duration.
 * @param {number} concentration µg/m³
 * @param {keyof typeof VENTILATION_M3_PER_HOUR} activity
 * @param {number} hours
 */
export function inhaledDoseUg(concentration, activity, hours) {
  const rate = VENTILATION_M3_PER_HOUR[activity];
  if (rate === undefined) throw new RangeError(`Unknown activity: ${activity}`);
  return Math.max(0, concentration) * rate * Math.max(0, hours);
}

/**
 * Cigarettes-per-day equivalent of breathing a PM2.5 concentration for `hours` hours.
 * @param {number} pm25 µg/m³
 * @param {number} [hours]
 */
export function cigaretteEquivalent(pm25, hours = 24) {
  return Math.round((Math.max(0, pm25) / PM25_PER_CIGARETTE_DAY) * (hours / 24) * 10) / 10;
}

/**
 * Steady-state single-zone mass-balance model of indoor PM2.5:
 *   C_in = (P·a·C_out + S/V) / (a + k + CADR/V)
 * where P = penetration factor, a = air exchange rate (1/h), k = deposition rate (1/h),
 * CADR = purifier clean air delivery rate (m³/h), S = indoor source (µg/h), V = room volume (m³).
 *
 * @param {{ outdoorPm25: number, airExchangePerHour?: number, penetration?: number,
 *   depositionPerHour?: number, cadrM3PerHour?: number, roomVolumeM3?: number,
 *   indoorSourceUgPerHour?: number }} params
 * @returns {number} µg/m³ rounded to 1 decimal
 */
export function indoorPm25({
  outdoorPm25,
  airExchangePerHour = 0.5,
  penetration = 0.8,
  depositionPerHour = 0.2,
  cadrM3PerHour = 0,
  roomVolumeM3 = 12 * DEFAULT_CEILING_M,
  indoorSourceUgPerHour = 0,
}) {
  const numerator =
    penetration * airExchangePerHour * outdoorPm25 + indoorSourceUgPerHour / roomVolumeM3;
  const removal = airExchangePerHour + depositionPerHour + cadrM3PerHour / roomVolumeM3;
  return Math.round((numerator / removal) * 10) / 10;
}

/**
 * Recommended purifier CADR for a room: ~5 clean air changes per hour.
 * @param {number} roomAreaM2
 */
export function recommendedCadr(roomAreaM2) {
  return Math.round(roomAreaM2 * DEFAULT_CEILING_M * 5);
}

/**
 * Modelled indoor PM2.5 without vs. with a correctly sized purifier (windows closed).
 * @param {number} outdoorPm25
 * @param {number} roomAreaM2
 */
export function purifierBenefit(outdoorPm25, roomAreaM2) {
  const roomVolumeM3 = roomAreaM2 * DEFAULT_CEILING_M;
  const cadr = recommendedCadr(roomAreaM2);
  const without = indoorPm25({ outdoorPm25, roomVolumeM3 });
  const withPurifier = indoorPm25({ outdoorPm25, roomVolumeM3, cadrM3PerHour: cadr });
  return {
    cadr,
    without,
    with: withPurifier,
    reductionPct: percentReduction(without, withPurifier),
  };
}

/**
 * @param {number} before
 * @param {number} after
 * @returns {number} integer percentage (0 when `before` is 0)
 */
export function percentReduction(before, after) {
  if (before <= 0) return 0;
  return Math.round(((before - after) / before) * 100);
}
