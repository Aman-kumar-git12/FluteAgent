const env = require('./config/env');
const logger = require('./logger');
const { createApp } = require('./app');

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info('agent.started', {
    port: env.PORT,
    env: env.NODE_ENV,
    provider: env.AI_PROVIDER,
    model: env.AI_PROVIDER === 'openai' ? env.OPENAI_MODEL : 'rules-v1',
  });
});

// Give a slow AI call time to finish (or time out cleanly) before Node drops the socket.
server.requestTimeout = env.OPENAI_TIMEOUT_MS + 10000;

function shutdown(signal) {
  logger.info('agent.stopping', { signal });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
