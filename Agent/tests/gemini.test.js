const OpenAI = require('openai');
const { createGeminiProvider, toGeminiSchema, GEMINI_OPENAI_BASE_URL } = require('../src/compare/providers/gemini');
const { createProvider } = require('../src/compare/providers');
const { parseRequest } = require('../src/compare/compareService');
const { compareBody } = require('./helpers');

const input = parseRequest(compareBody(), { maxInputChars: 5000 });
const fakeClient = (impl) => ({ chat: { completions: { create: jest.fn(impl) } } });
const completion = (content, finish = 'stop') => ({
  model: 'gemini-2.5-flash',
  usage: { prompt_tokens: 200, completion_tokens: 80 },
  choices: [{ finish_reason: finish, message: { content } }],
});
const gemini = (client, opts = {}) =>
  createGeminiProvider({ model: 'gemini-2.5-flash', timeoutMs: 1000, reasoningEffort: 'low', client, ...opts });

test('AI_PROVIDER=gemini builds a Gemini provider on Google\'s OpenAI-compatible endpoint', () => {
  const p = createProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-flash', AI_CALL_TIMEOUT_MS: 1000 });
  expect(p.name).toBe('gemini');
  expect(p.model).toBe('gemini-2.5-flash');
  expect(GEMINI_OPENAI_BASE_URL).toBe('https://generativelanguage.googleapis.com/v1beta/openai/');
});

test('request: JSON schema without additionalProperties, max_tokens, reasoning_effort', async () => {
  const client = fakeClient(async () => completion('{"changes":[]}'));
  await gemini(client).compare({ ...input, allowedDepartments: ['MARKETING'] });

  const [req] = client.chat.completions.create.mock.calls[0];
  expect(req.model).toBe('gemini-2.5-flash');
  expect(req.response_format.type).toBe('json_schema');
  expect(JSON.stringify(req.response_format.json_schema.schema)).not.toContain('additionalProperties');
  const item = req.response_format.json_schema.schema.properties.changes.items;
  expect(item.properties.departments.items.enum).toEqual(['MARKETING']);
  expect(req.max_tokens).toBe(8192);
  expect(req).not.toHaveProperty('max_completion_tokens');
  expect(req.reasoning_effort).toBe('low');
});

test('reasoning_effort is left out when not configured', async () => {
  const client = fakeClient(async () => completion('{"changes":[]}'));
  await gemini(client, { reasoningEffort: undefined }).compare(input);
  expect(client.chat.completions.create.mock.calls[0][0]).not.toHaveProperty('reasoning_effort');
});

test('parses JSON (also when wrapped in a ```json fence) and reports usage', async () => {
  const client = fakeClient(async () => completion('```json\n{"changes":[{"field":"x"}]}\n```'));
  const out = await gemini(client).compare(input);
  expect(out).toEqual({
    model: 'gemini-2.5-flash',
    usage: { inputTokens: 200, outputTokens: 80 },
    result: { changes: [{ field: 'x' }] },
  });
});

test.each([
  ['invalid key (Gemini sends 400)', () => new OpenAI.BadRequestError(400, { message: 'API key not valid. Please pass a valid API key.' }, undefined, {}), 503, 'ai_misconfigured', /GEMINI_API_KEY/],
  ['unknown model', () => new OpenAI.NotFoundError(404, { message: 'models/gemini-x is not found' }, undefined, {}), 503, 'ai_misconfigured', /GEMINI_MODEL/],
  ['quota', () => new OpenAI.RateLimitError(429, {}, 'Resource exhausted', {}), 503, 'ai_rate_limited', /Gemini/],
  ['timeout', () => new OpenAI.APIConnectionTimeoutError(), 504, 'ai_timeout', /Gemini/],
])('%s -> %s', async (_n, makeErr, status, code, msg) => {
  const client = fakeClient(async () => {
    throw makeErr();
  });
  const err = await gemini(client).compare(input).catch((e) => e);
  expect(err).toMatchObject({ status, code });
  expect(err.message).toMatch(msg);
});

test('cut-off answer (thinking used the budget) -> 502', async () => {
  const client = fakeClient(async () => completion('{"changes":[', 'length'));
  await expect(gemini(client).compare(input)).rejects.toMatchObject({ status: 502, code: 'ai_bad_output' });
});

test('toGeminiSchema removes additionalProperties at every level and keeps the rest', () => {
  const s = toGeminiSchema({ type: 'object', additionalProperties: false, properties: { a: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['b'] } } } });
  expect(s).toEqual({ type: 'object', properties: { a: { type: 'array', items: { type: 'object', required: ['b'] } } } });
});
