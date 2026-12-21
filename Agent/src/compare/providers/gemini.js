const { createChatCompletionsProvider } = require('./chatCompletions');

// Google Gemini - the default provider. Called through Google's OpenAI-compatible endpoint,
// so it shares the request/response code with the OpenAI provider.
const GEMINI_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';

// Gemini's schema support is a subset of JSON Schema; `additionalProperties` is not
// accepted everywhere, so it is removed. compareService.js drops unexpected keys anyway.
function toGeminiSchema(node) {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'additionalProperties') continue;
    out[k] = toGeminiSchema(v);
  }
  return out;
}

function createGeminiProvider({ apiKey, model, fallbackModel, maxRetries, retryDelayMs, baseURL, temperature, timeoutMs, reasoningEffort, client } = {}) {
  return createChatCompletionsProvider({
    name: 'gemini',
    keyEnvName: 'GEMINI_API_KEY',
    modelEnvName: 'GEMINI_MODEL',
    apiKey,
    baseURL: baseURL || GEMINI_OPENAI_BASE_URL,
    model,
    fallbackModel,
    maxRetries,
    retryDelayMs,
    temperature,
    timeoutMs,
    // Gemini 2.5 "thinking" tokens count against the output budget, so leave generous room.
    maxTokensParam: 'max_tokens',
    maxTokens: 8192,
    // Limits thinking time so the answer arrives well within the Backend's timeout.
    extraParams: reasoningEffort ? { reasoning_effort: reasoningEffort } : {},
    transformSchema: toGeminiSchema,
    client,
  });
}

module.exports = { createGeminiProvider, toGeminiSchema, GEMINI_OPENAI_BASE_URL };
