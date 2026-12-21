const OpenAI = require('openai');
const { createGeminiProvider } = require('../src/compare/providers/gemini');
const { parseRequest } = require('../src/compare/compareService');
const { compareBody } = require('./helpers');

// Gemini's free tier often answers 503 "model is overloaded". The Agent retries and then
// falls back to a second model instead of failing the whole comparison.
const input = parseRequest(compareBody(), { maxInputChars: 5000 });
const ok = (model = 'gemini-2.5-flash') => ({
  model,
  usage: { prompt_tokens: 10, completion_tokens: 5 },
  choices: [{ finish_reason: 'stop', message: { content: '{"changes":[]}' } }],
});
const overloaded = () => new OpenAI.InternalServerError(503, {}, 'The model is overloaded', {});
const clientFrom = (...steps) => {
  const create = jest.fn();
  steps.forEach((s) => create.mockImplementationOnce(async () => { if (s instanceof Error) throw s; return s; }));
  return { chat: { completions: { create } } };
};
const provider = (client, opts = {}) =>
  createGeminiProvider({
    model: 'gemini-2.5-flash',
    fallbackModel: 'gemini-2.5-flash-lite',
    maxRetries: 2,
    retryDelayMs: 1,
    timeoutMs: 10000,
    client,
    ...opts,
  });

test('503 once, then success: retried on the same model', async () => {
  const client = clientFrom(overloaded(), ok());
  const out = await provider(client).compare(input);
  expect(out.result).toEqual({ changes: [] });
  expect(client.chat.completions.create).toHaveBeenCalledTimes(2);
  expect(client.chat.completions.create.mock.calls.map(([r]) => r.model)).toEqual(['gemini-2.5-flash', 'gemini-2.5-flash']);
});

test('main model stays overloaded: falls back to the fallback model', async () => {
  const client = clientFrom(overloaded(), overloaded(), overloaded(), ok('gemini-2.5-flash-lite'));
  const out = await provider(client).compare(input);
  expect(out.model).toBe('gemini-2.5-flash-lite');
  expect(client.chat.completions.create.mock.calls.map(([r]) => r.model)).toEqual([
    'gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite',
  ]);
});

test('quota (429): no retry on the same model, goes straight to the fallback', async () => {
  const client = clientFrom(new OpenAI.RateLimitError(429, {}, 'Resource exhausted', {}), ok('gemini-2.5-flash-lite'));
  const out = await provider(client).compare(input);
  expect(out.model).toBe('gemini-2.5-flash-lite');
  expect(client.chat.completions.create).toHaveBeenCalledTimes(2);
});

test('everything overloaded: 502 upstream error after all attempts', async () => {
  const client = clientFrom(...Array(6).fill(0).map(overloaded));
  await expect(provider(client).compare(input)).rejects.toMatchObject({ status: 502, code: 'ai_upstream_error' });
  expect(client.chat.completions.create).toHaveBeenCalledTimes(6);
});

test('bad API key is not retried', async () => {
  const client = clientFrom(new OpenAI.BadRequestError(400, {}, 'API key not valid', {}));
  await expect(provider(client).compare(input)).rejects.toMatchObject({ code: 'ai_misconfigured' });
  expect(client.chat.completions.create).toHaveBeenCalledTimes(1);
});
