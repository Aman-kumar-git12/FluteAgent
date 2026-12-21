const { z } = require('zod');

const DEPARTMENTS = ['MARKETING', 'SALES'];

// ---- Request from the Backend (see Backend/README.md, "Agent contract") ----
const versionSchema = z.object({
  versionNumber: z.coerce.number().int().positive(),
  text: z.string().refine((t) => t.trim().length > 0, 'text must not be empty'),
});

const compareRequestSchema = z
  .object({
    project: z.object({ name: z.string().trim().max(200).optional() }).optional(),
    oldVersion: versionSchema,
    newVersion: versionSchema,
    allowedDepartments: z
      .array(z.string().trim().toUpperCase().pipe(z.enum(DEPARTMENTS)))
      .min(1)
      .optional(),
  })
  .transform((v) => ({
    projectName: v.project?.name || '',
    oldVersion: v.oldVersion,
    newVersion: v.newVersion,
    allowedDepartments: [...new Set(v.allowedDepartments || DEPARTMENTS)],
  }));

// ---- What a provider (Gemini, OpenAI or rules) returns, before the Agent cleans it ----
// Lenient on purpose: odd types are coerced rather than failing the whole run.
const text = (max) =>
  z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max)));

const rawChangeSchema = z.object({
  field: z.string().trim().min(1).max(200),
  oldValue: text(1000),
  newValue: text(1000),
  evidenceOld: text(2000),
  evidenceNew: text(2000),
  departments: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .transform((v) => [].concat(v || []).map((d) => String(d).trim().toUpperCase())),
  suggestedAction: text(1000),
  confidence: z
    .any()
    .optional()
    .transform((v) => (v === undefined || v === null || v === '' ? undefined : Number(v))),
  isInferred: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true')),
});

const rawResultSchema = z.object({ changes: z.array(z.unknown()).max(500) });

// ---- JSON schema sent to the AI (Gemini / OpenAI structured output) ----
// OpenAI strict mode needs every property listed in `required` and additionalProperties: false.
function openAiResponseSchema(allowedDepartments) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['changes'],
    properties: {
      changes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'field',
            'oldValue',
            'newValue',
            'evidenceOld',
            'evidenceNew',
            'departments',
            'suggestedAction',
            'confidence',
            'isInferred',
          ],
          properties: {
            field: { type: 'string', description: 'Name of the changed item, as labelled in the document' },
            oldValue: { type: 'string', description: 'Value in the old version, copied exactly; "" if the item was added' },
            newValue: { type: 'string', description: 'Value in the new version, copied exactly; "" if the item was removed' },
            evidenceOld: { type: 'string', description: 'Verbatim quote from the old version; "" if added' },
            evidenceNew: { type: 'string', description: 'Verbatim quote from the new version; "" if removed' },
            departments: { type: 'array', items: { type: 'string', enum: allowedDepartments } },
            suggestedAction: { type: 'string', description: 'One short, concrete next step for the departments' },
            confidence: { type: 'number', description: '0 to 1' },
            isInferred: { type: 'boolean', description: 'true if the department impact is a judgement, not stated' },
          },
        },
      },
    },
  };
}

module.exports = {
  DEPARTMENTS,
  compareRequestSchema,
  rawChangeSchema,
  rawResultSchema,
  openAiResponseSchema,
};
