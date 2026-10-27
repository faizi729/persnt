import { Router } from 'express';
import { z } from 'zod';

import { issueToken } from '../auth/tokens';
import { authenticate, createUser } from '../auth/users';
import { AppError } from '../http/errors';
import { authLimiter, requireAuth } from '../http/middleware';
import { logger } from '../logger';

/**
 * Email + password accounts.
 *
 * There is no email verification and no reset flow on purpose: nothing important
 * lives on the server (tasks stay in the device database), so an account is only
 * a name attached to an API call. That keeps the surface small — sign up, sign in,
 * confirm a token — and there is nothing here to phish.
 */
export const authRouter = Router();

const CredentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, 'Enter your email address.')
    .max(200)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'That email address does not look right.'),
  password: z.string().min(8, 'Use at least 8 characters for your password.').max(200),
});

function readCredentials(body: unknown): { email: string; password: string } {
  const parsed = CredentialsSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Enter a valid email and password.';
    throw AppError.badRequest('invalid_credentials_format', message);
  }
  return parsed.data;
}

authRouter.post('/auth/register', authLimiter, async (req, res) => {
  const { email, password } = readCredentials(req.body);

  const user = await createUser(email, password);
  const session = await issueToken(user);

  logger.info('auth: account created and signed in', { requestId: req.requestId, userId: user.id });

  res.status(201).json({ token: session.token, expiresAt: session.expiresAt, user });
});

authRouter.post('/auth/login', authLimiter, async (req, res) => {
  const { email, password } = readCredentials(req.body);

  const user = await authenticate(email, password);
  if (!user) {
    // Same message and roughly the same latency for "no such account" and
    // "wrong password", so the endpoint cannot be used to enumerate emails.
    logger.warn('auth: rejected sign-in', { requestId: req.requestId });
    throw new AppError(401, 'invalid_credentials', 'That email and password do not match.');
  }

  const session = await issueToken(user);
  logger.info('auth: signed in', { requestId: req.requestId, userId: user.id });

  res.json({ token: session.token, expiresAt: session.expiresAt, user });
});

/**
 * Cheap "is this token still good?" probe. The app calls it once at launch; an
 * offline phone simply keeps its cached session instead of being signed out.
 */
authRouter.get('/auth/me', requireAuth, (req, res) => {
  if (!req.user) throw AppError.unauthorized('Sign in to continue.');
  res.json({ user: req.user });
});
