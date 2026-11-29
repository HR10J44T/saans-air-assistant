/**
 * The operations the UI needs. Implemented by the Node server (server mode) or entirely in
 * the browser (static mode, see local-api.js).
 * @typedef {{ name: string, region: string, country: string, lat: number, lon: number }} Place
 * @typedef {import('./render.js').PlanResult} PlanResult
 * @typedef {{ answer: string, source: string }} ChatAnswer
 * @typedef {{ geocode: (query: string) => Promise<{ results: Place[] }>,
 *   plan: (profile: unknown) => Promise<PlanResult>,
 *   chat: (profile: unknown, message: string) => Promise<ChatAnswer> }} Api
 */

/** Error raised for any failed API call, with a user-friendly message. */
export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {number} [status]
   * @param {unknown} [details] field-level validation errors, when provided
   */
  constructor(message, status = 0, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * "server" (default): the Node backend serves /api/*.
 * "static": no backend (GitHub Pages) — the build sets <html data-mode="static"> and all
 * logic runs in the browser via local-api.js.
 * @type {'static' | 'server'}
 */
export const MODE = document.documentElement.dataset.mode === 'static' ? 'static' : 'server';

/**
 * JSON fetch wrapper with timeout and consistent error messages.
 * @param {string} path
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [options]
 * @returns {Promise<any>} parsed JSON response body
 */
export async function apiRequest(path, { method = 'GET', body, timeoutMs = 45_000 } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers:
        body === undefined
          ? { accept: 'application/json' }
          : { accept: 'application/json', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error && err.name === 'TimeoutError'
        ? 'The request took too long. Please try again.'
        : 'Network error — please check your connection and try again.',
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON body; handled below.
  }
  if (!response.ok) {
    throw new ApiError(
      data?.error?.message ?? `Request failed (status ${response.status}).`,
      response.status,
      data?.error?.details,
    );
  }
  return data;
}

/** @type {Api} */
const serverApi = Object.freeze({
  geocode: (query) => apiRequest(`api/geocode?q=${encodeURIComponent(query)}`),
  plan: (profile) => apiRequest('api/plan', { method: 'POST', body: { profile } }),
  chat: (profile, message) =>
    apiRequest('api/chat', { method: 'POST', body: { profile, message } }),
});

let apiKey = '';
/**
 * Set the user's own Gemini key (static mode only; kept in memory for this tab).
 * @param {string} key
 */
export const setApiKey = (key) => {
  apiKey = key.trim();
};

/** @type {Promise<Api> | undefined} */
let localApiPromise;
/** Lazily load the in-browser implementation so server mode never downloads it. */
function localApi() {
  localApiPromise ??= import('./local-api.js').then(({ createLocalApi }) =>
    createLocalApi({ getApiKey: () => apiKey }),
  );
  return localApiPromise;
}

/**
 * Run an in-browser operation, normalising its errors (AppError) to ApiError so the UI
 * handles both modes alike.
 * @template T
 * @param {(local: Api) => Promise<T>} operation
 * @returns {Promise<T>}
 */
async function callLocal(operation) {
  try {
    return await operation(await localApi());
  } catch (err) {
    const { message, status, details } =
      /** @type {{ message?: string, status?: number, details?: unknown }} */ (err ?? {});
    throw new ApiError(message ?? 'Something went wrong.', status ?? 0, details);
  }
}

/** @type {Api} */
const staticApi = Object.freeze({
  geocode: (query) => callLocal((local) => local.geocode(query)),
  plan: (profile) => callLocal((local) => local.plan(profile)),
  chat: (profile, message) => callLocal((local) => local.chat(profile, message)),
});

/** The API implementation for the current deployment mode. */
export const api = MODE === 'static' ? staticApi : serverApi;
