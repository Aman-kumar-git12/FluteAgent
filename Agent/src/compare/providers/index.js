const { createGeminiProvider } = require('./gemini');
const { createOpenAIProvider } = require('./openai');
const { createRulesProvider } = require('./rules');

// Picks the provider from config (AI_PROVIDER, default gemini). Adding another AI vendor =
// one new file with a compare(input) -> { model, usage, result } function, plus one line here.
function createProvider(config) {
  if (config.AI_PROVIDER === 'rules') return createRulesProvider();
  if (config.AI_PROVIDER === 'openai') {
    return createOpenAIProvider({
      apiKey: config.OPENAI_API_KEY,
      model: config.OPENAI_MODEL,
      temperature: config.OPENAI_TEMPERATURE,
      timeoutMs: config.AI_CALL_TIMEOUT_MS,
    });
  }
  return createGeminiProvider({
    apiKey: config.GEMINI_API_KEY,
    model: config.GEMINI_MODEL,
    fallbackModel: config.GEMINI_FALLBACK_MODEL,
    maxRetries: config.AI_MAX_RETRIES,
    baseURL: config.GEMINI_BASE_URL,
    temperature: config.GEMINI_TEMPERATURE,
    reasoningEffort: config.GEMINI_REASONING_EFFORT,
    timeoutMs: config.AI_CALL_TIMEOUT_MS,
  });
}

module.exports = { createProvider };
