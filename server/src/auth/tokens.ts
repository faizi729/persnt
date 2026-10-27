import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import jwt from 'jsonwebtoken';

import { env } from '../env';
import { logger } from '../logger';

/**
 * Signing and checking the bearer token.
 *
 * The lifetime is deliberately long. plans is a personal reminder app: a user
 * should sign in once on a phone and never see the screen again. `JWT_TTL_DAYS`
 * defaults to ten years, and `0` omits the `exp` claim entirely, so a token
 * literally never expires. The trade-off is that a leaked token stays valid
 * until the secret is rotated — which is the right trade for this product, and
 * the reason the secret must never be committed.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const secretFile = join(env.DATA_DIR, 'jwt-secret');

export type TokenClaims = { userId: string; email: string };
export type IssuedToken = { token: string; expiresAt: number | null };

let secretPromise: Promise<string> | null = null;

async function loadSecret(): Promise<string> {
  if (env.JWT_SECRET) return env.JWT_SECRET;

  // No secret configured: keep one on disk so tokens survive a restart. Regenerating
  // it would silently sign everyone out on every `npm run server:dev`.
  try {
    const existing = (await readFile(secretFile, 'utf8')).trim();
    if (existing.length >= 32) return existing;
  } catch {
    // First run — fall through and create one.
  }

  const generated = randomBytes(48).toString('base64url');
  await mkdir(env.DATA_DIR, { recursive: true });
  await writeFile(secretFile, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
  logger.warn('auth: generated a JWT secret on disk — set JWT_SECRET in server/.env for production', {
    file: secretFile,
  });

  return generated;
}

function secret(): Promise<string> {
  secretPromise ??= loadSecret();
  return secretPromise;
}

export async function issueToken(user: { id: string; email: string }): Promise<IssuedToken> {
  const key = await secret();
  const base = { sub: user.id, email: user.email };

  const ttlDays = env.JWT_TTL_DAYS;
  if (ttlDays <= 0) {
    // No `exp` claim: the token stays valid for as long as the secret exists.
    return { token: jwt.sign(base, key, { algorithm: 'HS256' }), expiresAt: null };
  }

  const expiresAt = Date.now() + ttlDays * DAY_MS;
  const token = jwt.sign({ ...base, exp: Math.floor(expiresAt / 1000) }, key, { algorithm: 'HS256' });

  return { token, expiresAt };
}

export async function verifyToken(token: string): Promise<TokenClaims | null> {
  try {
    const decoded = jwt.verify(token, await secret(), { algorithms: ['HS256'] });
    if (typeof decoded !== 'object' || decoded === null) return null;

    const payload = decoded as jwt.JwtPayload;
    const userId = payload.sub;
    if (typeof userId !== 'string' || userId.length === 0) return null;

    return { userId, email: typeof payload.email === 'string' ? payload.email : '' };
  } catch {
    return null;
  }
}
