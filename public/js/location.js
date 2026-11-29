import { api } from './api.js';
import { el, setStatus } from './dom.js';

/** @typedef {import('./profileForm.js').SelectedLocation} SelectedLocation */
/** @typedef {{ name: string, region: string, country: string, lat: number, lon: number }} Place */

/** Coordinates are rounded to 2 decimals (~1 km): enough for air models, better for privacy. */
const COORD_PRECISION = 100;
const GEOLOCATION_OPTIONS = Object.freeze({ timeout: 10_000, maximumAge: 600_000 });

/** @param {{ name: string, region?: string, country?: string }} place */
export const describePlace = (place) =>
  [place.name, place.region, place.country].filter(Boolean).join(', ');

/** @param {number} value */
export const roundCoordinate = (value) => Math.round(value * COORD_PRECISION) / COORD_PRECISION;

/**
 * Location picker: place search with selectable results, or browser geolocation.
 * @param {{ input: HTMLInputElement, status: HTMLElement, results: HTMLElement,
 *   searchButton: HTMLElement, geoButton: HTMLElement }} elements
 */
export function createLocationPicker({ input, status, results, searchButton, geoButton }) {
  /** @type {SelectedLocation | null} */
  let selected = null;

  /** @param {SelectedLocation} location */
  function select(location) {
    selected = location;
    setStatus(status, `Selected: ${location.name}`);
  }

  /** @param {Place[]} places */
  function renderChoices(places) {
    results.replaceChildren(
      ...places.map((place, index) => {
        const radio = el('input', {
          type: 'radio',
          name: 'place-choice',
          value: String(index),
          checked: index === 0,
        });
        radio.addEventListener('change', () =>
          select({ name: describePlace(place), lat: place.lat, lon: place.lon }),
        );
        return el('label', { className: 'choice' }, [radio, describePlace(place)]);
      }),
    );
    results.hidden = false;
  }

  async function search() {
    const query = input.value.trim();
    if (query.length < 2) {
      setStatus(status, 'Type at least 2 characters to search.', { error: true });
      input.focus();
      return;
    }
    setStatus(status, 'Searching…', { busy: true });
    results.hidden = true;
    try {
      const { results: places } = await api.geocode(query);
      if (places.length === 0) {
        setStatus(status, `No places found for “${query}”. Try a nearby city name.`, {
          error: true,
        });
        return;
      }
      renderChoices(places);
      select({ name: describePlace(places[0]), lat: places[0].lat, lon: places[0].lon });
      const count = `${places.length} match${places.length > 1 ? 'es' : ''} found.`;
      setStatus(status, `${count} Selected: ${describePlace(places[0])}`);
    } catch (err) {
      setStatus(status, err instanceof Error ? err.message : 'Search failed.', { error: true });
    }
  }

  function useGeolocation() {
    if (!('geolocation' in navigator)) {
      setStatus(
        status,
        'Location access is not supported in this browser. Please search instead.',
        { error: true },
      );
      return;
    }
    setStatus(status, 'Getting your location…', { busy: true });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        results.hidden = true;
        select({
          name: 'My location',
          lat: roundCoordinate(pos.coords.latitude),
          lon: roundCoordinate(pos.coords.longitude),
        });
      },
      () =>
        setStatus(
          status,
          'Could not get your location. Please allow access or search for a place.',
          { error: true },
        ),
      GEOLOCATION_OPTIONS,
    );
  }

  searchButton.addEventListener('click', search);
  geoButton.addEventListener('click', useGeolocation);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      search();
    }
  });

  return {
    /** @returns {SelectedLocation | null} */
    get selected() {
      return selected;
    },
    /** @param {SelectedLocation} location */
    restore(location) {
      input.value = location.name === 'My location' ? '' : location.name;
      select(location);
    },
    /** Report a missing selection to the user. */
    reportMissing() {
      setStatus(status, 'Please search for and select your location first.', { error: true });
    },
  };
}
