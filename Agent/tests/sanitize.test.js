const { sanitizeChanges, parseRequest } = require('../src/compare/compareService');
const { compareBody } = require('./helpers');

const input = parseRequest(compareBody(), { maxInputChars: 5000 });
const good = {
  field: 'Entrance facade',
  oldValue: 'limestone',
  newValue: 'terracotta',
  evidenceOld: 'Entrance facade: limestone',
  evidenceNew: 'Entrance facade: terracotta',
  departments: ['MARKETING'],
  suggestedAction: 'Update renders.',
  confidence: 0.95,
  isInferred: false,
};

test('a fully evidenced change passes unchanged', () => {
  const { changes } = sanitizeChanges({ changes: [good] }, input);
  expect(changes).toEqual([good]);
});

test('invented evidence is marked inferred and confidence capped at 0.5', () => {
  const { changes } = sanitizeChanges(
    { changes: [{ ...good, evidenceNew: 'Entrance facade: polished marble' }] },
    input,
  );
  expect(changes[0].isInferred).toBe(true);
  expect(changes[0].confidence).toBe(0.5);
});

test('a value missing from the document is marked inferred', () => {
  const { changes } = sanitizeChanges({ changes: [{ ...good, newValue: 'red terracotta' }] }, input);
  expect(changes[0].isInferred).toBe(true);
});

test('departments outside the allowed list are removed; none left -> all allowed + inferred', () => {
  const { changes } = sanitizeChanges({ changes: [{ ...good, departments: ['finance', 'legal'] }] }, input);
  expect(changes[0].departments).toEqual(['MARKETING', 'SALES']);
  expect(changes[0].isInferred).toBe(true);
});

test('lower-case departments are accepted', () => {
  const { changes } = sanitizeChanges({ changes: [{ ...good, departments: ['sales', 'Marketing'] }] }, input);
  expect(changes[0].departments).toEqual(['SALES', 'MARKETING']);
});

test('no-op changes and duplicate fields are dropped', () => {
  const { changes } = sanitizeChanges(
    {
      changes: [
        good,
        { ...good, field: 'entrance FACADE' },
        { ...good, field: 'Apartment mix', oldValue: '2 and 3 BHK', newValue: '2 and 3 bhk' },
      ],
    },
    input,
  );
  expect(changes).toHaveLength(1);
});

test('one malformed item is dropped without failing the run', () => {
  const { changes, dropped } = sanitizeChanges({ changes: [good, { oldValue: 'x' }, 'nonsense'] }, input);
  expect(changes).toHaveLength(1);
  expect(dropped).toBe(2);
});

test('confidence is clamped to 0..1 and defaults to 0.5', () => {
  const { changes } = sanitizeChanges(
    {
      changes: [
        { ...good, confidence: 7 },
        { ...good, field: 'Clubhouse area', oldValue: '1,200 sqm', newValue: '1,350 sqm', evidenceOld: 'Clubhouse area: 1,200 sqm', evidenceNew: 'Clubhouse area: 1,350 sqm', confidence: 'high' },
      ],
    },
    input,
  );
  expect(changes[0].confidence).toBe(1);
  expect(changes[1].confidence).toBe(0.5);
});

test('added and removed items need evidence only on the side that exists', () => {
  const { changes } = sanitizeChanges(
    { changes: [{ ...good, oldValue: '', evidenceOld: '' }] },
    input,
  );
  expect(changes[0].isInferred).toBe(false);
});
