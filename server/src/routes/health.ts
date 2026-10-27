import { Router } from 'express';

import { postgresEnabled } from '../db/prisma';
import { env, isProduction } from '../env';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'plans-server',
    version: process.env.npm_package_version ?? '1.0.0',
    env: env.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime()),
    /** Where accounts live: `postgres` (Supabase) or `file` (no DATABASE_URL). */
    accounts: postgresEnabled ? 'postgres' : 'file',
    models: {
      stt: env.SARVAM_STT_MODEL,
      chat: env.SARVAM_CHAT_MODEL,
    },
    // Never leak configuration details in production.
    ...(isProduction ? {} : { baseUrl: env.SARVAM_BASE_URL }),
  });
});
