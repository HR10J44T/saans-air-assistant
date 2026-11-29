/**
 * Air Quality Index calculations for two standards:
 *  - "us": US EPA AQI (PM2.5 breakpoints as revised in 2024)
 *  - "in": India National AQI (CPCB)
 *
 * Each band maps a concentration range [cLow, cHigh] (µg/m³) to an index range [iLow, iHigh]
 * using the standard piecewise-linear formula.
 */

/**
 * AQI severity levels (0–5). The US EPA and India NAQI scales both have six
 * categories, so rules can be written once against these levels.
 */
export const LEVEL = Object.freeze({
  GOOD: 0,
  MODERATE: 1,
  SENSITIVE: 2,
  UNHEALTHY: 3,
  VERY_UNHEALTHY: 4,
  HAZARDOUS: 5,
});

/** @typedef {{ cLow: number, cHigh: number, iLow: number, iHigh: number }} Band */

const band = (cLow, cHigh, iLow, iHigh) => Object.freeze({ cLow, cHigh, iLow, iHigh });

export const STANDARDS = Object.freeze({
  us: Object.freeze({
    id: 'us',
    name: 'US EPA AQI',
    categories: Object.freeze([
      'Good',
      'Moderate',
      'Unhealthy for Sensitive Groups',
      'Unhealthy',
      'Very Unhealthy',
      'Hazardous',
    ]),
    categoryFloors: Object.freeze([0, 51, 101, 151, 201, 301]),
    pollutants: Object.freeze({
      pm2_5: {
        decimals: 1,
        bands: [
          band(0, 9.0, 0, 50),
          band(9.1, 35.4, 51, 100),
          band(35.5, 55.4, 101, 150),
          band(55.5, 125.4, 151, 200),
          band(125.5, 225.4, 201, 300),
          band(225.5, 325.4, 301, 500),
        ],
      },
      pm10: {
        decimals: 0,
        bands: [
          band(0, 54, 0, 50),
          band(55, 154, 51, 100),
          band(155, 254, 101, 150),
          band(255, 354, 151, 200),
          band(355, 424, 201, 300),
          band(425, 604, 301, 500),
        ],
      },
    }),
  }),
  in: Object.freeze({
    id: 'in',
    name: 'India National AQI',
    categories: Object.freeze(['Good', 'Satisfactory', 'Moderate', 'Poor', 'Very Poor', 'Severe']),
    categoryFloors: Object.freeze([0, 51, 101, 201, 301, 401]),
    pollutants: Object.freeze({
      // CPCB bands are contiguous; the open-ended "Severe" band is capped at 380 µg/m³ (PM2.5)
      // and 600 µg/m³ (PM10) for interpolation — documented in the README assumptions.
      pm2_5: {
        decimals: 0,
        bands: [
          band(0, 30, 0, 50),
          band(30, 60, 50, 100),
          band(60, 90, 100, 200),
          band(90, 120, 200, 300),
          band(120, 250, 300, 400),
          band(250, 380, 400, 500),
        ],
      },
      pm10: {
        decimals: 0,
        bands: [
          band(0, 50, 0, 50),
          band(50, 100, 50, 100),
          band(100, 250, 100, 200),
          band(250, 350, 200, 300),
          band(350, 430, 300, 400),
          band(430, 600, 400, 500),
        ],
      },
    }),
  }),
});

export const POLLUTANT_LABELS = Object.freeze({ pm2_5: 'PM2.5', pm10: 'PM10' });

const truncate = (value, decimals) => {
  const factor = 10 ** decimals;
  return Math.floor(value * factor) / factor;
};

/**
 * Compute the sub-index for one pollutant concentration.
 * @param {number} concentration µg/m³
 * @param {'pm2_5'|'pm10'} pollutant
 * @param {'us'|'in'} [standardId]
 * @returns {number} integer index, capped at 500
 */
export function subIndex(concentration, pollutant, standardId = 'us') {
  const standard = STANDARDS[standardId];
  if (!standard) throw new RangeError(`Unknown AQI standard: ${standardId}`);
  const spec = standard.pollutants[pollutant];
  if (!spec) throw new RangeError(`Unsupported pollutant: ${pollutant}`);
  if (!Number.isFinite(concentration) || concentration < 0) {
    throw new RangeError('Concentration must be a non-negative number');
  }

  const c = truncate(concentration, spec.decimals);
  const match = spec.bands.find((b) => c <= b.cHigh);
  if (!match) return 500;
  const { cLow, cHigh, iLow, iHigh } = match;
  return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
}

/**
 * Map an index value to its category within a standard.
 * @param {number} index
 * @param {'us'|'in'} [standardId]
 * @returns {{ level: number, category: string }}
 */
export function categorize(index, standardId = 'us') {
  const { categoryFloors, categories } = STANDARDS[standardId];
  let level = 0;
  for (let i = 0; i < categoryFloors.length; i += 1) {
    if (index >= categoryFloors[i]) level = i;
  }
  return { level, category: categories[level] };
}

/**
 * Compute the overall AQI (maximum sub-index) and the dominant pollutant.
 * @param {{ pm2_5?: number|null, pm10?: number|null }} concentrations
 * @param {'us'|'in'} [standardId]
 */
export function computeAqi(concentrations, standardId = 'us') {
  const subIndices = {};
  for (const pollutant of /** @type {const} */ (['pm2_5', 'pm10'])) {
    const value = concentrations[pollutant];
    if (Number.isFinite(value) && value >= 0) {
      subIndices[pollutant] = subIndex(value, pollutant, standardId);
    }
  }
  const entries = Object.entries(subIndices);
  if (entries.length === 0) throw new RangeError('At least one of PM2.5 or PM10 is required');

  const [dominant, value] = entries.reduce((max, entry) => (entry[1] > max[1] ? entry : max));
  return {
    standard: standardId,
    standardName: STANDARDS[standardId].name,
    value,
    ...categorize(value, standardId),
    dominantPollutant: POLLUTANT_LABELS[dominant],
    subIndices,
  };
}
