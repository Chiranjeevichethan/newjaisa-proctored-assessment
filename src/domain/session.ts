import {
  ASSESSMENT_DURATION_MS,
  MAX_CODE_LENGTH,
  SESSION_STATUS,
} from './constants';
import {
  formatIsoTimestamp,
  parseIsoTimestamp,
} from './timestamps';
import type {
  AssessmentSession,
  AssessmentTiming,
  ISODateString,
  SessionStatus,
  Submission,
  SubmissionDraft,
  SubmissionEligibility,
} from './types';

/**
 * A timestamp that comes from the server. A string must be a strict ISO 8601
 * timestamp with `Z` or an explicit UTC offset.
 */
export type TimestampInput = Date | string;

function toEpochMs(value: TimestampInput, field: string): number {
  const epochMs =
    value instanceof Date ? value.getTime() : parseIsoTimestamp(value);

  if (epochMs === null || !Number.isFinite(epochMs)) {
    throw new RangeError(
      `Invalid ${field} timestamp: use ISO 8601 with Z or a UTC offset`
    );
  }

  return epochMs;
}

function toIsoString(epochMs: number): ISODateString {
  return formatIsoTimestamp(epochMs);
}

/**
 * Calculates when a session ends. The duration is exactly 15 minutes unless a
 * caller gives another duration.
 */
export function calculateExpiresAt(
  startedAt: TimestampInput,
  durationMs: number = ASSESSMENT_DURATION_MS
): ISODateString {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new RangeError('Assessment duration must be a positive number');
  }

  return toIsoString(toEpochMs(startedAt, 'start') + durationMs);
}

/** Builds the start and end timestamps of a new session. */
export function calculateAssessmentTiming(
  startedAt: TimestampInput
): AssessmentTiming {
  return {
    startedAt: toIsoString(toEpochMs(startedAt, 'start')),
    expiresAt: calculateExpiresAt(startedAt),
  };
}

/**
 * Whole time left in milliseconds, based on the server timestamps. The result
 * never goes below zero.
 */
export function getRemainingMs(
  expiresAt: TimestampInput,
  now: TimestampInput
): number {
  const remainingMs =
    toEpochMs(expiresAt, 'expiry') - toEpochMs(now, 'current');

  return remainingMs > 0 ? remainingMs : 0;
}

/** Time left in seconds, rounded up. Never negative. */
export function getRemainingSeconds(
  expiresAt: TimestampInput,
  now: TimestampInput
): number {
  return Math.ceil(getRemainingMs(expiresAt, now) / 1000);
}

/** A session is expired at the exact expiry instant and after it. */
export function isExpired(
  expiresAt: TimestampInput,
  now: TimestampInput
): boolean {
  return toEpochMs(now, 'current') >= toEpochMs(expiresAt, 'expiry');
}

/**
 * Returns the status a session has at the server time `now`. A session that is
 * still marked in progress but past its expiry counts as expired.
 */
export function getEffectiveStatus(
  session: Pick<AssessmentSession, 'status' | 'expiresAt'>,
  now: TimestampInput
): SessionStatus {
  if (session.status !== SESSION_STATUS.IN_PROGRESS) {
    return session.status;
  }

  return isExpired(session.expiresAt, now)
    ? SESSION_STATUS.EXPIRED
    : SESSION_STATUS.IN_PROGRESS;
}

/**
 * True when the session is marked submitted, or when the submission row belongs
 * to this same session. A submission for another session is not a duplicate.
 */
export function isDuplicateSubmission(
  session: Pick<AssessmentSession, 'id' | 'status'>,
  existingSubmission: Pick<Submission, 'sessionId'> | null | undefined
): boolean {
  if (session.status === SESSION_STATUS.SUBMITTED) {
    return true;
  }

  return (
    existingSubmission != null && existingSubmission.sessionId === session.id
  );
}

export interface SubmissionCheckInput {
  readonly session: Pick<AssessmentSession, 'id' | 'status' | 'expiresAt'>;
  readonly draft: SubmissionDraft;
  /** Server time. This is the only clock that decides eligibility. */
  readonly now: TimestampInput;
  readonly existingSubmission?: Pick<Submission, 'sessionId'> | null;
}

/**
 * Decides if a submission is allowed. The browser countdown is never an input,
 * so a closed tab or a changed clock cannot win extra time.
 */
export function canSubmit({
  session,
  draft,
  now,
  existingSubmission = null,
}: SubmissionCheckInput): SubmissionEligibility {
  const status = getEffectiveStatus(session, now);

  if (isDuplicateSubmission(session, existingSubmission)) {
    return { allowed: false, reason: 'already_submitted' };
  }

  if (status === SESSION_STATUS.EXPIRED) {
    return { allowed: false, reason: 'session_expired' };
  }

  if (draft.code.trim().length === 0) {
    return { allowed: false, reason: 'empty_code' };
  }

  if (draft.code.length > MAX_CODE_LENGTH) {
    return { allowed: false, reason: 'code_too_long' };
  }

  return { allowed: true };
}
