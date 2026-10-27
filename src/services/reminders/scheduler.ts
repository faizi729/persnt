import { combineLocal, formatDuration, formatTime, startOfDay, toDateKey, DAY_MS, MINUTE_MS } from '@/lib/datetime';
import { isOpen, stepProgress, type AppSettings, type ReminderStyle, type Task } from '@/types';

import {
  CATEGORIES,
  CHANNELS,
  cancelEverything,
  getPermissionGranted,
  notificationsSupported,
  scheduleAtDate,
  type NotificationData,
  type NotificationKind,
} from './notifications';

/** We keep at most a month of notifications queued; the app rebuilds on open. */
const HORIZON_DAYS = 30;
/** Tasks landing within this many minutes of each other share one alert. */
const BUNDLE_WINDOW_MINUTES = 15;
/** Below this, the notification would fire instantly — not worth scheduling. */
const MIN_LEAD_SECONDS = 5;
/** A task that is up to this long overdue can still get its check-in. */
const OVERDUE_GRACE_MS = 6 * 60 * MINUTE_MS;
/** A task with no time of day gets one nudge, in the evening of its day. */
const UNTIMED_NUDGE_HOUR = 20;

/**
 * Quiet hours only defer *incidental* alerts — the heads-up, the check-in and
 * the digest. The alert at the time the user chose always fires: silently
 * dropping a reminder someone asked for would cost far more trust than a
 * notification at an awkward hour.
 */
export function shiftOutOfQuietHours(at: number, settings: AppSettings): number {
  if (!settings.quietHoursEnabled) return at;

  const start = clampHour(settings.quietHoursStart);
  const end = clampHour(settings.quietHoursEnd);
  if (start === end) return at;

  const date = new Date(at);
  const hour = date.getHours();
  const inside = start < end ? hour >= start && hour < end : hour >= start || hour < end;
  if (!inside) return at;

  const shifted = new Date(at);
  shifted.setHours(end, 0, 0, 0);
  if (shifted.getTime() <= at) shifted.setDate(shifted.getDate() + 1);
  return shifted.getTime();
}

function clampHour(value: number): number {
  return Math.min(23, Math.max(0, Math.round(value)));
}

export type ScheduleSummary = {
  cancelledAll: true;
  scheduled: number;
  bundledGroups: number;
  tasksCovered: number;
  digestAt: number | null;
  notificationsAllowed: boolean;
};

type Cluster = { at: number; tasks: Task[] };

/**
 * Rebuilds the entire notification queue from the database.
 *
 * Rebuilding from scratch (rather than diffing) is the only way to keep
 * bundled alerts honest: if two tasks now fall in the same window, the earlier
 * individual alerts must disappear. The queue is small — tens of entries — so
 * the cost is irrelevant, and there is exactly one code path to reason about.
 */
