import type { SQLiteDatabase } from 'expo-sqlite';

import { env } from '@/lib/env';
import { toDateKey } from '@/lib/datetime';

/**
 * Free plan: 5 AI entries a day. Pro: a fair-use cap of about 20 a day.
 * Counting happens on the device, which keeps the check instant and offline —
 * the server adds its own per-IP ceiling as a second line of defence.
 */
export type DailyUsage = {
  day: string;
  entries: number;
  limit: number;
  remaining: number;
  exhausted: boolean;
};

export function dailyLimit(isPro: boolean): number {
  // No paywall: an unreachable ceiling, so `exhausted` is never true and every
  // screen that checks it keeps working untouched.
  if (!env.paywallEnabled) return Number.MAX_SAFE_INTEGER;
  return isPro ? env.proDailyAiEntries : env.freeDailyAiEntries;
}

export async function readDailyUsage(db: SQLiteDatabase, isPro: boolean, now: number = Date.now()): Promise<DailyUsage> {
  const day = toDateKey(now);
  const row = await db.getFirstAsync<{ entries: number }>('SELECT entries FROM ai_usage WHERE day = ?', [day]);
  const entries = row?.entries ?? 0;
  const limit = dailyLimit(isPro);

  return {
    day,
    entries,
    limit,
    remaining: Math.max(0, limit - entries),
    exhausted: entries >= limit,
  };
}

export async function recordAiEntry(
  db: SQLiteDatabase,
  isPro: boolean,
  now: number = Date.now(),
): Promise<DailyUsage> {
  // While the app is free nothing is metered: read the row instead of growing a
  // counter nobody is allowed to see. Turning the paywall on starts counting
  // from that moment, not from a stale total.
  if (!env.paywallEnabled) return readDailyUsage(db, isPro, now);

  const day = toDateKey(now);
  const limit = dailyLimit(isPro);

  await db.runAsync(
    `INSERT INTO ai_usage (day, entries, updated_at) VALUES (?, 1, ?)
     ON CONFLICT (day) DO UPDATE SET entries = ai_usage.entries + 1, updated_at = excluded.updated_at`,
    [day, now],
  );

  const row = await db.getFirstAsync<{ entries: number }>('SELECT entries FROM ai_usage WHERE day = ?', [day]);
  const entries = row?.entries ?? 0;

  return {
    day,
    entries,
    limit,
    remaining: Math.max(0, limit - entries),
    exhausted: entries >= limit,
  };
}

/** Housekeeping: usage rows are only interesting for a few days. */
export async function pruneUsage(db: SQLiteDatabase, keepDays = 30, now: number = Date.now()): Promise<void> {
  const cutoff = toDateKey(now - keepDays * 86_400_000);
  await db.runAsync('DELETE FROM ai_usage WHERE day < ?', [cutoff]);
}
