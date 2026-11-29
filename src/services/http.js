import { AppError } from '../utils/errors.js';

/**
 * Fetch JSON from an upstream service with a hard timeout and uniform error mapping.
 * Upstream error bodies are never forwarded to clients (they may contain internals).
 *
 * @param {typeof fetch} fetchImpl
 * @param {string | URL} url
 * @param {{ timeoutMs: number, label: string, init?: RequestInit }} options
 * @returns {Promise<any>} parsed JSON; callers must validate its shape before use
 */
export async function fetchJson(fetchImpl, url, { timeoutMs, label, init = {} }) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    throw new AppError(
      timedOut ? 504 : 502,
      timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
      `${label} service is not reachable right now. Please try again.`,
    );
  }

  if (!response.ok) {
    throw new AppError(
      502,
      'UPSTREAM_ERROR',
      `${label} service responded with an error (status ${response.status}).`,
      {
        upstreamStatus: response.status,
      },
    );
  }

  try {
    return await response.json();
  } catch {
    throw new AppError(502, 'UPSTREAM_INVALID', `${label} service returned unreadable data.`);
  }
}
