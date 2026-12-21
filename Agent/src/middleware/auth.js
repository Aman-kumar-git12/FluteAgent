const crypto = require('crypto');
const { unauthorized } = require('../errors');

// Only the Backend may call the Agent. It proves this with the shared AGENT_SECRET.
// Hashing both sides first gives equal-length buffers, so timingSafeEqual never throws
// and the comparison takes the same time whether the key is close or not.
function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function requireAgentKey(secret) {
  const expected = digest(secret);
  return (req, _res, next) => {
    const given = req.get('x-agent-key');
    if (!given || !crypto.timingSafeEqual(digest(given), expected)) return next(unauthorized());
    return next();
  };
}

module.exports = { requireAgentKey };
