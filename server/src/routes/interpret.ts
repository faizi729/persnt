import { Router } from 'express';
import { z } from 'zod';

import { buildDateTable, safeTimeZone, toDateString, toTimeString, weekdayName } from '../domain/dates';
import { InterpretOutputSchema, normaliseInterpretOutput } from '../domain/interpret';
import { env } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';
import { buildInterpretSystemPrompt, type InterpretTaskView } from '../prompts/interpret';
import { chatJson } from '../sarvam/chat';

const TaskViewSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(160),
  status: z.string().max(24).default('scheduled'),
  dueAt: z.string().nullable().default(null),
  category: z.string().max(24).default('other'),
  steps: z
    .array(
      z.object({
        index: z.number().int().min(0).max(24),
        title: z.string().min(1).max(160),
        done: z.boolean(),
      }),
    )
    .max(24)
    .default([]),
});

const InterpretRequestSchema = z.object({
  utterance: z.string().trim().min(1).max(1000),
  now: z.string().min(4).optional(),
  timezone: z.string().max(64).optional(),
  tasks: z.array(TaskViewSchema).max(60).default([]),
});

export const interpretRouter = Router();

/**
 * POST /v1/interpret
 * "drafting is done, sending is left", "push the email to Monday",
 * "add a step: get approval" — this turns those sentences into one intent the
 * app can apply to the real task list.
 */
interpretRouter.post('/interpret', async (req, res) => {
  const parsed = InterpretRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw AppError.badRequest(
      'invalid_request',
      'That request was not valid.',
      parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    );
  }

  const { utterance, now: nowInput, timezone, tasks } = parsed.data;

  if (tasks.length === 0) {
    throw AppError.badRequest('no_tasks', 'There are no open reminders to update yet.');
  }

  const now = parseNow(nowInput);
  const timeZone = safeTimeZone(timezone);
  const today = toDateString(now, timeZone);
  const localNow = `${today} ${weekdayName(today)}, ${toTimeString(now, timeZone)}`;

  logger.info('interpret: request', {
    requestId: req.requestId,
    chars: utterance.length,
    tasks: tasks.length,
    utterance,
  });

  const promptInput = {
    utterance,
    localNow,
    timeZone,
    dateTable: buildDateTable(timeZone, now),
    tasks: tasks as InterpretTaskView[],
  };

  const result = await chatJson({
    system: buildInterpretSystemPrompt(promptInput),
    user: 'Return the JSON for the message above.',
    validate: (value) => {
      const checked = InterpretOutputSchema.safeParse(normaliseInterpretOutput(value));
      if (checked.success) return { ok: true, value: checked.data };
      return {
        ok: false,
        issues: checked.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'} ${issue.message}`)
          .join('; '),
      };
    },
  });

  // Guard rail: a task id the model made up would corrupt the user's list, so
  // unknown ids become an explicit "unclear" that the app can confirm.
  const known = new Set(tasks.map((task) => task.id));
  const value = result.value;
  const safeValue = {
    ...value,
    taskId: value.taskId && known.has(value.taskId) ? value.taskId : null,
    candidates: value.candidates.filter((candidate) => known.has(candidate.taskId)),
  };

  logger.info('interpret: result', {
    requestId: req.requestId,
    intent: safeValue.intent,
    taskId: safeValue.taskId,
    confidence: safeValue.confidence,
    candidates: safeValue.candidates.length,
    usage: result.usage,
  });

  if (!safeValue.taskId && (safeValue.intent === 'none' || safeValue.intent === 'unclear')) {
    return res.json({
      requestId: req.requestId,
      provider: 'sarvam',
      model: env.SARVAM_CHAT_MODEL,
      ...safeValue,
      needsConfirmation: safeValue.candidates.length > 0,
      usage: result.usage,
    });
  }

  res.json({
    requestId: req.requestId,
    provider: 'sarvam',
    model: env.SARVAM_CHAT_MODEL,
    ...safeValue,
    needsConfirmation: safeValue.taskId === null || safeValue.confidence < 0.6,
    usage: result.usage,
  });
});

function parseNow(value: string | undefined): Date {
  if (!value) return new Date();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw AppError.badRequest('invalid_now', '`now` must be an ISO 8601 timestamp.');
  }
  return date;
}
