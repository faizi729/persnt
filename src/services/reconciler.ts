import { getDatabase } from '@/db/client';
import { readSettings } from '@/db/settings.repo';
import { listTasks, updateTask, upsertCheckIn } from '@/db/tasks.repo';
import { MINUTE_MS } from '@/lib/datetime';
import { checkInId as newCheckInId } from '@/lib/id';
import { isOpen } from '@/types';

import { refreshReminders } from './tasks';

/**
 * How long a user has to answer a check-in before the task is quietly moved to
 * "Needs update". Without this grace the task would flip the instant the
 * question was asked, and the user would never get the chance to answer it.
 */
const NEEDS_UPDATE_GRACE_MINUTES = 60;

export type ReconcileResult = {
  checkInsOpened: number;
  movedToNeedsUpdate: number;
};

/**
 * Brings the database back in line with the clock. Called on boot, whenever the
 * app returns to the foreground, and on a slow timer while it is open — which is
 * why plans never needs a background task or a server to know that a task's
 * moment has passed.
 */
export async function reconcile(now: number = Date.now()): Promise<ReconcileResult> {
  const db = await getDatabase();
  const settings = await readSettings(db);
  const tasks = await listTasks(db);

  let checkInsOpened = 0;
  let movedToNeedsUpdate = 0;

  for (const task of tasks) {
    if (!isOpen(task) || task.dueAt === null) continue;
    if (task.status !== 'scheduled') continue;
    if (task.checkIn?.response != null) continue;

    const askedAt = task.dueAt + settings.checkInDelayMinutes * MINUTE_MS;
    if (askedAt > now) continue;

    if (!task.checkIn) {
      await upsertCheckIn(db, {
        id: newCheckInId(),
        taskId: task.id,
        dueAt: askedAt,
        askedAt,
      });
      checkInsOpened += 1;
    }

    // One check-in per task, and if it is ignored the task stops alerting.
    if (now - askedAt >= NEEDS_UPDATE_GRACE_MINUTES * MINUTE_MS) {
      await updateTask(db, task.id, { status: 'needs_update' });
      movedToNeedsUpdate += 1;
    }
  }

  await refreshReminders();
  return { checkInsOpened, movedToNeedsUpdate };
}
