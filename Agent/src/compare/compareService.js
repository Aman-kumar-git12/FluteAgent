const errors = require('../errors');
const logger = require('../logger');
const { compareRequestSchema, rawChangeSchema, rawResultSchema } = require('./schema');
const { normalize, containsEvidence } = require('./text');

const MAX_CHANGES = 50;

function parseRequest(body, { maxInputChars }) {
  const parsed = compareRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw errors.badRequest(
      'Invalid compare request',
      parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }
  const input = parsed.data;
  const total = input.oldVersion.text.length + input.newVersion.text.length;
  if (total > maxInputChars) {
    throw errors.tooLarge(
      `Documents are too long to compare (${total} characters; the limit is ${maxInputChars} for both versions together)`,
    );
  }
  return input;
}

// Cleans what a provider returned before it goes back to the Backend:
//   - wrong overall shape -> 502 (the Backend marks the run FAILED; the user can retry)
//   - single malformed items are dropped instead of failing the whole run
//   - no-op changes and duplicate fields are dropped
//   - departments are limited to the allowed list
//   - evidence is checked against the real text; anything unproven is marked isInferred
//     and its confidence is capped at 0.5
function sanitizeChanges(result, input) {
  const shape = rawResultSchema.safeParse(result);
  if (!shape.success) throw errors.badOutput('AI returned data in an unexpected format');

  const oldText = input.oldVersion.text;
  const newText = input.newVersion.text;
  const seen = new Set();
  const changes = [];
  let dropped = 0;

  for (const item of shape.data.changes) {
    const parsed = rawChangeSchema.safeParse(item);
    if (!parsed.success) {
      dropped += 1;
      continue;
    }
    const c = parsed.data;
    if (normalize(c.oldValue) === normalize(c.newValue)) continue;
    const key = normalize(c.field);
    if (seen.has(key)) continue;
    seen.add(key);

    let isInferred = c.isInferred;
    const evidenceOk =
      (!c.oldValue || (containsEvidence(oldText, c.evidenceOld) && containsEvidence(oldText, c.oldValue))) &&
      (!c.newValue || (containsEvidence(newText, c.evidenceNew) && containsEvidence(newText, c.newValue)));
    if (!evidenceOk) isInferred = true;

    let departments = [...new Set(c.departments.filter((d) => input.allowedDepartments.includes(d)))];
    if (departments.length === 0) {
      departments = [...input.allowedDepartments];
      isInferred = true;
    }

    let confidence = Number.isFinite(c.confidence) ? Math.min(1, Math.max(0, c.confidence)) : 0.5;
    if (isInferred) confidence = Math.min(confidence, 0.5);

    changes.push({
      field: c.field,
      oldValue: c.oldValue,
      newValue: c.newValue,
      evidenceOld: c.evidenceOld,
      evidenceNew: c.evidenceNew,
      departments,
      suggestedAction: c.suggestedAction || 'Review this change and update affected materials.',
      confidence: Math.round(confidence * 100) / 100,
      isInferred,
    });
    if (changes.length >= MAX_CHANGES) break;
  }

  return { changes, dropped };
}

function createCompareService({ provider, maxInputChars }) {
  async function compare(body, { requestId = '' } = {}) {
    const input = parseRequest(body, { maxInputChars });
    const raw = await provider.compare(input, { requestId });
    const { changes, dropped } = sanitizeChanges(raw.result, input);
    logger.info('compare.cleaned', {
      requestId,
      returnedByAi: Array.isArray(raw.result?.changes) ? raw.result.changes.length : 'missing',
      kept: changes.length,
      droppedMalformed: dropped,
      inferred: changes.filter((c) => c.isInferred).length,
      // Field labels + departments only (no values), to spot inconsistent department picks.
      ...(process.env.DEBUG_AI === 'true' && {
        fields: changes.map((c) => `${c.field} -> ${c.departments.join('+')}${c.isInferred ? ' (inferred)' : ''}`),
      }),
    });
    return {
      model: raw.model || provider.model,
      usage: {
        inputTokens: Math.max(0, Math.round(raw.usage?.inputTokens || 0)),
        outputTokens: Math.max(0, Math.round(raw.usage?.outputTokens || 0)),
      },
      changes,
      meta: { provider: provider.name, droppedItems: dropped },
    };
  }
  return { compare };
}

module.exports = { createCompareService, parseRequest, sanitizeChanges, MAX_CHANGES };
