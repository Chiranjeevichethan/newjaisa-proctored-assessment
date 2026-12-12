import { PROGRAMMING_LANGUAGES } from '@/domain/constants';
import type { SubmissionLanguage } from '@/domain/types';

/**
 * Default Judge0 CE language ids. They are the ids listed by the public Judge0
 * CE `/languages` endpoint: C 50, C++ 54, Java 62, JavaScript 63, Python 71.
 * A provider can use different ids, so `JUDGE0_LANGUAGE_IDS` can replace any
 * entry without a code change.
 *
 * `JUDGE0_LANGUAGE_IDS` example:
 *   {"python":92,"java":91,"javascript":93,"c":103,"cpp":105}
 */
export const DEFAULT_JUDGE0_LANGUAGE_IDS: Record<
  SubmissionLanguage,
  number
> = {
  c: 50,
  cpp: 54,
  java: 62,
  javascript: 63,
  python: 71,
  sql: 82,
};

function isSupportedLanguage(value: string): value is SubmissionLanguage {
  return (PROGRAMMING_LANGUAGES as readonly string[]).includes(value);
}

/**
 * Reads the language map from the environment. Invalid values are ignored and
 * the verified default stays in place.
 */
export function resolveJudge0LanguageIds(
  rawOverrides: string | undefined = process.env.JUDGE0_LANGUAGE_IDS
): Record<SubmissionLanguage, number> {
  const result = { ...DEFAULT_JUDGE0_LANGUAGE_IDS };

  if (rawOverrides === undefined || rawOverrides.trim().length === 0) {
    return result;
  }

  try {
    const parsed = JSON.parse(rawOverrides) as unknown;

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return result;
    }

    for (const [key, value] of Object.entries(parsed)) {
      if (
        isSupportedLanguage(key) &&
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value > 0
      ) {
        result[key] = value;
      }
    }
  } catch {
    // Keep the defaults.
  }

  return result;
}

export function getJudge0LanguageId(
  language: SubmissionLanguage,
  overrides?: string
): number {
  return resolveJudge0LanguageIds(overrides)[language];
}
