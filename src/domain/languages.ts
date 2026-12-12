import {
  DEFAULT_PROGRAMMING_LANGUAGE,
  PROGRAMMING_LANGUAGES,
} from './constants';
import type { SubmissionLanguage } from './types';

/** True when a value is one of the supported programming languages. */
export function isProgrammingLanguage(
  value: unknown
): value is SubmissionLanguage {
  return (
    typeof value === 'string' &&
    (PROGRAMMING_LANGUAGES as readonly string[]).includes(value)
  );
}

/**
 * Returns a supported language, or JavaScript for a missing or unknown value.
 * Used when reading old rows or untrusted data.
 */
export function normaliseLanguage(value: unknown): SubmissionLanguage {
  return isProgrammingLanguage(value) ? value : DEFAULT_PROGRAMMING_LANGUAGE;
}
