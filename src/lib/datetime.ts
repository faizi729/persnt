/**
 * All date maths in plans uses the device's own local timezone.
 *
 * That is a deliberate choice: the user said "kal subah 9 baje" in their local
 * clock, and the phone is the authority on what that means. Building instants
 * from local calendar parts (`new Date(y, m, d, hh, mm)`) also handles daylight
 * saving transitions for free.
 */

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;

export function startOfDay(date: Date | number): Date {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
}

export function endOfDay(date: Date | number): Date {
  const value = new Date(date);
  value.setHours(23, 59, 59, 999);
  return value;
}

export function addDays(date: Date | number, days: number): Date {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

export function addMinutes(date: Date | number, minutes: number): Date {
  return new Date(new Date(date).getTime() + minutes * MINUTE_MS);
}

/** Monday-first week start, matching how most Indian planners are laid out. */
export function startOfWeek(date: Date | number): Date {
  const value = startOfDay(date);
  const weekday = value.getDay();
  const offset = weekday === 0 ? 6 : weekday - 1;
  return addDays(value, -offset);
}

export function isSameDay(a: Date | number, b: Date | number): boolean {
  const left = new Date(a);
  const right = new Date(b);
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/** Local `YYYY-MM-DD`, safe to persist and compare as text. */
export function toDateKey(date: Date | number): string {
  const value = new Date(date);
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 0, 0, 0, 0);
}

export function parseTimeKey(time: string): { hour: number; minute: number } {
  const [hour, minute] = time.split(':').map(Number);
  return { hour: Number.isFinite(hour) ? hour! : 0, minute: Number.isFinite(minute) ? minute! : 0 };
}

/**
 * Combines a local `YYYY-MM-DD` and a local `HH:mm` into an absolute instant.
 * `null` time means "anytime that day", which is anchored late enough that the
 * reminder never fires first thing in the morning.
 */
export function combineLocal(dateKey: string, time: string | null, fallbackHour = 9): number {
  const date = fromDateKey(dateKey);
  const { hour, minute } = time ? parseTimeKey(time) : { hour: fallbackHour, minute: 0 };
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0, 0).getTime();
}

export function formatTimeOfDay(hour24: number, minute: number): string {
  const suffix = hour24 < 12 ? 'am' : 'pm';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${pad(minute)} ${suffix}`;
}

export function formatTime(date: Date | number): string {
  const value = new Date(date);
  return formatTimeOfDay(value.getHours(), value.getMinutes());
}

/** "Today", "Tomorrow", "Yesterday", then "Mon 20 Oct". */
export function formatDayLabel(date: Date | number, now: Date | number = Date.now()): string {
  const value = startOfDay(date).getTime();
  const today = startOfDay(now).getTime();
  const diffDays = Math.round((value - today) / DAY_MS);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return new Date(value).toLocaleDateString('en-IN', { weekday: 'long' });

  const target = new Date(value);
  return `${WEEKDAYS_SHORT[target.getDay()]} ${target.getDate()} ${MONTHS_SHORT[target.getMonth()]}`;
}

export function formatDate(date: Date | number): string {
  const value = new Date(date);
  return `${value.getDate()} ${MONTHS_SHORT[value.getMonth()]} ${value.getFullYear()}`;
}

export function formatDateKey(key: string): string {
  return formatDate(fromDateKey(key));
}

/** Short, human "when": `Today · 6:00 pm`, `Tomorrow`, `Fri 24 Oct · 9:00 am`. */
export function formatWhen(date: Date | number, hasTime: boolean, now: Date | number = Date.now()): string {
  const day = formatDayLabel(date, now);
  if (!hasTime) return day;
  return `${day} · ${formatTime(date)}`;
}

export function formatCountdown(target: Date | number, now: Date | number = Date.now()): string {
  const diff = new Date(target).getTime() - new Date(now).getTime();
  if (diff <= 0) return 'now';

  const minutes = Math.round(diff / MINUTE_MS);
  if (minutes < 60) return `in ${minutes} min`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} h`;

  const days = Math.round(hours / 24);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

export function formatDuration(minutes: number | null): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} m`;
}

/** Calendar-anchored window used by the timeline: today through day `offset`. */
export function isOverdue(date: Date | number, now: Date | number = Date.now()): boolean {
  return new Date(date).getTime() < new Date(now).getTime();
}

export function pad(value: number): string {
  return String(value).padStart(2, '0');
}
