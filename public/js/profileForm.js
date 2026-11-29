/**
 * Household profile form: client-side validation, serialisation and restore.
 * Client validation mirrors the server rules for fast feedback; the server re-validates.
 */

/** @typedef {{ name: string, errorId: string, min: number, max: number, label: string, integer?: boolean }} NumberFieldSpec */
/** @typedef {{ name: string, lat: number, lon: number }} SelectedLocation */

/** @type {readonly NumberFieldSpec[]} */
export const NUMBER_FIELDS = Object.freeze([
  { name: 'distanceKm', errorId: 'distance-error', min: 0, max: 200, label: 'Distance' },
  {
    name: 'daysPerWeek',
    errorId: 'days-error',
    min: 0,
    max: 7,
    label: 'Days per week',
    integer: true,
  },
  { name: 'roomAreaM2', errorId: 'room-error', min: 4, max: 200, label: 'Bedroom size' },
]);

export const HOUSEHOLD = Object.freeze(['children', 'elderly', 'respiratory', 'heart', 'pregnant']);

/**
 * Validation message for one numeric field, or "" when valid. Pure, so it is unit-tested.
 * @param {NumberFieldSpec} spec
 * @param {string} raw
 */
export function numberFieldError(spec, raw) {
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(value)) return `${spec.label} must be a number.`;
  if (value < spec.min || value > spec.max) {
    return `${spec.label} must be between ${spec.min} and ${spec.max}.`;
  }
  if (spec.integer && !Number.isInteger(value)) return `${spec.label} must be a whole number.`;
  return '';
}

/**
 * @param {HTMLFormElement} form
 * @param {string} name
 */
function control(form, name) {
  const node = form.elements.namedItem(name);
  return node instanceof HTMLInputElement || node instanceof HTMLSelectElement ? node : null;
}

/** @param {HTMLFormElement} form @param {string} name */
const valueOf = (form, name) => control(form, name)?.value ?? '';
/** @param {HTMLFormElement} form @param {string} name */
const checked = (form, name) => {
  const node = control(form, name);
  return node instanceof HTMLInputElement && node.checked;
};

/**
 * Validate numeric fields, show inline errors, and return the first invalid control (or null).
 * @param {HTMLFormElement} form
 * @returns {HTMLInputElement | HTMLSelectElement | null}
 */
export function validateNumberFields(form) {
  let firstInvalid = null;
  for (const spec of NUMBER_FIELDS) {
    const input = control(form, spec.name);
    const errorNode = document.getElementById(spec.errorId);
    if (!input || !errorNode) continue;
    const message = numberFieldError(spec, input.value);
    input.setAttribute('aria-invalid', String(Boolean(message)));
    errorNode.textContent = message;
    errorNode.hidden = !message;
    if (message && !firstInvalid) firstInvalid = input;
  }
  return firstInvalid;
}

/**
 * Serialise the form into the API's profile shape.
 * @param {HTMLFormElement} form
 * @param {SelectedLocation} location
 */
export function collectProfile(form, location) {
  return {
    location,
    standard: valueOf(form, 'standard'),
    household: Object.fromEntries(HOUSEHOLD.map((key) => [key, checked(form, key)])),
    commute: {
      mode: valueOf(form, 'commuteMode'),
      distanceKm: Number(valueOf(form, 'distanceKm')),
      daysPerWeek: Number(valueOf(form, 'daysPerWeek')),
    },
    home: {
      cookingFuel: valueOf(form, 'cookingFuel'),
      heating: valueOf(form, 'heating'),
      hasAirPurifier: checked(form, 'hasAirPurifier'),
      smokingIndoors: checked(form, 'smokingIndoors'),
      roomAreaM2: Number(valueOf(form, 'roomAreaM2')),
    },
    exerciseTime: valueOf(form, 'exerciseTime'),
  };
}

/**
 * Fill the form from a previously saved profile (unknown or missing values are skipped).
 * @param {HTMLFormElement} form
 * @param {any} profile
 */
export function restoreProfile(form, profile) {
  /** @param {string} name @param {unknown} value */
  const set = (name, value) => {
    const node = control(form, name);
    if (!node || value === undefined || value === null) return;
    if (node instanceof HTMLInputElement && node.type === 'checkbox') node.checked = Boolean(value);
    else node.value = String(value);
  };
  set('standard', profile.standard);
  HOUSEHOLD.forEach((key) => set(key, profile.household?.[key]));
  set('commuteMode', profile.commute?.mode);
  set('distanceKm', profile.commute?.distanceKm);
  set('daysPerWeek', profile.commute?.daysPerWeek);
  set('cookingFuel', profile.home?.cookingFuel);
  set('heating', profile.home?.heating);
  set('hasAirPurifier', profile.home?.hasAirPurifier);
  set('smokingIndoors', profile.home?.smokingIndoors);
  set('roomAreaM2', profile.home?.roomAreaM2);
  set('exerciseTime', profile.exerciseTime);
}

/**
 * Whether a stored location is usable.
 * @param {any} location
 * @returns {location is SelectedLocation}
 */
export const isValidLocation = (location) =>
  Boolean(location) &&
  typeof location.name === 'string' &&
  Number.isFinite(location.lat) &&
  Number.isFinite(location.lon);
