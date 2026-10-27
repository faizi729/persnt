import { Prisma, PrismaClient } from '@prisma/client';

import { env } from '../env';
import { logger } from '../logger';

/**
 * The Prisma client — one instance, created on first use.
 *
 * Two rules shape this file:
 *
 *   1. **Never connect at import time.** The client is built lazily, so an empty
 *      `DATABASE_URL` (no Supabase project yet) cannot stop the process booting;
 *      the app then runs on the JSON file store instead.
 *   2. **Never fall back silently once a URL is configured.** Mixing accounts
 *      between Postgres and a local file is the kind of bug nobody finds, so a
 *      configured database that does not answer fails the boot loudly.
 *
 * The model lives in `prisma/schema.prisma`; `server/README.md` has the workflow.
 */

const CONNECTION_STRING = env.DATABASE_URL.trim();

/** True when `DATABASE_URL` is set; false means the local JSON file store. */
export const postgresEnabled = CONNECTION_STRING.length > 0;

export class DatabaseError extends Error {
  /** Prisma or Postgres code, when there is one (`P2002`, `ECONNREFUSED`, …). */
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'DatabaseError';
    this.code = code;
  }
}

/**
 * Prisma reads `sslmode`, `connection_limit` and `pool_timeout` from the URL, so
 * they are filled in here rather than in the schema. A value you put in the URL
 * yourself always wins.
 *
 * `auto` uses TLS for a remote host (without a certificate check — the libpq
 * meaning of `sslmode=require`, which is what Supabase's pooler expects) and
 * plaintext for localhost. `DATABASE_SSL=verify` turns on full verification.
 */
function datasourceUrl(): string {
  const url = new URL(CONNECTION_STRING);

  if (!url.searchParams.has('sslmode')) {
    const local = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(url.hostname);

    const sslmode =
      env.DATABASE_SSL === 'disable'
        ? 'disable'
        : env.DATABASE_SSL === 'verify'
          ? 'verify-full'
          : env.DATABASE_SSL === 'require'
            ? 'no-verify'
            : local
              ? 'disable'
              : 'no-verify';

    url.searchParams.set('sslmode', sslmode);
  }

  if (!url.searchParams.has('connection_limit')) {
    url.searchParams.set('connection_limit', String(env.DATABASE_POOL_MAX));
  }
  if (!url.searchParams.has('pool_timeout')) {
    // Prisma measures this one in seconds.
    url.searchParams.set('pool_timeout', String(Math.max(1, Math.ceil(env.DATABASE_TIMEOUT_MS / 1000))));
  }

  return url.toString();
}

let client: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (client) return client;

  // Fail with a sentence that names the variable rather than Prisma's own wording.
  if (!postgresEnabled) {
    throw new DatabaseError('DATABASE_URL is empty, so there is no database to talk to.');
  }

  client = new PrismaClient({ datasourceUrl: datasourceUrl() });
  return client;
}

/** Wraps anything Prisma throws so the HTTP layer can answer 503 instead of 500. */
export function asDatabaseError(error: unknown): DatabaseError {
  if (error instanceof DatabaseError) return error;

  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String(error);
  logger.error('prisma: query failed', { code, message });

  return new DatabaseError(message, typeof code === 'string' ? code : undefined);
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Creates the `plans` schema and `plans.users` table if they are missing, so a
 * brand-new database needs no manual step. Idempotent, runs once per process.
 *
 * Equivalent to `prisma/migrations/0001_init/migration.sql`; use
 * `npx prisma db push` when you would rather let Prisma do it from the CLI.
 */
let schemaReady: Promise<void> | null = null;

const CREATE_SCHEMA = 'create schema if not exists "plans"';

const CREATE_USERS = `
  create table if not exists "plans"."users" (
    "id" uuid not null,
    "email" text not null,
    "password_hash" text not null,
    "created_at" timestamptz(6) not null default current_timestamp,
    constraint "users_pkey" primary key ("id")
  )
`;

const CREATE_EMAIL_INDEX = 'create unique index if not exists "users_email_key" on "plans"."users"("email")';

export function ensureSchema(): Promise<void> {
  schemaReady ??= (async () => {
    const prisma = getPrisma();
    await prisma.$executeRawUnsafe(CREATE_SCHEMA);
    await prisma.$executeRawUnsafe(CREATE_USERS);
    await prisma.$executeRawUnsafe(CREATE_EMAIL_INDEX);
    logger.info('prisma: schema ready', { schema: 'plans', table: 'plans.users' });
  })().catch((error) => {
    // Let the next call try again rather than caching the failure forever.
    schemaReady = null;
    throw error;
  });

  return schemaReady;
}

export async function closePrismaClient(): Promise<void> {
  const current = client;
  client = null;
  if (current) await current.$disconnect();
}
