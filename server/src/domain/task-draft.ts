import { z } from 'zod';

import { toTaskCategory, type TaskCategory } from './categories';
import { isValidDateString, isValidTimeString } from './dates';

/**
 * A single reminder as understood from the user's sentence. One shape covers
 * both single-step and multi-step tasks: a single-step task is simply a draft
 * with no `steps`, which is why the app has only one data model.
 */
export const TaskDraftSchema = z.object({
  title: z.string().min(1).max(160),
  category: z.enum(['work', 'family', 'friends', 'health', 'money', 'home', 'study', 'travel', 'other']),
  /** `YYYY-MM-DD` in the user's local zone, or null when no day was given. */
  date: z.string().nullable(),
  /** 24-hour `HH:mm` in the user's local zone, or null for an "anytime" task. */
  time: z.string().nullable(),
  durationMinutes: z.number().int().min(5).max(1440).nullable(),
  /** True when the user asked for an alarm rather than a quiet reminder. */
  isAlarm: z.boolean(),
  /** Overrides the default heads-up lead time when the user asked for one. */
  reminderLeadMinutes: z.number().int().min(0).max(1440).nullable(),
  steps: z.array(z.string().min(1).max(160)).max(12),
  notes: z.string().max(500),
});

export type TaskDraft = z.infer<typeof TaskDraftSchema>;

export const ParseOutputSchema = z.object({
  tasks: z.array(TaskDraftSchema).min(1).max(20),
  assistantNote: z.string().max(300),
  language: z.string().max(16).nullable(),
});

export type ParseOutput = z.infer<typeof ParseOutputSchema>;

const TIME_WORDS: Record<string, string> = {
  morning: '09:00',
  subah: '09:00',
  savere: '09:00',
  afternoon: '14:00',
  dopahar: '14:00',
  evening: '18:00',
  shaam: '18:00',
  sham: '18:00',
  night: '21:00',
  raat: '21:00',
  tonight: '21:00',
  noon: '12:00',
  midnight: '00:00',
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function firstString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function pickArray(record: Record<string, unknown>, keys: string[]): unknown[] | null {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value;
  }
  return null;
}

function mapDrafts(items: unknown[]): unknown[] {
  const drafts: unknown[] = [];
  for (const item of items) {
    const draft = normaliseTaskDraft(item);
    if (draft !== null) drafts.push(draft);
  }
  return drafts;
}

/**
 * Models are creative: they return `"time": ""`, `"duration": "30 minutes"`,
 * `"isAlarm": "yes"`, `"date": "2026-10-17T00:00:00"`. Rather than fighting them
 * with prompts alone, every field is coerced into the exact shape the schema
 * demands before validation runs.
 */
export function normaliseParseOutput(raw: unknown): unknown {
  if (Array.isArray(raw)) {
    return { tasks: mapDrafts(raw), assistantNote: '', language: null };
  }

  const record = asRecord(raw);
  if (!record) return { tasks: [], assistantNote: '', language: null };

  const nested = asRecord(record.result) ?? asRecord(record.output);
  const list =
    pickArray(record, ['tasks', 'items', 'reminders', 'results', 'data']) ??
    (nested ? pickArray(nested, ['tasks', 'items', 'reminders', 'results']) : null);

  return {
    tasks: mapDrafts(list ?? []),
    assistantNote: firstString(record, ['assistantNote', 'assistant_note', 'note', 'message', 'reply']).slice(0, 300),
    language: firstString(record, ['language', 'languageCode', 'language_code']) || null,
  };
}


function normaliseTaskDraft(item: unknown): unknown | null {
  if (typeof item === 'string') {
    const title = cleanTitle(item);
    return title ? baseDraft(title) : null;
  }

  const record = asRecord(item);
  if (!record) return null;

  const title = cleanTitle(
    firstString(record, ['title', 'name', 'task', 'summary', 'text']) ||
      firstString(record, ['notes', 'description', 'details']),
  );
  if (!title) return null;

  return {
    ...baseDraft(title),
    category: toTaskCategory(record.category ?? record.label ?? record.type),
    date: normaliseDate(record.date ?? record.day ?? record.dueDate ?? record.due_date ?? record.scheduledDate),
    time: normaliseTime(record.time ?? record.at ?? record.dueTime ?? record.due_time),
    durationMinutes: normaliseDuration(record.durationMinutes ?? record.duration),
    isAlarm: normaliseBoolean(record.isAlarm ?? record.alarm ?? record.is_alarm ?? record.wakeUpCall),
    reminderLeadMinutes: normaliseLead(record.reminderLeadMinutes ?? record.leadMinutes ?? record.remindBefore),
    steps: normaliseSteps(record.steps ?? record.subtasks ?? record.subTasks ?? record.checklist),
    notes: cleanNotes(record.notes ?? record.description),
  };
}

function baseDraft(title: string) {
  return {
    title,
    category: 'other' as TaskCategory,
    date: null as string | null,
    time: null as string | null,
    durationMinutes: null as number | null,
    isAlarm: false,
    reminderLeadMinutes: null as number | null,
    steps: [] as string[],
    notes: '',
  };
}

