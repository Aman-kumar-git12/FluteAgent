// One error type for everything the Agent reports to the Backend.
// The status codes matter: the Backend's agentClient maps 504 -> 'timeout',
// other 5xx -> 'unavailable', 4xx -> 'rejected'.
class AgentHttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AgentHttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const errors = {
  unauthorized: () => new AgentHttpError(401, 'unauthorized', 'Missing or invalid x-agent-key'),
  badRequest: (message, details) => new AgentHttpError(400, 'bad_request', message, details),
  tooLarge: (message) => new AgentHttpError(413, 'too_large', message),
  timeout: (message) => new AgentHttpError(504, 'ai_timeout', message),
  badOutput: (message, details) => new AgentHttpError(502, 'ai_bad_output', message, details),
  upstream: (message) => new AgentHttpError(502, 'ai_upstream_error', message),
  rateLimited: (message) => new AgentHttpError(503, 'ai_rate_limited', message),
  misconfigured: (message) => new AgentHttpError(503, 'ai_misconfigured', message),
};

module.exports = { AgentHttpError, ...errors };
