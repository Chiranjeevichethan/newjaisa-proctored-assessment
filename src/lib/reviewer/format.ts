export {
  formatIstCompact,
  formatIstDateTime,
  formatIstShortTime,
  formatIstTime,
} from '@/lib/format-ist';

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
