import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { createSubmissionRepository } from '@/db/repositories/submission-repository';
import { MAX_REVIEWER_NOTE_LENGTH } from '@/lib/reviewer/limits';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import {
  createReviewerSessionToken,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';
import { PATCH } from '../route';

const SECRET = 'reviewer-review-secret-0123456789';

function authorizedCookie(): string {
  return `${REVIEWER_SESSION_COOKIE}=${
    createReviewerSessionToken(SECRET).token
  }`;
}

function reviewRequest(
  sessionId: string,
  body: unknown,
  cookie: string | null = authorizedCookie()
) {
  return PATCH(
    new Request(
      `http://localhost/api/reviewer/sessions/${sessionId}/review`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(cookie === null ? {} : { cookie }),
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }
    ),
    { params: Promise.resolve({ sessionId }) }
  );
}

function seed() {
  const sessions = createSessionRepository(db);
  const submissions = createSubmissionRepository(db);

  sessions.create({
    id: 'session-1',
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: hashCandidateToken('candidate-token'),
    startedAt: '2026-12-12T10:00:00.000Z',
    expiresAt: '2026-12-12T10:15:00.000Z',
  });

  submissions.createForSession({
    id: 'submission-1',
    sessionId: 'session-1',
    code: 'const answer = 42;',
    language: 'javascript',
    reason: 'manual',
    submittedAt: '2026-12-12T10:10:00.000Z',
  });
}

describe('PATCH /api/reviewer/sessions/[sessionId]/review', () => {
  beforeAll(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM events; DELETE FROM sessions;');
    seed();
  });

  it('refuses a request without a reviewer cookie', async () => {
    expect(
      (await reviewRequest('session-1', { score: 80 }, null)).status
    ).toBe(401);
  });

  it('returns 404 for an unknown session', async () => {
    expect(
      (await reviewRequest('missing', { score: 80 })).status
    ).toBe(404);
  });

  it('saves the score and notes', async () => {
    const response = await reviewRequest('session-1', {
      score: 88,
      notes: 'Clear code and good tests.',
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      sessionId: 'session-1',
      score: 88,
      notes: 'Clear code and good tests.',
    });

    const record = createReviewerRepository(db).findSession('session-1');

    expect(record?.session.score).toBe(88);
    expect(record?.session.reviewerNote).toBe('Clear code and good tests.');
  });

  it('accepts a whole-number score at the boundaries', async () => {
    expect((await reviewRequest('session-1', { score: 0 })).status).toBe(200);
    expect((await reviewRequest('session-1', { score: 100 })).status).toBe(200);
  });

  it('refuses a score outside 0 to 100', async () => {
    for (const score of [-1, 101, 4.5]) {
      const response = await reviewRequest('session-1', { score });
      expect(response.status).toBe(400);
    }
  });

  it('refuses a missing or non-number score', async () => {
    expect((await reviewRequest('session-1', {})).status).toBe(400);
    expect(
      (await reviewRequest('session-1', { score: '80' })).status
    ).toBe(400);
  });

  it('refuses notes over the maximum length', async () => {
    const response = await reviewRequest('session-1', {
      score: 50,
      notes: 'a'.repeat(MAX_REVIEWER_NOTE_LENGTH + 1),
    });

    expect(response.status).toBe(400);
  });

  it('refuses unknown fields', async () => {
    expect(
      (await reviewRequest('session-1', { score: 50, flagged: true })).status
    ).toBe(400);
  });

  it('refuses invalid JSON', async () => {
    expect((await reviewRequest('session-1', 'not json')).status).toBe(400);
  });

  it('stores empty notes as null', async () => {
    const response = await reviewRequest('session-1', {
      score: 70,
      notes: '   ',
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.notes).toBeNull();
    expect(
      createReviewerRepository(db).findSession('session-1')?.session
        .reviewerNote
    ).toBeNull();
  });

  it('allows a reviewer to update the review', async () => {
    await reviewRequest('session-1', { score: 60, notes: 'First pass' });

    const response = await reviewRequest('session-1', {
      score: 95,
      notes: 'Second pass',
    });

    expect(response.status).toBe(200);
    expect(
      createReviewerRepository(db).findSession('session-1')?.session.score
    ).toBe(95);
  });

  it('never changes the candidate submission', async () => {
    const submissions = createSubmissionRepository(db);
    const before = submissions.findBySessionId('session-1');

    await reviewRequest('session-1', { score: 12, notes: 'Low score' });

    expect(submissions.findBySessionId('session-1')).toEqual(before);
  });
});
