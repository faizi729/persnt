import { answerCheckIn, completeTask, getTaskById, snoozeTask } from '../tasks';
import type { NotificationAction } from './notifications';

export type NotificationActionOutcome = {
  handled: boolean;
  /** Shown in the in-app banner after the action runs. */
  message: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  /** When set, the app should open this task. */
  taskId: string | null;
};

const HANDLED: NotificationActionOutcome = {
  handled: true,
  message: '',
  tone: 'success',
  taskId: null,
};

/** How far "Not yet" pushes a task when the user cannot pick a time. */
export const LATER_MINUTES = 60;

/**
 * Runs the action behind a notification button or tap.
 *
 * These handlers run before any screen has mounted — that is the whole point of
 * having "Done" and "Snooze" on the notification itself.
 */
export async function applyNotificationAction(action: NotificationAction): Promise<NotificationActionOutcome> {
  switch (action.type) {
    case 'complete': {
      const task = await getTaskById(action.taskId);
      await completeTask(action.taskId);
      return {
        ...HANDLED,
        message: task ? `"${task.title}" marked done.` : 'Marked done.',
        taskId: null,
      };
    }

    case 'snooze': {
      await snoozeTask(action.taskId, action.minutes);
      return {
        ...HANDLED,
        message: `Snoozed ${action.minutes} minutes.`,
        tone: 'info',
        taskId: null,
      };
    }

    case 'later': {
      // "Not yet" moves the task an hour later instead of moving it into a
      // failure bucket. The user keeps control; nothing is marked as missed.
      const task = await getTaskById(action.taskId);
      await answerCheckIn(action.taskId, 'not_yet', LATER_MINUTES);
      return {
        ...HANDLED,
        message: task
          ? `Moved “${task.title}” an hour later.`
          : 'Moved an hour later. Open Plans to pick another time.',
        tone: 'info',
        taskId: null,
      };
    }

    case 'open':
    default:
      return { handled: true, message: '', tone: 'info', taskId: action.taskId };
  }
}
