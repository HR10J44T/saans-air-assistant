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
 * JSON fetch wrapper with timeout and consistent error messages.
 * @param {string} path
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [options]
 */
export async function apiRequest(path, { method = 'GET', body, timeoutMs = 45_000 } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ApiError(err?.name === 'TimeoutError' ? 'The request took too long. Please try again.' : 'Network error — please check your connection and try again.');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON body; handled below.
  }
  if (!response.ok) {
    throw new ApiError(data?.error?.message ?? `Request failed (status ${response.status}).`, response.status, data?.error?.details);
  }
  return data;
}

export const api = Object.freeze({
  geocode: (query) => apiRequest(`/api/geocode?q=${encodeURIComponent(query)}`),
  plan: (profile) => apiRequest('/api/plan', { method: 'POST', body: { profile } }),
  chat: (profile, message) => apiRequest('/api/chat', { method: 'POST', body: { profile, message } }),
});
