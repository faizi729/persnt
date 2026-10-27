import { getDatabase } from '@/db/client';
import { readSettings } from '@/db/settings.repo';
import {
  appendStep as appendStepRow,
  deleteCheckIn,
  deleteTask as deleteTaskRow,
  getTask,
  insertTasks,
  listActiveTasks,
  listTasks,
  setStepDone,
  updateTask,
  type NewTask,
  type TaskPatch,
} from '@/db/tasks.repo';
import { DAY_MS, combineLocal, toDateKey } from '@/lib/datetime';
import { stepId as newStepId, taskId as newTaskId } from '@/lib/id';
import type { AppSettings, CheckInResponse, Task, TaskDraft, TaskSource } from '@/types';

import { createClockAlarm, type AlarmOutcome } from './alarms';
import { removeTaskFromCalendar, syncTaskToCalendar } from './calendar';
import { rebuildSchedule, type ScheduleSummary } from './reminders/scheduler';

/** A task with no time of day is nudged once in the evening, not at 9 am. */
const UNTIMED_NUDGE_HOUR = 20;
/** When the user names a day but no time, this anchors it on the timeline. */
const TIMED_ANCHOR_HOUR = 9;

export function loadTasks(): Promise<Task[]> {
  return getDatabase().then(listTasks);
}

export function loadActiveTasks(): Promise<Task[]> {
  return getDatabase().then(listActiveTasks);
}

export function getTaskById(id: string): Promise<Task | null> {
  return getDatabase().then((db) => getTask(db, id));
}

export function loadSettings(): Promise<AppSettings> {
  return getDatabase().then(readSettings);
}

/** Reloads everything and rebuilds the whole notification queue. */
export async function refreshReminders(): Promise<ScheduleSummary> {
  const db = await getDatabase();
  const [tasks, settings] = await Promise.all([listActiveTasks(db), readSettings(db)]);
  return rebuildSchedule(tasks, settings);
}

/**
 * Converts the model's local `date` + `time` into an absolute instant, anchoring
 * tasks the user left vague so they still land somewhere sensible.
 */
export function resolveTiming(
  draft: TaskDraft,
  now: number,
): { dueAt: number; hasTime: boolean; dateKey: string } {
  const todayKey = toDateKey(now);

  if (draft.date && draft.time) {
    const candidate = combineLocal(draft.date, draft.time);

    // "Call mom at 6" said at 7 pm clearly means tomorrow, not a minute ago.
    if (candidate <= now) {
      const tomorrowKey = toDateKey(candidate + DAY_MS);
      return { dueAt: combineLocal(tomorrowKey, draft.time), hasTime: true, dateKey: tomorrowKey };
    }

    return { dueAt: candidate, hasTime: true, dateKey: draft.date };
  }

  if (draft.date) {
    const morning = combineLocal(draft.date, null, TIMED_ANCHOR_HOUR);
    const evening = combineLocal(draft.date, null, UNTIMED_NUDGE_HOUR);
    const anchor = draft.date === todayKey && now >= morning ? Math.max(evening, now + 60_000) : morning;
    return { dueAt: anchor, hasTime: false, dateKey: draft.date };
  }

  // No day at all: keep it on today's list rather than inventing a deadline.
  const anchor = combineLocal(todayKey, null, UNTIMED_NUDGE_HOUR);
  return { dueAt: Math.max(anchor, now + 60_000), hasTime: false, dateKey: todayKey };
}

export type CreateTasksResult = {
  created: Task[];
  skippedDuplicates: number;
  alarmOutcomes: AlarmOutcome[];
};

/**
 * Turns validated drafts into real tasks. Duplicates are filtered against the
 * incoming batch AND the open tasks already on the device, because re-parsing
 * the same sentence should not silently double your list.
 */
