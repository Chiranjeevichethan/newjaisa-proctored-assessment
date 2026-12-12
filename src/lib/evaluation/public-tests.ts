import {
  outputsMatch,
  type CandidateQuestion,
  type EvaluationCaseStatus,
  type QuestionExample,
} from '@/domain/questions';
import type { SubmissionLanguage } from '@/domain/types';
import {
  createJudge0Client,
  readJudge0Config,
} from '@/lib/judge0/client';
import { getJudge0LanguageId } from '@/lib/judge0/languages';
import type { Judge0Client, Judge0RunResult } from '@/lib/judge0/types';
import { compareSqlResults } from '@/lib/sql/compare';
import { executeIsolatedSql } from '@/lib/sql/executor';

export interface PublicTestCaseResult {
  readonly position: number;
  readonly input: string;
  readonly expectedOutput: string;
  readonly actualOutput: string;
  readonly status: EvaluationCaseStatus;
  readonly stderr: string;
  readonly compileOutput: string;
  readonly runtimeMs: number | null;
  readonly memoryKb: number | null;
  readonly message: string | null;
}

export interface PublicTestSummary {
  readonly passedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly cases: readonly PublicTestCaseResult[];
}

export interface EvaluatePublicExamplesInput {
  readonly examples: readonly QuestionExample[];
  readonly language: SubmissionLanguage;
  readonly sourceCode: string;
  readonly question: Pick<CandidateQuestion, 'sqlSchema' | 'sqlSampleData'> | null;
  readonly judge0?: Judge0Client;
  readonly env?: Record<string, string | undefined>;
}

function emptyOutputMessage(
  actualOutput: string,
  expectedOutput: string
): string | null {
  if (actualOutput.trim().length === 0 && expectedOutput.trim().length > 0) {
    return 'Program produced no stdout output.';
  }
  return null;
}

function evaluateSingleJudge0Example(
  example: QuestionExample,
  position: number,
  run: Judge0RunResult
): PublicTestCaseResult {
  if (run.status === 'compile_error') {
    return {
      position,
      input: example.input,
      expectedOutput: example.output,
      actualOutput: run.stdout,
      status: 'compile_error',
      stderr: run.stderr,
      compileOutput: run.compileOutput,
      runtimeMs: run.timeMs,
      memoryKb: run.memoryKb,
      message: run.message ?? 'Compilation failed.',
    };
  }

  if (run.status === 'runtime_error') {
    return {
      position,
      input: example.input,
      expectedOutput: example.output,
      actualOutput: run.stdout,
      status: 'runtime_error',
      stderr: run.stderr,
      compileOutput: run.compileOutput,
      runtimeMs: run.timeMs,
      memoryKb: run.memoryKb,
      message: run.message ?? 'Runtime error.',
    };
  }

  if (run.status === 'timeout') {
    return {
      position,
      input: example.input,
      expectedOutput: example.output,
      actualOutput: run.stdout,
      status: 'timeout',
      stderr: run.stderr,
      compileOutput: run.compileOutput,
      runtimeMs: run.timeMs,
      memoryKb: run.memoryKb,
      message: run.message ?? 'Time limit exceeded.',
    };
  }

  if (run.status === 'provider_error') {
    return {
      position,
      input: example.input,
      expectedOutput: example.output,
      actualOutput: run.stdout,
      status: 'provider_error',
      stderr: run.stderr,
      compileOutput: run.compileOutput,
      runtimeMs: run.timeMs,
      memoryKb: run.memoryKb,
      message: run.message ?? 'Execution provider error.',
    };
  }

  const matched = outputsMatch(run.stdout, example.output);
  return {
    position,
    input: example.input,
    expectedOutput: example.output,
    actualOutput: run.stdout,
    status: matched ? 'passed' : 'wrong_answer',
    stderr: run.stderr,
    compileOutput: run.compileOutput,
    runtimeMs: run.timeMs,
    memoryKb: run.memoryKb,
    message: matched
      ? null
      : (emptyOutputMessage(run.stdout, example.output) ??
        'Actual output did not match expected output.'),
  };
}

/**
 * Evaluates all public/sample test cases for a question using the same
 * SQLite / Judge0 execution engines and output comparison helpers used for
 * hidden evaluation.
 */
