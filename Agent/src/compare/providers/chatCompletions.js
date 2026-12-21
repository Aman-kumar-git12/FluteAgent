const OpenAI = require('openai');
const errors = require('../../errors');
const { buildMessages } = require('../prompt');
const { openAiResponseSchema } = require('../schema');

// Shared code for any vendor that speaks the OpenAI "chat completions" API.
// Used by the Gemini provider (Google's OpenAI-compatible endpoint) and the OpenAI provider.
// The reply is requested as JSON in a fixed schema; the Agent still validates it afterwards
// (see compareService.js), because not every vendor enforces the schema strictly.
//
// `client` can be injected by tests; otherwise a real client is built from the options.
function createChatCompletionsProvider({
  name,
  keyEnvName,
  modelEnvName,
  apiKey,
  baseURL,
  model,
  temperature,
  timeoutMs,
  maxTokensParam = 'max_completion_tokens',
  maxTokens = 4000,
  extraParams = {},
  transformSchema = (s) => s,
  client,
}) {
  // maxRetries: 0 - the Backend has its own Retry button, and an automatic retry here
  // would push the call past the Backend's AI_TIMEOUT_MS.
  const api = client || new OpenAI({ apiKey, baseURL, timeout: timeoutMs, maxRetries: 0 });

  async function compare(input) {
    const request = {
      model,
      messages: buildMessages(input),
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'change_summary',
          strict: true,
          schema: transformSchema(openAiResponseSchema(input.allowedDepartments)),
        },
      },
      [maxTokensParam]: maxTokens,
      ...extraParams,
    };
    if (temperature !== undefined) request.temperature = temperature;

    let completion;
    try {
      completion = await api.chat.completions.create(request, { timeout: timeoutMs });
    } catch (err) {
      throw mapApiError(err, { timeoutMs, name, keyEnvName, modelEnvName });
    }

    const choice = completion?.choices?.[0];
    const message = choice?.message;
    if (message?.refusal) throw errors.badOutput(`AI refused the request: ${message.refusal}`);
    if (choice?.finish_reason === 'length') {
      throw errors.badOutput('AI response was cut off (too many changes or documents too long)');
    }

    let parsed;
    try {
      parsed = JSON.parse(stripCodeFence(message?.content ?? ''));
    } catch {
      throw errors.badOutput('AI returned text that is not valid JSON');
    }

    return {
      model: completion.model || model,
      usage: {
        inputTokens: completion.usage?.prompt_tokens || 0,
        outputTokens: completion.usage?.completion_tokens || 0,
      },
      result: parsed,
    };
  }

  return { name, model, compare };
}

// Some models wrap JSON in ```json fences even in JSON mode.
function stripCodeFence(text) {
  const m = String(text).trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return m ? m[1] : text;
}

// Turns SDK errors into Agent errors with a status the Backend understands.
// Messages are kept generic: no keys or request details leave this service.
function mapApiError(err, { timeoutMs, name = 'AI', keyEnvName = 'the API key', modelEnvName = 'the model' } = {}) {
  const vendor = name === 'gemini' ? 'Gemini' : name === 'openai' ? 'OpenAI' : 'AI provider';
  if (err instanceof OpenAI.APIConnectionTimeoutError || err?.name === 'APIConnectionTimeoutError') {
    return errors.timeout(`${vendor} did not answer within ${Math.round(timeoutMs / 1000)}s`);
  }
  if (err instanceof OpenAI.APIUserAbortError) return errors.timeout(`${vendor} request was aborted`);
  if (err instanceof OpenAI.APIConnectionError) return errors.upstream(`Could not reach ${vendor}`);
  if (err instanceof OpenAI.APIError) {
    const text = String(err.message || '');
    // Gemini answers an invalid key with 400 "API key not valid".
    if (err.status === 401 || err.status === 403 || /api[_ ]key/i.test(text)) {
      return errors.misconfigured(`${vendor} rejected the API key (check ${keyEnvName})`);
    }
    if (err.status === 429) return errors.rateLimited(`${vendor} rate limit or quota reached; try again later`);
    if (err.status === 400 || err.status === 404) {
      return errors.misconfigured(`${vendor} rejected the request (check ${modelEnvName}): ${text.slice(0, 200)}`);
    }
    return errors.upstream(`${vendor} error (HTTP ${err.status ?? 'unknown'})`);
  }
  return err;
}

module.exports = { createChatCompletionsProvider, mapApiError, stripCodeFence };
