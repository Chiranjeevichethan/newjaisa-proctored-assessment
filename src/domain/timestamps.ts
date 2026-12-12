/**
 * Strict ISO 8601 timestamp parsing for the domain layer.
 *
 * A timestamp must carry `Z` or an explicit UTC offset. A timezone-less string
 * would be read in the local timezone of the server, so it is refused. Loose
 * formats that `Date.parse` accepts, such as `12/12/2026` or `0`, are refused
 * too.
 */

/** `2026-12-12T10:00:00Z`, `2026-12-12T10:00:00.000+05:30`, and so on. */
const ISO_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }

  return DAYS_IN_MONTH[month - 1];
}

function isCalendarDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
): boolean {
  if (month < 1 || month > 12) {
    return false;
  }

  if (day < 1 || day > daysInMonth(year, month)) {
    return false;
  }

  return hour <= 23 && minute <= 59 && second <= 59;
}

function isOffset(zone: string): boolean {
  if (zone === 'Z') {
    return true;
  }

  const hours = Number(zone.slice(1, 3));
  const minutes = Number(zone.slice(4, 6));

  return hours <= 23 && minutes <= 59;
}

/**
 * Returns the epoch milliseconds of a strict ISO 8601 timestamp, or `null` when
 * the value is not one.
 */
export function parseIsoTimestamp(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }

  const match = ISO_TIMESTAMP_PATTERN.exec(value);

  if (match === null) {
    return null;
  }

  const [, year, month, day, hour, minute, second, , zone] = match;

  if (
    !isCalendarDate(
      Number(year),
      Number(month),
      Number(day),
      Number(hour),
      Number(minute),
      second === undefined ? 0 : Number(second)
    ) ||
    !isOffset(zone)
  ) {
    return null;
  }

  const epochMs = Date.parse(value);

  return Number.isFinite(epochMs) ? epochMs : null;
}

/** Type guard for a strict ISO 8601 timestamp string. */
export function isIsoTimestamp(value: unknown): value is string {
  return parseIsoTimestamp(value) !== null;
}

/** Formats epoch milliseconds as a UTC timestamp, as the database stores it. */
export function formatIsoTimestamp(epochMs: number): string {
  return new Date(epochMs).toISOString();
}
