const logger = require('../logger');
const { AgentHttpError } = require('../errors');

function notFound(_req, res) {
  res.status(404).json({ error: 'Not found', code: 'not_found' });
}

// Every error leaves as JSON { error, code } so the Backend can always parse it.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof AgentHttpError) {
    const body = { error: err.message, code: err.code };
    if (err.details) body.details = err.details;
    return res.status(err.status).json(body);
  }
  // express.json() failures
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large', code: 'too_large' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON', code: 'bad_request' });
  }
  logger.error('request.unhandled_error', { path: req.path, message: err.message });
  return res.status(500).json({ error: 'Internal error in the AI service', code: 'internal' });
}

module.exports = { notFound, errorHandler };
