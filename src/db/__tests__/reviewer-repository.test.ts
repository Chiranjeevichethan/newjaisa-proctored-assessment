import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../schema';
import {
  createSessionRepository,
  type SessionRepository,
} from '../repositories/session-repository';
import {
  createSubmissionRepository,
  type SubmissionRepository,
} from '../repositories/submission-repository';
import { createEventRepository } from '../repositories/event-repository';
import {
  createReviewerRepository,
  type ReviewerRepository,
} from '../repositories/reviewer-repository';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';

describe('reviewer repository', () => {
  let database: Database.Database;
  let sessions: SessionRepository;
  let submissions: SubmissionRepository;
  let reviewer: ReviewerRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    sessions = createSessionRepository(database);
    submissions = createSubmissionRepository(database);
    reviewer = createReviewerRepository(database);

    sessions.create({
      id: 'session-1',
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      candidateTokenHash: 'a'.repeat(64),
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
    });
    sessions.create({
      id: 'session-2',
      candidateName: 'Bilal Khan',
      candidateEmail: 'bilal@example.com',
      candidateTokenHash: 'b'.repeat(64),
      startedAt: '2026-12-12T10:05:00.000Z',
      expiresAt: '2026-12-12T10:20:00.000Z',
    });

    submissions.createForSession({
      id: 'submission-1',
      sessionId: 'session-1',
      code: 'const answer = 42;',
      language: 'javascript',
      reason: 'manual',
      submittedAt: '2026-12-12T10:10:00.000Z',
    });

    const events = createEventRepository(database);

    for (const [index, type] of (
      ['tab_blur', 'tab_focus', 'paste'] as const
    ).entries()) {
      events.create({
        id: `session-1:event-${index}`,
        sessionId: 'session-1',
        type,
        timestamp: new Date(
          Date.parse(STARTED_AT) + index * 10_000
        ).toISOString(),
        metadata: type === 'paste' ? { length: 5 } : {},
      });
    }
  });

  afterEach(() => {
    database.close();
  });

  it('lists sessions with their submissions', () => {
    const records = reviewer.listSessions();

    expect(records).toHaveLength(2);
    expect(records.map((record) => record.session.id)).toEqual([
      'session-2',
      'session-1',
    ]);
    expect(records[1]?.submission?.code).toBe('const answer = 42;');
    expect(records[0]?.submission).toBeNull();
  });

  it('does not select the candidate token hash', () => {
    const [record] = reviewer.listSessions();

    expect(record?.session).not.toHaveProperty('candidateTokenHash');
    expect(record?.session).not.toHaveProperty('candidate_token_hash');
  });

  it('finds one session with its submission', () => {
    const record = reviewer.findSession('session-1');

    expect(record?.session.candidateName).toBe('Asha Rao');
    expect(record?.submission?.reason).toBe('manual');
  });

  it('returns null for an unknown session', () => {
    expect(reviewer.findSession('missing')).toBeNull();
  });

  it('stores the reviewer score and notes', () => {
    const updated = reviewer.updateReview('session-1', {
      score: 88,
      notes: 'Clear code and good tests.',
    });

    expect(updated?.score).toBe(88);
    expect(updated?.reviewerNote).toBe('Clear code and good tests.');

    const reloaded = reviewer.findSession('session-1');

    expect(reloaded?.session.score).toBe(88);
    expect(reloaded?.session.reviewerNote).toBe('Clear code and good tests.');
  });

  it('allows an updated review', () => {
    reviewer.updateReview('session-1', { score: 60, notes: null });

    const updated = reviewer.updateReview('session-1', {
      score: 91,
      notes: 'Stronger on review.',
    });

    expect(updated?.score).toBe(91);
    expect(updated?.reviewerNote).toBe('Stronger on review.');
  });

  it('returns null when it reviews an unknown session', () => {
    expect(
      reviewer.updateReview('missing', { score: 50, notes: null })
    ).toBeNull();
  });

  it('never changes the candidate submission', () => {
    const before = submissions.findBySessionId('session-1');

    reviewer.updateReview('session-1', {
      score: 10,
      notes: 'Review does not touch code.',
    });

    const after = submissions.findBySessionId('session-1');

    expect(after).toEqual(before);
  });

  it('reads a historical submission without a reason', () => {
    database
      .prepare(
        `INSERT INTO submissions (
           id, session_id, code, language, submission_reason, submitted_at
         ) VALUES (?, ?, ?, 'javascript', NULL, ?)`
      )
      .run(
        'submission-legacy',
        'session-2',
        'legacy code',
        '2026-12-12T10:14:00.000Z'
      );

    expect(
      reviewer.findSession('session-2')?.submission?.reason
    ).toBeNull();
  });
});
