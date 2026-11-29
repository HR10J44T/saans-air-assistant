import { MODE, api, setApiKey } from './api.js';
import { initChat } from './chat.js';
import { byId, setStatus } from './dom.js';
import { createLocationPicker } from './location.js';
import {
  collectProfile,
  isValidLocation,
  restoreProfile,
  validateNumberFields,
} from './profileForm.js';
import { renderResults } from './render.js';
import { loadProfile, saveProfile } from './storage.js';

/** Entry point: wires the form, location picker, results and chat together. */

const form = /** @type {HTMLFormElement} */ (byId('profile-form'));
const formStatus = byId('form-status');
const submitBtn = /** @type {HTMLButtonElement} */ (byId('submit-btn'));
const placeInput = /** @type {HTMLInputElement} */ (byId('place'));

const locationPicker = createLocationPicker({
  input: placeInput,
  status: byId('place-status'),
  results: byId('place-results'),
  searchButton: byId('search-btn'),
  geoButton: byId('geo-btn'),
});

/**
 * Profile used for the plan currently on screen (also the chat's context).
 * @type {ReturnType<typeof collectProfile> | null}
 */
let activeProfile = null;

/** Validate the whole form; focuses the first problem and returns false if invalid. */
function validateForm() {
  let firstInvalid = validateNumberFields(form);
  if (!locationPicker.selected) {
    locationPicker.reportMissing();
    firstInvalid ??= placeInput;
  }
  firstInvalid?.focus();
  return !firstInvalid;
}

/** Bring the results into view and move focus there for keyboard and screen-reader users. */
function revealResults() {
  byId('results').hidden = false;
  const heading = byId('results-title');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  heading.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  heading.focus({ preventScroll: true });
}

/** @param {unknown} err */
function describeError(err) {
  const message = err instanceof Error ? err.message : 'Something went wrong.';
  const details = /** @type {{ details?: { field: string, message: string }[] }} */ (err).details;
  return Array.isArray(details)
    ? `${message} (${details.map((d) => `${d.field} ${d.message}`).join('; ')})`
    : message;
}

/** @param {SubmitEvent} event */
async function onSubmit(event) {
  event.preventDefault();
  if (!validateForm()) {
    setStatus(formStatus, 'Please fix the highlighted fields.', { error: true });
    return;
  }
  const location = locationPicker.selected;
  if (!location) return; // validateForm() already reported the missing location.
  const profile = collectProfile(form, location);
  submitBtn.disabled = true;
  form.setAttribute('aria-busy', 'true');
  setStatus(formStatus, 'Reading live air quality and building your plan…', { busy: true });
  try {
    renderResults(await api.plan(profile));
    activeProfile = profile;
    saveProfile(profile);
    setStatus(formStatus, 'Plan ready.');
    revealResults();
  } catch (err) {
    setStatus(formStatus, describeError(err), { error: true });
  } finally {
    submitBtn.disabled = false;
    form.removeAttribute('aria-busy');
  }
}

/** Static hosting only: visitors may bring their own Gemini key (kept in memory, never stored). */
function enableOwnKeyField() {
  byId('ai-key-fieldset').hidden = false;
  const keyInput = /** @type {HTMLInputElement} */ (byId('gemini-key'));
  keyInput.addEventListener('input', () => setApiKey(keyInput.value));
}

form.addEventListener('submit', onSubmit);
initChat(() => activeProfile);
if (MODE === 'static') enableOwnKeyField();

const saved = loadProfile();
if (saved) {
  restoreProfile(form, saved);
  if (isValidLocation(saved.location)) locationPicker.restore(saved.location);
}
