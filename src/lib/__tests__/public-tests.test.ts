import { describe, expect, it, vi } from 'vitest';
import { evaluatePublicExamples } from '../evaluation/public-tests';
import type { Judge0Client } from '../judge0/types';

describe('evaluatePublicExamples', () => {
  it('evaluates SQL public examples against isolated SQLite and catches wrong/empty output', async () => {
    const examples = [
      {
        input: "INSERT INTO items VALUES (1, 'Pen');",
        output: '[{"name":"Pen"}]',
      },
      {
        input: "INSERT INTO items VALUES (2, 'Book');",
        output: '[{"name":"Book"}]',
      },
    ];

    const passing = await evaluatePublicExamples({
      examples,
      language: 'sql',
      sourceCode: 'SELECT name FROM items;',
      question: {
        sqlSchema: 'CREATE TABLE items (id INTEGER, name TEXT);',
        sqlSampleData: '',
      },
    });

    expect(passing.summary.passedCount).toBe(2);
    expect(passing.summary.failedCount).toBe(0);
    expect(passing.summary.totalCount).toBe(2);

    const failing = await evaluatePublicExamples({
      examples,
      language: 'sql',
      sourceCode: 'SELECT name FROM items WHERE id = -1;',
      question: {
        sqlSchema: 'CREATE TABLE items (id INTEGER, name TEXT);',
        sqlSampleData: '',
      },
    });

    expect(failing.summary.passedCount).toBe(0);
    expect(failing.summary.failedCount).toBe(2);
    expect(failing.summary.cases[0]?.status).toBe('wrong_answer');
  });

  it('marks empty stdout as wrong_answer with a helpful message instead of passing', async () => {
    const mockJudge0: Judge0Client = {
      run: vi.fn().mockResolvedValue({
        status: 'accepted',
        statusId: 3,
        stdout: '',
        stderr: '',
        compileOutput: '',
        timeMs: 10,
        memoryKb: 512,
        message: null,
      }),
    };

    const outcome = await evaluatePublicExamples({
      examples: [{ input: '1 2', output: '3' }],
      language: 'python',
      sourceCode: 'x = 1 + 2',
      question: null,
      judge0: mockJudge0,
    });

    expect(outcome.summary.passedCount).toBe(0);
    expect(outcome.summary.failedCount).toBe(1);
    expect(outcome.summary.cases[0]?.status).toBe('wrong_answer');
    expect(outcome.summary.cases[0]?.message).toContain('no stdout');
  });

  it('stops on compile_error and marks remaining public tests as skipped', async () => {
    const runSpy = vi.fn().mockResolvedValue({
      status: 'compile_error',
      statusId: 6,
      stdout: '',
      stderr: '',
      compileOutput: 'error: expected ;',
      timeMs: null,
      memoryKb: null,
      message: 'Compilation failed.',
    });

    const outcome = await evaluatePublicExamples({
      examples: [
        { input: '1', output: '1' },
        { input: '2', output: '2' },
      ],
      language: 'c',
      sourceCode: 'int main() { return 0 }',
      question: null,
      judge0: { run: runSpy },
    });

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(outcome.summary.passedCount).toBe(0);
    expect(outcome.summary.failedCount).toBe(2);
    expect(outcome.summary.cases[0]?.status).toBe('compile_error');
    expect(outcome.summary.cases[1]?.status).toBe('skipped');
  });
});
