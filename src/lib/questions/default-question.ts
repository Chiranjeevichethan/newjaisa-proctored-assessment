import { LANGUAGE_CONFIGS } from '@/lib/assessment/languages';
import { ASSESSMENT_QUESTION } from '@/lib/assessment/question';
import { PROGRAMMING_LANGUAGES } from '@/domain/constants';
import type { CandidateQuestion } from '@/domain/questions';
import type { QuestionInput } from './validation';

export const DEFAULT_QUESTION_ID = 'question-default';
export const DEFAULT_QUESTION_VERSION_ID = 'question-version-default';

/**
 * The application ships with one published question so a candidate can start
 * before a recruiter creates another one. The visible example is also the
 * hidden test, so the demo can be evaluated.
 */
export const DEFAULT_QUESTION_INPUT: QuestionInput = {
  title: ASSESSMENT_QUESTION.title,
  description: ASSESSMENT_QUESTION.summary,
  difficulty: 'medium',
  constraints: [...ASSESSMENT_QUESTION.requirements],
  timeLimitSeconds: 15 * 60,
  languages: [...PROGRAMMING_LANGUAGES],
  starterCode: Object.fromEntries(
    PROGRAMMING_LANGUAGES.map((language) => [
      language,
      LANGUAGE_CONFIGS[language].starterCode,
    ])
  ),
  examples: [
    {
      input: ASSESSMENT_QUESTION.example.input,
      output: ASSESSMENT_QUESTION.example.output,
    },
  ],
  hiddenTestCases: [
    {
      input: ASSESSMENT_QUESTION.example.input,
      expectedOutput: ASSESSMENT_QUESTION.example.output,
    },
  ],
};

/** Used only when the question bank has no published question at all. */
export function legacyCandidateQuestion(): CandidateQuestion {
  return {
    questionId: 'question-legacy',
    versionId: 'question-version-legacy',
    versionNumber: 1,
    title: DEFAULT_QUESTION_INPUT.title,
    description: DEFAULT_QUESTION_INPUT.description,
    difficulty: DEFAULT_QUESTION_INPUT.difficulty,
    constraints: DEFAULT_QUESTION_INPUT.constraints,
    timeLimitSeconds: DEFAULT_QUESTION_INPUT.timeLimitSeconds,
    languages: DEFAULT_QUESTION_INPUT.languages,
    starterCode: DEFAULT_QUESTION_INPUT.starterCode,
    examples: DEFAULT_QUESTION_INPUT.examples.map((example) => ({
      input: example.input,
      output: example.output,
    })),
  };
}
