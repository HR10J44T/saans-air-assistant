import { MODE, api, setApiKey } from './api.js';
import { byId, el, setStatus } from './dom.js';
import { appendChat, renderResults } from './render.js';
import { loadProfile, saveProfile } from './storage.js';

const form = /** @type {HTMLFormElement} */ (byId('profile-form'));
const placeInput = /** @type {HTMLInputElement} */ (byId('place'));
const placeStatus = byId('place-status');
const placeResults = byId('place-results');
const formStatus = byId('form-status');
const submitBtn = /** @type {HTMLButtonElement} */ (byId('submit-btn'));

const NUMBER_FIELDS = Object.freeze([
  { name: 'distanceKm', errorId: 'distance-error', min: 0, max: 200, label: 'Distance' },
  { name: 'daysPerWeek', errorId: 'days-error', min: 0, max: 7, label: 'Days per week', integer: true },
  { name: 'roomAreaM2', errorId: 'room-error', min: 4, max: 200, label: 'Bedroom size' },
]);
const HOUSEHOLD = Object.freeze(['children', 'elderly', 'respiratory', 'heart', 'pregnant']);

/** @type {{ name: string, lat: number, lon: number } | null} */
let selectedLocation = null;
/** @type {object | null} */
let lastProfile = null;

const field = (name) => /** @type {HTMLInputElement & HTMLSelectElement} */ (form.elements.namedItem(name));

function selectLocation(location) {
  selectedLocation = location;
  setStatus(placeStatus, `Selected: ${location.name}`);
}

function describePlace(p) {
  return [p.name, p.region, p.country].filter(Boolean).join(', ');
}

async function searchPlace() {
  const query = placeInput.value.trim();
  if (query.length < 2) {
    setStatus(placeStatus, 'Type at least 2 characters to search.', { error: true });
    placeInput.focus();
    return;
  }
  setStatus(placeStatus, 'Searching…', { busy: true });
  placeResults.hidden = true;
  try {
    const { results } = await api.geocode(query);
    if (results.length === 0) {
      setStatus(placeStatus, `No places found for “${query}”. Try a nearby city name.`, { error: true });
      return;
    }
    placeResults.replaceChildren(
      ...results.map((place, i) => {
        const input = el('input', { type: 'radio', name: 'place-choice', value: String(i) });
        input.addEventListener('change', () => selectLocation({ name: describePlace(place), lat: place.lat, lon: place.lon }));
        return el('label', { className: 'choice' }, [input, describePlace(place)]);
      }),
    );
    placeResults.hidden = false;
    const first = /** @type {HTMLInputElement} */ (placeResults.querySelector('input'));
    first.checked = true;
    selectLocation({ name: describePlace(results[0]), lat: results[0].lat, lon: results[0].lon });
    setStatus(placeStatus, `${results.length} match${results.length > 1 ? 'es' : ''} found. Selected: ${describePlace(results[0])}`);
  } catch (err) {
    setStatus(placeStatus, err.message, { error: true });
  }
}

function useGeolocation() {
  if (!('geolocation' in navigator)) {
    setStatus(placeStatus, 'Location access is not supported in this browser. Please search instead.', { error: true });
    return;
  }
  setStatus(placeStatus, 'Getting your location…', { busy: true });
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      placeResults.hidden = true;
      // Round to ~1 km: precise enough for air-quality models, better for privacy.
      selectLocation({
        name: 'My location',
        lat: Math.round(pos.coords.latitude * 100) / 100,
        lon: Math.round(pos.coords.longitude * 100) / 100,
      });
    },
    () => setStatus(placeStatus, 'Could not get your location. Please allow access or search for a place.', { error: true }),
    { timeout: 10_000, maximumAge: 600_000 },
  );
}

/** Client-side validation mirrors the server rules; the server re-validates everything. */
function validateForm() {
  let firstInvalid = null;
  for (const spec of NUMBER_FIELDS) {
    const input = field(spec.name);
    const errorNode = byId(spec.errorId);
    const value = Number(input.value);
    let message = '';
    if (input.value.trim() === '' || !Number.isFinite(value)) message = `${spec.label} must be a number.`;
    else if (value < spec.min || value > spec.max) message = `${spec.label} must be between ${spec.min} and ${spec.max}.`;
    else if (spec.integer && !Number.isInteger(value)) message = `${spec.label} must be a whole number.`;
    input.setAttribute('aria-invalid', String(Boolean(message)));
    errorNode.textContent = message;
    errorNode.hidden = !message;
    if (message && !firstInvalid) firstInvalid = input;
  }
  if (!selectedLocation) {
    setStatus(placeStatus, 'Please search for and select your location first.', { error: true });
    firstInvalid ??= placeInput;
  }
  if (firstInvalid) firstInvalid.focus();
  return !firstInvalid;
}

