const request = require('supertest');
const { createApp } = require('../src/app');
const { createRulesProvider } = require('../src/compare/providers/rules');
const errors = require('../src/errors');
const { SECRET, compareBody, fakeProvider } = require('./helpers');

const post = (app, body, key = SECRET) => {
  const req = request(app).post('/v1/compare');
  if (key) req.set('x-agent-key', key);
  return req.send(body);
};

describe('auth', () => {
  const app = createApp({ provider: fakeProvider({ changes: [] }) });

  test('missing key -> 401', async () => {
    const res = await post(app, compareBody(), null);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthorized');
  });

  test('wrong key -> 401, provider never called', async () => {
    const provider = fakeProvider({ changes: [] });
    const res = await post(createApp({ provider }), compareBody(), 'wrong-key-wrong-key');
    expect(res.status).toBe(401);
    expect(provider.compare).not.toHaveBeenCalled();
  });

  test('health is public and leaks no secrets', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });
});

describe('request validation', () => {
  const app = createApp({ provider: fakeProvider({ changes: [] }) });

  test('empty document -> 400', async () => {
    const res = await post(app, compareBody({ newVersion: { versionNumber: 2, text: '   ' } }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('bad_request');
  });

  test('unknown department -> 400', async () => {
    const res = await post(app, compareBody({ allowedDepartments: ['FINANCE'] }));
    expect(res.status).toBe(400);
  });

  test('malformed JSON -> 400', async () => {
    const res = await request(app)
      .post('/v1/compare')
      .set('x-agent-key', SECRET)
      .set('content-type', 'application/json')
      .send('{"oldVersion":');
    expect(res.status).toBe(400);
  });

  test('documents over MAX_INPUT_CHARS -> 413', async () => {
    const big = 'x'.repeat(3000);
    const res = await post(
      app,
      compareBody({ oldVersion: { versionNumber: 1, text: big }, newVersion: { versionNumber: 2, text: big } }),
    );
    expect(res.status).toBe(413);
  });
});

describe('POST /v1/compare with the rules provider (sample data)', () => {
  test('finds exactly the three changed fields with verbatim evidence', async () => {
    const res = await post(createApp({ provider: createRulesProvider() }), compareBody());
    expect(res.status).toBe(200);
    expect(res.body.model).toBe('rules-v1');

    const byField = Object.fromEntries(res.body.changes.map((c) => [c.field, c]));
    expect(Object.keys(byField).sort()).toEqual(['Clubhouse area', 'Entrance facade', 'Sales gallery opening']);

    expect(byField['Entrance facade']).toMatchObject({
      oldValue: 'limestone',
      newValue: 'terracotta',
      evidenceOld: 'Entrance facade: limestone',
      evidenceNew: 'Entrance facade: terracotta',
      isInferred: false,
    });
    expect(byField['Entrance facade'].departments).toContain('MARKETING');
    expect(byField['Sales gallery opening'].departments).toContain('SALES');
    expect(byField['Clubhouse area']).toMatchObject({ oldValue: '1,200 sqm', newValue: '1,350 sqm' });
  });

  test('respects allowedDepartments', async () => {
    const res = await post(createApp({ provider: createRulesProvider() }), compareBody({ allowedDepartments: ['SALES'] }));
    expect(res.status).toBe(200);
    for (const c of res.body.changes) expect(c.departments).toEqual(['SALES']);
  });
});

describe('provider failures map to statuses the Backend understands', () => {
  test.each([
    ['timeout', errors.timeout('slow'), 504],
    ['bad output', errors.badOutput('junk'), 502],
    ['rate limit', errors.rateLimited('busy'), 503],
    ['unexpected crash', new Error('boom'), 500],
  ])('%s', async (_name, err, status) => {
    const res = await post(createApp({ provider: fakeProvider(err) }), compareBody());
    expect(res.status).toBe(status);
    expect(typeof res.body.error).toBe('string');
    expect(res.body.error).not.toContain('boom'); // internal messages are not leaked
  });

  test('result with the wrong shape -> 502', async () => {
    const res = await post(createApp({ provider: fakeProvider({ items: [] }) }), compareBody());
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('ai_bad_output');
  });
});
