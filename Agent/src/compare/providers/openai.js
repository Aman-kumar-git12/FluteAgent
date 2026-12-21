const OpenAI = require('openai');
const errors = require('../../errors');
const { buildMessages } = require('../prompt');
const { openAiResponseSchema } = require('../schema');

// Calls OpenAI with Structured Outputs (a strict JSON schema), so the reply is JSON in the
// expected shape. The Agent still validates it afterwards (see compareService.js).
//
// `client` can be injected by tests; otherwise a real OpenAI client is built from the config.
function createOpenAIProvider({ apiKey, model, temperature, timeoutMs, client } = {}) {
  // maxRetries: 0 - the Backend has its own Retry button, and an automatic retry here
  // would push the call past the Backend's AI_TIMEOUT_MS.
  const openai = client || new OpenAI({ apiKey, timeout: timeoutMs, maxRetries: 0 });

  async function compare(input) {
    const request = {
      model,
      messages: buildMessages(input),
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'change_summary',
          strict: true,
          schema: openAiResponseSchema(input.allowedDepartments),
        },
      },
      max_completion_tokens: 4000,
    };
    if (temperature !== undefined) request.temperature = temperature;

    let completion;
    try {
      completion = await openai.chat.completions.create(request, { timeout: timeoutMs });
    } catch (err) {
      throw mapOpenAIError(err, timeoutMs);
    }

    const choice = completion?.choices?.[0];
    const message = choice?.message;
    if (message?.refusal) throw errors.badOutput(`AI refused the request: ${message.refusal}`);
    if (choice?.finish_reason === 'length') {
      throw errors.badOutput('AI response was cut off (too many changes or documents too long)');
    }

    let parsed;
    try {
      parsed = JSON.parse(message?.content ?? '');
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

  return { name: 'openai', model, compare };
}

// Turns OpenAI SDK errors into Agent errors with a status the Backend understands.
// Messages are kept generic: no keys or request details leave this service.
function mapOpenAIError(err, timeoutMs) {
  if (err instanceof OpenAI.APIConnectionTimeoutError || err?.name === 'APIConnectionTimeoutError') {
    return errors.timeout(`AI did not answer within ${Math.round(timeoutMs / 1000)}s`);
  }
  if (err instanceof OpenAI.APIUserAbortError) return errors.timeout('AI request was aborted');
  if (err instanceof OpenAI.APIConnectionError) return errors.upstream('Could not reach the AI provider');
  if (err instanceof OpenAI.APIError) {
    if (err.status === 401 || err.status === 403) {
      return errors.misconfigured('AI provider rejected the API key (check OPENAI_API_KEY)');
    }
    if (err.status === 429) return errors.rateLimited('AI provider rate limit or quota reached; try again later');
    if (err.status === 400 || err.status === 404) {
      return errors.misconfigured(`AI provider rejected the request (check OPENAI_MODEL): ${err.message}`);
    }
    return errors.upstream(`AI provider error (HTTP ${err.status ?? 'unknown'})`);
  }
  return err;
}

module.exports = { createOpenAIProvider, mapOpenAIError };
