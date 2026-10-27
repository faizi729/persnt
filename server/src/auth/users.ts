import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { asDatabaseError, getPrisma, isUniqueViolation, postgresEnabled } from '../db/prisma';
import { env } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';

/**
 * Accounts.
 *
 * With `DATABASE_URL` set this is a Postgres table — `plans.users`, created by
 * `server/sql/001_plans_users.sql` — which is what Supabase is for. Without one it
 * is a JSON file next to the proxy, meant only for a laptop with no database
 * around; the server logs which backend is live at boot.
 *
 * The rest of the server does not care which: both implement the same three
 * operations. Passwords are hashed with scrypt (memory-hard, in Node's standard
 * library, so no native build step). Nothing reversible is ever written.
 */

export type AuthUser = {
  id: string;
  email: string;
  createdAt: number;
};

type StoredUser = AuthUser & { passwordHash: string };

/** Which store is live — logged at boot and shown by `/health`. */
export const authBackend: 'postgres' | 'file' = postgresEnabled ? 'postgres' : 'file';

const KEY_BYTES = 64;
const SALT_BYTES = 16;

function derive(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keyLength, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await derive(password, salt, KEY_BYTES);
  return `scrypt$${salt.toString('base64')}$${derived.toString('base64')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltPart, hashPart] = stored.split('$');
  if (scheme !== 'scrypt' || !saltPart || !hashPart) return false;

  const salt = Buffer.from(saltPart, 'base64');
  const expected = Buffer.from(hashPart, 'base64');
  if (salt.length === 0 || expected.length === 0) return false;

  const derived = await derive(password, salt, expected.length);
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/**
 * Compared against when the email is unknown, so a wrong email and a wrong
 * password take roughly the same time (no account enumeration by stopwatch).
 */
const dummyHash = hashPassword(randomBytes(24).toString('hex'));

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toPublic(user: StoredUser): AuthUser {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}

const EMAIL_TAKEN = () => AppError.badRequest('email_taken', 'That email is already registered. Sign in instead.');

/** The whole surface a backend has to provide. */
type UserStore = {
  findByEmail(email: string): Promise<StoredUser | null>;
  findById(id: string): Promise<StoredUser | null>;
  /** Throws `email_taken` when the address is already there. */
  insert(user: StoredUser): Promise<void>;
};

// ---------------------------------------------------------------------------
// Postgres (Supabase)
// ---------------------------------------------------------------------------

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The generated Prisma model, narrowed to the columns we read. */
type UserRow = { id: string; email: string; passwordHash: string; createdAt: Date };

function fromRow(row: UserRow): StoredUser {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    createdAt: row.createdAt.getTime(),
  };
}

const postgresStore: UserStore = {
  async findByEmail(email) {
    try {
      // `email` is unique in the schema, so findUnique needs no id.
      const row = await getPrisma().user.findUnique({ where: { email } });
      return row ? fromRow(row) : null;
    } catch (error) {
      throw asDatabaseError(error);
    }
  },

  async findById(id) {
    // A malformed uuid would make Postgres raise instead of simply not matching.
    if (!UUID_PATTERN.test(id)) return null;

    try {
      const row = await getPrisma().user.findUnique({ where: { id } });
      return row ? fromRow(row) : null;
    } catch (error) {
      throw asDatabaseError(error);
    }
  },

  async insert(user) {
    try {
      await getPrisma().user.create({
        data: {
          id: user.id,
          email: user.email,
          passwordHash: user.passwordHash,
          createdAt: new Date(user.createdAt),
        },
      });
    } catch (error) {
      // Two requests can pass the "is this email free?" check together; the
      // unique constraint is what actually decides, so translate Prisma's
      // unique-violation code into the same answer the file store gives.
      if (isUniqueViolation(error)) throw EMAIL_TAKEN();
      throw asDatabaseError(error);
    }
  },
};


// ---------------------------------------------------------------------------
// JSON file (no database configured)
// ---------------------------------------------------------------------------

const dataFile = join(env.DATA_DIR, 'users.json');

let cache: StoredUser[] | null = null;
/** Every write goes through one chain so two requests cannot interleave. */
let writeQueue: Promise<unknown> = Promise.resolve();

async function loadAll(): Promise<StoredUser[]> {
  if (cache) return cache;

  try {
    const raw = await readFile(dataFile, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    cache = Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.warn('auth: could not read the user store, starting from empty', { file: dataFile, error });
    }
    cache = [];
  }

  return cache;
}

async function writeNow(users: StoredUser[]): Promise<void> {
  await mkdir(dirname(dataFile), { recursive: true });
  // Write to a temporary file, then rename: a crash can never leave half a file.
  const temporary = `${dataFile}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(users, null, 2)}\n`, 'utf8');
  await rename(temporary, dataFile);
}

async function persist(users: StoredUser[]): Promise<void> {
  const next = writeQueue.catch(() => undefined).then(() => writeNow(users));
  writeQueue = next.catch(() => undefined);
  await next;
}

const fileStore: UserStore = {
  async findByEmail(email) {
    const users = await loadAll();
    return users.find((user) => user.email === email) ?? null;
  },

  async findById(id) {
    const users = await loadAll();
    return users.find((user) => user.id === id) ?? null;
  },

  async insert(user) {
    const users = await loadAll();
    if (users.some((existing) => existing.email === user.email)) throw EMAIL_TAKEN();

    users.push(user);
    await persist(users);
  },
};

const store: UserStore = postgresEnabled ? postgresStore : fileStore;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Serialises read-check-write inside this process. Not what makes sign-up safe —
 * the database's unique constraint is — but it stops us hashing a password we are
 * about to reject, and keeps file writes in order.
 */
let mutationQueue: Promise<unknown> = Promise.resolve();

function withLock<T>(task: () => Promise<T>): Promise<T> {
  const run = mutationQueue.catch(() => undefined).then(task);
  mutationQueue = run.catch(() => undefined);
  return run;
}

export async function findUserByEmail(email: string): Promise<AuthUser | null> {
  const found = await store.findByEmail(normaliseEmail(email));
  return found ? toPublic(found) : null;
}

export async function findUserById(id: string): Promise<AuthUser | null> {
  const found = await store.findById(id);
  return found ? toPublic(found) : null;
}

export async function createUser(email: string, password: string): Promise<AuthUser> {
  return withLock(async () => {
    const normalised = normaliseEmail(email);

    if (await store.findByEmail(normalised)) throw EMAIL_TAKEN();

    const user: StoredUser = {
      id: randomUUID(),
      email: normalised,
      createdAt: Date.now(),
      passwordHash: await hashPassword(password),
    };

    await store.insert(user);
    logger.info('auth: account created', { userId: user.id, backend: authBackend });

    return toPublic(user);
  });
}

/** Returns the account when the password matches, otherwise null. */
export async function authenticate(email: string, password: string): Promise<AuthUser | null> {
  const stored = await store.findByEmail(normaliseEmail(email));

  if (!stored) {
    await verifyPassword(password, await dummyHash);
    return null;
  }

  const matches = await verifyPassword(password, stored.passwordHash);
  return matches ? toPublic(stored) : null;
}
