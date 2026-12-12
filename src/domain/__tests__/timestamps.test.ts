import { describe, it, expect } from 'vitest';
import {
  formatIsoTimestamp,
  isIsoTimestamp,
  parseIsoTimestamp,
} from '../timestamps';

describe('parseIsoTimestamp', () => {
  it('accepts a UTC timestamp with milliseconds', () => {
    expect(parseIsoTimestamp('2026-12-12T10:15:00.000Z')).toBe(
      Date.UTC(2026, 11, 12, 10, 15, 0, 0)
    );
  });

  it('accepts a UTC timestamp without milliseconds or seconds', () => {
    expect(parseIsoTimestamp('2026-12-12T10:15Z')).toBe(
      Date.UTC(2026, 11, 12, 10, 15, 0, 0)
    );
    expect(parseIsoTimestamp('2026-12-12T10:15:30Z')).toBe(
      Date.UTC(2026, 11, 12, 10, 15, 30, 0)
    );
  });

  it('accepts up to nine fractional digits', () => {
    expect(parseIsoTimestamp('2026-12-12T10:15:00.1Z')).toBe(
      Date.UTC(2026, 11, 12, 10, 15, 0, 100)
    );
    expect(parseIsoTimestamp('2026-12-12T10:15:00.123456789Z')).not.toBeNull();
  });

  it('accepts a positive UTC offset', () => {
    expect(parseIsoTimestamp('2026-12-12T15:45:00+05:30')).toBe(
      Date.UTC(2026, 11, 12, 10, 15, 0, 0)
    );
  });

  it('accepts a negative UTC offset', () => {
    expect(parseIsoTimestamp('2026-12-12T02:15:00-08:00')).toBe(
      Date.UTC(2026, 11, 12, 10, 15, 0, 0)
    );
  });

  it('treats an equal instant in two zones as the same value', () => {
    expect(parseIsoTimestamp('2026-12-12T15:45:00+05:30')).toBe(
      parseIsoTimestamp('2026-12-12T10:15:00Z')
    );
  });

  it('accepts a leap day in a leap year', () => {
    expect(parseIsoTimestamp('2028-02-29T00:00:00Z')).not.toBeNull();
  });

  it('refuses a timezone-less timestamp', () => {
    expect(parseIsoTimestamp('2026-12-12T10:15:00')).toBeNull();
    expect(parseIsoTimestamp('2026-12-12T10:15:00.000')).toBeNull();
  });

  it('refuses a date without a time', () => {
    expect(parseIsoTimestamp('2026-12-12')).toBeNull();
  });

  it('refuses loose formats that Date.parse would accept', () => {
    for (const value of [
      '0',
      '12/12/2026 10:00',
      'Dec 12, 2026',
      '2026-12-12 10:15:00Z',
      ' 2026-12-12T10:15:00Z',
      '2026-12-12T10:15:00Z ',
      '2026-12-12t10:15:00z',
    ]) {
      expect(parseIsoTimestamp(value)).toBeNull();
    }
  });

  it('refuses a non-string value', () => {
    expect(parseIsoTimestamp(new Date())).toBeNull();
    expect(parseIsoTimestamp(1_766_000_000_000)).toBeNull();
    expect(parseIsoTimestamp(null)).toBeNull();
    expect(parseIsoTimestamp(undefined)).toBeNull();
    expect(parseIsoTimestamp('')).toBeNull();
  });

  it('refuses an impossible calendar date', () => {
    expect(parseIsoTimestamp('2026-02-30T10:00:00Z')).toBeNull();
    expect(parseIsoTimestamp('2027-02-29T00:00:00Z')).toBeNull();
    expect(parseIsoTimestamp('2026-13-01T10:00:00Z')).toBeNull();
    expect(parseIsoTimestamp('2026-00-01T10:00:00Z')).toBeNull();
    expect(parseIsoTimestamp('2026-04-31T10:00:00Z')).toBeNull();
  });

  it('refuses an impossible time', () => {
    expect(parseIsoTimestamp('2026-12-12T24:00:00Z')).toBeNull();
    expect(parseIsoTimestamp('2026-12-12T10:60:00Z')).toBeNull();
    expect(parseIsoTimestamp('2026-12-12T10:00:60Z')).toBeNull();
  });

  it('refuses an impossible offset', () => {
    expect(parseIsoTimestamp('2026-12-12T10:00:00+25:00')).toBeNull();
    expect(parseIsoTimestamp('2026-12-12T10:00:00+05:70')).toBeNull();
  });
});

describe('isIsoTimestamp', () => {
  it('is true for a strict timestamp', () => {
    expect(isIsoTimestamp('2026-12-12T10:15:00Z')).toBe(true);
  });

  it('is false for other values', () => {
    expect(isIsoTimestamp('2026-12-12T10:15:00')).toBe(false);
    expect(isIsoTimestamp(123)).toBe(false);
    expect(isIsoTimestamp(null)).toBe(false);
  });
});

describe('formatIsoTimestamp', () => {
  it('formats epoch milliseconds as UTC with milliseconds', () => {
    expect(formatIsoTimestamp(Date.UTC(2026, 11, 12, 10, 15, 0, 0))).toBe(
      '2026-12-12T10:15:00.000Z'
    );
  });
});