export async function createTasksFromDrafts(
  drafts: TaskDraft[],
  options: { source: TaskSource; rawInput: string | null; now?: number },
): Promise<CreateTasksResult> {
  const now = options.now ?? Date.now();
  const db = await getDatabase();
  const settings = await readSettings(db);

  const existing = await listActiveTasks(db);
  const seen = new Set(
    existing.filter((task) => task.dueAt !== null).map((task) => `${task.title.toLowerCase()}@${task.dueAt}`),
  );

  const rows: NewTask[] = [];
  let skippedDuplicates = 0;

  for (const draft of drafts) {
    const timing = resolveTiming(draft, now);
    const fingerprint = `${draft.title.toLowerCase()}@${timing.dueAt}`;

    if (seen.has(fingerprint)) {
      skippedDuplicates += 1;
      continue;
    }
    seen.add(fingerprint);

    rows.push({
      id: newTaskId(),
      title: draft.title,
      notes: draft.notes,
      category: draft.category,
      kind: draft.isAlarm ? 'alarm' : 'reminder',
      source: options.source,
      dueAt: timing.dueAt,
      hasTime: timing.hasTime,
      durationMinutes: draft.durationMinutes,
      reminderLeadMinutes: draft.reminderLeadMinutes ?? settings.leadMinutes,
      dueDateKey: timing.dateKey,
      rawInput: options.rawInput,
      steps: draft.steps.map((title) => ({ id: newStepId(), title })),
    });
  }

  if (rows.length === 0) {
    return { created: [], skippedDuplicates, alarmOutcomes: [] };
  }

  await insertTasks(db, rows);

  const created: Task[] = [];
  const alarmOutcomes: AlarmOutcome[] = [];

  for (const row of rows) {
    let task = await getTask(db, row.id);
    if (!task) continue;

    task = await attachCalendarEvent(task, settings);
    created.push(task);

    if (task.kind === 'alarm' && settings.alarmsEnabled && task.hasTime && task.dueAt !== null) {
      const due = new Date(task.dueAt);
      alarmOutcomes.push(await createClockAlarm(due.getHours(), due.getMinutes(), task.title));
    }
  }

  await refreshReminders();
  return { created, skippedDuplicates, alarmOutcomes };
}

async function attachCalendarEvent(task: Task, settings: AppSettings): Promise<Task> {
  if (!settings.calendarSync) return task;

  const eventId = await syncTaskToCalendar(task);
  if (!eventId) return task;

  const db = await getDatabase();
  await updateTask(db, task.id, { calendarEventId: eventId });
  return { ...task, calendarEventId: eventId };
}

// ---------------------------------------------------------------------------
// Mutations
//
// Every one of them ends by rebuilding the notification queue, so the phone and
// the database can never drift apart.
// ---------------------------------------------------------------------------

export async function completeTask(taskId: string): Promise<void> {
  const db = await getDatabase();
  const task = await getTask(db, taskId);
  if (!task || task.status === 'done') return;

  const now = Date.now();
  await db.runAsync('UPDATE task_steps SET done = 1, done_at = ? WHERE task_id = ?', [now, taskId]);
  await updateTask(db, taskId, { status: 'done', completedAt: now });
  await deleteCheckIn(db, taskId);

  if (task.calendarEventId) {
    await removeTaskFromCalendar(task.calendarEventId);
    await updateTask(db, taskId, { calendarEventId: null });
  }

  await refreshReminders();
}

/** Puts a finished task back on the list, optionally un-ticking some steps. */
export async function reopenTask(taskId: string, stepPositions: number[] = []): Promise<void> {
  const db = await getDatabase();

  if (stepPositions.length > 0) {
    for (const position of stepPositions) {
      await db.runAsync('UPDATE task_steps SET done = 0, done_at = NULL WHERE task_id = ? AND position = ?', [
        taskId,
        position,
      ]);
    }
  } else {
    await db.runAsync('UPDATE task_steps SET done = 0, done_at = NULL WHERE task_id = ?', [taskId]);
  }

  await updateTask(db, taskId, { status: 'scheduled', completedAt: null });
  await deleteCheckIn(db, taskId);
  await resyncCalendar(taskId);
  await refreshReminders();
}

/**
 * The "Needs update" bucket. Used when a check-in is ignored: the task stops
 * alerting instead of nagging, and waits for the user to say what happened.
 */
export async function markNeedsUpdate(taskId: string): Promise<void> {
  const db = await getDatabase();
  await updateTask(db, taskId, { status: 'needs_update' });
  await refreshReminders();
}

