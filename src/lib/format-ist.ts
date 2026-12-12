export const APP_DISPLAY_TIME_ZONE = 'Asia/Kolkata';
export const APP_DISPLAY_TIME_ZONE_LABEL = 'IST';

const IST_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_DISPLAY_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const IST_COMPACT = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_DISPLAY_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const IST_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_DISPLAY_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const IST_SHORT_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_DISPLAY_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parseTimestamp(isoTime: string): Date | null {
  const parsed = new Date(isoTime);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Full date and time in IST (`Asia/Kolkata`), e.g. `12 Dec 2026, 17:34:08 IST`. */
export function formatIstDateTime(isoTime: string): string {
  const parsed = parseTimestamp(isoTime);
  if (parsed === null) {
    return isoTime;
  }

  return `${IST_DATE_TIME.format(parsed)} ${APP_DISPLAY_TIME_ZONE_LABEL}`;
}

/** Compact date and time in IST (`Asia/Kolkata`), e.g. `12 Dec, 17:34 IST`. */
export function formatIstCompact(isoTime: string): string {
  const parsed = parseTimestamp(isoTime);
  if (parsed === null) {
    return isoTime;
  }

  return `${IST_COMPACT.format(parsed)} ${APP_DISPLAY_TIME_ZONE_LABEL}`;
}

/** Time with seconds in IST (`Asia/Kolkata`), e.g. `17:34:08 IST`. */
export function formatIstTime(isoTime: string): string {
  const parsed = parseTimestamp(isoTime);
  if (parsed === null) {
    return isoTime;
  }

  return `${IST_TIME.format(parsed)} ${APP_DISPLAY_TIME_ZONE_LABEL}`;
}

/** Short time (`HH:mm IST`) in IST (`Asia/Kolkata`), e.g. `17:34 IST`. */
export function formatIstShortTime(isoTime: string): string {
  const parsed = parseTimestamp(isoTime);
  if (parsed === null) {
    return isoTime;
  }

  return `${IST_SHORT_TIME.format(parsed)} ${APP_DISPLAY_TIME_ZONE_LABEL}`;
}