export async function rebuildSchedule(
  tasks: Task[],
  settings: AppSettings,
  now: number = Date.now(),
): Promise<ScheduleSummary> {
  const permissions = await getPermissionGranted();
  const allowed = notificationsSupported && permissions;

  await cancelEverything();

  if (!allowed) {
    return {
      cancelledAll: true,
      scheduled: 0,
      bundledGroups: 0,
      tasksCovered: 0,
      digestAt: null,
      notificationsAllowed: false,
    };
  }

  const horizon = now + HORIZON_DAYS * DAY_MS;
  const relevant = tasks.filter(
    (task) =>
      isOpen(task) &&
      task.dueAt !== null &&
      task.dueAt < horizon &&
      task.dueAt > now - OVERDUE_GRACE_MS,
  );

  // A task the user gave a time for gets a heads-up and an "it is time" alert.
  // A task with no time of day only gets one evening nudge — inventing a time
  // for it would be precision the user never asked for.
  const timed = relevant.filter((task) => task.hasTime);
  const untimed = relevant.filter((task) => !task.hasTime);

  // How much the app is allowed to say. The style never changes what a task is,
  // only how many times it speaks about it.
  const style = settings.reminderStyle;
  const wantsHeadsUp = style !== 'minimal';
  const wantsCheckIn = settings.followUp === 'ask' && style !== 'minimal';

  let scheduled = 0;
  const notifiedTaskIds = new Set<string>();

  if (wantsHeadsUp) {
    for (const task of timed) {
      const dueAt = task.dueAt as number;
      if (dueAt <= now + MIN_LEAD_SECONDS * 1000) continue;
      if (task.reminderLeadMinutes <= 0) continue;

      const leadAt = dueAt - task.reminderLeadMinutes * MINUTE_MS;
      if (leadAt <= now + MIN_LEAD_SECONDS * 1000) continue;

      // Quiet hours may push a heads-up later; if that would land at or after the
      // task itself, the nudge is pointless and is dropped.
      const at = shiftOutOfQuietHours(leadAt, settings);
      if (at >= dueAt) continue;

      await schedule(kindContent('heads_up', task, style), at, task, 'heads_up');
      scheduled += 1;
      notifiedTaskIds.add(task.id);
    }
  }

  const bundleable = timed.filter((task) => (task.dueAt as number) > now + MIN_LEAD_SECONDS * 1000);
  const clusters = settings.bundleSameHour ? clusterTasks(bundleable) : [];
  const bundledIds = new Set<string>();
  let bundledGroups = 0;

  for (const cluster of clusters) {
    if (cluster.tasks.length < 2) continue;
    await schedule(clusterContent(cluster), cluster.at, null, 'due');
    scheduled += 1;
    bundledGroups += 1;
    for (const task of cluster.tasks) {
      bundledIds.add(task.id);
      notifiedTaskIds.add(task.id);
    }
  }

  for (const task of bundleable) {
    if (bundledIds.has(task.id)) continue;
    const dueAt = task.dueAt as number;
    await schedule(kindContent('due', task, style), dueAt, task, 'due');
    scheduled += 1;
    notifiedTaskIds.add(task.id);
  }

  for (const task of untimed) {
    const dateKey = task.dueDateKey ?? toDateKey(task.dueAt as number);
    const nudgeAt = combineLocal(dateKey, null, UNTIMED_NUDGE_HOUR);
    if (nudgeAt <= now + MIN_LEAD_SECONDS * 1000) continue;

    await schedule(kindContent('nudge', task, style), nudgeAt, task, 'due');
    scheduled += 1;
    notifiedTaskIds.add(task.id);
  }

  if (wantsCheckIn) {
    for (const task of relevant) {
      const dueAt = task.dueAt as number;
      const checkInAt = dueAt + settings.checkInDelayMinutes * MINUTE_MS;

      if (task.checkIn?.response != null) continue;
      if (checkInAt <= now + MIN_LEAD_SECONDS * 1000) continue;

      const at = shiftOutOfQuietHours(checkInAt, settings);

      await schedule(kindContent('checkin', task, style), at, task, 'checkin');
      scheduled += 1;
      notifiedTaskIds.add(task.id);
    }
  }

  const digestAt = settings.digestEnabled ? await scheduleDigest(tasks, settings, now) : null;
  if (digestAt) scheduled += 1;

  return {
    cancelledAll: true,
    scheduled,
    bundledGroups,
    tasksCovered: notifiedTaskIds.size,
    digestAt,
    notificationsAllowed: true,
  };
}

/**
 * Groups tasks that fall within `BUNDLE_WINDOW_MINUTES` of each other so the
 * user gets one alert reading "3 things at 6:00 pm" instead of three alerts.
 * Real alarms are never bundled — those must stay individual and loud.
 */
function clusterTasks(tasks: Task[]): Cluster[] {
  const sorted = [...tasks]
    .filter((task) => task.kind !== 'alarm')
    .sort((left, right) => (left.dueAt as number) - (right.dueAt as number));

  const windowMs = BUNDLE_WINDOW_MINUTES * MINUTE_MS;
  const clusters: Cluster[] = [];

  for (const task of sorted) {
    const dueAt = task.dueAt as number;
    const last = clusters[clusters.length - 1];

    if (last && dueAt - last.at <= windowMs) {
      last.tasks.push(task);
      continue;
    }

    clusters.push({ at: dueAt, tasks: [task] });
  }

  return clusters;
}

type Content = { title: string; body: string; data: NotificationData };

