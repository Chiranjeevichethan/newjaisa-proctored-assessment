import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../schema';
import { createSessionRepository } from '../repositories/session-repository';
import { createSubmissionRepository } from '../repositories/submission-repository';
import { createEvaluationRepository } from '../repositories/evaluation-repository';
import { createQuestionRepository } from '../repositories/question-repository';
import { DEFAULT_QUESTION_VERSION_ID } from '@/lib/questions/default-question';
import { ASSESSMENT_QUESTION } from '@/lib/assessment/question';
import { evaluateStoredSubmission } from '@/lib/evaluation/evaluate-submission';
import type { Judge0Client } from '@/lib/judge0/types';
import type { SubmissionLanguage } from '@/domain/types';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';

function acceptingClient(stdout: string): Judge0Client {
  return {
    async run() {
      return {
        status: 'accepted',
        statusId: 3,
        stdout,
        stderr: '',
        compileOutput: '',
        timeMs: 12,
        memoryKb: 900,
        message: null,
      };
    },
  };
}

describe('evaluateStoredSubmission', () => {
  let database: Database.Database;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
  });

  afterEach(() => {
    database.close();
  });

  function createSubmission(
    options: {
      questionVersionId?: string;
      language?: SubmissionLanguage;
      code?: string;
    } = {}
  ) {
    const sessionId = randomUUID();

    createSessionRepository(database).create({
      id: sessionId,
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      candidateTokenHash: 'a'.repeat(64),
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
      questionVersionId: options.questionVersionId ?? DEFAULT_QUESTION_VERSION_ID,
    });

    return createSubmissionRepository(database).createForSession({
      id: randomUUID(),
      sessionId,
      code: options.code ?? 'function summariseSales() { return {}; }',
      language: options.language ?? 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });
  }

  it('stores results separately from the submission', async () => {
    const submission = createSubmission();
    const evaluation = await evaluateStoredSubmission({
      database,
      submission,
      judge0: acceptingClient(ASSESSMENT_QUESTION.example.output),
    });

    expect(evaluation).toMatchObject({
      submissionId: submission.id,
      status: 'completed',
      verdict: 'passed',
      passedCount: 1,
      failedCount: 0,
      totalCount: 1,
    });
    expect(evaluation.cases[0]).toMatchObject({
      position: 1,
      status: 'passed',
      runtimeMs: 12,
      memoryKb: 900,
    });
    expect(
      createSubmissionRepository(database).findBySessionId(
        submission.sessionId
      )?.code
    ).toBe(submission.code);
  });

  it('is idempotent for the same submission', async () => {
    const submission = createSubmission();
    const first = await evaluateStoredSubmission({
      database,
      submission,
      judge0: acceptingClient(ASSESSMENT_QUESTION.example.output),
    });
    const second = await evaluateStoredSubmission({
      database,
      submission,
      judge0: {
        async run() {
          throw new Error('must not run again');
        },
      },
    });

    expect(second.id).toBe(first.id);
    expect(
      createEvaluationRepository(database).findBySubmissionId(submission.id)
        ?.passedCount
    ).toBe(1);
  });

  it('stores an incomplete result when execution is not configured', async () => {
    const submission = createSubmission();
    const evaluation = await evaluateStoredSubmission({
      database,
      submission,
      env: {},
    });

    expect(evaluation.status).toBe('incomplete');
    expect(evaluation.verdict).toBeNull();
    expect(evaluation.message).toContain('not configured');

    const stored = createEvaluationRepository(database).findBySubmissionId(
      submission.id
    );

    expect(stored?.status).toBe('incomplete');
  });

  it('stores a record when the session has no question', async () => {
    const submission = createSubmission({ questionVersionId: 'missing-version' });
    const evaluation = await evaluateStoredSubmission({
      database,
      submission,
      judge0: acceptingClient('anything'),
    });

    expect(evaluation).toMatchObject({
      status: 'completed',
      verdict: null,
      totalCount: 0,
    });
    expect(evaluation.message).toContain('no longer exists');
  });

  it('refuses to evaluate a language the question does not offer', async () => {
    const question = createQuestionRepository(database).create({
      title: 'Python only',
      description: 'Print the sum.',
      difficulty: 'easy',
      constraints: [],
      timeLimitSeconds: 600,
      languages: ['python'],
      starterCode: {},
      examples: [{ input: '1 2', output: '3' }],
      hiddenTestCases: [{ input: '1 2', expectedOutput: '3' }],
    });
    const submission = createSubmission({
      questionVersionId: question.currentVersion.id,
      language: 'javascript',
    });
    const evaluation = await evaluateStoredSubmission({
      database,
      submission,
      judge0: acceptingClient('3'),
    });

    expect(evaluation.status).toBe('completed');
    expect(evaluation.verdict).toBeNull();
    expect(evaluation.message).toContain('not offered');
  });

  it('does not store hidden inputs or expected outputs in results', async () => {
    const submission = createSubmission();
    await evaluateStoredSubmission({
      database,
      submission,
      judge0: acceptingClient('wrong output'),
    });

    const stored = createEvaluationRepository(database).findBySubmissionId(
      submission.id
    );
    const text = JSON.stringify(stored);

    expect(text).not.toContain(ASSESSMENT_QUESTION.example.input);
    expect(text).not.toContain(ASSESSMENT_QUESTION.example.output);
    expect(stored?.cases[0]).not.toHaveProperty('input');
    expect(stored?.cases[0]).not.toHaveProperty('expectedOutput');
  });

  it('stores an incomplete result when the provider throws', async () => {
    const submission = createSubmission();
    const evaluation = await evaluateStoredSubmission({
      database,
      submission,
      judge0: {
        async run() {
          throw new Error('provider exploded');
        },
      },
    });

    expect(evaluation.status).toBe('incomplete');
    expect(evaluation.verdict).toBe('provider_error');
  });
});
