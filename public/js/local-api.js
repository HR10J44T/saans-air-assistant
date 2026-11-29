/**
 * Serverless implementation of the Saans API for static hosting (GitHub Pages).
 * It reuses the exact same, unit-tested modules as the Node server (copied into ./lib by
 * scripts/build-pages.mjs): validation, the recommendation engine, the Open-Meteo clients
 * and the Gemini client. Open-Meteo and Gemini both allow direct browser (CORS) requests.
 */
import { createGeminiClient } from '../lib/ai/gemini.js';
import {
  validateChatMessage,
  validatePlaceQuery,
  validateProfile,
} from '../lib/domain/validation.js';
import { createAdvisor } from '../lib/services/advisor.js';
import { createAirQualityService } from '../lib/services/airQuality.js';
import { createGeocodingService } from '../lib/services/geocoding.js';

export const DEFAULT_MODEL = 'gemini-2.5-flash';

/**
 * @param {{ getApiKey: () => string }} options user-supplied key, read at call time
 * @returns {import('./api.js').Api}
 */
export function createLocalApi({ getApiKey }) {
  const airQuality = createAirQualityService();
  const geocoder = createGeocodingService();
  const advisor = () =>
    createAdvisor({
      airQuality,
      gemini: createGeminiClient({ apiKey: getApiKey(), model: DEFAULT_MODEL }),
    });

  return Object.freeze({
    geocode: async (query) => ({ results: await geocoder.search(validatePlaceQuery(query)) }),
    plan: (profile) => advisor().buildPlan(validateProfile(profile)),
    chat: (profile, message) =>
      advisor().answer(validateProfile(profile), validateChatMessage(message)),
  });
}