function kindContent(kind: NotificationKind, task: Task, style: ReminderStyle): Content {
  const gentle = style === 'gentle';
  const progress = stepProgress(task);
  const stepNote =
    progress.total > 0
      ? progress.done === 0
        ? `Step 1 of ${progress.total}`
        : `Step ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
      : '';

  switch (kind) {
    case 'heads_up': {
      // Gentle never gives an order. Direct states the time and gets out of the way.
      if (gentle) {
        const when = task.dueAt !== null ? `Coming up at ${formatTime(task.dueAt)}` : 'Coming up';
        return {
          title: task.title,
          body: stepNote ? `${when} · ${stepNote}` : when,
          data: { taskId: task.id, kind },
        };
      }

      const parts = task.dueAt !== null ? [formatTime(task.dueAt)] : [];
      if (stepNote) parts.push(stepNote);
      else if (task.reminderLeadMinutes > 0) parts.push(`in ${formatDuration(task.reminderLeadMinutes)}`);

      return {
        title: task.title,
        body: parts.join(' · ') || 'Coming up',
        data: { taskId: task.id, kind },
      };
    }
    case 'due':
      return {
        title: task.title,
        body: gentle
          ? `Ready when you are${stepNote ? ` · ${stepNote}` : ''}`
          : stepNote
            ? `It is time · ${stepNote}`
            : 'It is time',
        data: { taskId: task.id, kind },
      };
    case 'nudge':
      return {
        title: task.title,
        body: stepNote ? `Still on your list today · ${stepNote}` : 'Still on your list today',
        data: { taskId: task.id, kind },
      };
    case 'checkin':
      // A question, not an accusation. The task itself moves into the body.
      return {
        title: 'How did it go?',
        body:
          progress.total > 0
            ? `${task.title} · ${progress.done} of ${progress.total} steps done`
            : task.title,
        data: { taskId: task.id, kind },
      };
    case 'digest':
    default:
      return { title: task.title, body: 'Coming up', data: { taskId: task.id, kind } };
  }
}

function clusterContent(cluster: Cluster): Content {
  const count = cluster.tasks.length;
  const titles = cluster.tasks.map((task) => task.title);
  const preview = titles.slice(0, 3).join(', ');
  const remainder = count - 3;

  return {
    title: `${count} things at ${formatTime(cluster.at)}`,
    body: remainder > 0 ? `${preview} and ${remainder} more` : preview,
    data: { kind: 'due', bundledTaskIds: cluster.tasks.map((task) => task.id) },
  };
}

async function schedule(
  content: Content,
  at: number,
  task: Task | null,
  kind: NotificationKind,
): Promise<void> {
  const isAlarm = task?.kind === 'alarm' && kind === 'due';
  const channelId = isAlarm ? CHANNELS.alarms : kind === 'digest' ? CHANNELS.digest : CHANNELS.reminders;

  await scheduleAtDate({
    title: content.title,
    body: content.body,
    data: content.data,
    categoryIdentifier: kind === 'checkin' ? CATEGORIES.checkIn : CATEGORIES.task,
    at,
    channelId,
    // `alarmClock` needs SCHEDULE_EXACT_ALARM on Android 12+; without the
    // permission the platform quietly downgrades it to `bestEffort`.
    delivery: isAlarm ? 'alarmClock' : 'bestEffort',
    sound: isAlarm ? 'defaultRingtone' : 'default',
    timeSensitive: isAlarm,
  });
}

/**
 * One digest a day, at the user's chosen hour, carrying the actual list for
 * that day. It is deliberately a one-shot notification: its content is computed
 * from the database now, so it always matches reality, and the app reschedules
 * it every time it opens.
 */
async function scheduleDigest(tasks: Task[], settings: AppSettings, now: number): Promise<number | null> {
  const today = new Date(now);
  const nextDigest = new Date(today);
  nextDigest.setHours(settings.digestHour, 0, 0, 0);
  if (nextDigest.getTime() <= now + MIN_LEAD_SECONDS * 1000) {
    nextDigest.setDate(nextDigest.getDate() + 1);
  }

  const at = shiftOutOfQuietHours(nextDigest.getTime(), settings);
  const dayStart = startOfDay(nextDigest).getTime();
  const dayEnd = dayStart + DAY_MS;

  const dayTasks = tasks
    .filter((task) => isOpen(task) && task.dueAt !== null && task.dueAt >= dayStart && task.dueAt < dayEnd)
    .sort((left, right) => (left.dueAt as number) - (right.dueAt as number));

  await scheduleAtDate({
    title: 'Your day',
    body: buildDigestBody(dayTasks),
    data: { kind: 'digest' } satisfies NotificationData,
    categoryIdentifier: CATEGORIES.digest,
    at,
    channelId: CHANNELS.digest,
    delivery: 'bestEffort',
  });

  return at;
}

function buildDigestBody(dayTasks: Task[]): string {
  if (dayTasks.length === 0) return 'Nothing on the list today. Enjoy the quiet.';

  if (dayTasks.length === 1) {
    const only = dayTasks[0] as Task;
    return only.hasTime && only.dueAt ? `1 thing today: ${only.title} at ${formatTime(only.dueAt)}` : `1 thing today: ${only.title}`;
  }

  const names = dayTasks.slice(0, 2).map((task) => task.title);
  const remainder = dayTasks.length - names.length;
  const tail = remainder > 0 ? ` and ${remainder} more` : '';

  return `${dayTasks.length} things today: ${names.join(', ')}${tail}`;
}
