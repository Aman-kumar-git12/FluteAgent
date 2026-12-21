const { extractItems, createRulesProvider } = require('../src/compare/providers/rules');
const { parseRequest } = require('../src/compare/compareService');

test('reads "Label: value" items from one line and from separate lines', () => {
  const oneLine = extractItems('Project: Cedar Heights. Clubhouse area: 1,200 sqm. Distance to metro: 2.5 km.');
  expect([...oneLine.values()].map((i) => [i.label, i.value])).toEqual([
    ['Project', 'Cedar Heights'],
    ['Clubhouse area', '1,200 sqm'],
    ['Distance to metro', '2.5 km'],
  ]);

  const lines = extractItems('- Price from: INR 1.2 Cr\n- Towers: 4\nNo label on this line');
  expect(lines.get('price from').value).toBe('INR 1.2 Cr');
  expect(lines.get('towers').value).toBe('4');
  expect(lines.size).toBe(2);
});

test('reports added and removed items', async () => {
  const input = parseRequest(
    {
      oldVersion: { versionNumber: 1, text: 'Towers: 4\nPool: rooftop' },
      newVersion: { versionNumber: 2, text: 'Towers: 4\nGym: 300 sqm' },
    },
    { maxInputChars: 5000 },
  );
  const { result } = await createRulesProvider().compare(input);
  const byField = Object.fromEntries(result.changes.map((c) => [c.field, c]));
  expect(byField.Pool).toMatchObject({ oldValue: 'rooftop', newValue: '', evidenceNew: '' });
  expect(byField.Gym).toMatchObject({ oldValue: '', newValue: '300 sqm', evidenceNew: 'Gym: 300 sqm' });
  expect(byField.Towers).toBeUndefined();
});
