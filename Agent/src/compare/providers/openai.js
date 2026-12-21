const { createChatCompletionsProvider } = require('./chatCompletions');

// OpenAI (optional alternative to Gemini). Strict Structured Outputs are enforced by OpenAI.
function createOpenAIProvider({ apiKey, model, temperature, timeoutMs, client } = {}) {
  return createChatCompletionsProvider({
    name: 'openai',
    keyEnvName: 'OPENAI_API_KEY',
    modelEnvName: 'OPENAI_MODEL',
    apiKey,
    model,
    temperature,
    timeoutMs,
    client,
  });
}

module.exports = { createOpenAIProvider };
