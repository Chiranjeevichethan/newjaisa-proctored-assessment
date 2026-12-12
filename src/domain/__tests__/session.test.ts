import { describe, it, expect } from 'vitest';
import {
  ASSESSMENT_DURATION_MS,
  MAX_CODE_LENGTH,
  SESSION_STATUS,
} from '../constants';
import {
  calculateAssessmentTiming,
  calculateExpiresAt,
  canSubmit,
  getEffectiveStatus,
  getRemainingMs,
  getRemainingSeconds,
  isDuplicateSubmission,
  isExpired,
} from '../session';
import type { AssessmentSession, SessionStatus } from '../types';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';
const SESSION_ID = 'session-1';

function makeSession(
  overrides: Partial<Pick<AssessmentSession, 'status' | 'expiresAt'>> = {}
): Pick<AssessmentSession, 'id' | 'status' | 'expiresAt'> {
  return {
    id: SESSION_ID,
    status: SESSION_STATUS.IN_PROGRESS as SessionStatus,
    expiresAt: EXPIRES_AT,
    ...overrides,
  };
}

function makeDraft(code = 'const answer = 42;') {
  return { code, language: 'javascript' as const };
}

describe('session constants', () => {
  it('uses an assessment duration of exactly 15 minutes', () => {
    expect(ASSESSMENT_DURATION_MS).toBe(15 * 60 * 1000);
  });
});

describe('calculateExpiresAt', () => {
  it('adds 15 minutes to the start time', () => {
    expect(calculateExpiresAt(STARTED_AT)).toBe(EXPIRES_AT);
  });

  it('accepts a Date object', () => {
    expect(calculateExpiresAt(new Date(STARTED_AT))).toBe(EXPIRES_AT);
  });

  it('normalises the start time to UTC', () => {
    expect(calculateExpiresAt('2026-12-12T15:30:00+05:30')).toBe(
      '2026-12-12T10:15:00.000Z'
    );
  });

  it('adds a custom duration', () => {
    expect(calculateExpiresAt(STARTED_AT, 1000)).toBe(
      '2026-12-12T10:00:01.000Z'
    );
  });

  it('throws on an invalid start timestamp', () => {
    expect(() => calculateExpiresAt('not-a-date')).toThrow(RangeError);
  });

  it('refuses a timezone-less start timestamp', () => {
    expect(() => calculateExpiresAt('2026-12-12T10:00:00')).toThrow(RangeError);
    expect(() => calculateExpiresAt('2026-12-12T10:00:00.000')).toThrow(
      RangeError
    );
  });

  it('refuses a loose date format', () => {
    expect(() => calculateExpiresAt('12/12/2026 10:00')).toThrow(RangeError);
    expect(() => calculateExpiresAt('Dec 12, 2026')).toThrow(RangeError);
  });

  it('throws on a zero or negative duration', () => {
    expect(() => calculateExpiresAt(STARTED_AT, 0)).toThrow(RangeError);
    expect(() => calculateExpiresAt(STARTED_AT, -1)).toThrow(RangeError);
    expect(() => calculateExpiresAt(STARTED_AT, Number.NaN)).toThrow(
      RangeError
    );
  });
});

describe('calculateAssessmentTiming', () => {
  it('returns the start and end of the 15 minute window', () => {
    expect(calculateAssessmentTiming(STARTED_AT)).toEqual({
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
    });
  });
});

describe('getRemainingMs', () => {
  it('returns the full duration at the start', () => {
    expect(getRemainingMs(EXPIRES_AT, STARTED_AT)).toBe(ASSESSMENT_DURATION_MS);
  });

  it('returns the time left in the middle of the session', () => {
    expect(getRemainingMs(EXPIRES_AT, '2026-12-12T10:10:00.000Z')).toBe(
      5 * 60 * 1000
    );
  });

  it('returns zero at the exact expiry instant', () => {
    expect(getRemainingMs(EXPIRES_AT, EXPIRES_AT)).toBe(0);
  });

  it('returns zero after expiry instead of a negative value', () => {
    expect(getRemainingMs(EXPIRES_AT, '2026-12-12T11:00:00.000Z')).toBe(0);
  });

  it('throws on an invalid timestamp', () => {
    expect(() => getRemainingMs(EXPIRES_AT, 'yesterday')).toThrow(RangeError);
    expect(() => getRemainingMs('', STARTED_AT)).toThrow(RangeError);
  });
});

describe('getRemainingSeconds', () => {
  it('rounds up a partial second', () => {
    expect(getRemainingSeconds(EXPIRES_AT, '2026-12-12T10:14:59.500Z')).toBe(1);
  });

  it('returns zero at and after expiry', () => {
    expect(getRemainingSeconds(EXPIRES_AT, EXPIRES_AT)).toBe(0);
    expect(getRemainingSeconds(EXPIRES_AT, '2026-12-12T10:16:00.000Z')).toBe(0);
  });
});

