import { z } from 'zod';
import {
  DEFAULT_PROGRAMMING_LANGUAGE,
  PROGRAMMING_LANGUAGES,
} from '@/domain/constants';
import type { SubmissionLanguage } from '@/domain/types';
import { ASSESSMENT_QUESTION } from './question';

/** Zod validator for a language in an API body. */
export const programmingLanguageSchema = z.enum(PROGRAMMING_LANGUAGES);

export const DEFAULT_LANGUAGE: SubmissionLanguage =
  DEFAULT_PROGRAMMING_LANGUAGE;

export interface LanguageConfig {
  readonly label: string;
  readonly fileName: string;
  /** Starter text that a candidate may edit. */
  readonly starterCode: string;
}

/**
 * Starter templates per language. A template is only inserted when the editor
 * is empty or still holds the previous language's untouched template.
 */
export const LANGUAGE_CONFIGS: Record<SubmissionLanguage, LanguageConfig> = {
  javascript: {
    label: 'JavaScript',
    fileName: 'solution.js',
    starterCode: ASSESSMENT_QUESTION.starterCode,
  },
  python: {
    label: 'Python',
    fileName: 'solution.py',
    starterCode: `def summarise_sales(records):
    """Group sales records by region.

    Return a dict keyed by region name. Each value holds the total,
    the count and the average sale amount.
    """
    summary = {}

    # Write your solution here.

    return summary
`,
  },
  java: {
    label: 'Java',
    fileName: 'Solution.java',
    starterCode: `import java.util.HashMap;
import java.util.List;
import java.util.Map;

class Solution {
    public static Map<String, Object> summariseSales(List<Map<String, Object>> records) {
        Map<String, Object> summary = new HashMap<>();

        // Write your solution here.

        return summary;
    }
}
`,
  },
  c: {
    label: 'C',
    fileName: 'solution.c',
    starterCode: `#include <stdio.h>
#include <stdlib.h>

/* Write your solution here. */

int summarise_sales(void) {
    return 0;
}
`,
  },
  cpp: {
    label: 'C++',
    fileName: 'solution.cpp',
    starterCode: `#include <map>
#include <string>
#include <vector>

// Write your solution here.

int summariseSales() {
    return 0;
}
`,
  },
  sql: {
    label: 'SQL',
    fileName: 'solution.sql',
    starterCode: `-- Write a SQL query for the provided schema.
SELECT *
FROM sales
LIMIT 10;
`,
  },
};

export const LANGUAGE_OPTIONS = PROGRAMMING_LANGUAGES.map((value) => ({
  value,
  label: LANGUAGE_CONFIGS[value].label,
}));

/** Safe file name and label for a stored language value. */
export function getLanguageConfig(
  language: SubmissionLanguage
): LanguageConfig {
  return LANGUAGE_CONFIGS[language];
}

/**
 * Returns the starter text for a language switch, or null when the candidate's
 * code must be kept. Only an empty editor or an untouched previous template is
 * replaced.
 */
export function starterCodeForLanguageSwitch(
  currentCode: string,
  previousLanguage: SubmissionLanguage,
  nextLanguage: SubmissionLanguage,
  templates: Partial<Record<SubmissionLanguage, string>> = {}
): string | null {
  const previousStarter =
    templates[previousLanguage] ?? LANGUAGE_CONFIGS[previousLanguage].starterCode;
  const nextStarter =
    templates[nextLanguage] ?? LANGUAGE_CONFIGS[nextLanguage].starterCode;

  if (currentCode.trim().length === 0 || currentCode === previousStarter) {
    return nextStarter;
  }

  return null;
}
