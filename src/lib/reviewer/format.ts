const UTC_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const UTC_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** Stable UTC format, so the server and the browser render the same text. */
export function formatUtcDateTime(isoTime: string): string {
  const parsed = new Date(isoTime);

  if (Number.isNaN(parsed.getTime())) {
    return isoTime;
  }

  return `${UTC_DATE_TIME.format(parsed)} UTC`;
}

/** Compact UTC date and time, for dense tables. */
export function formatUtcCompact(isoTime: string): string {
  const parsed = new Date(isoTime);

  if (Number.isNaN(parsed.getTime())) {
    return isoTime;
  }

  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed)} UTC`;
}

export function formatUtcTime(isoTime: string): string {
  const parsed = new Date(isoTime);

  if (Number.isNaN(parsed.getTime())) {
    return isoTime;
  }

  return `${UTC_TIME.format(parsed)} UTC`;
}

/** Formats a whole number of seconds as `14m 05s` or `1h 02m`. */
export function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }

  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/** Formats an offset from the start, for example `+2m 30s`. */
export function formatOffsetSeconds(totalSeconds: number | null): string {
  if (totalSeconds === null) {
    return '—';
  }

  const safeSeconds = Math.max(0, Math.round(totalSeconds));

  return `+${formatDuration(safeSeconds)}`;
}

export function shortenSessionId(sessionId: string): string {
  return sessionId.length <= 8 ? sessionId : sessionId.slice(0, 8);
}
