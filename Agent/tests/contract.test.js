// Contract test: whatever the Agent returns must be accepted by the Backend's own parser
// (Backend/src/services/changeParser.js). Skipped when the Agent is checked out on its own.
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createRulesProvider } = require('../src/compare/providers/rules');
const { SECRET, V1, V2, compareBody, fakeProvider } = require('./helpers');

const parserPath = path.join(__dirname, '..', '..', 'Backend', 'src', 'services', 'changeParser.js');
const haveBackend =
  fs.existsSync(parserPath) && fs.existsSync(path.join(__dirname, '..', '..', 'Backend', 'node_modules', 'zod'));
const maybe = haveBackend ? describe : describe.skip;

maybe('Agent response -> Backend changeParser', () => {
  // eslint-disable-next-line global-require, import/no-dynamic-require
  const { parseAgentResponse } = haveBackend ? require(parserPath) : {};

  test('rules output is accepted with no inferred flags', async () => {
    const res = await request(createApp({ provider: createRulesProvider() }))
      .post('/v1/compare')
      .set('x-agent-key', SECRET)
      .send(compareBody());
    const parsed = parseAgentResponse(res.body, V1, V2);
    expect(parsed.changes).toHaveLength(3);
    expect(parsed.changes.every((c) => !c.isInferred)).toBe(true);
    expect(parsed.model).toBe('rules-v1');
  });

  test('an Agent-flagged inferred change stays inferred in the Backend', async () => {
    const provider = fakeProvider({
      changes: [
        {
          field: 'Entrance facade',
          oldValue: 'limestone',
          newValue: 'terracotta',
          evidenceOld: 'Entrance facade: limestone',
          evidenceNew: 'Entrance facade: terracotta (premium)',
          departments: ['MARKETING'],
          suggestedAction: 'Update renders.',
          confidence: 0.9,
          isInferred: false,
        },
      ],
    });
    const res = await request(createApp({ provider })).post('/v1/compare').set('x-agent-key', SECRET).send(compareBody());
    expect(res.body.changes[0].isInferred).toBe(true);
    const parsed = parseAgentResponse(res.body, V1, V2);
    expect(parsed.changes[0].isInferred).toBe(true);
    expect(parsed.changes[0].confidence).toBeLessThanOrEqual(0.5);
    expect(parsed.usage).toEqual({ inputTokens: 10, outputTokens: 5 });
  });
});
