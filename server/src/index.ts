import type { Server } from 'node:http';

import { createApp } from './app';
import { authBackend } from './auth/users';
import { closePrismaClient, ensureSchema, postgresEnabled } from './db/prisma';
import { env } from './env';
import { logger } from './logger';

async function main() {
  if (postgresEnabled) {
    // Fail fast: running with DATABASE_URL set but unreachable would mean accounts
    // land somewhere unpredictable, which is far worse than not booting.
    try {
      await ensureSchema();
    } catch (error) {
      logger.error('cannot use the database in DATABASE_URL — check server/.env', { error });
      throw error;
    }
  } else if (env.NODE_ENV === 'production') {
    logger.error(
      'DATABASE_URL is empty: accounts are being written to a local JSON file. ' +
        'Set DATABASE_URL (Supabase) before serving real users.',
    );
  }

  const app = createApp();

  const server: Server = app.listen(env.PORT, env.HOST, () => {
    logger.info('plans proxy listening', {
      host: env.HOST,
      port: env.PORT,
      env: env.NODE_ENV,
      sttModel: env.SARVAM_STT_MODEL,
      chatModel: env.SARVAM_CHAT_MODEL,
      accounts: authBackend,
      appKeyRequired: env.APP_SHARED_SECRET.length > 0,
    });
  });

  // A reply from the AI can legitimately take a while; do not let Node close
  // the socket before Sarvam has finished.
  server.keepAliveTimeout = 75_000;
  server.headersTimeout = 80_000;
  server.requestTimeout = 90_000;

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info('shutting down', { signal });

    server.close((error) => {
      void (async () => {
        // Let pooled connections go before the process does, or Postgres keeps
        // them open until it times out.
        await closePrismaClient().catch((poolError) => logger.warn('disconnecting prisma failed', { poolError }));

        if (error) {
          logger.error('shutdown failed', { error });
          process.exit(1);
        }
        logger.info('shutdown complete');
        process.exit(0);
      })();
    });

    // Give in-flight requests a moment, then stop waiting.
    setTimeout(() => process.exit(0), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled promise rejection', { reason });
  });

  process.on('uncaughtException', (error) => {
    logger.error('uncaught exception', { error });
    shutdown('uncaughtException');
  });
}

// `main` is async now (it prepares the database before listening), so a
// rejection has to be caught explicitly rather than by the surrounding try.
main().catch((error) => {
  logger.error('failed to start', { error });
  process.exit(1);
});
