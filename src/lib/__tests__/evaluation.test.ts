import { describe, it, expect } from 'vitest';
import { outputsMatch } from '@/domain/questions';
import { evaluateCode } from '../evaluation/evaluate';
import type { Judge0Client, Judge0RunResult } from '../judge0/types';

const TESTS = [
  { position: 1, input: '1 2', expectedOutput: '3' },
  { position: 2, input: '2 2', expectedOutput: '4' },
];

function accepted(stdout: string): Judge0RunResult {
  return {
    status: 'accepted',
    statusId: 3,
    stdout,
    stderr: '',
    compileOutput: '',
    timeMs: 10,
    memoryKb: 1000,
    message: null,
  };
}

function clientFrom(results: Judge0RunResult[]): Judge0Client {
  let index = 0;

  return {
    async run() {
      const result = results[index];
      index += 1;

      return (
        result ?? {
          status: 'provider_error',
          statusId: null,
          stdout: '',
          stderr: '',
          compileOutput: '',
          timeMs: null,
          memoryKb: null,
          message: 'No more mock results.',
        }
      );
    },
  };
}

describe('normaliseProgramOutput', () => {
  it('ignores line endings, trailing spaces and trailing blank lines', () => {
    expect(outputsMatch('3\r\n', '3')).toBe(true);
    expect(outputsMatch('a  \nb\t\n\n', 'a\nb')).toBe(true);
    expect(outputsMatch('  a\nb', 'a\nb')).toBe(true);
  });

  it('keeps meaningful differences', () => {
    expect(outputsMatch('3', '4')).toBe(false);
    expect(outputsMatch('A', 'a')).toBe(false);
    expect(outputsMatch('a b', 'a  b')).toBe(false);
  });
});

describe('evaluateCode', () => {
  it('passes when every hidden output matches', async () => {
    const outcome = await evaluateCode({
      testCases: TESTS,
      language: 'python',
      languageId: 71,
      sourceCode: 'print(a + b)',
      judge0: clientFrom([accepted('3\n'), accepted('4\n')]),
    });

    expect(outcome).toMatchObject({
      status: 'completed',
      verdict: 'passed',
      passedCount: 2,
      failedCount: 0,
      totalCount: 2,
    });
  });

  it('marks a wrong answer', async () => {
    const outcome = await evaluateCode({
      testCases: TESTS,
      language: 'python',
      languageId: 71,
      sourceCode: 'print(0)',
      judge0: clientFrom([accepted('3'), accepted('0')]),
    });

    expect(outcome.status).toBe('completed');
    expect(outcome.verdict).toBe('failed');
    expect(outcome.passedCount).toBe(1);
    expect(outcome.failedCount).toBe(1);
    expect(outcome.cases[1]?.status).toBe('wrong_answer');
  });

  it('stops on a compilation error and skips the rest', async () => {
    const outcome = await evaluateCode({
      testCases: TESTS,
      language: 'c',
      languageId: 50,
      sourceCode: 'broken',
      judge0: clientFrom([
        {
          status: 'compile_error',
          statusId: 6,
          stdout: '',
          stderr: '',
          compileOutput: 'error',
          timeMs: null,
          memoryKb: null,
          message: 'Compilation failed.',
        },
      ]),
    });

    expect(outcome).toMatchObject({
      status: 'completed',
      verdict: 'compile_error',
      passedCount: 0,
      failedCount: 2,
    });
    expect(outcome.cases.map((entry) => entry.status)).toEqual([
      'compile_error',
      'skipped',
    ]);
  });

  it('marks runtime errors and timeouts as failed cases', async () => {
    const runtime = await evaluateCode({
      testCases: TESTS,
      language: 'javascript',
      languageId: 63,
      sourceCode: 'throw new Error()',
      judge0: clientFrom([
        {
          status: 'runtime_error',
          statusId: 11,
          stdout: '',
          stderr: 'boom',
          compileOutput: '',
          timeMs: 5,
          memoryKb: 900,
          message: 'boom',
        },
        {
          status: 'timeout',
          statusId: 5,
          stdout: '',
          stderr: '',
          compileOutput: '',
          timeMs: 5_000,
          memoryKb: 900,
          message: 'timeout',
        },
      ]),
    });

    expect(runtime.verdict).toBe('runtime_error');
    expect(runtime.cases[0]?.status).toBe('runtime_error');
    expect(runtime.cases[1]?.status).toBe('timeout');
    expect(runtime.failedCount).toBe(2);
  });

  it('reports an incomplete evaluation when the provider fails', async () => {
    const outcome = await evaluateCode({
      testCases: TESTS,
      language: 'java',
      languageId: 62,
      sourceCode: 'class Main {}',
      judge0: clientFrom([
        {
          status: 'provider_error',
          statusId: null,
          stdout: '',
          stderr: '',
          compileOutput: '',
          timeMs: null,
          memoryKb: null,
          message: 'Provider offline.',
        },
      ]),
    });

    expect(outcome.status).toBe('incomplete');
    expect(outcome.verdict).toBe('provider_error');
    expect(outcome.message).toContain('offline');
    expect(outcome.cases[1]?.status).toBe('skipped');
  });

  it('stops when the total budget is spent', async () => {
    let tick = 0;
    const outcome = await evaluateCode({
      testCases: TESTS,
      language: 'python',
      languageId: 71,
      sourceCode: 'x',
      judge0: clientFrom([]),
      totalBudgetMs: 50,
      nowMs: () => {
        tick += 1;
        return tick * 100;
      },
    });

    expect(outcome.status).toBe('incomplete');
    expect(outcome.verdict).toBe('timeout');
    expect(outcome.cases.every((entry) => entry.status === 'skipped')).toBe(
      true
    );
  });

  it('returns no verdict when there are no hidden tests', async () => {
    const outcome = await evaluateCode({
      testCases: [],
      language: 'python',
      languageId: 71,
      sourceCode: 'x',
      judge0: clientFrom([]),
    });

    expect(outcome).toMatchObject({
      status: 'completed',
      verdict: null,
      totalCount: 0,
    });
  });
});
