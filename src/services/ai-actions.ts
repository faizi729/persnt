import { getDatabase } from '@/db/client';
import { getTask, setStepDoneByPosition } from '@/db/tasks.repo';
import { toDateKey } from '@/lib/datetime';
import type { InterpretResponse, Task } from '@/types';

import { addStep, completeTask, deleteTaskById, refreshReminders, reopenTask, rescheduleTask, snoozeTask } from './tasks';

export type InterpretCandidate = { taskId: string; reason: string; title: string };

export type ApplyInterpretationResult = {
  applied: boolean;
  /** A short sentence for the toast, already in the user's language when the model provided one. */
  summary: string;
  needsConfirmation: boolean;
  candidates: InterpretCandidate[];
};

/**
 * Applies what the user said to the real task list.
 *
 * Nothing is applied on a low-confidence or ambiguous answer: the app asks with
 * a one-tap confirm instead of guessing, which is the behaviour the product
 * spec calls for. Unknown task ids are already stripped out by the server.
 */
export async function applyInterpretation(
  result: InterpretResponse,
  tasks: Task[],
): Promise<ApplyInterpretationResult> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const candidates: InterpretCandidate[] = result.candidates.map((candidate) => ({
    taskId: candidate.taskId,
    reason: candidate.reason,
    title: byId.get(candidate.taskId)?.title ?? 'Unknown task',
  }));

  const task = result.taskId ? byId.get(result.taskId) : undefined;

  if (!task || result.intent === 'unclear' || result.intent === 'none') {
    return {
      applied: false,
      summary: result.reply || 'I could not tell which reminder you meant.',
      needsConfirmation: candidates.length > 0,
      candidates,
    };
  }

  switch (result.intent) {
    case 'complete_steps': {
      const indexes = result.stepIndexes.filter((index) => index >= 0 && index < task.steps.length);

      if (indexes.length === 0) {
        return {
          applied: false,
          summary: result.reply || `I could not tell which step of "${task.title}" is done.`,
          needsConfirmation: true,
          candidates: [],
        };
      }

      const db = await getDatabase();
      for (const index of indexes) {
        await setStepDoneByPosition(db, task.id, index, true);
      }

      const fresh = await getTask(db, task.id);
      const steps = fresh?.steps ?? [];
      const remaining = steps.filter((step) => !step.done);

      if (steps.length > 0 && remaining.length === 0) {
        await completeTask(task.id);
        return {
          applied: true,
          summary: `"${task.title}" is complete. Well done.`,
          needsConfirmation: false,
          candidates: [],
        };
      }

      await refreshReminders();
      return {
        applied: true,
        summary: result.reply || `Updated "${task.title}". ${remaining.length} step(s) left.`,
        needsConfirmation: false,
        candidates: [],
      };
    }

    case 'complete_task':
      await completeTask(task.id);
      return { applied: true, summary: result.reply || `"${task.title}" is done.`, needsConfirmation: false, candidates: [] };

    case 'reopen_task':
      await reopenTask(task.id, result.stepIndexes);
      return { applied: true, summary: result.reply || `"${task.title}" is back on your list.`, needsConfirmation: false, candidates: [] };

    case 'add_step': {
      if (!result.stepTitle) {
        return { applied: false, summary: 'What is the step called?', needsConfirmation: true, candidates: [] };
      }
      await addStep(task.id, result.stepTitle);
      return { applied: true, summary: result.reply || `Added "${result.stepTitle}".`, needsConfirmation: false, candidates: [] };
    }

    case 'reschedule': {
      const dateKey = result.newDate ?? task.dueDateKey ?? toDateKey(Date.now());
      await rescheduleTask(task.id, dateKey, result.newTime);
      return { applied: true, summary: result.reply || `Moved "${task.title}".`, needsConfirmation: false, candidates: [] };
    }

    case 'snooze':
      await snoozeTask(task.id, result.snoozeMinutes ?? 15);
      return { applied: true, summary: result.reply || `I will remind you again in ${result.snoozeMinutes ?? 15} minutes.`, needsConfirmation: false, candidates: [] };

    case 'cancel_task':
      await deleteTaskById(task.id);
      return { applied: true, summary: result.reply || `Removed "${task.title}".`, needsConfirmation: false, candidates: [] };

    default:
      return {
        applied: false,
        summary: result.reply || 'I did not understand that.',
        needsConfirmation: candidates.length > 0,
        candidates,
      };
  }
}
