// Loads and validates environment variables once. The Agent refuses to start with bad config
// instead of failing later inside a request.
require('dotenv').config();
const { z } = require('zod');

const optionalNumber = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : Number(v)))
  .refine((v) => v === undefined || Number.isFinite(v), 'must be a number');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5001),
    AGENT_SECRET: z.string().min(16, 'AGENT_SECRET must be at least 16 characters'),
    AI_PROVIDER: z.enum(['openai', 'rules']).default('openai'),
    OPENAI_API_KEY: z.string().optional().default(''),
    OPENAI_MODEL: z.string().min(1).default('gpt-4o-mini'),
    OPENAI_TEMPERATURE: optionalNumber,
    OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(25000),
    MAX_INPUT_CHARS: z.coerce.number().int().positive().default(40000),
  })
  .superRefine((v, ctx) => {
    if (v.AI_PROVIDER === 'openai' && !v.OPENAI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OPENAI_API_KEY'],
        message: 'OPENAI_API_KEY is required when AI_PROVIDER=openai (or set AI_PROVIDER=rules)',
      });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

module.exports = parsed.data;
