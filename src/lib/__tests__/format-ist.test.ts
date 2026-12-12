import { describe, it, expect } from 'vitest';
import {
  APP_DISPLAY_TIME_ZONE,
  formatIstCompact,
  formatIstDateTime,
  formatIstShortTime,
  formatIstTime,
} from '@/lib/format-ist';

describe('format-ist (Asia/Kolkata)', () => {
  it('uses Asia/Kolkata IANA timezone', () => {
    expect(APP_DISPLAY_TIME_ZONE).toBe('Asia/Kolkata');
  });

  it('converts UTC ISO Z timestamps to IST across candidate and reviewer formats', () => {
    const utcIso = '2026-12-12T12:04:08.000Z';

    expect(formatIstShortTime(utcIso)).toBe('17:34 IST');
    expect(formatIstTime(utcIso)).toBe('17:34:08 IST');
    expect(formatIstCompact(utcIso)).toBe('12 Dec, 17:34 IST');
    expect(formatIstDateTime(utcIso)).toBe('12 Dec 2026, 17:34:08 IST');
  });

  it('handles UTC-to-IST midnight date rollover with 00 hour', () => {
    const utcLateEvening = '2026-12-12T18:35:08.000Z';

    expect(formatIstShortTime(utcLateEvening)).toBe('00:05 IST');
    expect(formatIstTime(utcLateEvening)).toBe('00:05:08 IST');
    expect(formatIstCompact(utcLateEvening)).toBe('13 Dec, 00:05 IST');
    expect(formatIstDateTime(utcLateEvening)).toBe('13 Dec 2026, 00:05:08 IST');
  });

  it('formats the exact same IST time for candidate and reviewer views of the same event', () => {
    const eventTimestamp = '2026-12-12T11:22:52.889Z';

    const candidateSavedOrSubmitted = formatIstTime(eventTimestamp);
    const reviewerTimelineTime = formatIstTime(eventTimestamp);
    const reviewerDetailDateTime = formatIstDateTime(eventTimestamp);

    expect(candidateSavedOrSubmitted).toBe('16:52:52 IST');
    expect(reviewerTimelineTime).toBe(candidateSavedOrSubmitted);
    expect(reviewerDetailDateTime).toBe('12 Dec 2026, 16:52:52 IST');
  });

  it('returns invalid timestamp strings safely without throwing', () => {
    expect(formatIstDateTime('not-a-date')).toBe('not-a-date');
    expect(formatIstTime('invalid')).toBe('invalid');
  });
});
