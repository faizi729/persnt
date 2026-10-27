/**
 * The seven-ish labels the app shows as a small chip on each task. The AI is
 * told to pick exactly one of these, so anything else is folded into `other`.
 */
export const TASK_CATEGORIES = [
  'work',
  'family',
  'friends',
  'health',
  'money',
  'home',
  'study',
  'travel',
  'other',
] as const;

export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<TaskCategory, string> = {
  work: 'Work',
  family: 'Family',
  friends: 'Friends',
  health: 'Health',
  money: 'Money',
  home: 'Home',
  study: 'Study',
  travel: 'Travel',
  other: 'Other',
};

export function isTaskCategory(value: unknown): value is TaskCategory {
  return typeof value === 'string' && (TASK_CATEGORIES as readonly string[]).includes(value);
}

export function toTaskCategory(value: unknown): TaskCategory {
  if (typeof value !== 'string') return 'other';
  const candidate = value.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const direct = TASK_CATEGORIES.find((category) => category === candidate);
  if (direct) return direct;

  const aliases: Record<string, TaskCategory> = {
    personal: 'other',
    misc: 'other',
    miscellaneous: 'other',
    general: 'other',
    reminder: 'other',
    others: 'other',
    office: 'work',
    job: 'work',
    business: 'work',
    finance: 'money',
    bills: 'money',
    bank: 'money',
    shopping: 'home',
    chores: 'home',
    groceries: 'home',
    education: 'study',
    college: 'study',
    exam: 'study',
    school: 'study',
    fitness: 'health',
    gym: 'health',
    medical: 'health',
    doctor: 'health',
    medicine: 'health',
    party: 'friends',
    social: 'friends',
    call: 'friends',
    trip: 'travel',
    flight: 'travel',
    train: 'travel',
  };

  return aliases[candidate] ?? 'other';
}