describe('isExpired', () => {
  it('is false one millisecond before expiry', () => {
    expect(isExpired(EXPIRES_AT, '2026-12-12T10:14:59.999Z')).toBe(false);
  });

  it('is true at the exact expiry instant', () => {
    expect(isExpired(EXPIRES_AT, EXPIRES_AT)).toBe(true);
  });

  it('is true after expiry', () => {
    expect(isExpired(EXPIRES_AT, '2026-12-12T10:15:00.001Z')).toBe(true);
  });

  it('throws on an invalid expiry timestamp', () => {
    expect(() => isExpired('soon', STARTED_AT)).toThrow(RangeError);
  });

  it('throws on a timezone-less timestamp', () => {
    expect(() => isExpired('2026-12-12T10:15:00', STARTED_AT)).toThrow(
      RangeError
    );
  });
});

describe('getEffectiveStatus', () => {
  it('keeps in_progress before expiry', () => {
    expect(getEffectiveStatus(makeSession(), STARTED_AT)).toBe(
      SESSION_STATUS.IN_PROGRESS
    );
  });

  it('reports expired for an in-progress session past expiry', () => {
    expect(
      getEffectiveStatus(makeSession(), '2026-12-12T10:15:00.000Z')
    ).toBe(SESSION_STATUS.EXPIRED);
  });

  it('keeps a submitted status even after expiry', () => {
    expect(
      getEffectiveStatus(
        makeSession({ status: SESSION_STATUS.SUBMITTED }),
        '2026-12-12T12:00:00.000Z'
      )
    ).toBe(SESSION_STATUS.SUBMITTED);
  });

  it('keeps an expired status before the expiry timestamp', () => {
    expect(
      getEffectiveStatus(makeSession({ status: SESSION_STATUS.EXPIRED }), STARTED_AT)
    ).toBe(SESSION_STATUS.EXPIRED);
  });
});

describe('isDuplicateSubmission', () => {
  it('is false for a fresh in-progress session', () => {
    expect(isDuplicateSubmission(makeSession(), null)).toBe(false);
  });

  it('is true when the session is submitted', () => {
    expect(
      isDuplicateSubmission(makeSession({ status: SESSION_STATUS.SUBMITTED }), null)
    ).toBe(true);
  });

  it('is true when a submission row belongs to this session', () => {
    expect(
      isDuplicateSubmission(makeSession(), { sessionId: SESSION_ID })
    ).toBe(true);
  });

  it('is false when the submission row belongs to another session', () => {
    expect(
      isDuplicateSubmission(makeSession(), { sessionId: 'session-2' })
    ).toBe(false);
  });
});

describe('canSubmit', () => {
  it('allows a normal submission before expiry', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft(),
        now: '2026-12-12T10:10:00.000Z',
      })
    ).toEqual({ allowed: true });
  });

  it('allows a submission one millisecond before expiry', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft(),
        now: '2026-12-12T10:14:59.999Z',
      })
    ).toEqual({ allowed: true });
  });

  it('refuses a submission at the exact expiry instant', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft(),
        now: EXPIRES_AT,
      })
    ).toEqual({ allowed: false, reason: 'session_expired' });
  });

  it('uses server time, not any browser countdown', () => {
    const result = canSubmit({
      session: makeSession(),
      draft: makeDraft(),
      now: '2026-12-12T10:20:00.000Z',
    });

    expect(result.allowed).toBe(false);
  });

  it('refuses a second submission when a submission row exists', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft(),
        now: '2026-12-12T10:05:00.000Z',
        existingSubmission: { sessionId: SESSION_ID },
      })
    ).toEqual({ allowed: false, reason: 'already_submitted' });
  });

  it('allows a submission when the existing row is for another session', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft(),
        now: '2026-12-12T10:05:00.000Z',
        existingSubmission: { sessionId: 'session-2' },
      })
    ).toEqual({ allowed: true });
  });

  it('refuses a submission when the session is already submitted', () => {
    expect(
      canSubmit({
        session: makeSession({ status: SESSION_STATUS.SUBMITTED }),
        draft: makeDraft(),
        now: '2026-12-12T10:05:00.000Z',
      })
    ).toEqual({ allowed: false, reason: 'already_submitted' });
  });

  it('refuses a submission when the session is expired', () => {
    expect(
      canSubmit({
        session: makeSession({ status: SESSION_STATUS.EXPIRED }),
        draft: makeDraft(),
        now: STARTED_AT,
      })
    ).toEqual({ allowed: false, reason: 'session_expired' });
  });

  it('refuses empty and whitespace-only code', () => {
    expect(
      canSubmit({ session: makeSession(), draft: makeDraft(''), now: STARTED_AT })
    ).toEqual({ allowed: false, reason: 'empty_code' });

    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft('   \n\t '),
        now: STARTED_AT,
      })
    ).toEqual({ allowed: false, reason: 'empty_code' });
  });

  it('allows code at exactly the maximum length', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft('a'.repeat(MAX_CODE_LENGTH)),
        now: STARTED_AT,
      })
    ).toEqual({ allowed: true });
  });

  it('refuses code one character over the maximum length', () => {
    expect(
      canSubmit({
        session: makeSession(),
        draft: makeDraft('a'.repeat(MAX_CODE_LENGTH + 1)),
        now: STARTED_AT,
      })
    ).toEqual({ allowed: false, reason: 'code_too_long' });
  });

  it('throws on an invalid server timestamp', () => {
    expect(() =>
      canSubmit({ session: makeSession(), draft: makeDraft(), now: 'later' })
    ).toThrow(RangeError);
  });
});
