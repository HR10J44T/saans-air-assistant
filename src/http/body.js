import { AppError, badRequest } from '../utils/errors.js';

export const DEFAULT_BODY_LIMIT = 16 * 1024;

/**
 * Read and parse a JSON request body with a strict size limit.
 * @param {import('node:http').IncomingMessage} req
 * @param {{ limitBytes?: number }} [options]
 */
export async function readJsonBody(req, { limitBytes = DEFAULT_BODY_LIMIT } = {}) {
  const contentType = req.headers['content-type'] ?? '';
  if (!/^application\/json(\s*;|$)/i.test(contentType)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limitBytes) {
    throw new AppError(
      413,
      'PAYLOAD_TOO_LARGE',
      `Request body must be at most ${limitBytes} bytes.`,
    );
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) {
      throw new AppError(
        413,
        'PAYLOAD_TOO_LARGE',
        `Request body must be at most ${limitBytes} bytes.`,
      );
    }
    chunks.push(chunk);
  }
  if (size === 0) throw badRequest('Request body is empty.');

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw badRequest('Request body is not valid JSON.');
  }
}
