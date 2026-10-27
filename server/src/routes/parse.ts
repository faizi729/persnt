import { Router } from 'express';
import { z } from 'zod';

import {
  addDaysToDateString,
  buildDateTable,
  safeTimeZone,
  toDateString,
  toTimeString,
  weekdayName,
} from '../domain/dates';
import { normaliseParseOutput, ParseOutputSchema, resolveRelativeDate } from '../domain/task-draft';
import { env } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';
import { buildParseSystemPrompt, buildParseUserPrompt } from '../prompts/parse';
import { chatJson } from '../sarvam/chat';

const ParseRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  /** The device's current instant, ISO 8601 with offset. */
  now: z.string().min(4).optional(),
  /** IANA zone, for example Asia/Kolkata. */
  timezone: z.string().max(64).optional(),
  defaultLeadMinutes: z.coerce.number().int().min(0).max(1440).default(30),
  source: z.enum(['text', 'voice']).default('text'),
});

export const parseRouter = Router();

/**
 * POST /v1/parse
 * One sentence (typed or transcribed) in, a list of reminders out.
 * Handles English, Hindi and Hinglish, and can return several tasks at once.
 */
parseRouter.post('/parse', async (req, res) => {
  const parsed = ParseRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw AppError.badRequest(
      'invalid_request',
      'That request was not valid.',
      parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    );
  }

  const { text, now: nowInput, timezone, defaultLeadMinutes, source } = parsed.data;
  const now = parseNow(nowInput);
  const timeZone = safeTimeZone(timezone);
  const today = toDateString(now, timeZone);
  const localNow = `${today} ${weekdayName(today)}, ${toTimeString(now, timeZone)}`;
  const dateTable = buildDateTable(timeZone, now);

  logger.info('parse: request', {
    requestId: req.requestId,
    source,
    chars: text.length,
    timezone: timeZone,
    text,
  });

  const promptInput = { text, nowIso: now.toISOString(), timeZone, localNow, dateTable, defaultLeadMinutes };

  const result = await chatJson({
    system: buildParseSystemPrompt(promptInput),
    user: buildParseUserPrompt(promptInput),
    validate: (value) => {
      const normalised = resolveDraftDates(normaliseParseOutput(value), today);
      const checked = ParseOutputSchema.safeParse(normalised);
      if (checked.success) return { ok: true, value: checked.data };
      return {
        ok: false,
        issues: checked.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'} ${issue.message}`)
          .join('; '),
      };
    },
  });

  logger.info('parse: result', {
    requestId: req.requestId,
    drafts: result.value.tasks.length,
    titles: result.value.tasks.map((task) => task.title),
    language: result.value.language,
    providerRequestId: result.requestId,
    usage: result.usage,
  });

  res.json({
    requestId: req.requestId,
    provider: 'sarvam',
    model: env.SARVAM_CHAT_MODEL,
    timezone: timeZone,
    today,
    tasks: result.value.tasks,
    assistantNote: result.value.assistantNote,
    language: result.value.language,
    usage: result.usage,
    upstreamId: result.requestId,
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

/**
 * The model may answer with the words "today" or "tomorrow"; those markers are
 * resolved here, where the local calendar date is known for certain.
 */
function resolveDraftDates(value: unknown, today: string): unknown {
  if (!value || typeof value !== 'object') return value;

  const source = value as { tasks?: unknown };
  if (!Array.isArray(source.tasks)) return value;

  return {
    ...source,
    tasks: source.tasks.map((task) => {
      if (!task || typeof task !== 'object' || Array.isArray(task)) return task;
      const draft = task as Record<string, unknown>;
      const date = typeof draft.date === 'string' ? draft.date : null;
      return { ...draft, date: resolveRelativeDate(date, today, addDaysToDateString) };
    }),
  };
}
