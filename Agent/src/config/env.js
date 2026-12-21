// Loads and validates environment variables once. The Agent refuses to start with bad config
// instead of failing later inside a request.
require('dotenv').config();
const { z } = require('zod');

const optionalNumber = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : Number(v)))
  .refine((v) => v === undefined || Number.isFinite(v), 'must be a number');

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5001),
    AGENT_SECRET: z.string().min(16, 'AGENT_SECRET must be at least 16 characters'),

    // gemini (default) | openai | rules (no AI, no cost)
    AI_PROVIDER: z.enum(['gemini', 'openai', 'rules']).default('gemini'),

    GEMINI_API_KEY: z.string().optional().default(''),
    GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
    // Used when GEMINI_MODEL stays overloaded (503) or out of quota (429). Set to "none" to disable.
    GEMINI_FALLBACK_MODEL: z.string().optional().default('gemini-flash-lite-latest')
      .transform((v) => (!v.trim() || v.trim().toLowerCase() === 'none' ? undefined : v.trim())),
    // Extra attempts per model for temporary errors (503 overloaded, 500, network blips).
    AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
    GEMINI_BASE_URL: optionalString,
    GEMINI_TEMPERATURE: optionalNumber,
    GEMINI_REASONING_EFFORT: z
      .string()
      .optional()
      .default('low')
      .transform((v) => v.trim() || undefined)
      .pipe(z.enum(['none', 'low', 'medium', 'high']).optional()),

    OPENAI_API_KEY: z.string().optional().default(''),
    OPENAI_MODEL: z.string().min(1).default('gpt-4o-mini'),
    OPENAI_TEMPERATURE: optionalNumber,

    // Max time for one AI call. OPENAI_TIMEOUT_MS is the old name and still accepted.
    AI_CALL_TIMEOUT_MS: z.coerce.number().int().positive().optional(),
    OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().optional(),
    MAX_INPUT_CHARS: z.coerce.number().int().positive().default(40000),
  })
  .superRefine((v, ctx) => {
    if (v.AI_PROVIDER === 'gemini' && !v.GEMINI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY is required when AI_PROVIDER=gemini (or set AI_PROVIDER=rules)',
      });
    }
    if (v.AI_PROVIDER === 'openai' && !v.OPENAI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OPENAI_API_KEY'],
        message: 'OPENAI_API_KEY is required when AI_PROVIDER=openai (or set AI_PROVIDER=rules)',
      });
    }
  })
  .transform((v) => ({ ...v, AI_CALL_TIMEOUT_MS: v.AI_CALL_TIMEOUT_MS ?? v.OPENAI_TIMEOUT_MS ?? 25000 }));

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

const env = parsed.data;
env.ACTIVE_MODEL = { gemini: env.GEMINI_MODEL, openai: env.OPENAI_MODEL, rules: 'rules-v1' }[env.AI_PROVIDER];

module.exports = env;
