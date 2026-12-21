// Same normalisation rules as the Backend (Backend/src/utils/text.js), so a quote the Agent
// accepts as evidence is also accepted by the Backend's own check.
function normalize(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// True when `snippet` really appears in `source` (whitespace/case-insensitive).
function containsEvidence(source, snippet) {
  const s = normalize(snippet);
  if (!s) return false;
  return normalize(source).includes(s);
}

module.exports = { normalize, containsEvidence };
