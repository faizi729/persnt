/**
 * SQLite schema.
 *
 * There is only ONE task table and ONE model, on purpose: a single-step task is
 * a task with zero rows in `task_steps`. Nothing downstream has to care which
 * kind it is.
 *
 * Migrations are an append-only array. Never edit a released entry — add a new
 * one, because `PRAGMA user_version` records how far each device has come.
 */

export const MIGRATIONS: readonly string[] = [
  // v1 — initial schema
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'other',
    status TEXT NOT NULL DEFAULT 'scheduled',
    kind TEXT NOT NULL DEFAULT 'reminder',
    source TEXT NOT NULL DEFAULT 'manual',
    due_at INTEGER,
    has_time INTEGER NOT NULL DEFAULT 1,
    duration_minutes INTEGER,
    reminder_lead_minutes INTEGER NOT NULL DEFAULT 30,
    due_date_key TEXT,
    completed_at INTEGER,
    calendar_event_id TEXT,
    raw_input TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tasks_due_at ON tasks (due_at);
  CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks (status);
  CREATE INDEX IF NOT EXISTS idx_tasks_due_date_key ON tasks (due_date_key);

  CREATE TABLE IF NOT EXISTS task_steps (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    position INTEGER NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    done_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_steps_task ON task_steps (task_id, position);

  CREATE TABLE IF NOT EXISTS check_ins (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    due_at INTEGER NOT NULL,
    asked_at INTEGER,
    answered_at INTEGER,
    response TEXT,
    snooze_until INTEGER
  );

  -- One check-in per task, enforced by the database rather than by discipline.
  CREATE UNIQUE INDEX IF NOT EXISTS idx_checkins_task ON check_ins (task_id);
  CREATE INDEX IF NOT EXISTS idx_checkins_due_at ON check_ins (due_at);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_usage (
    day TEXT PRIMARY KEY NOT NULL,
    entries INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  `,
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS.length;
