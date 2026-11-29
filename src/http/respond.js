import { gzipSync } from 'node:zlib';

import { AppError } from '../utils/errors.js';

/** Responses smaller than this are not worth compressing. */
const GZIP_THRESHOLD_BYTES = 1024;

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */

/**
 * Send a JSON response, gzip-compressed when the client supports it and it is worth it.
 * @param {Request} req
 * @param {Response} res
 * @param {number} status
 * @param {unknown} payload
 */
export function sendJson(req, res, status, payload) {
  let body = Buffer.from(JSON.stringify(payload));
  /** @type {Record<string, string | number>} */
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'accept-encoding',
  };
  if (body.length > GZIP_THRESHOLD_BYTES && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    body = gzipSync(body);
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = body.length;
  res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : body);
}

/**
 * Build an error responder. Known AppErrors become structured JSON errors; anything else
 * is logged server-side and returned as a generic 500 so internals never leak.
 * Validation details are only included for client errors (4xx).
 *
 * @param {{ warn: Function, error: Function }} logger
 * @returns {(req: Request, res: Response, err: unknown) => void}
 */
export function createErrorResponder(logger) {
  return (req, res, err) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (err instanceof AppError) {
      if (err.status >= 500) {
        logger.warn('upstream or server error', { code: err.code, status: err.status });
      }
      const details = err.details && err.status < 500 ? { details: err.details } : {};
      sendJson(req, res, err.status, {
        error: { code: err.code, message: err.message, ...details },
      });
      return;
    }
    const failure = err instanceof Error ? err : new Error(String(err));
    logger.error('unhandled error', { error: failure.message, stack: failure.stack });
    sendJson(req, res, 500, {
      error: { code: 'INTERNAL', message: 'Something went wrong on our side.' },
    });
  };
}
