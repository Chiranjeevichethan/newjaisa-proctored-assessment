import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../schema';
import {
  createSessionRepository,
  type SessionRepository,
} from '../repositories/session-repository';
import {
  createSubmissionRepository,
  DuplicateSubmissionError,
  type SubmissionRepository,
} from '../repositories/submission-repository';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';

describe('submission repository', () => {
  let database: Database.Database;
  let sessions: SessionRepository;
  let submissions: SubmissionRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    sessions = createSessionRepository(database);
    submissions = createSubmissionRepository(database);

    sessions.create({
      id: 'session-1',
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      candidateTokenHash: 'a'.repeat(64),
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
    });
  });

  afterEach(() => {
    database.close();
  });

  it('stores a submission and closes the session in one step', () => {
    const submission = submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'const answer = 42;',
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    expect(submission).toEqual({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'const answer = 42;',
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    const session = sessions.findById('session-1');

    expect(session?.status).toBe('submitted');
    expect(session?.submittedAt).toBe('2026-12-12T10:10:00.000Z');
  });

  it('finds a submission by session id', () => {
    submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'code',
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    expect(submissions.findBySessionId('session-1')?.code).toBe('code');
    expect(submissions.findBySessionId('missing')).toBeNull();
  });

  it('refuses a second submission for the same session', () => {
    submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'first',
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    expect(() =>
      submissions.createForSession({
        id: 'submission-2',
        sessionId: 'session-1',
        code: 'second',
        language: 'javascript',
        reason: 'manual',
        submittedAt: '2026-12-12T10:11:00.000Z',
      })
    ).toThrow(DuplicateSubmissionError);

    expect(submissions.findBySessionId('session-1')?.code).toBe('first');
  });

  it('keeps the first submission time on a duplicate attempt', () => {
    submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'first',
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    try {
      submissions.createForSession({
        id: 'submission-2',
        sessionId: 'session-1',
        code: 'second',
        language: 'javascript',
        reason: 'manual',
        submittedAt: '2026-12-12T10:12:00.000Z',
      });
    } catch {
      // Expected.
    }

    expect(sessions.findById('session-1')?.submittedAt).toBe(
      '2026-12-12T10:10:00.000Z'
    );
  });

  it('stores the submission reason', () => {
    submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'autosaved code',
      language: 'javascript',
      reason: 'expired',
      submittedAt: '2026-12-12T10:15:00.000Z',
    });

    expect(submissions.findBySessionId('session-1')?.reason).toBe('expired');
  });

  it('keeps candidate code as plain text', () => {
    const code = "process.exit(1); console.log('<script>');";

    submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code,
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    expect(submissions.findBySessionId('session-1')?.code).toBe(code);
  });
});
