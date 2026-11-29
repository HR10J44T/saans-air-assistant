const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40, silent: 100 });

/**
 * Minimal structured JSON logger. Output is compatible with Google Cloud Logging
 * (the `severity` field is recognised automatically on Cloud Run). The default sink
 * writes one JSON line per entry to stdout and also works in the browser build.
 * Callers must never pass request bodies, API keys or other personal data as fields.
 *
 * @param {{ level?: string, sink?: (line: string) => void }} [options]
 */
export function createLogger({ level = 'info', sink = (line) => console.info(line) } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;

  /** @param {keyof typeof LEVELS} lvl @param {string} message @param {Record<string, unknown>} [fields] */
  const log = (lvl, message, fields = {}) => {
    if (LEVELS[lvl] < threshold) return;
    sink(
      JSON.stringify({
        severity: lvl.toUpperCase(),
        time: new Date().toISOString(),
        message,
        ...fields,
      }),
    );
  };

  return {
    debug: (message, fields) => log('debug', message, fields),
    info: (message, fields) => log('info', message, fields),
    warn: (message, fields) => log('warn', message, fields),
    error: (message, fields) => log('error', message, fields),
  };
}

/** Logger that discards everything; useful in tests. */
export const silentLogger = createLogger({ level: 'silent' });
