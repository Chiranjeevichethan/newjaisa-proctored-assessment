import {
  outputsMatch,
  type EvaluationCaseResult,
  type EvaluationCaseStatus,
  type EvaluationOutcome,
  type EvaluationVerdict,
  type QuestionTestCase,
} from '@/domain/questions';
import type { SubmissionLanguage } from '@/domain/types';
import type { Judge0Client, Judge0RunResult } from '@/lib/judge0/types';

export interface EvaluateCodeInput {
  readonly testCases: readonly QuestionTestCase[];
  readonly language: SubmissionLanguage;
  readonly languageId: number;
  readonly sourceCode: string;
  readonly judge0: Judge0Client;
  /** Total time for every test, not for one call. */
  readonly totalBudgetMs?: number;
  readonly nowMs?: () => number;
}

const DEFAULT_TOTAL_BUDGET_MS = 60_000;

function toCaseStatus(result: Judge0RunResult): EvaluationCaseStatus {
  switch (result.status) {
    case 'compile_error':
      return 'compile_error';
    case 'runtime_error':
      return 'runtime_error';
    case 'timeout':
      return 'timeout';
    case 'provider_error':
      return 'provider_error';
    case 'wrong_answer':
      return 'wrong_answer';
    case 'accepted':
      return 'passed';
  }
}

function caseResult(
  testCase: QuestionTestCase,
  status: EvaluationCaseStatus,
  run: Judge0RunResult | null
): EvaluationCaseResult {
  return {
    position: testCase.position,
    status,
    runtimeMs: run?.timeMs ?? null,
    memoryKb: run?.memoryKb ?? null,
  };
}

function skippedCases(
  testCases: readonly QuestionTestCase[],
  fromIndex: number
): EvaluationCaseResult[] {
  return testCases.slice(fromIndex).map((testCase) =>
    caseResult(testCase, 'skipped', null)
  );
}

function finalVerdict(
  cases: readonly EvaluationCaseResult[],
  incomplete: boolean
): EvaluationVerdict | null {
  if (incomplete) {
    return 'provider_error';
  }

  if (cases.length === 0) {
    return null;
  }

  if (cases.every((entry) => entry.status === 'passed')) {
    return 'passed';
  }

  if (cases.some((entry) => entry.status === 'compile_error')) {
    return 'compile_error';
  }

  if (cases.some((entry) => entry.status === 'runtime_error')) {
    return 'runtime_error';
  }

  if (cases.some((entry) => entry.status === 'timeout')) {
    return 'timeout';
  }

  return 'failed';
}

/**
 * Runs submitted code against hidden tests. It only reads the code and the
 * test data; the stored submission is never changed. A provider failure stops
 * the run and is reported as incomplete, never as a correct solution.
 */
export async function evaluateCode(
  input: EvaluateCodeInput
): Promise<EvaluationOutcome> {
  const budgetMs = input.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS;
  const nowMs = input.nowMs ?? (() => Date.now());
  const startedAt = nowMs();
  const cases: EvaluationCaseResult[] = [];

  for (const [index, testCase] of input.testCases.entries()) {
    if (nowMs() - startedAt > budgetMs) {
      cases.push(...skippedCases(input.testCases, index));

      return {
        status: 'incomplete',
        verdict: 'timeout',
        passedCount: cases.filter((entry) => entry.status === 'passed').length,
        failedCount: cases.filter((entry) => entry.status !== 'passed').length,
        totalCount: input.testCases.length,
        message: 'Evaluation ran out of time before every test finished.',
        cases,
      };
    }

    const run = await input.judge0.run({
      sourceCode: input.sourceCode,
      language: input.language,
      languageId: input.languageId,
      stdin: testCase.input,
    });

    if (run.status === 'provider_error') {
      cases.push(caseResult(testCase, 'provider_error', run));
      cases.push(...skippedCases(input.testCases, index + 1));

      return {
        status: 'incomplete',
        verdict: 'provider_error',
        passedCount: cases.filter((entry) => entry.status === 'passed').length,
        failedCount: cases.filter((entry) => entry.status !== 'passed').length,
        totalCount: input.testCases.length,
        message:
          run.message ?? 'The code provider failed during evaluation.',
        cases,
      };
    }

    if (run.status === 'compile_error') {
      cases.push(caseResult(testCase, 'compile_error', run));
      cases.push(...skippedCases(input.testCases, index + 1));

      return {
        status: 'completed',
        verdict: 'compile_error',
        passedCount: 0,
        failedCount: input.testCases.length,
        totalCount: input.testCases.length,
        message: run.message ?? 'Compilation failed.',
        cases,
      };
    }

    const passed =
      run.status === 'accepted' &&
      outputsMatch(run.stdout, testCase.expectedOutput);

    cases.push(
      caseResult(
        testCase,
        passed
          ? 'passed'
          : run.status === 'accepted'
            ? 'wrong_answer'
            : toCaseStatus(run),
        run
      )
    );
  }

  const passedCount = cases.filter((entry) => entry.status === 'passed').length;
  const failedCount = cases.length - passedCount;
  const verdict = finalVerdict(cases, false);

  return {
    status: 'completed',
    verdict,
    passedCount,
    failedCount,
    totalCount: cases.length,
    message:
      verdict === 'passed'
        ? 'Every hidden test passed.'
        : verdict === 'failed'
          ? 'The output did not match every hidden test.'
          : null,
    cases,
  };
}
