import type Database from 'better-sqlite3';
import { normaliseLanguage } from '@/domain/languages';
import type {
  AssessmentSession,
  ISODateString,
  SessionStatus,
  SubmissionLanguage,
} from '@/domain/types';

/**
 * Data needed to insert a session. Timestamps come from the server, never from
 * the browser. Only the hash of the candidate token is stored.
 */
export interface CreateSessionRecord {
  readonly id: string;
  readonly candidateName: string;
  readonly candidateEmail: string;
  readonly candidateTokenHash: string;
  readonly startedAt: ISODateString;
  readonly expiresAt: ISODateString;
  /** The exact question version that this candidate must see. */
  readonly questionVersionId?: string;
}

/** The latest autosaved code of a session. */
export interface SessionDraft {
  readonly code: string;
  readonly language: SubmissionLanguage;
  readonly updatedAt: ISODateString;
}

export interface SessionRepository {
  create(record: CreateSessionRecord): AssessmentSession;
  findById(id: string): AssessmentSession | null;
  /** The stored token hash, used only to authenticate the candidate. */
  findTokenHashById(id: string): string | null;
  findDraft(id: string): SessionDraft | null;
  /** Saves the draft without touching the expiry or any other column. */
  saveDraft(
    id: string,
    code: string,
    language: SubmissionLanguage,
    savedAt: ISODateString
  ): AssessmentSession | null;
  updateStatus(id: string, status: SessionStatus): AssessmentSession | null;
}

export interface SessionRow {
  readonly id: string;
  readonly candidate_name: string;
  readonly candidate_email: string;
  readonly status: string;
  readonly started_at: string;
  readonly expires_at: string;
  readonly submitted_at: string | null;
  readonly score: number | null;
  readonly reviewer_note: string | null;
  readonly flagged_count: number;
  readonly created_at: string;
}

export const SESSION_COLUMNS = `
  id,
  candidate_name,
  candidate_email,
  status,
  started_at,
  expires_at,
  submitted_at,
  score,
  reviewer_note,
  flagged_count,
  created_at
`;

export function toSession(row: SessionRow): AssessmentSession {
  return {
    id: row.id,
    candidateName: row.candidate_name,
    candidateEmail: row.candidate_email,
    // The status column has a CHECK constraint, so the value is known.
    status: row.status as SessionStatus,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    submittedAt: row.submitted_at,
    score: row.score,
    reviewerNote: row.reviewer_note,
    flaggedCount: row.flagged_count,
    createdAt: row.created_at,
  };
}

/**
 * SQL access for assessment sessions. Every statement is parameterized, so a
 * candidate name or email is always data, never SQL.
 */
export function createSessionRepository(
  database: Database.Database
): SessionRepository {
  const insertSession = database.prepare(`
    INSERT INTO sessions (
      id,
      candidate_name,
      candidate_email,
      candidate_token_hash,
      started_at,
      expires_at,
      question_version_id,
      status,
      created_at
    ) VALUES (
      @id,
      @candidateName,
      @candidateEmail,
      @candidateTokenHash,
      @startedAt,
      @expiresAt,
      @questionVersionId,
      'in_progress',
      @createdAt
    )
  `);

  const selectSessionById = database.prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM sessions
    WHERE id = ?
  `);

  const selectTokenHashById = database.prepare(`
    SELECT candidate_token_hash
    FROM sessions
    WHERE id = ?
  `);

  const updateSessionStatus = database.prepare(`
    UPDATE sessions
    SET status = @status
    WHERE id = @id
  `);

  const selectDraftById = database.prepare(`
    SELECT draft_code, draft_updated_at, draft_language
    FROM sessions
    WHERE id = ?
  `);

  const updateDraft = database.prepare(`
    UPDATE sessions
    SET draft_code = @code,
        draft_updated_at = @savedAt,
        draft_language = @language
    WHERE id = @id
      AND status = 'in_progress'
  `);

  return {
    create(record) {
      insertSession.run({
        id: record.id,
        candidateName: record.candidateName,
        candidateEmail: record.candidateEmail,
        candidateTokenHash: record.candidateTokenHash,
        startedAt: record.startedAt,
        expiresAt: record.expiresAt,
        questionVersionId: record.questionVersionId ?? null,
        createdAt: new Date().toISOString(),
      });

      const session = selectSessionById.get(record.id) as
        | SessionRow
        | undefined;

      if (session === undefined) {
        throw new Error('Session was not found after insert');
      }

      return toSession(session);
    },

    findById(id) {
      const session = selectSessionById.get(id) as SessionRow | undefined;

      return session === undefined ? null : toSession(session);
    },

    findTokenHashById(id) {
      const row = selectTokenHashById.get(id) as
        | { candidate_token_hash: string | null }
        | undefined;

      return row?.candidate_token_hash ?? null;
    },

    findDraft(id) {
      const row = selectDraftById.get(id) as
        | {
            draft_code: string | null;
            draft_updated_at: string | null;
            draft_language: string | null;
          }
        | undefined;

      if (row?.draft_code == null || row.draft_updated_at == null) {
        return null;
      }

      return {
        code: row.draft_code,
        language: normaliseLanguage(row.draft_language),
        updatedAt: row.draft_updated_at,
      };
    },

    saveDraft(id, code, language, savedAt) {
      const result = updateDraft.run({ id, code, language, savedAt });

      if (result.changes === 0) {
        return null;
      }

      const session = selectSessionById.get(id) as SessionRow | undefined;

      return session === undefined ? null : toSession(session);
    },

    updateStatus(id, status) {
      const result = updateSessionStatus.run({ id, status });

      if (result.changes === 0) {
        return null;
      }

      const session = selectSessionById.get(id) as SessionRow | undefined;

      return session === undefined ? null : toSession(session);
    },
  };
}
