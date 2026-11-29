/** Error raised for any failed API call, with a user-friendly message. */
export class ApiError extends Error {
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
 */
export const MODE = document.documentElement.dataset.mode === 'static' ? 'static' : 'server';

/**
 * JSON fetch wrapper with timeout and consistent error messages.
 * @param {string} path
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [options]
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
      err?.name === 'TimeoutError'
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

const serverApi = Object.freeze({
  geocode: (query) => apiRequest(`api/geocode?q=${encodeURIComponent(query)}`),
  plan: (profile) => apiRequest('api/plan', { method: 'POST', body: { profile } }),
  chat: (profile, message) =>
    apiRequest('api/chat', { method: 'POST', body: { profile, message } }),
});

let apiKey = '';
/** Set the user's own Gemini key (static mode only; kept in memory for this tab). */
export const setApiKey = (key) => {
  apiKey = typeof key === 'string' ? key.trim() : '';
};

let localApiPromise;
/** Lazily load the in-browser implementation so server mode never downloads it. */
async function localApi() {
  localApiPromise ??= import('./local-api.js').then(({ createLocalApi }) =>
    createLocalApi({ getApiKey: () => apiKey }),
  );
  return localApiPromise;
}

/** Normalise in-browser errors (AppError) to ApiError so the UI handles both modes alike. */
async function callLocal(method, ...args) {
  try {
    return await (await localApi())[method](...args);
  } catch (err) {
    throw new ApiError(err?.message ?? 'Something went wrong.', err?.status ?? 0, err?.details);
  }
}

export const api = Object.freeze(
  MODE === 'static'
    ? {
        geocode: (query) => callLocal('geocode', query),
        plan: (profile) => callLocal('plan', profile),
        chat: (profile, message) => callLocal('chat', profile, message),
      }
    : serverApi,
);
