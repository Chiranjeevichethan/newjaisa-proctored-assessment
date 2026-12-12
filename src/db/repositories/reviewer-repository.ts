import type Database from 'better-sqlite3';
import type { AssessmentSession, Submission } from '@/domain/types';
import {
  createSessionRepository,
  SESSION_COLUMNS,
  toSession,
  type SessionRow,
} from './session-repository';
import { createSubmissionRepository } from './submission-repository';

/** A session plus its final submission, as the reviewer sees it. */
export interface ReviewerSessionRecord {
  readonly session: AssessmentSession;
  readonly submission: Submission | null;
}

export interface ReviewerUpdateInput {
  readonly score: number;
  readonly notes: string | null;
}

export interface ReviewerRepository {
  listSessions(): ReviewerSessionRecord[];
  findSession(sessionId: string): ReviewerSessionRecord | null;
  /**
   * Saves the reviewer score and notes on the session row only. The candidate
   * submission is never touched.
   */
  updateReview(
    sessionId: string,
    input: ReviewerUpdateInput
  ): AssessmentSession | null;
}

/**
 * Read and review access for the reviewer dashboard. Every statement is
 * parameterized. Candidate tokens are not selected here.
 */
export function createReviewerRepository(
  database: Database.Database
): ReviewerRepository {
  const sessions = createSessionRepository(database);
  const submissions = createSubmissionRepository(database);

  const selectAllSessions = database.prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM sessions
    ORDER BY started_at DESC, id ASC
  `);

  const updateReview = database.prepare(`
    UPDATE sessions
    SET score = @score,
        reviewer_note = @notes
    WHERE id = @sessionId
  `);

  return {
    listSessions() {
      const rows = selectAllSessions.all() as SessionRow[];

      return rows.map((row) => ({
        session: toSession(row),
        submission: submissions.findBySessionId(row.id),
      }));
    },

    findSession(sessionId) {
      const session = sessions.findById(sessionId);

      if (session === null) {
        return null;
      }

      return {
        session,
        submission: submissions.findBySessionId(sessionId),
      };
    },

    updateReview(sessionId, input) {
      const result = updateReview.run({
        sessionId,
        score: input.score,
        notes: input.notes,
      });

      if (result.changes === 0) {
        return null;
      }

      return sessions.findById(sessionId);
    },
  };
}
