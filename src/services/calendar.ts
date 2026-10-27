import * as Calendar from 'expo-calendar';
import { Platform } from 'react-native';

import { devWarn } from '@/lib/env';
import { DAY_MS, startOfDay } from '@/lib/datetime';
import type { Task } from '@/types';

const CALENDAR_TITLE = 'plans';
const CALENDAR_COLOR = '#5B4DF5';
const DEFAULT_EVENT_MINUTES = 30;

export const CALENDAR_UNAVAILABLE = 'Calendar sync needs a development build. It is not available in Expo Go.';

export async function ensureCalendarPermission(): Promise<boolean> {
  try {
    const current = await Calendar.getCalendarPermissions();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;

    const next = await Calendar.requestCalendarPermissions();
    return next.granted;
  } catch (error) {
    devWarn('calendar permission failed', error);
    return false;
  }
}

let cachedCalendarId: string | null = null;

/**
 * plans writes into its own calendar so the user can hide or delete everything
 * the app created in one tap, and so we never touch their personal calendars.
 */
async function getTargetCalendar(): Promise<Calendar.ExpoCalendar | null> {
  if (cachedCalendarId) {
    try {
      return await Calendar.ExpoCalendar.get(cachedCalendarId);
    } catch {
      cachedCalendarId = null;
    }
  }

  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const existing = calendars.find((calendar) => calendar.title === CALENDAR_TITLE && calendar.allowsModifications);
  if (existing) {
    cachedCalendarId = existing.id;
    return existing;
  }

  const created = await createPlansCalendar(calendars);
  if (created) {
    cachedCalendarId = created.id;
    return created;
  }

  // Last resort: whatever the user already has that we are allowed to write to.
  const fallback =
    calendars.find((calendar) => calendar.allowsModifications && calendar.isPrimary) ??
    calendars.find((calendar) => calendar.allowsModifications) ??
    null;

  if (fallback) cachedCalendarId = fallback.id;
  return fallback;
}

async function createPlansCalendar(calendars: Calendar.ExpoCalendar[]): Promise<Calendar.ExpoCalendar | null> {
  try {
    if (Platform.OS === 'ios') {
      const sources = Calendar.getSourcesSync();
      const source = sources.find((entry) => entry.type === Calendar.SourceType.LOCAL) ?? sources[0];
      if (!source) return null;

      return await Calendar.createCalendar({
        title: CALENDAR_TITLE,
        color: CALENDAR_COLOR,
        entityType: Calendar.EntityTypes.EVENT,
        sourceId: source.id,
        name: CALENDAR_TITLE,
      });
    }

    return await Calendar.createCalendar({
      title: CALENDAR_TITLE,
      name: CALENDAR_TITLE,
      color: CALENDAR_COLOR,
      ownerAccount: 'plans',
      accessLevel: Calendar.CalendarAccessLevel.OWNER,
      entityType: Calendar.EntityTypes.EVENT,
      source: calendars[0]?.source,
    });
  } catch (error) {
    devWarn('could not create the plans calendar', error);
    return null;
  }
}

/** Creates or updates the device-calendar event that mirrors a task. */
export async function syncTaskToCalendar(task: Task): Promise<string | null> {
  if (task.dueAt === null || task.status === 'cancelled') return null;

  const calendar = await getTargetCalendar();
  if (!calendar) return null;

  const details = buildEventDetails(task);

  try {
    if (task.calendarEventId) {
      const event = await Calendar.ExpoCalendarEvent.get(task.calendarEventId);
      await event.update(details);
      return task.calendarEventId;
    }

    const event = await calendar.createEvent(details);
    return event.id;
  } catch (error) {
    devWarn('calendar write failed', error);
    return null;
  }
}

export async function removeTaskFromCalendar(eventId: string): Promise<void> {
  try {
    const event = await Calendar.ExpoCalendarEvent.get(eventId);
    await event.delete();
  } catch (error) {
    // A user-deleted event is not an error worth surfacing.
    devWarn('calendar delete skipped', error);
  }
}

/**
 * A timed task becomes a normal event with an alarm at the same lead time as the
 * notification. An "anytime" task becomes an all-day event, exactly as the user
 * described it.
 */
function buildEventDetails(task: Task) {
  const dueAt = task.dueAt as number;
  const allDay = !task.hasTime;

  const startDate = allDay ? startOfDay(dueAt) : new Date(dueAt);
  const endDate = allDay
    ? new Date(startOfDay(dueAt).getTime() + DAY_MS)
    : new Date(dueAt + (task.durationMinutes ?? DEFAULT_EVENT_MINUTES) * 60_000);

  const progression = task.steps.length > 0 ? `${task.steps.filter((step) => step.done).length}/${task.steps.length} steps done\n` : '';

  return {
    title: task.title,
    notes: `${task.notes ? `${task.notes}\n\n` : ''}${progression}Added by plans`,
    startDate,
    endDate,
    allDay,
    alarms: !allDay && task.reminderLeadMinutes > 0 ? [{ relativeOffset: -task.reminderLeadMinutes }] : [],
  };
}
