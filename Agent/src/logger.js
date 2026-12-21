// Minimal structured logger: one JSON line per event. Document text and keys are never logged.
const env = require('./config/env');

function write(level, event, data = {}) {
  if (env.NODE_ENV === 'test' && !process.env.LOG_IN_TESTS) return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...data });
  // eslint-disable-next-line no-console
  (level === 'error' ? console.error : console.log)(line);
}

module.exports = {
  info: (event, data) => write('info', event, data),
  warn: (event, data) => write('warn', event, data),
  error: (event, data) => write('error', event, data),
};
