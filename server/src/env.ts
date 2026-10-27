import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

loadDotenv({ quiet: true });

/**
 * Env parsing is deliberately strict: a typo in `.env` should fail loudly at
 * boot instead of silently falling back to something surprising in production.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  HOST: z.string().min(1).default('0.0.0.0'),
  CORS_ORIGINS: z.string().default('*'),

  SARVAM_API_KEY: z.string().min(1, 'SARVAM_API_KEY is required — get one from https://dashboard.sarvam.ai'),
  SARVAM_BASE_URL: z.string().url().default('https://api.sarvam.ai'),
  SARVAM_STT_MODEL: z.string().min(1).default('saaras:v4'),
  SARVAM_STT_MODE: z.enum(['transcribe', 'translate', 'verbatim', 'translit', 'codemix']).default('transcribe'),
  SARVAM_CHAT_MODEL: z.string().min(1).default('sarvam-105b'),
  SARVAM_CHAT_MAX_TOKENS: z.coerce.number().int().positive().max(16384).default(4096),
  /**
   * `off` sends `reasoning_effort: null`, which the API documents as "disable
   * reasoning". That is the right setting for structured extraction: with
   * thinking enabled the model can burn the whole `max_tokens` budget on
   * reasoning and return an empty answer (`finish_reason: "length"`).
   */
  SARVAM_REASONING_EFFORT: z.enum(['off', 'low', 'high', 'max']).default('off'),
  SARVAM_STT_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  SARVAM_CHAT_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  MAX_AUDIO_MB: z.coerce.number().positive().default(12),

  /** Where `users.json` and the generated JWT signing secret are stored. */
  DATA_DIR: z.string().min(1).default('data'),
  /**
   * Postgres connection string, e.g. a Supabase URI
   * (`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`).
   * Empty means accounts are kept in `DATA_DIR/users.json` instead — handy for a
   * laptop with no database, never for production.
   */
  DATABASE_URL: z.string().default(''),
  /**
   * `auto` (default) uses TLS for a remote host, no TLS for localhost, and honours
   * `sslmode=` in the URL. `require` = TLS without a certificate check (what
   * Supabase needs), `verify` = TLS with a full check, `disable` = plaintext.
   */
  DATABASE_SSL: z.enum(['auto', 'require', 'verify', 'disable']).default('auto'),
  /** Supabase counts connections per project; five is plenty for one proxy. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  /** Connect/query timeout in milliseconds. */
  DATABASE_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  /**
   * Signing key for bearer tokens. Leave empty and the server creates one inside
   * `DATA_DIR` and reuses it across restarts. Always set it in production —
   * changing the key signs everybody out.
   */
  JWT_SECRET: z.string().default(''),
  /**
   * How long a token stays valid, in days. 3650 = ten years; `0` drops the `exp`
   * claim entirely, so the token never expires. Long-lived on purpose: this is a
   * personal app, and re-signing in is pure friction.
   */
  JWT_TTL_DAYS: z.coerce.number().int().min(0).default(3650),
  /** `false` turns the bearer-token gate off — only for a throwaway local proxy. */
  AUTH_REQUIRED: z.enum(['true', 'false']).default('true'),

  APP_SHARED_SECRET: z.string().default(''),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(60),
  DAILY_AI_CALL_LIMIT_PER_IP: z.coerce.number().int().positive().default(400),

  PRO_PRICE_MONTHLY_INR: z.coerce.number().positive().default(59),
  PRO_PRICE_YEARLY_INR: z.coerce.number().positive().default(499),
  FREE_DAILY_AI_ENTRIES: z.coerce.number().int().positive().default(5),
  PRO_DAILY_AI_ENTRIES: z.coerce.number().int().positive().default(20),
  GST_PERCENT: z.coerce.number().min(0).default(18),
  PLAY_STORE_FEE_PERCENT: z.coerce.number().min(0).default(15),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
});

export type ServerEnv = z.infer<typeof EnvSchema>;

function parseEnv(): ServerEnv {
  const parsed = EnvSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  • ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid server configuration:\n${details}`);
  }

  return parsed.data;
}

export const env = parseEnv();

export const isProduction = env.NODE_ENV === 'production';

export const corsOrigins: '*' | string[] =
  env.CORS_ORIGINS.trim() === '*'
    ? '*'
    : env.CORS_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

export const maxAudioBytes = Math.round(env.MAX_AUDIO_MB * 1024 * 1024);

/** Bearer tokens are enforced unless the deployment explicitly opted out. */
export const authRequired = env.AUTH_REQUIRED === 'true';
