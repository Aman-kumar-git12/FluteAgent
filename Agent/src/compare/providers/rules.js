const { normalize } = require('../text');

// A deterministic provider with no AI and no cost. It reads "Label: value" items from both
// versions and reports added, removed and changed labels. Used for local demos without an
// OpenAI key and as a predictable baseline in tests. It cannot see changes in free-form prose.

// Split before ". Label:" so one-line briefs ("A: x. B: y.") become separate items,
// while values like "1,200 sqm" or "2.5 km" stay whole.
const ITEM_SPLIT = /\.\s+(?=[A-Z][^:.\n]{0,60}:)|;\s*(?=[^:;\n]{1,60}:)/;
const ITEM = /^\s*(?:[-*\u2022]\s*)?([^:\n]{1,80}?)\s*:\s*(.+?)\s*\.?\s*$/;

function extractItems(text) {
  const items = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    for (const segment of line.split(ITEM_SPLIT)) {
      const m = segment.match(ITEM);
      if (!m) continue;
      const label = m[1].trim();
      const value = m[2].trim();
      const key = normalize(label);
      if (!key || items.has(key)) continue;
      // Evidence is the segment itself, minus a trailing period: always a verbatim substring.
      items.set(key, { label, value, evidence: segment.trim().replace(/\.$/, '') });
    }
  }
  return items;
}

const SALES_WORDS =
  /price|pricing|cost|payment|booking|discount|offer|unit|mix|bhk|inventory|availab|launch|opening|handover|possession|date|area|size|sq\s?ft|sqm|carpet|floor|tower|parking|gallery/i;
const MARKETING_WORDS =
  /facade|façade|design|material|finish|colou?r|amenit|clubhouse|pool|garden|landscap|brand|name|logo|theme|view|interior|lobby|render|brochure|tagline|project/i;

function departmentsFor(label, value, allowed) {
  const text = `${label} ${value}`;
  const picked = [];
  if (MARKETING_WORDS.test(text)) picked.push('MARKETING');
  if (SALES_WORDS.test(text)) picked.push('SALES');
  const valid = picked.filter((d) => allowed.includes(d));
  return { departments: valid.length ? valid : [...allowed], guessed: valid.length === 0 };
}

function createRulesProvider() {
  async function compare({ oldVersion, newVersion, allowedDepartments }) {
    const before = extractItems(oldVersion.text);
    const after = extractItems(newVersion.text);
    const changes = [];

    for (const [key, oldItem] of before) {
      const newItem = after.get(key);
      if (newItem && normalize(newItem.value) === normalize(oldItem.value)) continue;
      const label = (newItem || oldItem).label;
      const { departments, guessed } = departmentsFor(label, `${oldItem.value} ${newItem?.value || ''}`, allowedDepartments);
      changes.push({
        field: label,
        oldValue: oldItem.value,
        newValue: newItem ? newItem.value : '',
        evidenceOld: oldItem.evidence,
        evidenceNew: newItem ? newItem.evidence : '',
        departments,
        suggestedAction: newItem
          ? `Update all materials that mention "${label}" from "${oldItem.value}" to "${newItem.value}".`
          : `"${label}" was removed from the brief; remove or confirm it in all materials.`,
        confidence: newItem ? 0.9 : 0.8,
        isInferred: guessed,
      });
    }
    for (const [key, newItem] of after) {
      if (before.has(key)) continue;
      const { departments, guessed } = departmentsFor(newItem.label, newItem.value, allowedDepartments);
      changes.push({
        field: newItem.label,
        oldValue: '',
        newValue: newItem.value,
        evidenceOld: '',
        evidenceNew: newItem.evidence,
        departments,
        suggestedAction: `New item "${newItem.label}: ${newItem.value}"; add it to the relevant materials.`,
        confidence: 0.8,
        isInferred: guessed,
      });
    }

    return { model: 'rules-v1', usage: { inputTokens: 0, outputTokens: 0 }, result: { changes } };
  }

  return { name: 'rules', model: 'rules-v1', compare };
}

module.exports = { createRulesProvider, extractItems };
