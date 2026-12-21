const fs = require('fs');
const path = require('path');

const SECRET = process.env.AGENT_SECRET;
const SAMPLE_DIR = path.join(__dirname, '..', '..', 'Backend', 'sample-data');

// Fall back to inline copies so the Agent's tests also run when it is deployed on its own.
function sample(name, fallback) {
  const file = path.join(SAMPLE_DIR, name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fallback;
}

const V1 = sample(
  'alpha_project_a_v1.txt',
  'Project: Cedar Heights (fictional). Entrance facade: limestone. Clubhouse area: 1,200 sqm. Sales gallery opening: 15 March 2027. Apartment mix: 2 and 3 BHK.',
);
const V2 = sample(
  'alpha_project_a_v2.txt',
  'Project: Cedar Heights (fictional). Entrance facade: terracotta. Clubhouse area: 1,350 sqm. Sales gallery opening: 22 March 2027. Apartment mix: 2 and 3 BHK.',
);

function compareBody(overrides = {}) {
  return {
    project: { name: 'Cedar Heights' },
    oldVersion: { versionNumber: 1, text: V1 },
    newVersion: { versionNumber: 2, text: V2 },
    allowedDepartments: ['MARKETING', 'SALES'],
    ...overrides,
  };
}

// A provider that returns whatever the test gives it.
function fakeProvider(result, { model = 'fake-model', usage = { inputTokens: 10, outputTokens: 5 } } = {}) {
  return {
    name: 'fake',
    model,
    compare: jest.fn(async () => {
      if (result instanceof Error) throw result;
      return { model, usage, result };
    }),
  };
}

module.exports = { SECRET, V1, V2, compareBody, fakeProvider };
