/**
 * Application error carrying an HTTP status and a stable, machine-readable code.
 * Messages are safe to show to end users; never put secrets or stack traces in them.
 */
export class AppError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} code Stable error code, e.g. "BAD_REQUEST"
   * @param {string} message Human-readable, user-safe message
   * @param {unknown} [details] Optional structured details (e.g. validation errors)
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** @param {string} message @param {unknown} [details] */
export const badRequest = (message, details) => new AppError(400, 'BAD_REQUEST', message, details);
