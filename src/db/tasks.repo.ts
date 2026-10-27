import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import type { CheckIn, CheckInResponse, Task, TaskCategory, TaskKind, TaskSource, TaskStatus, TaskStep } from '@/types';

type TaskRow = {
  id: string;
  title: string;
  notes: string;
  category: string;
  status: string;
  kind: string;
  source: string;
  due_at: number | null;
  has_time: number;
  duration_minutes: number | null;
  reminder_lead_minutes: number;
  due_date_key: string | null;
  completed_at: number | null;
  calendar_event_id: string | null;
  raw_input: string | null;
  created_at: number;
  updated_at: number;
};

type StepRow = {
  id: string;
  task_id: string;
  title: string;
  position: number;
  done: number;
  done_at: number | null;
};

type CheckInRow = {
  id: string;
  task_id: string;
  due_at: number;
  asked_at: number | null;
  answered_at: number | null;
  response: string | null;
  snooze_until: number | null;
};

const TASK_COLUMN_MAP = {
  title: 'title',
  notes: 'notes',
  category: 'category',
  status: 'status',
  kind: 'kind',
  source: 'source',
  dueAt: 'due_at',
  hasTime: 'has_time',
  durationMinutes: 'duration_minutes',
  reminderLeadMinutes: 'reminder_lead_minutes',
  dueDateKey: 'due_date_key',
  completedAt: 'completed_at',
  calendarEventId: 'calendar_event_id',
  rawInput: 'raw_input',
  updatedAt: 'updated_at',
} as const;

export type TaskPatch = Partial<Record<keyof typeof TASK_COLUMN_MAP, SQLiteBindValue>>;

export async function listTasks(db: SQLiteDatabase): Promise<Task[]> {
  const rows = await db.getAllAsync<TaskRow>(
    'SELECT * FROM tasks ORDER BY COALESCE(due_at, created_at) ASC',
  );
  return hydrate(db, rows);
}

/** Everything that can still remind the user: scheduled, or waiting on an update. */
export async function listActiveTasks(db: SQLiteDatabase): Promise<Task[]> {
  const rows = await db.getAllAsync<TaskRow>(
    "SELECT * FROM tasks WHERE status IN ('scheduled', 'needs_update') ORDER BY COALESCE(due_at, created_at) ASC",
  );
  return hydrate(db, rows);
}

export async function listTasksDueBetween(db: SQLiteDatabase, from: number, to: number): Promise<Task[]> {
  const rows = await db.getAllAsync<TaskRow>(
    `SELECT * FROM tasks
      WHERE status IN ('scheduled', 'needs_update')
        AND due_at IS NOT NULL AND due_at >= ? AND due_at < ?
      ORDER BY due_at ASC`,
    [from, to],
  );
  return hydrate(db, rows);
}

export async function getTask(db: SQLiteDatabase, id: string): Promise<Task | null> {
  const row = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
  if (!row) return null;
  const tasks = await hydrate(db, [row]);
  return tasks[0] ?? null;
}

export type NewTask = {
  id: string;
  title: string;
  notes: string;
  category: TaskCategory;
  kind: TaskKind;
  source: TaskSource;
  dueAt: number | null;
  hasTime: boolean;
  durationMinutes: number | null;
  reminderLeadMinutes: number;
  dueDateKey: string | null;
  rawInput: string | null;
  steps: { id: string; title: string }[];
};

