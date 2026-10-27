import { env } from './env';

type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const threshold = LEVEL_WEIGHT[env.LOG_LEVEL === 'silent' ? 'error' : env.LOG_LEVEL];
const silent = env.LOG_LEVEL === 'silent';

function emit(level: Level, message: string, context?: Record<string, unknown>) {
  if (silent || LEVEL_WEIGHT[level] < threshold) return;

  const line = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...context,
  };

  const serialised = JSON.stringify(line, (_key, value) =>
    value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value,
  );

  if (level === 'error' || level === 'warn') process.stderr.write(`${serialised}\n`);
  else process.stdout.write(`${serialised}\n`);
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => emit('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => emit('error', message, context),
};
