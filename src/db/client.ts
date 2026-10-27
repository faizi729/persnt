import * as SQLite from 'expo-sqlite';

import { devWarn } from '@/lib/env';

import { LATEST_SCHEMA_VERSION, MIGRATIONS } from './schema';

const DATABASE_NAME = 'plans.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * A single lazily-opened connection shared by React and by the non-React
 * services (notification handling, reconciliation). Using `openDatabaseAsync`
 * directly here — instead of `SQLiteProvider` + context — is what lets a
 * notification response write to the database before any screen has mounted.
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = openAndMigrate().catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);

  // Foreign keys are off by default in SQLite; cascade deletes depend on them.
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version > LATEST_SCHEMA_VERSION) {
    devWarn(
      `Database schema v${version} is newer than this build (v${LATEST_SCHEMA_VERSION}). ` +
        'Install the newer build to avoid data loss.',
    );
    return db;
  }

  while (version < LATEST_SCHEMA_VERSION) {
    const migration = MIGRATIONS[version];
    if (!migration) break;

    await db.withTransactionAsync(async () => {
      await db.execAsync(migration);
    });

    version += 1;
    // `PRAGMA user_version` cannot take a bound parameter; `version` is a loop
    // counter derived from the array length, so this interpolation is safe.
    await db.execAsync(`PRAGMA user_version = ${version}`);
  }

  return db;
}

/** Test helper: closes the cached connection and forgets it. */
export async function closeDatabase(): Promise<void> {
  if (!databasePromise) return;
  const db = await databasePromise;
  databasePromise = null;
  await db.closeAsync();
}
