import { getDatabase } from '@/db/client';
import { readDailyUsage, recordAiEntry, type DailyUsage } from '@/db/usage.repo';
import { env } from '@/lib/env';

/**
 * The free plan allows 5 AI entries a day (text or voice, they count the same).
 * Pro raises the fair-use cap to about 20. Counting happens on the device so the
 * answer is instant and works offline; the proxy server keeps its own per-IP
 * ceiling as a second line of defence.
 */
export async function getAiQuota(isPro: boolean): Promise<DailyUsage> {
  return readDailyUsage(await getDatabase(), isPro);
}

export async function hasAiQuota(isPro: boolean): Promise<boolean> {
  if (!env.paywallEnabled) return true;

  const quota = await getAiQuota(isPro);
  return !quota.exhausted;
}

export async function consumeAiEntry(isPro: boolean): Promise<DailyUsage> {
  return recordAiEntry(await getDatabase(), isPro);
}

/**
 * The counter line under the input. Empty while the app is free — screens render
 * this string directly, so `''` means "nothing to say about limits".
 */
export function quotaMessage(quota: DailyUsage, isPro: boolean): string {
  if (!env.paywallEnabled) return '';

  if (!quota.exhausted) {
    return quota.remaining === 1 ? '1 AI entry left today.' : `${quota.remaining} AI entries left today.`;
  }

  if (isPro) {
    return `Fair-use limit reached for today (${env.proDailyAiEntries} AI entries). Typing still works, and the limit resets tomorrow.`;
  }

  return `You have used all ${env.freeDailyAiEntries} free AI entries today. Typing still works — or go Pro for about ${env.proDailyAiEntries} a day.`;
}
