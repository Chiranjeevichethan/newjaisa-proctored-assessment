import { describe, it, expect } from 'vitest';
import {
  formatCountdown,
  getClientRemainingMs,
  measureClockOffsetMs,
} from '../assessment/countdown';

const SERVER_TIME = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';
const SERVER_START_MS = Date.parse(SERVER_TIME);

describe('measureClockOffsetMs', () => {
  it('is zero when the browser clock equals the server clock', () => {
    expect(measureClockOffsetMs(SERVER_TIME, SERVER_START_MS)).toBe(0);
  });

  it('is negative when the browser clock is ahead', () => {
    expect(measureClockOffsetMs(SERVER_TIME, SERVER_START_MS + 5_000)).toBe(
      -5_000
    );
  });

  it('is positive when the browser clock is behind', () => {
    expect(measureClockOffsetMs(SERVER_TIME, SERVER_START_MS - 5_000)).toBe(
      5_000
    );
  });

  it('is zero for an invalid server time', () => {
    expect(measureClockOffsetMs('bad-time', SERVER_START_MS)).toBe(0);
  });
});

describe('getClientRemainingMs', () => {
  it('shows the full duration at the start', () => {
    expect(
      getClientRemainingMs(EXPIRES_AT, 0, SERVER_START_MS)
    ).toBe(15 * 60 * 1000);
  });

  it('shows the time left mid session', () => {
    expect(
      getClientRemainingMs(EXPIRES_AT, 0, SERVER_START_MS + 60_000)
    ).toBe(14 * 60 * 1000);
  });

  it('corrects a browser clock that is ahead by 10 seconds', () => {
    const clientNow = SERVER_START_MS + 10_000;
    const offset = measureClockOffsetMs(SERVER_TIME, clientNow);

    expect(getClientRemainingMs(EXPIRES_AT, offset, clientNow)).toBe(
      15 * 60 * 1000
    );
  });

  it('returns zero at the expiry instant', () => {
    expect(
      getClientRemainingMs(EXPIRES_AT, 0, Date.parse(EXPIRES_AT))
    ).toBe(0);
  });

  it('returns zero after expiry', () => {
    expect(
      getClientRemainingMs(EXPIRES_AT, 0, Date.parse(EXPIRES_AT) + 1)
    ).toBe(0);
  });

  it('returns zero for an invalid expiry', () => {
    expect(getClientRemainingMs('nope', 0, SERVER_START_MS)).toBe(0);
  });
});

describe('formatCountdown', () => {
  it('formats the full 15 minutes', () => {
    expect(formatCountdown(15 * 60 * 1000)).toBe('15:00');
  });

  it('formats minutes and seconds', () => {
    expect(formatCountdown(61_000)).toBe('01:01');
  });

  it('rounds up a partial second', () => {
    expect(formatCountdown(1)).toBe('00:01');
    expect(formatCountdown(999)).toBe('00:01');
  });

  it('shows 00:00 at zero and below', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-5_000)).toBe('00:00');
  });

  it('formats more than an hour of minutes', () => {
    expect(formatCountdown(3_599_000)).toBe('59:59');
  });
});
