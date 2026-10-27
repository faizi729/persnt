import { addDays, endOfDay, formatDayLabel, fromDateKey, startOfDay, toDateKey, DAY_MS } from './datetime';
import type { Task } from '@/types';
import { isOpen } from '@/types';

export type TimelineSection = {
  key: string;
  title: string;
  /** Small right-aligned note, e.g. "3 tasks". */
  meta: string;
  tasks: Task[];
};

/**
 * One flat, time-ordered list — the product's answer to "no clutter". Tasks are
 * grouped by day so the eye can skip to today, and overdue work floats to the
 * top instead of hiding below the fold.
 *
 * A task finished *today* keeps its place in the list, struck through, until
 * midnight. A row that disappears the instant you tick it feels like the tap did
 * nothing — and you can no longer see what you got done.
 */
export function buildTimeline(tasks: Task[], now: number = Date.now()): TimelineSection[] {
  const todayStart = startOfDay(now).getTime();
  const weekEnd = addDays(startOfDay(now), 7).getTime();

  const open = tasks.filter((task) => isOpen(task) && task.dueAt !== null);
  const completedToday = tasks.filter(
    (task) =>
      task.status === 'done' &&
      task.dueAt !== null &&
      task.completedAt !== null &&
      task.completedAt >= todayStart,
  );

  const overdue = open
    .filter((task) => (task.dueAt as number) < todayStart && task.status !== 'needs_update')
    .sort((left, right) => (left.dueAt as number) - (right.dueAt as number));

  const overdueDone = completedToday
    .filter((task) => (task.dueAt as number) < todayStart)
    .sort((left, right) => (left.dueAt as number) - (right.dueAt as number));

  const sections: TimelineSection[] = [];

  if (overdue.length + overdueDone.length > 0) {
    sections.push({
      key: 'overdue',
      title: 'Earlier',
      meta: `${overdue.length + overdueDone.length}`,
      tasks: [...overdue, ...overdueDone],
    });
  }

  const grouped = new Map<string, Task[]>();
  for (const task of [...open, ...completedToday]) {
    const dueAt = task.dueAt as number;
    if (dueAt < todayStart) continue;

    const key = dueAt >= weekEnd ? 'later' : toDateKey(dueAt);
    const bucket = grouped.get(key) ?? [];
    bucket.push(task);
    grouped.set(key, bucket);
  }

  const dayKeys = Array.from(grouped.keys())
    .filter((key) => key !== 'later')
    .sort();

  for (const key of dayKeys) {
    const bucket = (grouped.get(key) ?? []).sort(compareTimeline);
    sections.push({
      key,
      title: formatDayLabel(fromDateKey(key), now),
      meta: `${bucket.length}`,
      tasks: bucket,
    });
  }

  const later = (grouped.get('later') ?? []).sort(compareTimeline);
  if (later.length > 0) {
    sections.push({ key: 'later', title: 'Later', meta: `${later.length}`, tasks: later });
  }

  return sections;
}

/**
 * Open work first, then whatever was finished today — each group in clock order,
 * so ticking a task never shuffles the rows above it.
 */
function compareTimeline(left: Task, right: Task): number {
  const leftDone = left.status === 'done';
  const rightDone = right.status === 'done';
  if (leftDone !== rightDone) return leftDone ? 1 : -1;
  return compareTasks(left, right);
}

/** Timed tasks first, in clock order; "anytime" tasks sit at the end of the day. */
function compareTasks(left: Task, right: Task): number {
  const leftDue = left.dueAt as number;
  const rightDue = right.dueAt as number;
  if (left.hasTime !== right.hasTime) return left.hasTime ? -1 : 1;
  return leftDue - rightDue;
}

/** Tasks whose check-in was ignored — the calm replacement for repeat alerts. */
export function selectNeedsUpdate(tasks: Task[]): Task[] {
  return tasks
    .filter((task) => task.status === 'needs_update')
    .sort((left, right) => (left.dueAt ?? left.createdAt) - (right.dueAt ?? right.createdAt));
}

/** Check-ins that are open right now and can be answered with one tap. */
export function selectOpenCheckIns(tasks: Task[], now: number = Date.now()): Task[] {
  return tasks
    .filter(
      (task) =>
        task.status === 'scheduled' &&
        task.checkIn !== null &&
        task.checkIn.response === null &&
        task.checkIn.dueAt <= now,
    )
    .sort((left, right) => (left.dueAt as number) - (right.dueAt as number));
}

export function selectRecentDone(tasks: Task[], limit = 30): Task[] {
  return tasks
    .filter((task) => task.status === 'done')
    .sort((left, right) => (right.completedAt ?? 0) - (left.completedAt ?? 0))
    .slice(0, limit);
}

export function countToday(tasks: Task[], now: number = Date.now()): { total: number; done: number } {
  const dayStart = startOfDay(now).getTime();
  const dayEnd = endOfDay(now).getTime();

  // Cancelled tasks are not "on today's list", so they must not inflate the count.
  const relevant = tasks.filter(
    (task) =>
      task.status !== 'cancelled' &&
      task.dueAt !== null &&
      task.dueAt >= dayStart &&
      task.dueAt <= dayEnd,
  );

  return {
    total: relevant.length,
    done: relevant.filter((task) => task.status === 'done').length,
  };
}

export type UpcomingOptions = {
  /** How far ahead to list. Defaults to the notification horizon (30 days). */
  horizonDays?: number;
  /** Safety cap for callers that render into a small surface, like a widget. */
  limit?: number;
};

export type Upcoming = {
  /** Overdue first, then the soonest — exactly the order a widget should draw. */
  items: Task[];
  overdueCount: number;
  /** Open and dated beyond the horizon: counted, never listed. */
  laterCount: number;
  /** Open tasks with no date at all. */
  anytimeCount: number;
  horizonEndsAt: number;
};

/**
 * Everything still open and dated inside the horizon the notification schedule
 * covers — so a home-screen surface never promises a reminder the phone will not
 * deliver. Mirrors `buildTimeline`, but flat (no day headers) and capped, because
 * a widget has to draw this into a fixed-size list.
 */
export function selectUpcoming(
  tasks: Task[],
  now: number = Date.now(),
  options: UpcomingOptions = {},
): Upcoming {
  const horizonDays = options.horizonDays ?? 30;
  const limit = options.limit ?? 50;

  const horizonEndsAt = now + horizonDays * DAY_MS;
  const todayStart = startOfDay(now).getTime();

  const open = tasks.filter((task) => isOpen(task));
  const dated = open.filter((task): task is Task & { dueAt: number } => task.dueAt !== null);

  const overdue = dated
    .filter((task) => task.dueAt < todayStart && task.status !== 'needs_update')
    .sort((left, right) => left.dueAt - right.dueAt);

  const upcoming = dated
    .filter((task) => task.dueAt >= todayStart && task.dueAt <= horizonEndsAt)
    .sort(compareTasks);

  return {
    items: [...overdue, ...upcoming].slice(0, limit),
    overdueCount: overdue.length,
    laterCount: dated.filter((task) => task.dueAt > horizonEndsAt).length,
    anytimeCount: open.filter((task) => task.dueAt === null).length,
    horizonEndsAt,
  };
}

/** Everything the "say what's done" flow can act on, cheapest list first. */
export function selectInterpretable(tasks: Task[]): Task[] {
  return tasks.filter((task) => isOpen(task));
}
