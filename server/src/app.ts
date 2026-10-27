import cors from 'cors';
import express, { type Express } from 'express';

import { corsOrigins } from './env';
import {
  errorHandler,
  notFoundHandler,
  requestContext,
  requireAppKey,
  requireAuth,
  burstLimiter,
} from './http/middleware';
import { authRouter } from './routes/auth';
import { healthRouter } from './routes/health';
import { interpretRouter } from './routes/interpret';
import { parseRouter } from './routes/parse';
import { plansRouter } from './routes/plans';
import { transcribeRouter } from './routes/transcribe';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  // Trust the first proxy hop so `req.ip` is the real client behind Render,
  // Railway, Fly, nginx, or whatever sits in front in production.
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: corsOrigins === '*' ? true : corsOrigins,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['content-type', 'authorization', 'x-plans-key'],
      maxAge: 600,
    }),
  );

  // 1 MB of JSON is far more than any legitimate request needs.
  app.use(express.json({ limit: '1mb' }));

  app.use(requestContext);

  // Liveness probes must stay cheap and unauthenticated.
  app.use('/', healthRouter);

  // Sign-up and sign-in must be reachable without a token; everything after
  // `requireAuth` needs a valid bearer token for an existing account.
  app.use(
    '/v1',
    requireAppKey,
    burstLimiter,
    authRouter,
    requireAuth,
    transcribeRouter,
    parseRouter,
    interpretRouter,
    plansRouter,
  );

  app.use(notFoundHandler);
  // Express 5 forwards rejected promises from async handlers here automatically.
  app.use(errorHandler);

  return app;
}
