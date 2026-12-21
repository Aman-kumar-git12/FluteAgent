const { createOpenAIProvider } = require('./openai');
const { createRulesProvider } = require('./rules');

// Picks the provider from config. Adding another AI vendor = one new file with a
// compare(input) -> { model, usage, result } function, plus one line here.
function createProvider(config) {
  if (config.AI_PROVIDER === 'rules') return createRulesProvider();
  return createOpenAIProvider({
    apiKey: config.OPENAI_API_KEY,
    model: config.OPENAI_MODEL,
    temperature: config.OPENAI_TEMPERATURE,
    timeoutMs: config.OPENAI_TIMEOUT_MS,
  });
}

module.exports = { createProvider };
