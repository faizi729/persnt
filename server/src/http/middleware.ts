import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

import { authRequired, env, isProduction } from '../env';
import { AppError, createErrorBody } from './errors';
import { logger } from '../logger';
import { DatabaseError } from '../db/prisma';
import { findUserById, type AuthUser } from '../auth/users';
import { verifyToken } from '../auth/tokens';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      startedAt: number;
      /** Set by `requireAuth` for every authenticated request. */
      user?: AuthUser;
    }
  }
}

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof raw === 'string' && raw.length > 0) return raw.split(',')[0]!.trim();
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/** Adds a per-request id and logs the completion of every request. */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  req.requestId = randomUUID();
  req.startedAt = Date.now();
  res.setHeader('x-request-id', req.requestId);

  res.on('finish', () => {
    const line = {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      ms: Date.now() - req.startedAt,
      ip: clientIp(req),
    };
    if (res.statusCode >= 500) logger.error('request failed', line);
    else if (res.statusCode >= 400) logger.warn('request rejected', line);
    else logger.info('request', line);
  });

  next();
}

/**
 * Optional shared secret. Set `APP_SHARED_SECRET` on the server and
 * `EXPO_PUBLIC_API_KEY` in the app to keep random callers off your Sarvam quota.
 * It is a coarse gate on top of — not instead of — the per-user bearer token.
 */
export function requireAppKey(req: Request, _res: Response, next: NextFunction) {
  if (!env.APP_SHARED_SECRET) {
    next();
    return;
  }

  const provided = req.header('x-plans-key') ?? '';
  const expected = env.APP_SHARED_SECRET;

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  const sameLength = a.length === b.length;
  const matches = sameLength && timingSafeEqual(a, b);

  if (!matches) {
    next(AppError.unauthorized('This build is not allowed to talk to the server.'));
    return;
  }

  next();
}

/**
 * Requires `Authorization: Bearer <token>` on everything mounted after it.
 *
 * The token is checked for signature and (when present) expiry, then the account
 * is looked up so a deleted user cannot keep using an old token. Errors are
 * `401`s with a stable code the app can react to by signing the user out.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.header('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';

  if (token) {
    const claims = await verifyToken(token);
    const user = claims ? await findUserById(claims.userId) : null;

    if (user) {
      // Attach the account even when the gate is switched off, so `/auth/me`
      // behaves the same in every mode.
      req.user = user;
      next();
      return;
    }

    if (authRequired) {
      next(new AppError(401, 'invalid_token', 'Your session is no longer valid. Please sign in again.'));
      return;
    }
  }

  if (authRequired) {
    next(AppError.unauthorized('Sign in to continue.'));
    return;
  }

  next();
}

type Bucket = { hits: number[]; resetAt: number };

/**
 * Two small in-memory guards:
 *   * a sliding-window burst limit per IP, and
 *   * a hard daily ceiling so a leaked build cannot drain the Sarvam credit.
 * For a multi-instance deployment put a real store (Redis) behind the same
 * interface — the call sites do not change.
 */
function createLimiter(options: { windowMs: number; max: number; dailyMax?: number }) {
  const buckets = new Map<string, Bucket>();
  const daily = new Map<string, { count: number; day: string }>();

  return function limit(req: Request, _res: Response, next: NextFunction) {
    const now = Date.now();
    const key = clientIp(req);

    if (options.dailyMax) {
      const day = new Date(now).toISOString().slice(0, 10);
      const entry = daily.get(key);
      if (!entry || entry.day !== day) daily.set(key, { count: 1, day });
      else {
        entry.count += 1;
        if (entry.count > options.dailyMax) {
          next(AppError.tooManyRequests('Daily AI limit reached for this device. Try again tomorrow.'));
          return;
        }
      }
    }

    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { hits: [now], resetAt: now + options.windowMs });
      next();
      return;
    }

    bucket.hits = bucket.hits.filter((hit) => now - hit < options.windowMs);
    if (bucket.hits.length >= options.max) {
      next(AppError.tooManyRequests());
      return;
    }

    bucket.hits.push(now);
    buckets.set(key, bucket);
    next();
  };
}

export const burstLimiter = createLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  dailyMax: env.DAILY_AI_CALL_LIMIT_PER_IP,
});

/**
 * Sign-in and sign-up are the one place a caller can guess indefinitely, so they
 * get their own much tighter window: 20 attempts per IP per 15 minutes.
 */
export const authLimiter = createLimiter({ windowMs: 15 * 60_000, max: 20 });

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(AppError.notFound(`No route matches ${req.method} ${req.path}`));
}

function normaliseError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  // The database is configured but did not answer: that is our problem, not the
  // caller's, and it is temporary — 503 with a sentence a user can act on.
  if (error instanceof DatabaseError) {
    return new AppError(
      503,
      'database_unavailable',
      'Sign-in is temporarily unavailable. Please try again in a moment.',
    );
  }

  // `express.json()` and `multer` throw plain errors carrying a 4xx `status`
  // (`entity.parse.failed`, `entity.too.large`, …); surface them as-is rather
  // than dressing a client mistake up as a server fault.
  if (error && typeof error === 'object') {
    const candidate = error as { status?: unknown; statusCode?: unknown; type?: unknown; message?: unknown };
    const status = typeof candidate.status === 'number' ? candidate.status : candidate.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const message = typeof candidate.message === 'string' ? candidate.message : 'That request was not valid.';
      const code = candidate.type === 'entity.too.large' ? 'payload_too_large' : 'invalid_request';
      return new AppError(status, code, message);
    }
  }

  return AppError.internal(isProduction ? undefined : error instanceof Error ? error.message : String(error));
}

export function errorHandler(error: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) {
    next(error);
    return;
  }

  const appError = normaliseError(error);

  if (appError.status >= 500) {
    logger.error('unhandled error', { requestId: req.requestId, error });
  }

  res.status(appError.status).json(createErrorBody(appError, req.requestId));
}