function collectProfile() {
  return {
    location: selectedLocation,
    standard: field('standard').value,
    household: Object.fromEntries(HOUSEHOLD.map((k) => [k, field(k).checked])),
    commute: {
      mode: field('commuteMode').value,
      distanceKm: Number(field('distanceKm').value),
      daysPerWeek: Number(field('daysPerWeek').value),
    },
    home: {
      cookingFuel: field('cookingFuel').value,
      heating: field('heating').value,
      hasAirPurifier: field('hasAirPurifier').checked,
      smokingIndoors: field('smokingIndoors').checked,
      roomAreaM2: Number(field('roomAreaM2').value),
    },
    exerciseTime: field('exerciseTime').value,
  };
}

function restoreProfile(p) {
  if (!p) return;
  /** @param {string} name @param {unknown} value */
  const set = (name, value) => {
    const input = form.elements.namedItem(name);
    if (value === undefined) return;
    if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(value);
    else if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) input.value = String(value);
  };
  if (p.location && Number.isFinite(p.location.lat) && Number.isFinite(p.location.lon)) {
    placeInput.value = p.location.name === 'My location' ? '' : p.location.name;
    selectLocation(p.location);
  }
  set('standard', p.standard);
  HOUSEHOLD.forEach((k) => set(k, p.household?.[k]));
  set('commuteMode', p.commute?.mode);
  set('distanceKm', p.commute?.distanceKm);
  set('daysPerWeek', p.commute?.daysPerWeek);
  set('cookingFuel', p.home?.cookingFuel);
  set('heating', p.home?.heating);
  set('hasAirPurifier', p.home?.hasAirPurifier);
  set('smokingIndoors', p.home?.smokingIndoors);
  set('roomAreaM2', p.home?.roomAreaM2);
  set('exerciseTime', p.exerciseTime);
}

async function onSubmit(event) {
  event.preventDefault();
  if (!validateForm()) {
    setStatus(formStatus, 'Please fix the highlighted fields.', { error: true });
    return;
  }
  const profile = collectProfile();
  submitBtn.disabled = true;
  form.setAttribute('aria-busy', 'true');
  setStatus(formStatus, 'Reading live air quality and building your plan…', { busy: true });
  try {
    const result = await api.plan(profile);
    lastProfile = profile;
    saveProfile(profile);
    renderResults(result);
    const results = byId('results');
    results.hidden = false;
    setStatus(formStatus, 'Plan ready.');
    const heading = byId('results-title');
    heading.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    heading.focus({ preventScroll: true });
  } catch (err) {
    const detail = Array.isArray(err.details) ? ` (${err.details.map((d) => `${d.field} ${d.message}`).join('; ')})` : '';
    setStatus(formStatus, `${err.message}${detail}`, { error: true });
  } finally {
    submitBtn.disabled = false;
    form.removeAttribute('aria-busy');
  }
}

async function ask(question) {
  const input = /** @type {HTMLInputElement} */ (byId('chat-input'));
  const button = /** @type {HTMLButtonElement} */ (byId('chat-btn'));
  const message = question.trim();
  if (!message || !lastProfile) return;
  appendChat('user', message);
  input.value = '';
  button.disabled = true;
  const pending = el('p', { className: 'msg bot', 'aria-hidden': 'true' }, [el('span', { className: 'spinner' }), 'Thinking…']);
  byId('chat-log').append(pending);
  try {
    const { answer } = await api.chat(lastProfile, message);
    pending.remove();
    appendChat('bot', answer);
  } catch (err) {
    pending.remove();
    appendChat('error', err.message);
  } finally {
    button.disabled = false;
    input.focus();
  }
}

byId('search-btn').addEventListener('click', searchPlace);
placeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    searchPlace();
  }
});
byId('geo-btn').addEventListener('click', useGeolocation);
form.addEventListener('submit', onSubmit);
byId('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  ask(/** @type {HTMLInputElement} */ (byId('chat-input')).value);
});
for (const chip of byId('chat-suggestions').querySelectorAll('button[data-q]')) {
  chip.addEventListener('click', () => ask(/** @type {HTMLElement} */ (chip).dataset.q ?? ''));
}

if (MODE === 'static') {
  // Static hosting: let visitors optionally bring their own Gemini key (memory only, never stored).
  byId('ai-key-fieldset').hidden = false;
  const keyInput = /** @type {HTMLInputElement} */ (byId('gemini-key'));
  keyInput.addEventListener('input', () => setApiKey(keyInput.value));
}

restoreProfile(loadProfile());
