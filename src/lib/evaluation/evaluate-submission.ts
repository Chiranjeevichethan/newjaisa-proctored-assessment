import type Database from 'better-sqlite3';
import { createEvaluationRepository } from '@/db/repositories/evaluation-repository';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import type { Evaluation } from '@/domain/questions';
import type { Submission } from '@/domain/types';
import {
  createJudge0Client,
  readJudge0Config,
} from '@/lib/judge0/client';
import { getJudge0LanguageId } from '@/lib/judge0/languages';
import type { Judge0Client } from '@/lib/judge0/types';
import { compareSqlResults } from '@/lib/sql/compare';
import { executeIsolatedSql } from '@/lib/sql/executor';
import { evaluateCode } from './evaluate';

export interface EvaluateStoredSubmissionInput {
  readonly database: Database.Database;
  readonly submission: Submission;
  /** Test-only injection. Production builds the client from the environment. */
  readonly judge0?: Judge0Client;
  readonly now?: string;
  readonly env?: Record<string, string | undefined>;
}

function notEvaluated(
  database: Database.Database,
  submission: Submission,
  message: string,
  now: string,
  status: 'completed' | 'incomplete' = 'completed'
): Evaluation {
  return createEvaluationRepository(database).saveIfAbsent({
    submissionId: submission.id,
    createdAt: now,
    outcome: {
      status,
      verdict: null,
      passedCount: 0,
      failedCount: 0,
      totalCount: 0,
      message,
      cases: [],
    },
  });
}

/**
 * Evaluates one stored submission against the hidden tests of the question
 * version that the session was given. The submission code is read once and is
 * never changed. Every failure mode is stored instead of being hidden.
 */
export async function evaluateStoredSubmission(
  input: EvaluateStoredSubmissionInput
): Promise<Evaluation> {
  const { database, submission } = input;
  const now = input.now ?? new Date().toISOString();
  const repository = createEvaluationRepository(database);
  const existing = repository.findBySubmissionId(submission.id);

  if (existing !== null) {
    return existing;
  }

  const session = database
    .prepare('SELECT question_version_id FROM sessions WHERE id = ?')
    .get(submission.sessionId) as
    | { question_version_id: string | null }
    | undefined;

  if (session?.question_version_id == null) {
    return notEvaluated(
      database,
      submission,
      'No question version was assigned to this session.',
      now
    );
  }

  const question = createQuestionRepository(database).findVersionById(
    session.question_version_id
  );

  if (question === null) {
    return notEvaluated(
      database,
      submission,
      'The assigned question version no longer exists.',
      now
    );
  }

  if (question.hiddenTestCases.length === 0) {
    return notEvaluated(
      database,
      submission,
      'This question has no hidden test cases.',
      now
    );
  }

  if (!question.languages.includes(submission.language)) {
    return notEvaluated(
      database,
      submission,
      'The submitted language is not offered by this question.',
      now
    );
  }

  if (submission.language === 'sql') {
    const cases = question.hiddenTestCases.map((testCase) => {
      const outcome = executeIsolatedSql({
        schemaSql: question.sqlSchema ?? '',
        seedSql:
          testCase.input.trim().length > 0
            ? testCase.input
            : (question.sqlSampleData ?? ''),
        candidateSql: submission.code,
      });

      if (outcome.run.status !== 'accepted' || outcome.table === null) {
        return {
          position: testCase.position,
          status: 'runtime_error' as const,
          runtimeMs: outcome.run.timeMs,
          memoryKb: null,
        };
      }

      const matched = compareSqlResults(outcome.table, testCase.expectedOutput);
      return {
        position: testCase.position,
        status: matched ? ('passed' as const) : ('wrong_answer' as const),
        runtimeMs: outcome.run.timeMs,
        memoryKb: null,
      };
    });

    const passedCount = cases.filter((c) => c.status === 'passed').length;
    const failedCount = cases.length - passedCount;
    const hasError = cases.some((c) => c.status === 'runtime_error');
    const verdict =
      passedCount === cases.length
        ? ('passed' as const)
        : hasError
          ? ('runtime_error' as const)
          : ('failed' as const);

    return repository.saveIfAbsent({
      submissionId: submission.id,
      createdAt: now,
      outcome: {
        status: 'completed',
        verdict,
        passedCount,
        failedCount,
        totalCount: cases.length,
        message:
          verdict === 'passed'
            ? 'Every hidden SQL test passed.'
            : verdict === 'runtime_error'
              ? 'SQL execution stopped with an error.'
              : 'The query result did not match every hidden test.',
        cases,
      },
    });
  }

  const config = readJudge0Config(input.env ?? process.env);

  if (config === null && input.judge0 === undefined) {
    return notEvaluated(
      database,
      submission,
      'Code execution is not configured on the server.',
      now,
      'incomplete'
    );
  }

  const judge0 =
    input.judge0 ?? createJudge0Client(config as NonNullable<typeof config>);

  try {
    const outcome = await evaluateCode({
      testCases: question.hiddenTestCases,
      language: submission.language,
      languageId: getJudge0LanguageId(submission.language),
      sourceCode: submission.code,
      judge0,
    });

    return repository.saveIfAbsent({
      submissionId: submission.id,
      createdAt: now,
      outcome,
    });
  } catch (error) {
    // Never log code, test data or credentials.
    console.error(
      'Code evaluation failed',
      error instanceof Error ? error.name : 'unknown error'
    );

    return repository.saveIfAbsent({
      submissionId: submission.id,
      createdAt: now,
      outcome: {
        status: 'incomplete',
        verdict: 'provider_error',
        passedCount: 0,
        failedCount: question.hiddenTestCases.length,
        totalCount: question.hiddenTestCases.length,
        message: 'Evaluation did not complete.',
        cases: [],
      },
    });
  }
}
