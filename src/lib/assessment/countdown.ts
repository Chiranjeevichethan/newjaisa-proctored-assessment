/**
 * Countdown helpers for the assessment screen.
 *
 * The server timestamp is the reference point. The browser clock may be wrong,
 * so the countdown corrects it with the offset measured against the server
 * time. The countdown is display only: the server decides when a session ends.
 */

/** Difference between the server clock and the browser clock, in ms. */
export function measureClockOffsetMs(
  serverTime: string,
  clientNowMs: number
): number {
  const serverMs = Date.parse(serverTime);

  if (!Number.isFinite(serverMs)) {
    return 0;
  }

  return serverMs - clientNowMs;
}

/**
 * Time left in ms, corrected by the clock offset. Never negative, and zero when
 * a value is not a valid timestamp.
 */
export function getClientRemainingMs(
  expiresAt: string,
  clockOffsetMs: number,
  clientNowMs: number
): number {
  const expiresAtMs = Date.parse(expiresAt);
  const remainingMs = expiresAtMs - (clientNowMs + clockOffsetMs);

  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 0;
  }

  return remainingMs;
}

/** Formats milliseconds as `mm:ss`. Shows `00:00` for zero or less. */
export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