export async function evaluatePublicExamples(
  input: EvaluatePublicExamplesInput
): Promise<{ summary: PublicTestSummary; firstRun: Judge0RunResult | null }> {
  const { examples, language, sourceCode, question } = input;

  if (examples.length === 0) {
    return {
      summary: { passedCount: 0, failedCount: 0, totalCount: 0, cases: [] },
      firstRun: null,
    };
  }

  if (language === 'sql') {
    let firstRun: Judge0RunResult | null = null;
    const cases: PublicTestCaseResult[] = examples.map((example, index) => {
      const outcome = executeIsolatedSql({
        schemaSql: question?.sqlSchema ?? '',
        seedSql:
          example.input.trim().length > 0
            ? example.input
            : (question?.sqlSampleData ?? ''),
        candidateSql: sourceCode,
      });

      if (index === 0) {
        firstRun = outcome.run;
      }

      if (outcome.run.status !== 'accepted' || outcome.table === null) {
        return {
          position: index + 1,
          input: example.input,
          expectedOutput: example.output,
          actualOutput: outcome.run.stdout,
          status: 'runtime_error',
          stderr: outcome.run.stderr,
          compileOutput: '',
          runtimeMs: outcome.run.timeMs,
          memoryKb: null,
          message: outcome.run.message ?? 'SQL execution failed.',
        };
      }

      const matched = compareSqlResults(outcome.table, example.output);
      return {
        position: index + 1,
        input: example.input,
        expectedOutput: example.output,
        actualOutput: outcome.run.stdout,
        status: matched ? 'passed' : 'wrong_answer',
        stderr: outcome.run.stderr,
        compileOutput: '',
        runtimeMs: outcome.run.timeMs,
        memoryKb: null,
        message: matched
          ? null
          : (emptyOutputMessage(outcome.run.stdout, example.output) ??
            'Query result did not match expected output.'),
      };
    });

    const passedCount = cases.filter((c) => c.status === 'passed').length;
    return {
      summary: {
        passedCount,
        failedCount: cases.length - passedCount,
        totalCount: cases.length,
        cases,
      },
      firstRun,
    };
  }

  const config = readJudge0Config(input.env ?? process.env);
  const judge0 =
    input.judge0 ?? (config === null ? null : createJudge0Client(config));

  if (judge0 === null) {
    const cases: PublicTestCaseResult[] = examples.map((example, index) => ({
      position: index + 1,
      input: example.input,
      expectedOutput: example.output,
      actualOutput: '',
      status: 'provider_error',
      stderr: '',
      compileOutput: '',
      runtimeMs: null,
      memoryKb: null,
      message: 'Code execution is not configured on this server.',
    }));
    return {
      summary: {
        passedCount: 0,
        failedCount: cases.length,
        totalCount: cases.length,
        cases,
      },
      firstRun: null,
    };
  }

  const languageId = getJudge0LanguageId(language);
  const cases: PublicTestCaseResult[] = [];
  let firstRun: Judge0RunResult | null = null;

  for (let index = 0; index < examples.length; index += 1) {
    const example = examples[index]!;
    const run = await judge0.run({
      sourceCode,
      language,
      languageId,
      stdin: example.input,
    });

    if (index === 0) {
      firstRun = run;
    }

    const caseResult = evaluateSingleJudge0Example(example, index + 1, run);
    cases.push(caseResult);

    if (
      run.status === 'compile_error' ||
      run.status === 'provider_error'
    ) {
      for (let rem = index + 1; rem < examples.length; rem += 1) {
        const remaining = examples[rem]!;
        cases.push({
          position: rem + 1,
          input: remaining.input,
          expectedOutput: remaining.output,
          actualOutput: '',
          status: 'skipped',
          stderr: '',
          compileOutput: '',
          runtimeMs: null,
          memoryKb: null,
          message:
            run.status === 'compile_error'
              ? 'Skipped due to compilation error.'
              : 'Skipped due to execution provider error.',
        });
      }
      break;
    }
  }

  const passedCount = cases.filter((c) => c.status === 'passed').length;
  return {
    summary: {
      passedCount,
      failedCount: cases.length - passedCount,
      totalCount: cases.length,
      cases,
    },
    firstRun,
  };
}