function cleanTitle(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.।,;]+$/, '')
    .slice(0, 160);
}

function cleanNotes(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function normaliseSteps(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const steps: string[] = [];

  for (const entry of value) {
    if (typeof entry === 'string') {
      const title = cleanTitle(entry);
      if (title) steps.push(title);
      continue;
    }
    const record = asRecord(entry);
    if (record) {
      const title = cleanTitle(firstString(record, ['title', 'text', 'step', 'name', 'label']));
      if (title) steps.push(title);
    }
  }

  return Array.from(new Set(steps)).slice(0, 12);
}

function normaliseBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lowered = value.trim().toLowerCase();
    return lowered === 'true' || lowered === 'yes' || lowered === '1' || lowered === 'alarm';
  }
  if (typeof value === 'number') return value !== 0;
  return false;
}

function normaliseNumber(value: unknown): number | null {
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

function normaliseDuration(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const raw = normaliseNumber(value);
  if (raw === null) return null;

  const lowered = typeof value === 'string' ? value.toLowerCase() : '';
  const hours = /(\d+(\.\d+)?)\s*(h|hr|hrs|hour)/.exec(lowered);
  const minutes = hours?.[1] ? Number(hours[1]) * 60 : raw;

  if (!Number.isFinite(minutes)) return null;
  return clamp(Math.round(minutes), 5, 1440);
}

function normaliseLead(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const raw = normaliseNumber(value);
  if (raw === null) return null;

  const lowered = typeof value === 'string' ? value.toLowerCase() : '';
  const hours = /(\d+(\.\d+)?)\s*(h|hr|hrs|hour)/.exec(lowered);
  const minutes = hours?.[1] ? Number(hours[1]) * 60 : raw;

  if (!Number.isFinite(minutes)) return null;
  return clamp(Math.round(minutes), 0, 1440);
}

function normaliseDate(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (typeof value === 'number' && Number.isFinite(value)) {
    const milliseconds = value < 1e12 ? value * 1000 : value;
    const date = new Date(milliseconds);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10);
  }

  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  const lowered = trimmed.toLowerCase();
  if (!trimmed || lowered === 'null' || lowered === 'none' || lowered === 'unknown') return null;

  if (lowered === 'today') return 'RELATIVE:0';
  if (lowered === 'tomorrow') return 'RELATIVE:1';

  const direct = trimmed.slice(0, 10);
  if (isValidDateString(direct)) return direct;

  // India writes dates day-first, so try DD/MM/YYYY before MM/DD/YYYY.
  const dayFirst = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(trimmed);
  if (dayFirst) {
    const candidate = `${dayFirst[3]}-${pad2(dayFirst[2]!)}-${pad2(dayFirst[1]!)}`;
    if (isValidDateString(candidate)) return candidate;
  }

  return null;
}

function normaliseTime(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (typeof value === 'number' && Number.isFinite(value)) {
    const total = Math.round(value);
    if (Number.isInteger(value) && total >= 0 && total <= 23) return `${pad2(total)}:00`;
    if (total >= 100 && total < 2400) {
      const hour = Math.floor(total / 100);
      const minute = total % 100;
      if (hour <= 23 && minute <= 59) return `${pad2(hour)}:${pad2(minute)}`;
    }
    return null;
  }

  if (typeof value !== 'string') return null;

  const trimmed = value.trim().toLowerCase().replace(/\s+/g, '');
  if (!trimmed || trimmed === 'null' || trimmed === 'none') return null;

  const word = TIME_WORDS[trimmed];
  if (word) return word;

  const meridiem = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?(am|pm)$/.exec(trimmed);
  if (meridiem) {
    let hour = Number(meridiem[1]);
    const minute = Number(meridiem[2] ?? '0');
    if (meridiem[3] === 'pm' && hour < 12) hour += 12;
    if (meridiem[3] === 'am' && hour === 12) hour = 0;
    return hour <= 23 && minute <= 59 ? `${pad2(hour)}:${pad2(minute)}` : null;
  }

  const hhmm = /^(\d{1,2}):(\d{2})/.exec(trimmed);
  if (hhmm) {
    const hour = Number(hhmm[1]);
    const minute = Number(hhmm[2]);
    return hour <= 23 && minute <= 59 ? `${pad2(hour)}:${pad2(minute)}` : null;
  }

  const plain = /^(\d{1,2})$/.exec(trimmed);
  if (plain) {
    const hour = Number(plain[1]);
    if (hour <= 23) return `${pad2(hour)}:00`;
  }

  return null;
}

function pad2(value: string | number): string {
  return String(value).padStart(2, '0');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** `RELATIVE:n` markers are resolved by the route, which knows the local date. */
export function resolveRelativeDate(
  value: string | null,
  today: string,
  addDays: (date: string, days: number) => string,
): string | null {
  if (!value) return null;
  const marker = /^RELATIVE:(\d+)$/.exec(value);
  if (!marker) return value;
  return addDays(today, Number(marker[1]));
}

export function isValidTime(value: string | null): boolean {
  return value === null || isValidTimeString(value);
}

