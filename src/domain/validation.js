import { badRequest } from '../utils/errors.js';
import { COMMUTE_MODES } from './emissions.js';

/**
 * Whitelist-based validation for every piece of untrusted input.
 * Validators return sanitised copies and throw a 400 AppError listing all problems.
 */

export const ENUMS = Object.freeze({
  standard: Object.freeze(['us', 'in']),
  commuteMode: Object.freeze(Object.keys(COMMUTE_MODES)),
  cookingFuel: Object.freeze(['lpg', 'png', 'induction', 'biomass', 'kerosene', 'coal']),
  heating: Object.freeze(['none', 'electric', 'heat_pump', 'gas', 'wood', 'coal', 'kerosene']),
  exerciseTime: Object.freeze(['none', 'morning', 'evening']),
});

export const LIMITS = Object.freeze({
  locationName: 100,
  chatMessage: 500,
  queryMin: 2,
  queryMax: 80,
});

const HOUSEHOLD_KEYS = Object.freeze(['children', 'elderly', 'respiratory', 'heart', 'pregnant']);
// Control characters (except normal whitespace) are stripped from free text.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const PLACE_QUERY = /^[\p{L}\p{M}\p{N}\s.,'()-]+$/u;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Collects errors while reading fields. */
class Reader {
  /** @type {{ field: string, message: string }[]} */
  errors = [];

  fail(field, message) {
    this.errors.push({ field, message });
    return undefined;
  }

  object(value, field) {
    if (value === undefined) return {};
    if (!isPlainObject(value)) return this.fail(field, 'must be an object') ?? {};
    return value;
  }

  /**
   * @param {unknown} value
   * @param {string} field
   * @param {{ min: number, max: number, fallback?: number, integer?: boolean }} options
   * @returns {number | undefined}
   */
  number(value, field, { min, max, fallback, integer = false }) {
    if (value === undefined || value === null || value === '') {
      if (fallback === undefined) return this.fail(field, 'is required');
      return fallback;
    }
    const n = typeof value === 'string' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isFinite(n)) return this.fail(field, 'must be a number');
    if (integer && !Number.isInteger(n)) return this.fail(field, 'must be a whole number');
    if (n < min || n > max) return this.fail(field, `must be between ${min} and ${max}`);
    return n;
  }

  boolean(value, field) {
    if (value === undefined) return false;
    if (typeof value !== 'boolean') return this.fail(field, 'must be true or false');
    return value;
  }

  oneOf(value, field, allowed, fallback) {
    if (value === undefined && fallback !== undefined) return fallback;
    if (typeof value !== 'string' || !allowed.includes(value)) {
      return this.fail(field, `must be one of: ${allowed.join(', ')}`);
    }
    return value;
  }

  text(value, field, { max, required = true, fallback = '' }) {
    if (value === undefined || value === null) {
      return required ? this.fail(field, 'is required') : fallback;
    }
    if (typeof value !== 'string') return this.fail(field, 'must be text');
    const cleaned = value.replace(CONTROL_CHARS, '').trim();
    if (required && cleaned.length === 0) return this.fail(field, 'must not be empty');
    if (cleaned.length > max) return this.fail(field, `must be at most ${max} characters`);
    return cleaned;
  }

  done(message) {
    if (this.errors.length > 0) throw badRequest(message, this.errors);
  }
}

/**
 * Validate latitude / longitude (accepts numbers or numeric strings).
 * @returns {{ lat: number, lon: number }}
 */
export function validateCoordinates(lat, lon) {
  const r = new Reader();
  const result = {
    lat: r.number(lat, 'lat', { min: -90, max: 90 }),
    lon: r.number(lon, 'lon', { min: -180, max: 180 }),
  };
  r.done('Invalid coordinates');
  return result;
}

/** @returns {'us'|'in'} */
export function validateStandard(value) {
  const r = new Reader();
  const standard = r.oneOf(value ?? undefined, 'standard', ENUMS.standard, 'us');
  r.done('Invalid AQI standard');
  return standard;
}

/** Validate a place-name search query. */
export function validatePlaceQuery(value) {
  const r = new Reader();
  const q = r.text(value, 'q', { max: LIMITS.queryMax });
  if (q !== undefined && q.length < LIMITS.queryMin) {
    r.fail('q', `must be at least ${LIMITS.queryMin} characters`);
  } else if (q !== undefined && !PLACE_QUERY.test(q)) {
    r.fail('q', 'contains unsupported characters');
  }
  r.done('Invalid search query');
  return q;
}

/** Validate a free-text chat question. */
export function validateChatMessage(value) {
  const r = new Reader();
  const message = r.text(value, 'message', { max: LIMITS.chatMessage });
  r.done('Invalid question');
  return message;
}

/**
 * Validate and normalise a household profile.
 * @param {unknown} raw
 */
export function validateProfile(raw) {
  const r = new Reader();
  if (!isPlainObject(raw)) {
    r.fail('profile', 'must be an object');
    r.done('Invalid profile');
  }
  const input = /** @type {Record<string, any>} */ (raw);

  const loc = r.object(input.location, 'location');
  const household = r.object(input.household, 'household');
  const commute = r.object(input.commute, 'commute');
  const home = r.object(input.home, 'home');

  const profile = {
    location: {
      name:
        r.text(loc.name, 'location.name', {
          max: LIMITS.locationName,
          required: false,
          fallback: 'Selected location',
        }) || 'Selected location',
      lat: r.number(loc.lat, 'location.lat', { min: -90, max: 90 }),
      lon: r.number(loc.lon, 'location.lon', { min: -180, max: 180 }),
    },
    standard: r.oneOf(input.standard, 'standard', ENUMS.standard, 'us'),
    household: Object.fromEntries(
      HOUSEHOLD_KEYS.map((k) => [k, r.boolean(household[k], `household.${k}`)]),
    ),
    commute: {
      mode: r.oneOf(commute.mode, 'commute.mode', ENUMS.commuteMode, 'work_from_home'),
      distanceKm: r.number(commute.distanceKm, 'commute.distanceKm', {
        min: 0,
        max: 200,
        fallback: 0,
      }),
      daysPerWeek: r.number(commute.daysPerWeek, 'commute.daysPerWeek', {
        min: 0,
        max: 7,
        fallback: 5,
        integer: true,
      }),
    },
    home: {
      cookingFuel: r.oneOf(home.cookingFuel, 'home.cookingFuel', ENUMS.cookingFuel, 'lpg'),
      heating: r.oneOf(home.heating, 'home.heating', ENUMS.heating, 'none'),
      hasAirPurifier: r.boolean(home.hasAirPurifier, 'home.hasAirPurifier'),
      smokingIndoors: r.boolean(home.smokingIndoors, 'home.smokingIndoors'),
      roomAreaM2: r.number(home.roomAreaM2, 'home.roomAreaM2', { min: 4, max: 200, fallback: 12 }),
    },
    exerciseTime: r.oneOf(input.exerciseTime, 'exerciseTime', ENUMS.exerciseTime, 'none'),
  };

  r.done('Invalid profile');
  return profile;
}
