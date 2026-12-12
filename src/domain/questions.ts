import type { SubmissionLanguage } from './types';

export const QUESTION_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;

export type QuestionDifficulty = (typeof QUESTION_DIFFICULTIES)[number];

/**
 * `draft` has never been published. `unpublished` was public before and keeps
 * its old versions assigned to existing sessions.
 */
export const QUESTION_STATUSES = ['draft', 'published', 'unpublished'] as const;

export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export interface QuestionExample {
  readonly input: string;
  readonly output: string;
}

/** A hidden test case. Never sent to a candidate browser. */
export interface QuestionTestCase {
  readonly position: number;
  readonly input: string;
  readonly expectedOutput: string;
}

export interface QuestionVersionContent {
  readonly title: string;
  readonly description: string;
  readonly difficulty: QuestionDifficulty;
  readonly topic?: string;
  readonly inputFormat?: string;
  readonly outputFormat?: string;
  readonly sqlSchema?: string;
  readonly sqlSampleData?: string;
  readonly constraints: readonly string[];
  readonly timeLimitSeconds: number;
  readonly languages: readonly SubmissionLanguage[];
  readonly starterCode: Partial<Record<SubmissionLanguage, string>>;
  readonly examples: readonly QuestionExample[];
}

export interface QuestionVersion extends QuestionVersionContent {
  readonly id: string;
  readonly questionId: string;
  readonly versionNumber: number;
  readonly createdAt: string;
}

/** A reviewer-facing question version that also has hidden test cases. */
export interface ReviewerQuestionVersion extends QuestionVersion {
  readonly hiddenTestCases: readonly QuestionTestCase[];
}

export interface QuestionSummary {
  readonly id: string;
  readonly status: QuestionStatus;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly title: string;
  readonly difficulty: QuestionDifficulty;
  readonly topic?: string;
  readonly languages: readonly SubmissionLanguage[];
  readonly exampleCount: number;
  readonly hiddenTestCount: number;
  readonly versionCount: number;
  readonly assignedSessionCount: number;
  readonly updatedAt: string;
}

/** The safe question view for a candidate. Hidden tests are not included. */
export interface CandidateQuestion extends QuestionVersionContent {
  readonly questionId: string;
  readonly versionId: string;
  readonly versionNumber: number;
}

/* -------------------------------------------------------------------------- */
/* Code evaluation                                                            */
/* -------------------------------------------------------------------------- */

export const EVALUATION_STATUSES = ['completed', 'incomplete'] as const;
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number];

export const EVALUATION_CASE_STATUSES = [
  'passed',
  'wrong_answer',
  'compile_error',
  'runtime_error',
  'timeout',
  'provider_error',
  'skipped',
] as const;
export type EvaluationCaseStatus =
  (typeof EVALUATION_CASE_STATUSES)[number];

export const EVALUATION_VERDICTS = [
  'passed',
  'failed',
  'compile_error',
  'runtime_error',
  'timeout',
  'provider_error',
] as const;
export type EvaluationVerdict = (typeof EVALUATION_VERDICTS)[number];

export interface EvaluationCaseResult {
  readonly position: number;
  readonly status: EvaluationCaseStatus;
  readonly runtimeMs: number | null;
  readonly memoryKb: number | null;
}

export interface Evaluation {
  readonly id: string;
  readonly submissionId: string;
  readonly status: EvaluationStatus;
  readonly verdict: EvaluationVerdict | null;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly message: string | null;
  readonly createdAt: string;
  readonly completedAt: string | null;
  readonly cases: readonly EvaluationCaseResult[];
}

export type EvaluationOutcome =
  | {
      readonly status: 'completed';
      /** NULL when there was nothing to evaluate. */
      readonly verdict: EvaluationVerdict | null;
      readonly passedCount: number;
      readonly failedCount: number;
      readonly totalCount: number;
      readonly message: string | null;
      readonly cases: readonly EvaluationCaseResult[];
    }
  | {
      readonly status: 'incomplete';
      readonly verdict: EvaluationVerdict | null;
      readonly passedCount: number;
      readonly failedCount: number;
      readonly totalCount: number;
      readonly message: string;
      readonly cases: readonly EvaluationCaseResult[];
    };

/**
 * Compares program output in a forgiving but still meaningful way: line
 * endings, trailing spaces on a line and trailing blank lines are ignored.
 */
export function normaliseProgramOutput(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .trim();
}

export function outputsMatch(actual: string, expected: string): boolean {
  return normaliseProgramOutput(actual) === normaliseProgramOutput(expected);
}
