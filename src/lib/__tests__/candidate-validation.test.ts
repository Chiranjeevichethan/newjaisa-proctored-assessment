import { describe, it, expect } from 'vitest';
import {
  MAX_CANDIDATE_NAME_LENGTH,
  validateCandidateDetails,
} from '../candidate-validation';

const VALID = {
  candidateName: 'Asha Rao',
  candidateEmail: 'asha@example.com',
};

describe('validateCandidateDetails', () => {
  it('accepts valid details with consent', () => {
    expect(validateCandidateDetails(VALID, true)).toEqual({});
  });

  it('trims the name and email before checking', () => {
    expect(
      validateCandidateDetails(
        { candidateName: '  Asha Rao  ', candidateEmail: '  asha@example.com  ' },
        true
      )
    ).toEqual({});
  });

  it('rejects an empty name', () => {
    expect(validateCandidateDetails({ ...VALID, candidateName: '' }, true))
      .toHaveProperty('candidateName');
  });

  it('rejects a whitespace-only name', () => {
    expect(
      validateCandidateDetails({ ...VALID, candidateName: '   ' }, true)
    ).toHaveProperty('candidateName');
  });

  it('accepts a name at the maximum length', () => {
    expect(
      validateCandidateDetails(
        { ...VALID, candidateName: 'a'.repeat(MAX_CANDIDATE_NAME_LENGTH) },
        true
      )
    ).toEqual({});
  });

  it('rejects a name over the maximum length', () => {
    expect(
      validateCandidateDetails(
        { ...VALID, candidateName: 'a'.repeat(MAX_CANDIDATE_NAME_LENGTH + 1) },
        true
      )
    ).toHaveProperty('candidateName');
  });

  it('rejects an empty email', () => {
    expect(validateCandidateDetails({ ...VALID, candidateEmail: '' }, true))
      .toHaveProperty('candidateEmail');
  });

  it('rejects an email without an at sign', () => {
    expect(
      validateCandidateDetails(
        { ...VALID, candidateEmail: 'asha.example.com' },
        true
      )
    ).toHaveProperty('candidateEmail');
  });

  it('rejects an email without a domain dot', () => {
    expect(
      validateCandidateDetails(
        { ...VALID, candidateEmail: 'asha@example' },
        true
      )
    ).toHaveProperty('candidateEmail');
  });

  it('rejects an email with spaces', () => {
    expect(
      validateCandidateDetails(
        { ...VALID, candidateEmail: 'asha rao@example.com' },
        true
      )
    ).toHaveProperty('candidateEmail');
  });

  it('rejects details without consent', () => {
    expect(validateCandidateDetails(VALID, false)).toEqual({
      consent: 'Accept the monitoring terms to start.',
    });
  });

  it('reports several problems at once', () => {
    const errors = validateCandidateDetails(
      { candidateName: '', candidateEmail: 'bad' },
      false
    );

    expect(Object.keys(errors).sort()).toEqual([
      'candidateEmail',
      'candidateName',
      'consent',
    ]);
  });
});