export async function insertTasks(db: SQLiteDatabase, tasks: NewTask[]): Promise<void> {
  if (tasks.length === 0) return;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    for (const task of tasks) {
      await db.runAsync(
        `INSERT INTO tasks
           (id, title, notes, category, status, kind, source, due_at, has_time, duration_minutes,
            reminder_lead_minutes, due_date_key, completed_at, calendar_event_id, raw_input, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
        [
          task.id,
          task.title,
          task.notes,
          task.category,
          task.kind,
          task.source,
          task.dueAt,
          task.hasTime ? 1 : 0,
          task.durationMinutes,
          task.reminderLeadMinutes,
          task.dueDateKey,
          task.rawInput,
          now,
          now,
        ],
      );

      for (const [position, step] of task.steps.entries()) {
        await db.runAsync(
          'INSERT INTO task_steps (id, task_id, title, position, done, done_at) VALUES (?, ?, ?, ?, 0, NULL)',
          [step.id, task.id, step.title, position],
        );
      }
    }
  });
}

export async function updateTask(db: SQLiteDatabase, id: string, patch: TaskPatch): Promise<void> {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return;

  const assignments = entries.map(([key]) => `${TASK_COLUMN_MAP[key as keyof typeof TASK_COLUMN_MAP]} = ?`);
  const values: SQLiteBindValue[] = entries.map(([, value]) => value);

  if (!('updatedAt' in patch)) {
    assignments.push('updated_at = ?');
    values.push(Date.now());
  }

  values.push(id);
  await db.runAsync(`UPDATE tasks SET ${assignments.join(', ')} WHERE id = ?`, values);
}

export async function deleteTask(db: SQLiteDatabase, id: string): Promise<void> {
  // Steps and check-ins disappear through ON DELETE CASCADE.
  await db.runAsync('DELETE FROM tasks WHERE id = ?', [id]);
}

export async function replaceSteps(
  db: SQLiteDatabase,
  taskId: string,
  steps: { id: string; title: string }[],
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM task_steps WHERE task_id = ?', [taskId]);
    for (const [position, step] of steps.entries()) {
      await db.runAsync(
        'INSERT INTO task_steps (id, task_id, title, position, done, done_at) VALUES (?, ?, ?, ?, 0, NULL)',
        [step.id, taskId, step.title, position],
      );
    }
  });
}

export async function appendStep(
  db: SQLiteDatabase,
  taskId: string,
  step: { id: string; title: string },
): Promise<void> {
  const row = await db.getFirstAsync<{ next: number | null }>(
    'SELECT COALESCE(MAX(position) + 1, 0) AS next FROM task_steps WHERE task_id = ?',
    [taskId],
  );

  await db.runAsync(
    'INSERT INTO task_steps (id, task_id, title, position, done, done_at) VALUES (?, ?, ?, ?, 0, NULL)',
    [step.id, taskId, step.title, row?.next ?? 0],
  );
}

export async function setStepDone(db: SQLiteDatabase, stepId: string, done: boolean): Promise<void> {
  await db.runAsync('UPDATE task_steps SET done = ?, done_at = ? WHERE id = ?', [
    done ? 1 : 0,
    done ? Date.now() : null,
    stepId,
  ]);
}

/**
 * Position-based updates matter because the AI refers to steps by their index in
 * the list it was shown, not by database id.
 */
export async function setStepDoneByPosition(
  db: SQLiteDatabase,
  taskId: string,
  position: number,
  done: boolean,
): Promise<void> {
  await db.runAsync('UPDATE task_steps SET done = ?, done_at = ? WHERE task_id = ? AND position = ?', [
    done ? 1 : 0,
    done ? Date.now() : null,
    taskId,
    position,
  ]);
}

export type CheckInPatch = {
  id: string;
  taskId: string;
  dueAt: number;
  askedAt?: number | null;
  answeredAt?: number | null;
  response?: CheckInResponse | null;
  snoozeUntil?: number | null;
};

export async function upsertCheckIn(db: SQLiteDatabase, checkIn: CheckInPatch): Promise<void> {
  await db.runAsync(
    `INSERT INTO check_ins (id, task_id, due_at, asked_at, answered_at, response, snooze_until)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (task_id) DO UPDATE SET
       due_at = excluded.due_at,
       asked_at = COALESCE(excluded.asked_at, check_ins.asked_at),
       answered_at = COALESCE(excluded.answered_at, check_ins.answered_at),
       response = COALESCE(excluded.response, check_ins.response),
       snooze_until = excluded.snooze_until`,
    [
      checkIn.id,
      checkIn.taskId,
      checkIn.dueAt,
      checkIn.askedAt ?? null,
      checkIn.answeredAt ?? null,
      checkIn.response ?? null,
      checkIn.snoozeUntil ?? null,
    ],
  );
}

export async function deleteCheckIn(db: SQLiteDatabase, taskId: string): Promise<void> {
  await db.runAsync('DELETE FROM check_ins WHERE task_id = ?', [taskId]);
}

/** Tasks whose "did you do it?" question is due but still unanswered. */
export async function listTasksAwaitingCheckIn(db: SQLiteDatabase, now: number): Promise<Task[]> {
  const rows = await db.getAllAsync<TaskRow>(
    `SELECT t.* FROM tasks t
       JOIN check_ins c ON c.task_id = t.id
      WHERE t.status = 'scheduled' AND c.response IS NULL AND c.due_at <= ?
      ORDER BY c.due_at ASC`,
    [now],
  );
  return hydrate(db, rows);
}

/**
 * Loads the steps and check-in for a page of tasks in two extra queries and
 * stitches them together, so a list of 50 tasks is three round trips, not 101.
 */
async function hydrate(db: SQLiteDatabase, rows: TaskRow[]): Promise<Task[]> {
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(', ');

  const [stepRows, checkInRows] = await Promise.all([
    db.getAllAsync<StepRow>(`SELECT * FROM task_steps WHERE task_id IN (${placeholders}) ORDER BY position ASC`, ids),
    db.getAllAsync<CheckInRow>(`SELECT * FROM check_ins WHERE task_id IN (${placeholders})`, ids),
  ]);

  const stepsByTask = new Map<string, TaskStep[]>();
  for (const row of stepRows) {
    const list = stepsByTask.get(row.task_id) ?? [];
    list.push({
      id: row.id,
      taskId: row.task_id,
      title: row.title,
      position: row.position,
      done: row.done === 1,
      doneAt: row.done_at,
    });
    stepsByTask.set(row.task_id, list);
  }

  const checkInByTask = new Map<string, CheckIn>();
  for (const row of checkInRows) {
    checkInByTask.set(row.task_id, {
      id: row.id,
      taskId: row.task_id,
      dueAt: row.due_at,
      askedAt: row.asked_at,
      answeredAt: row.answered_at,
      response: row.response === 'done' || row.response === 'not_yet' ? row.response : null,
      snoozeUntil: row.snooze_until,
    });
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    notes: row.notes,
    category: row.category as TaskCategory,
    status: row.status as TaskStatus,
    kind: row.kind as TaskKind,
    source: row.source as TaskSource,
    dueAt: row.due_at,
    hasTime: row.has_time === 1,
    durationMinutes: row.duration_minutes,
    reminderLeadMinutes: row.reminder_lead_minutes,
    dueDateKey: row.due_date_key,
    completedAt: row.completed_at,
    calendarEventId: row.calendar_event_id,
    rawInput: row.raw_input,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    steps: stepsByTask.get(row.id) ?? [],
    checkIn: checkInByTask.get(row.id) ?? null,
  }));
}

