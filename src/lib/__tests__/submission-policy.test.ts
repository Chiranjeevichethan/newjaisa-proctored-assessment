import { describe, it, expect } from 'vitest';
import { MAX_CODE_LENGTH, SESSION_STATUS } from '@/domain/constants';
import type { AssessmentSession, SessionStatus } from '@/domain/types';
import {
  decideSubmission,
  type SubmissionReason,
} from '../assessment/submission-policy';

const EXPIRES_AT = '2026-12-12T10:15:00.000Z';
const BEFORE_EXPIRY = '2026-12-12T10:14:59.999Z';

function makeSession(
  overrides: Partial<Pick<AssessmentSession, 'status' | 'expiresAt'>> = {}
): Pick<AssessmentSession, 'id' | 'status' | 'expiresAt'> {
  return {
    id: 'session-1',
    status: SESSION_STATUS.IN_PROGRESS as SessionStatus,
    expiresAt: EXPIRES_AT,
    ...overrides,
  };
}

function decide(
  overrides: {
    code?: string;
    reason?: SubmissionReason;
    now?: string;
    session?: ReturnType<typeof makeSession>;
    existingSubmission?: { sessionId: string } | null;
  } = {}
) {
  return decideSubmission({
    session: overrides.session ?? makeSession(),
    existingSubmission: overrides.existingSubmission ?? null,
    code: overrides.code ?? 'const answer = 42;',
    reason: overrides.reason ?? 'manual',
    now: overrides.now ?? BEFORE_EXPIRY,
  });
}

describe('decideSubmission', () => {
  it('allows a manual submission while the session is open', () => {
    expect(decide()).toEqual({ allowed: true });
  });

  it('refuses a manual submission at the exact expiry instant', () => {
    expect(decide({ now: EXPIRES_AT })).toEqual({
      allowed: false,
      code: 'session_expired',
      message: expect.any(String),
    });
  });

  it('refuses a manual submission after expiry', () => {
    expect(decide({ now: '2026-12-12T10:20:00.000Z' })).toHaveProperty(
      'code',
      'session_expired'
    );
  });

  it('refuses a manual submission on a session marked expired', () => {
    expect(
      decide({ session: makeSession({ status: SESSION_STATUS.EXPIRED }) })
    ).toHaveProperty('code', 'session_expired');
  });

  it('refuses an empty manual submission', () => {
    expect(decide({ code: '' })).toHaveProperty('code', 'empty_code');
    expect(decide({ code: '   \n ' })).toHaveProperty('code', 'empty_code');
  });

  it('allows code at the maximum length', () => {
    expect(decide({ code: 'a'.repeat(MAX_CODE_LENGTH) })).toEqual({
      allowed: true,
    });
  });

  it('refuses code over the maximum length', () => {
    expect(decide({ code: 'a'.repeat(MAX_CODE_LENGTH + 1) })).toHaveProperty(
      'code',
      'code_too_long'
    );
  });

  it('refuses a duplicate when the session is submitted', () => {
    expect(
      decide({ session: makeSession({ status: SESSION_STATUS.SUBMITTED }) })
    ).toHaveProperty('code', 'already_submitted');
  });

  it('refuses a duplicate when a submission row exists', () => {
    expect(
      decide({ existingSubmission: { sessionId: 'session-1' } })
    ).toHaveProperty('code', 'already_submitted');
  });

  it('ignores a submission row from another session', () => {
    expect(
      decide({ existingSubmission: { sessionId: 'session-2' } })
    ).toEqual({ allowed: true });
  });

  it('accepts an automatic submission at the expiry instant', () => {
    expect(
      decide({ reason: 'expired', now: EXPIRES_AT, code: '' })
    ).toEqual({ allowed: true });
  });

  it('accepts an automatic submission after expiry', () => {
    expect(
      decide({
        reason: 'expired',
        now: '2026-12-12T11:00:00.000Z',
        session: makeSession({ status: SESSION_STATUS.EXPIRED }),
      })
    ).toEqual({ allowed: true });
  });

  it('refuses an automatic duplicate', () => {
    expect(
      decide({
        reason: 'expired',
        now: '2026-12-12T11:00:00.000Z',
        session: makeSession({ status: SESSION_STATUS.SUBMITTED }),
      })
    ).toHaveProperty('code', 'already_submitted');
  });

  it('still refuses automatic code over the maximum length', () => {
    expect(
      decide({ reason: 'expired', code: 'a'.repeat(MAX_CODE_LENGTH + 1) })
    ).toHaveProperty('code', 'code_too_long');
  });

  it('gives a readable message for each refusal', () => {
    const refusal = decide({ code: '' });

    if (refusal.allowed) {
      throw new Error('Expected a refusal');
    }

    expect(refusal.message.length).toBeGreaterThan(10);
  });
});
