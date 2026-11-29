import { createApp } from './src/app.js';
import { loadConfig } from './src/config.js';
import { createLogger } from './src/utils/logger.js';

const config = loadConfig();
const logger = createLogger({ level: config.logLevel });
const { server, aiEnabled } = createApp({ config, logger });

server.listen(config.port, config.host, () => {
  logger.info('Saans server started', {
    port: config.port,
    aiEnabled,
    model: aiEnabled ? config.geminiModel : undefined,
  });
  if (!aiEnabled) {
    logger.warn('GEMINI_API_KEY is not set: running with the rule-based planner only');
  }
});

/**
 * Graceful shutdown: stop accepting connections, let in-flight requests finish.
 * @param {NodeJS.Signals} signal
 */
function shutdown(signal) {
  logger.info('Shutting down', { signal });
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