export async function toggleStep(taskId: string, stepIdValue: string): Promise<void> {
  const db = await getDatabase();
  const task = await getTask(db, taskId);
  if (!task) return;

  const step = task.steps.find((entry) => entry.id === stepIdValue);
  if (!step) return;

  await setStepDone(db, step.id, !step.done);

  const updated = await getTask(db, taskId);
  const allDone = updated != null && updated.steps.length > 0 && updated.steps.every((entry) => entry.done);

  if (allDone) {
    await completeTask(taskId);
    return;
  }

  await resyncCalendar(taskId);
  await refreshReminders();
}

export async function addStep(taskId: string, title: string): Promise<void> {
  const clean = title.trim().slice(0, 160);
  if (!clean) return;

  const db = await getDatabase();
  await appendStepRow(db, taskId, { id: newStepId(), title: clean });
  await resyncCalendar(taskId);
  await refreshReminders();
}

/** Moves a task to another day, keeping its existing time unless one is given. */
export async function rescheduleTask(taskId: string, dateKey: string, time?: string | null): Promise<void> {
  const db = await getDatabase();
  const task = await getTask(db, taskId);
  if (!task) return;

  const base: TaskDraft = {
    title: task.title,
    category: task.category,
    date: dateKey,
    time: time === undefined ? (task.hasTime && task.dueAt ? clockString(task.dueAt) : null) : time,
    durationMinutes: task.durationMinutes,
    isAlarm: task.kind === 'alarm',
    reminderLeadMinutes: task.reminderLeadMinutes,
    steps: [],
    notes: task.notes,
  };

  const timing = resolveTiming(base, Date.now());

  await updateTask(db, taskId, {
    dueAt: timing.dueAt,
    hasTime: timing.hasTime ? 1 : 0,
    dueDateKey: timing.dateKey,
    status: 'scheduled',
    completedAt: null,
  });

  // A fresh check-in has to be possible for the new time.
  await deleteCheckIn(db, taskId);
  await resyncCalendar(taskId);
  await refreshReminders();
}

export async function snoozeTask(taskId: string, minutes: number): Promise<void> {
  const db = await getDatabase();
  const dueAt = Date.now() + Math.max(1, Math.round(minutes)) * 60_000;

  await updateTask(db, taskId, {
    dueAt,
    hasTime: 1,
    dueDateKey: toDateKey(dueAt),
    status: 'scheduled',
    completedAt: null,
  });

  await deleteCheckIn(db, taskId);
  await resyncCalendar(taskId);
  await refreshReminders();
}

/** Records an answer to the "did you do it?" question. */
export async function answerCheckIn(
  taskId: string,
  response: CheckInResponse,
  snoozeMinutes: number | null = null,
): Promise<void> {
  if (response === 'done') {
    await completeTask(taskId);
    return;
  }

  if (snoozeMinutes && snoozeMinutes > 0) {
    await snoozeTask(taskId, snoozeMinutes);
    return;
  }

  await markNeedsUpdate(taskId);
}

export async function updateTaskFields(taskId: string, patch: TaskPatch): Promise<void> {
  const db = await getDatabase();
  await updateTask(db, taskId, patch);
  await resyncCalendar(taskId);
  await refreshReminders();
}

export async function deleteTaskById(taskId: string): Promise<void> {
  const db = await getDatabase();
  const task = await getTask(db, taskId);

  if (task?.calendarEventId) {
    await removeTaskFromCalendar(task.calendarEventId);
  }

  await deleteTaskRow(db, taskId);
  await refreshReminders();
}

/** Re-writes the mirrored calendar event after a change the calendar cares about. */
async function resyncCalendar(taskId: string): Promise<void> {
  const db = await getDatabase();
  const settings = await readSettings(db);
  if (!settings.calendarSync) return;

  const task = await getTask(db, taskId);
  if (!task) return;

  if (task.status === 'done' || task.status === 'cancelled' || task.dueAt === null) {
    if (task.calendarEventId) {
      await removeTaskFromCalendar(task.calendarEventId);
      await updateTask(db, taskId, { calendarEventId: null });
    }
    return;
  }

  const eventId = await syncTaskToCalendar(task);
  if (eventId && eventId !== task.calendarEventId) {
    await updateTask(db, taskId, { calendarEventId: eventId });
  }
}

function clockString(epochMs: number): string {
  const date = new Date(epochMs);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

