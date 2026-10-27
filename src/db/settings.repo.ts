import type { SQLiteDatabase } from 'expo-sqlite';

import { env } from '@/lib/env';
import type { AppSettings } from '@/types';

export const DEFAULT_SETTINGS: AppSettings = {
  pro: false,
  onboardingComplete: false,
  leadMinutes: env.defaultLeadMinutes,
  checkInDelayMinutes: env.checkInDelayMinutes,
  digestHour: env.digestHour,
  digestEnabled: true,
  bundleSameHour: env.bundleSameHour,
  calendarSync: true,
  alarmsEnabled: env.alarmsSupported,
  defaultCategory: 'other',

  // Autonomy-supportive defaults: soft wording, one question at +15 minutes, and
  // nothing that is not urgent waking anyone between 10 pm and 7 am.
  reminderStyle: 'gentle',
  followUp: 'ask',
  quietHoursEnabled: true,
  quietHoursStart: 22,
  quietHoursEnd: 7,
};

const BOOLEAN_KEYS: (keyof AppSettings)[] = [
  'pro',
  'onboardingComplete',
  'digestEnabled',
  'bundleSameHour',
  'calendarSync',
  'alarmsEnabled',
  'quietHoursEnabled',
];

const NUMBER_KEYS: (keyof AppSettings)[] = [
  'leadMinutes',
  'checkInDelayMinutes',
  'digestHour',
  'quietHoursStart',
  'quietHoursEnd',
];

/** Settings are a key/value table so new options never need a migration. */
export async function readSettings(db: SQLiteDatabase): Promise<AppSettings> {
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings');
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const settings: AppSettings = { ...DEFAULT_SETTINGS };

  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    const raw = stored.get(key);
    if (raw === undefined) continue;

    const target = settings as Record<string, unknown>;
    if (BOOLEAN_KEYS.includes(key)) target[key] = raw === 'true';
    else if (NUMBER_KEYS.includes(key)) {
      const value = Number(raw);
      if (Number.isFinite(value)) target[key] = value;
    } else target[key] = raw;
  }

  // Two settings drive behaviour and are stored as plain strings, so a value
  // written by an older build can never put the scheduler into an unknown state.
  if (!isReminderStyle(settings.reminderStyle)) settings.reminderStyle = DEFAULT_SETTINGS.reminderStyle;
  if (!isFollowUpMode(settings.followUp)) settings.followUp = DEFAULT_SETTINGS.followUp;

  return settings;
}

function isReminderStyle(value: unknown): value is AppSettings['reminderStyle'] {
  return value === 'gentle' || value === 'direct' || value === 'minimal';
}

function isFollowUpMode(value: unknown): value is AppSettings['followUp'] {
  return value === 'ask' || value === 'manual' || value === 'summary';
}

export async function writeSetting(db: SQLiteDatabase, key: keyof AppSettings, value: string | number | boolean): Promise<void> {
  await db.runAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, String(value)],
  );
}

export async function writeSettings(db: SQLiteDatabase, patch: Partial<AppSettings>): Promise<void> {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return;

  await db.withTransactionAsync(async () => {
    for (const [key, value] of entries) {
      await db.runAsync(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [key, String(value)],
      );
    }
  });
}
