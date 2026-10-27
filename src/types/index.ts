export type TaskCategory =
  | 'work'
  | 'family'
  | 'friends'
  | 'health'
  | 'money'
  | 'home'
  | 'study'
  | 'travel'
  | 'other';

/**
 * Four states, and no more. There are no priority levels and no per-task
 * settings by design: every task is treated exactly the same way.
 */
export type TaskStatus = 'scheduled' | 'done' | 'needs_update' | 'cancelled';

export type TaskSource = 'voice' | 'text' | 'manual';

/** `alarm` asks Android for a real Clock alarm; `reminder` is a notification. */
export type TaskKind = 'reminder' | 'alarm';

export type TaskStep = {
  id: string;
  taskId: string;
  title: string;
  position: number;
  done: boolean;
  doneAt: number | null;
};

export type CheckInResponse = 'done' | 'not_yet';

export type CheckIn = {
  id: string;
  taskId: string;
  /** When the question should be (or was) asked. */
  dueAt: number;
  askedAt: number | null;
  answeredAt: number | null;
  response: CheckInResponse | null;
  /** Set when the user answers "not yet" — the task returns to the timeline. */
  snoozeUntil: number | null;
};

export type Task = {
  id: string;
  title: string;
  notes: string;
  category: TaskCategory;
  status: TaskStatus;
  kind: TaskKind;
  source: TaskSource;
  /** Absolute instant for the task, or null for an undated sticky note. */
  dueAt: number | null;
  /** False when the user never gave a time — those tasks stay in "anytime". */
  hasTime: boolean;
  durationMinutes: number | null;
  reminderLeadMinutes: number;
  /** Local `YYYY-MM-DD` mirror of `dueAt`, handy for grouping without maths. */
  dueDateKey: string | null;
  completedAt: number | null;
  /** Identifier of the synced device-calendar event, when sync is on. */
  calendarEventId: string | null;
  /** What the user actually said, kept for reference in the detail screen. */
  rawInput: string | null;
  createdAt: number;
  updatedAt: number;
  steps: TaskStep[];
  checkIn: CheckIn | null;
};

/** Derived, never stored: `null` for a task with no steps. */
export function stepsDone(task: Task): number {
  return task.steps.filter((step) => step.done).length;
}

export function stepProgress(task: Task): { done: number; total: number } {
  return { done: stepsDone(task), total: task.steps.length };
}

export function isMultiStep(task: Task): boolean {
  return task.steps.length > 0;
}

export function isOpen(task: Task): boolean {
  return task.status === 'scheduled' || task.status === 'needs_update';
}

export function nextPendingStep(task: Task): TaskStep | null {
  return task.steps.find((step) => !step.done) ?? null;
}

// ---------------------------------------------------------------------------
// Proxy server contract (see ../../server/README.md)
// ---------------------------------------------------------------------------

export type TaskDraft = {
  title: string;
  category: TaskCategory;
  date: string | null;
  time: string | null;
  durationMinutes: number | null;
  isAlarm: boolean;
  reminderLeadMinutes: number | null;
  steps: string[];
  notes: string;
};

export type AiUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

export type ParseResponse = {
  requestId: string;
  provider: 'sarvam';
  model: string;
  timezone: string;
  today: string;
  tasks: TaskDraft[];
  assistantNote: string;
  language: string | null;
  usage: AiUsage;
  upstreamId: string;
};

export type InterpretIntent =
  | 'complete_steps'
  | 'complete_task'
  | 'reopen_task'
  | 'add_step'
  | 'reschedule'
  | 'snooze'
  | 'cancel_task'
  | 'unclear'
  | 'none';

export type InterpretResponse = {
  requestId: string;
  provider: 'sarvam';
  model: string;
  intent: InterpretIntent;
  taskId: string | null;
  stepIndexes: number[];
  stepTitle: string | null;
  newDate: string | null;
  newTime: string | null;
  snoozeMinutes: number | null;
  confidence: number;
  candidates: { taskId: string; reason: string }[];
  reply: string;
  needsConfirmation: boolean;
  usage: AiUsage;
};

export type Plan = {
  id: 'free' | 'pro';
  name: string;
  price: { monthly: number; yearly: number };
  dailyAiEntitlement: number;
  fairUseNote?: string;
  paymentMethod?: string;
  features: string[];
};

export type ApiErrorPayload = {
  error: { code: string; message: string; requestId?: string; details?: unknown };
};

// ---------------------------------------------------------------------------
// Device-local settings
// ---------------------------------------------------------------------------

/**
 * How much Plans says — never how important a task is. Tasks all stay equal,
 * which is why this is a single app-wide choice and not a per-task setting.
 */
export type ReminderStyle = 'gentle' | 'direct' | 'minimal';

/**
 * When Plans asks how a task went.
 *
 * - `ask`     one question shortly after the time (autonomy-supportive default)
 * - `manual`  never interrupts; the task simply waits in Updates
 * - `summary` only mentions unfinished work in the morning digest
 */
export type FollowUpMode = 'ask' | 'manual' | 'summary';

export type AppSettings = {
  pro: boolean;
  onboardingComplete: boolean;
  leadMinutes: number;
  checkInDelayMinutes: number;
  digestHour: number;
  digestEnabled: boolean;
  bundleSameHour: boolean;
  calendarSync: boolean;
  alarmsEnabled: boolean;
  defaultCategory: TaskCategory;
  reminderStyle: ReminderStyle;
  followUp: FollowUpMode;
  quietHoursEnabled: boolean;
  /** Local hour the quiet window starts, 0-23. */
  quietHoursStart: number;
  /** Local hour the quiet window ends, 0-23. */
  quietHoursEnd: number;
};
