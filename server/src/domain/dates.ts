/**
 * Time-zone helpers. Everything the model sees is expressed in the *user's*
 * local wall clock, because "kal subah 9 baje" only means something relative to
 * the person saying it. The app sends its IANA zone and its current ISO time.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
};

function isSupportedTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function safeTimeZone(timeZone: string | undefined): string {
  if (timeZone && isSupportedTimeZone(timeZone)) return timeZone;
  return 'Asia/Kolkata';
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'long',
  });

  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    hour: Number(read('hour')) % 24,
    minute: Number(read('minute')),
    weekday: read('weekday'),
  };
}

export function toDateString(date: Date, timeZone: string): string {
  const { year, month, day } = zonedParts(date, timeZone);
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

export function toTimeString(date: Date, timeZone: string): string {
  const { hour, minute } = zonedParts(date, timeZone);
  return `${pad(hour, 2)}:${pad(minute, 2)}`;
}

/** Adds days to a `YYYY-MM-DD` string using pure calendar arithmetic. */
export function addDaysToDateString(dateString: string, days: number): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const base = Date.UTC(year!, (month ?? 1) - 1, day ?? 1);
  const shifted = new Date(base + days * 86_400_000);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1, 2)}-${pad(shifted.getUTCDate(), 2)}`;
}

export function weekdayName(dateString: string): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const index = new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1)).getUTCDay();
  return WEEKDAYS[index] ?? 'Unknown';
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month! < 1 || month! > 12) return false;
  if (day! < 1 || day! > 31) return false;
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}

export function isValidTimeString(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/**
 * A short, explicit calendar the model can copy dates from. Date arithmetic is
 * the single most common LLM failure in reminder apps ("kal", "next Monday"),
 * so we remove the need to do it at all.
 */
export function buildDateTable(timeZone: string, now: Date, days = 10): string[] {
  const today = toDateString(now, timeZone);
  const lines: string[] = [];

  for (let offset = 0; offset < days; offset += 1) {
    const dateString = addDaysToDateString(today, offset);
    const label =
      offset === 0
        ? 'TODAY'
        : offset === 1
          ? 'TOMORROW (Hindi: kal)'
          : offset === -1
            ? 'YESTERDAY'
            : `in ${offset} days (+${offset})`;
    lines.push(`${dateString}  ${weekdayName(dateString)}  ${label}`);
  }

  return lines;
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}
