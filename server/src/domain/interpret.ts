import { z } from 'zod';

import { isValidDateString, isValidTimeString } from './dates';

/**
 * What the user was doing when they said something *about* an existing task,
 * rather than creating a new one.
 */
export const INTERPRET_INTENTS = [
  'complete_steps',
  'complete_task',
  'reopen_task',
  'add_step',
  'reschedule',
  'snooze',
  'cancel_task',
  'unclear',
  'none',
] as const;

export type InterpretIntent = (typeof INTERPRET_INTENTS)[number];

export const InterpretOutputSchema = z.object({
  intent: z.enum([
    'complete_steps',
    'complete_task',
    'reopen_task',
    'add_step',
    'reschedule',
    'snooze',
    'cancel_task',
    'unclear',
    'none',
  ]),
  taskId: z.string().max(64).nullable(),
  /** Zero-based indexes of the steps whose state changed. */
  stepIndexes: z.array(z.number().int().min(0).max(24)).max(24),
  /** Title of a step to add, when `intent` is `add_step`. */
  stepTitle: z.string().max(160).nullable(),
  newDate: z.string().nullable(),
  newTime: z.string().nullable(),
  snoozeMinutes: z.number().int().min(1).max(1440).nullable(),
  confidence: z.number().min(0).max(1),
  /** Other plausible matches. The app shows a one-tap confirm instead of guessing. */
  candidates: z.array(z.object({ taskId: z.string().max(64), reason: z.string().max(160) })).max(5),
  reply: z.string().max(240),
});

export type InterpretOutput = z.infer<typeof InterpretOutputSchema>;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function strOrNull(value: unknown): string | null {
  const raw = str(value);
  const lowered = raw.toLowerCase();
  if (!raw || lowered === 'null' || lowered === 'none' || lowered === 'undefined') return null;
  return raw;
}

function numOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const match = /-?\d+(\.\d+)?/.exec(value);
    if (match) {
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

const INTENT_ALIASES: Record<string, InterpretIntent> = {
  complete: 'complete_steps',
  completed: 'complete_steps',
  done: 'complete_task',
  finish: 'complete_task',
  finished: 'complete_task',
  markdone: 'complete_task',
  completestep: 'complete_steps',
  completesteps: 'complete_steps',
  milestone: 'complete_steps',
  partial: 'complete_steps',
  reopen: 'reopen_task',
  notdone: 'reopen_task',
  addsubtask: 'add_step',
  addstep: 'add_step',
  move: 'reschedule',
  reschedule: 'reschedule',
  push: 'reschedule',
  postpone: 'snooze',
  later: 'snooze',
  remindlater: 'snooze',
  delete: 'cancel_task',
  remove: 'cancel_task',
  ambiguous: 'unclear',
  unknown: 'unclear',
  nothing: 'none',
  noop: 'none',
};

function emptyInterpret() {
  return {
    intent: 'unclear' as InterpretIntent,
    taskId: null as string | null,
    stepIndexes: [] as number[],
    stepTitle: null as string | null,
    newDate: null as string | null,
    newTime: null as string | null,
    snoozeMinutes: null as number | null,
    confidence: 0,
    candidates: [] as Array<{ taskId: string; reason: string }>,
    reply: '',
  };
}

/**
 * Same philosophy as the task parser: coerce, then validate. A model that
 * returns `"stepIndexes": "0"` or `"confidence": "high"` still yields a usable
 * result, and only genuinely unintelligible replies trigger a repair retry.
 */
export function normaliseInterpretOutput(raw: unknown): unknown {
  const outer = asRecord(raw);
  const record = outer ?? asRecord((raw as { result?: unknown } | null)?.result);
  if (!record) return emptyInterpret();

  const indexes = new Set<number>();
  const rawIndexes = record.stepIndexes ?? record.stepIndex ?? record.steps ?? record.step_indices;
  if (Array.isArray(rawIndexes)) {
    for (const entry of rawIndexes) {
      const index = numOrNull(entry);
      if (index !== null && index >= 0 && index <= 24) indexes.add(Math.round(index));
    }
  } else {
    const single = numOrNull(rawIndexes);
    if (single !== null && single >= 0 && single <= 24) indexes.add(Math.round(single));
  }

  const rawCandidates = Array.isArray(record.candidates) ? record.candidates : [];
  const candidates: Array<{ taskId: string; reason: string }> = [];
  for (const entry of rawCandidates.slice(0, 5)) {
    const item = asRecord(entry);
    const taskId = str(item?.taskId ?? item?.id ?? entry);
    if (taskId) candidates.push({ taskId: taskId.slice(0, 64), reason: str(item?.reason).slice(0, 160) });
  }

  const rawConfidence = numOrNull(record.confidence);
  const confidence =
    rawConfidence === null
      ? record.highConfidence === true
        ? 0.9
        : 0.5
      : Math.min(1, Math.max(0, rawConfidence > 1 ? rawConfidence / 100 : rawConfidence));

  const newDate = strOrNull(record.newDate ?? record.new_date);
  const newTime = strOrNull(record.newTime ?? record.new_time);
  const snooze = numOrNull(record.snoozeMinutes ?? record.snooze ?? record.snooze_minutes);

  return {
    intent: toIntent(record.intent ?? record.action ?? record.type),
    taskId: strOrNull(record.taskId ?? record.task_id)?.slice(0, 64) ?? null,
    stepIndexes: Array.from(indexes).sort((a, b) => a - b),
    stepTitle: strOrNull(record.stepTitle ?? record.step_title)?.slice(0, 160) ?? null,
    newDate: newDate && isValidDateString(newDate.slice(0, 10)) ? newDate.slice(0, 10) : null,
    newTime: newTime && isValidTimeString(newTime.slice(0, 5)) ? newTime.slice(0, 5) : null,
    snoozeMinutes: snooze === null ? null : Math.min(1440, Math.max(1, Math.round(snooze))),
    confidence,
    candidates,
    reply: str(record.reply ?? record.message ?? record.assistantNote ?? record.note).slice(0, 240),
  };
}

function toIntent(value: unknown): InterpretIntent {
  const raw = str(value).toLowerCase().replace(/[\s-]+/g, '_');
  if ((INTERPRET_INTENTS as readonly string[]).includes(raw)) return raw as InterpretIntent;
  return INTENT_ALIASES[raw.replace(/_/g, '')] ?? 'unclear';
}
