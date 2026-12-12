import { MAX_CODE_LENGTH, SESSION_STATUS } from '@/domain/constants';
import {
  isDuplicateSubmission,
  isExpired,
  type TimestampInput,
} from '@/domain/session';
import type {
  AssessmentSession,
  Submission,
  SubmissionReason,
} from '@/domain/types';

export type { SubmissionReason } from '@/domain/types';

export type SubmissionRejectionCode =
  | 'already_submitted'
  | 'session_expired'
  | 'empty_code'
  | 'code_too_long';

export type SubmissionDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly code: SubmissionRejectionCode;
      readonly message: string;
    };

export interface SubmissionDecisionInput {
  readonly session: Pick<AssessmentSession, 'id' | 'status' | 'expiresAt'>;
  readonly existingSubmission: Pick<Submission, 'sessionId'> | null;
  readonly code: string;
  readonly reason: SubmissionReason;
  /** Server time. The browser clock is never an input. */
  readonly now: TimestampInput;
}

function reject(
  code: SubmissionRejectionCode,
  message: string
): SubmissionDecision {
  return { allowed: false, code, message };
}

/**
 * Decides if a final submission is allowed.
 *
 * - A manual submission is refused once the session is expired.
 * - An automatic submission (`reason: 'expired'`) is accepted at or after the
 *   expiry instant, so the candidate can still hand in the work that was
 *   autosaved. An early automatic submission is accepted too: it only ends the
 *   session sooner.
 * - A duplicate is always refused. The database also enforces one submission
 *   per session.
 */
export function decideSubmission({
  session,
  existingSubmission,
  code,
  reason,
  now,
}: SubmissionDecisionInput): SubmissionDecision {
  if (isDuplicateSubmission(session, existingSubmission)) {
    return reject(
      'already_submitted',
      'This assessment already has a submission.'
    );
  }

  if (code.length > MAX_CODE_LENGTH) {
    return reject(
      'code_too_long',
      `Your answer must be ${MAX_CODE_LENGTH} characters or less.`
    );
  }

  if (reason === 'manual') {
    if (session.status === SESSION_STATUS.EXPIRED || isExpired(session.expiresAt, now)) {
      return reject(
        'session_expired',
        'The assessment time is over. The session cannot be submitted by hand.'
      );
    }

    if (code.trim().length === 0) {
      return reject('empty_code', 'Write your answer before you submit.');
    }
  }

  return { allowed: true };
}
