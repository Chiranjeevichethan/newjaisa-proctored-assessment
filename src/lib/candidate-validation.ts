/**
 * Client-side checks for the onboarding form. The server repeats every check,
 * so this file only gives fast feedback; it is never a security boundary.
 */

export interface CandidateDetails {
  readonly candidateName: string;
  readonly candidateEmail: string;
}

export interface CandidateFormErrors {
  readonly candidateName?: string;
  readonly candidateEmail?: string;
  readonly consent?: string;
}

export const MAX_CANDIDATE_NAME_LENGTH = 100;
export const MAX_CANDIDATE_EMAIL_LENGTH = 254;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCandidateDetails(
  details: CandidateDetails,
  consentAccepted: boolean
): CandidateFormErrors {
  const errors: {
    candidateName?: string;
    candidateEmail?: string;
    consent?: string;
  } = {};

  const name = details.candidateName.trim();
  const email = details.candidateEmail.trim();

  if (name.length === 0) {
    errors.candidateName = 'Enter your full name.';
  } else if (name.length > MAX_CANDIDATE_NAME_LENGTH) {
    errors.candidateName = `Use ${MAX_CANDIDATE_NAME_LENGTH} characters or less.`;
  }

  if (email.length === 0) {
    errors.candidateEmail = 'Enter your email address.';
  } else if (email.length > MAX_CANDIDATE_EMAIL_LENGTH) {
    errors.candidateEmail = `Use ${MAX_CANDIDATE_EMAIL_LENGTH} characters or less.`;
  } else if (!EMAIL_PATTERN.test(email)) {
    errors.candidateEmail = 'Enter a valid email address.';
  }

  if (!consentAccepted) {
    errors.consent = 'Accept the monitoring terms to start.';
  }

  return errors;
}
