export interface LocalDateTimeParts {
  date: string;
  time: string;
}

export function getLocalDateTimeParts(now: Date, timeZone: string): LocalDateTimeParts {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
  const parts = formatter.formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

export function isValidLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function normalizeLocalTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const twelveHour = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (twelveHour) {
    const hour = Number(twelveHour[1]);
    const minute = Number(twelveHour[2] ?? '00');
    if (hour < 1 || hour > 12 || minute > 59) return null;
    const convertedHour = (hour % 12) + (twelveHour[3].toUpperCase() === 'PM' ? 12 : 0);
    return `${String(convertedHour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function shiftLocalDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

export function hasExplicitSpokenTime(transcription: string): boolean {
  return /(?:\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:[01]?\d|2[0-3])\s*(?:am|pm|a\.m\.|p\.m\.|mani|manikku|o'clock)\b|\b(?:at|around)\s+(?:[01]?\d|2[0-3])\b|\b(?:morning|afternoon|evening|night)\s+(?:[01]?\d|2[0-3])\b|[0-2]?\d\s*(?:மணி|மணிக்கு)|(?:காலை|மாலை|இரவு)\s*[0-2]?\d)/i.test(transcription);
}

export function resolveVoiceDateTime(
  transcription: string,
  extractedDate: string | null,
  extractedTime: unknown,
  now: Date,
  timeZone: string,
): LocalDateTimeParts {
  const localNow = getLocalDateTimeParts(now, timeZone);
  const lower = transcription.toLocaleLowerCase();
  const yesterday = /\b(yesterday|nethu|netru|netthu)\b/.test(lower) || /நேற்று|நேத்து/.test(transcription);
  const today = /\b(today|innikki|inikki)\b/.test(lower) || /இன்று|இன்னைக்கு/.test(transcription);
  const date = yesterday
    ? shiftLocalDate(localNow.date, -1)
    : today
      ? localNow.date
      : extractedDate && isValidLocalDate(extractedDate)
        ? extractedDate
        : localNow.date;
  const time = hasExplicitSpokenTime(transcription) ? normalizeLocalTime(extractedTime) : null;
  return { date, time: time ?? localNow.time };
}
