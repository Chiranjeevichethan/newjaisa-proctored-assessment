import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type {
  Evaluation,
  EvaluationCaseResult,
  EvaluationCaseStatus,
  EvaluationOutcome,
  EvaluationStatus,
  EvaluationVerdict,
} from '@/domain/questions';

export interface SaveEvaluationInput {
  readonly submissionId: string;
  readonly outcome: EvaluationOutcome;
  readonly createdAt: string;
}

export interface EvaluationRepository {
  findBySubmissionId(submissionId: string): Evaluation | null;
  /**
   * Stores one evaluation per submission. A second call for the same
   * submission keeps the first result and returns it.
   */
  saveIfAbsent(input: SaveEvaluationInput): Evaluation;
  submissionExists(submissionId: string): boolean;
}

interface EvaluationRow {
  readonly id: string;
  readonly submission_id: string;
  readonly status: string;
  readonly verdict: string | null;
  readonly passed_count: number;
  readonly failed_count: number;
  readonly total_count: number;
  readonly message: string | null;
  readonly created_at: string;
  readonly completed_at: string | null;
}

interface CaseRow {
  readonly position: number;
  readonly status: string;
  readonly runtime_ms: number | null;
  readonly memory_kb: number | null;
}

export function createEvaluationRepository(
  database: Database.Database
): EvaluationRepository {
  const insertEvaluation = database.prepare(`
    INSERT OR IGNORE INTO evaluations (
      id, submission_id, status, verdict, passed_count, failed_count,
      total_count, message, created_at, completed_at
    ) VALUES (
      @id, @submissionId, @status, @verdict, @passedCount, @failedCount,
      @totalCount, @message, @createdAt, @completedAt
    )
  `);

  const insertCase = database.prepare(`
    INSERT INTO evaluation_cases (
      id, evaluation_id, position, status, runtime_ms, memory_kb
    ) VALUES (
      @id, @evaluationId, @position, @status, @runtimeMs, @memoryKb
    )
  `);

  const selectEvaluation = database.prepare(`
    SELECT id, submission_id, status, verdict, passed_count, failed_count,
           total_count, message, created_at, completed_at
    FROM evaluations
    WHERE submission_id = ?
  `);

  const selectCases = database.prepare(`
    SELECT position, status, runtime_ms, memory_kb
    FROM evaluation_cases
    WHERE evaluation_id = ?
    ORDER BY position ASC
  `);

  const selectSubmission = database.prepare(
    'SELECT id FROM submissions WHERE id = ?'
  );

  function readEvaluation(submissionId: string): Evaluation | null {
    const row = selectEvaluation.get(submissionId) as
      | EvaluationRow
      | undefined;

    if (row === undefined) {
      return null;
    }

    const cases: EvaluationCaseResult[] = (
      selectCases.all(row.id) as CaseRow[]
    ).map((caseRow) => ({
      position: caseRow.position,
      status: caseRow.status as EvaluationCaseStatus,
      runtimeMs: caseRow.runtime_ms,
      memoryKb: caseRow.memory_kb,
    }));

    return {
      id: row.id,
      submissionId: row.submission_id,
      status: row.status as EvaluationStatus,
      verdict: row.verdict as EvaluationVerdict | null,
      passedCount: row.passed_count,
      failedCount: row.failed_count,
      totalCount: row.total_count,
      message: row.message,
      createdAt: row.created_at,
      completedAt: row.completed_at,
      cases,
    };
  }

  const saveEvaluation = database.transaction((input: SaveEvaluationInput) => {
    const existing = readEvaluation(input.submissionId);

    if (existing !== null) {
      return existing;
    }

    const { outcome } = input;
    const evaluationId = randomUUID();
    const completedAt = input.createdAt;

    insertEvaluation.run({
      id: evaluationId,
      submissionId: input.submissionId,
      status: outcome.status,
      verdict: outcome.verdict,
      passedCount: outcome.passedCount,
      failedCount: outcome.failedCount,
      totalCount: outcome.totalCount,
      message: outcome.message,
      createdAt: input.createdAt,
      completedAt,
    });

    for (const caseResult of outcome.cases) {
      insertCase.run({
        id: randomUUID(),
        evaluationId,
        position: caseResult.position,
        status: caseResult.status,
        runtimeMs: caseResult.runtimeMs,
        memoryKb: caseResult.memoryKb,
      });
    }

    const stored = readEvaluation(input.submissionId);

    if (stored === null) {
      throw new Error('Evaluation was not found after insert');
    }

    return stored;
  });

  return {
    findBySubmissionId(submissionId) {
      return readEvaluation(submissionId);
    },

    saveIfAbsent(input) {
      return saveEvaluation(input);
    },

    submissionExists(submissionId) {
      return selectSubmission.get(submissionId) !== undefined;
    },
  };
}
