import type Database from 'better-sqlite3';
import type {
  ISODateString,
  Submission,
  SubmissionLanguage,
  SubmissionReason,
} from '@/domain/types';

export interface CreateSubmissionRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly code: string;
  readonly language: SubmissionLanguage;
  readonly reason: SubmissionReason;
  readonly submittedAt: ISODateString;
}

/** Raised when the session already has a submission. */
export class DuplicateSubmissionError extends Error {
  constructor() {
    super('This session already has a submission');
    this.name = 'DuplicateSubmissionError';
  }
}

export interface SubmissionRepository {
  findBySessionId(sessionId: string): Submission | null;
  /**
   * Inserts the final submission and closes the session in one transaction.
   * The unique `session_id` constraint is the last guard against a duplicate.
   */
  createForSession(record: CreateSubmissionRecord): Submission;
}

interface SubmissionRow {
  readonly id: string;
  readonly session_id: string;
  readonly code: string;
  readonly language: string;
  readonly submission_reason: string | null;
  readonly submitted_at: string;
}

function toSubmission(row: SubmissionRow): Submission {
  return {
    id: row.id,
    sessionId: row.session_id,
    code: row.code,
    language: row.language as SubmissionLanguage,
    reason: row.submission_reason as SubmissionReason | null,
    submittedAt: row.submitted_at,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string' &&
    (error as { code: string }).code.startsWith('SQLITE_CONSTRAINT')
  );
}

export function createSubmissionRepository(
  database: Database.Database
): SubmissionRepository {
  const insertSubmission = database.prepare(`
    INSERT INTO submissions (
      id,
      session_id,
      code,
      language,
      submission_reason,
      submitted_at
    ) VALUES (
      @id,
      @sessionId,
      @code,
      @language,
      @reason,
      @submittedAt
    )
  `);

  const closeSession = database.prepare(`
    UPDATE sessions
    SET status = 'submitted',
        submitted_at = @submittedAt
    WHERE id = @sessionId
  `);

  const selectSubmissionBySession = database.prepare(`
    SELECT id, session_id, code, language, submission_reason, submitted_at
    FROM submissions
    WHERE session_id = ?
  `);

  const finalizeSubmission = database.transaction(
    (record: CreateSubmissionRecord) => {
      try {
        insertSubmission.run({
          id: record.id,
          sessionId: record.sessionId,
          code: record.code,
          language: record.language,
          reason: record.reason,
          submittedAt: record.submittedAt,
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new DuplicateSubmissionError();
        }

        throw error;
      }

      closeSession.run({
        sessionId: record.sessionId,
        submittedAt: record.submittedAt,
      });
    }
  );

  return {
    findBySessionId(sessionId) {
      const row = selectSubmissionBySession.get(sessionId) as
        | SubmissionRow
        | undefined;

      return row === undefined ? null : toSubmission(row);
    },

    createForSession(record) {
      finalizeSubmission(record);

      const row = selectSubmissionBySession.get(record.sessionId) as
        | SubmissionRow
        | undefined;

      if (row === undefined) {
        throw new Error('Submission was not found after insert');
      }

      return toSubmission(row);
    },
  };
}
