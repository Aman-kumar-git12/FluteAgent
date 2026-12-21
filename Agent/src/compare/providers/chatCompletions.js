const OpenAI = require('openai');
const errors = require('../../errors');
const logger = require('../../logger');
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
  fallbackModel,
  maxRetries = 0,
  retryDelayMs = 800,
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

  async function compare(input, { requestId = '' } = {}) {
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

    // Gemini's free tier is often briefly overloaded (HTTP 503). Temporary errors are retried with
    // a short back-off, then the fallback model is tried - all within ONE time budget (timeoutMs),
    // so the Agent still answers before the Backend's AI_TIMEOUT_MS.
    const deadline = Date.now() + timeoutMs;
    const models = [model, ...(fallbackModel && fallbackModel !== model ? [fallbackModel] : [])];
    let completion;
    let lastError;
    let started = Date.now();
    outer: for (const m of models) {
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        const remaining = deadline - Date.now();
        // The first call always runs; a retry only when there is still time for a useful answer.
        if (completion === undefined && lastError && remaining < 2000) break outer;
        started = Date.now();
        try {
          completion = await api.chat.completions.create({ ...request, model: m }, { timeout: remaining });
          if (m !== model || attempt > 0) {
            logger.warn('ai.call.recovered', { requestId, provider: name, model: m, attempt: attempt + 1 });
          }
          break outer;
        } catch (err) {
          lastError = err;
          const transient = isTransient(err);
          // The vendor's own status + message (e.g. 503 "The model is overloaded") - no key, no document text.
          logger.error('ai.call.failed', {
            requestId,
            provider: name,
            model: m,
            attempt: attempt + 1,
            upstreamStatus: err?.status,
            upstreamError: String(err?.error?.message || err?.message || err).slice(0, 300),
            errorType: err?.name,
            willRetry: transient,
            ms: Date.now() - started,
          });
          if (!transient) throw mapApiError(err, { timeoutMs, name, keyEnvName, modelEnvName });
          if (err?.status === 429) break; // quota: retrying the same model won't help; try the fallback
          if (attempt < maxRetries) await sleep(Math.min(retryDelayMs * 2 ** attempt, Math.max(0, deadline - Date.now() - 2000)));
        }
      }
    }
    if (!completion) {
      throw mapApiError(lastError || new OpenAI.APIConnectionTimeoutError(), { timeoutMs, name, keyEnvName, modelEnvName });
    }

    const choice = completion?.choices?.[0];
    const message = choice?.message;
    logger.info('ai.call.done', {
      requestId,
      provider: name,
      model: completion?.model || model,
      finishReason: choice?.finish_reason,
      refusal: Boolean(message?.refusal),
      replyChars: (message?.content || '').length,
      inputTokens: completion?.usage?.prompt_tokens,
      outputTokens: completion?.usage?.completion_tokens,
      ms: Date.now() - started,
    });
    if (message?.refusal) throw errors.badOutput(`AI refused the request: ${message.refusal}`);
    if (choice?.finish_reason === 'length') {
      throw errors.badOutput('AI response was cut off (too many changes or documents too long)');
    }

    let parsed;
    try {
      parsed = JSON.parse(stripCodeFence(message?.content ?? ''));
    } catch {
      logger.error('ai.reply.not_json', {
        requestId,
        provider: name,
        replyChars: String(message?.content || '').length,
        ...(process.env.DEBUG_AI === 'true' && { replyStart: String(message?.content || '').slice(0, 120) }),
      });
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Worth another try: overloaded / server errors / rate limit / network blips. Not: bad key, bad request, timeout.
function isTransient(err) {
  if (err instanceof OpenAI.APIConnectionTimeoutError || err?.name === 'APIConnectionTimeoutError') return false;
  if (err instanceof OpenAI.APIUserAbortError) return false;
  if (err instanceof OpenAI.APIConnectionError) return true;
  return [429, 500, 502, 503, 504].includes(err?.status);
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

module.exports = { createChatCompletionsProvider, mapApiError, stripCodeFence, isTransient };
