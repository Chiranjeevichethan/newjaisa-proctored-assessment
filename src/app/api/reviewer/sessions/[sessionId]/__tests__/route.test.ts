import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { createSubmissionRepository } from '@/db/repositories/submission-repository';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import {
  createReviewerSessionToken,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';
import { GET } from '../route';

const SECRET = 'reviewer-detail-secret-0123456789';
const TOKEN_HASH = hashCandidateToken('candidate-token');

function authorizedCookie(): string {
  return `${REVIEWER_SESSION_COOKIE}=${
    createReviewerSessionToken(SECRET).token
  }`;
}

function detailRequest(sessionId: string, cookie: string | null) {
  return GET(
    new Request(`http://localhost/api/reviewer/sessions/${sessionId}`, {
      headers: cookie === null ? {} : { cookie },
    }),
    { params: Promise.resolve({ sessionId }) }
  );
}

function seed(sessionId = 'session-1') {
  const sessions = createSessionRepository(db);
  const submissions = createSubmissionRepository(db);
  const events = createEventRepository(db);
  const now = Date.now();
  const startedAt = new Date(now - 10 * 60_000).toISOString();

  sessions.create({
    id: sessionId,
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: TOKEN_HASH,
    startedAt,
    expiresAt: new Date(now + 5 * 60_000).toISOString(),
  });

  submissions.createForSession({
    id: `submission-${sessionId}`,
    sessionId,
    code: 'function summariseSales() { return {}; }',
    language: 'javascript',
    reason: 'expired',
    submittedAt: new Date(now - 60_000).toISOString(),
  });

  const eventsToStore = [
    { id: 'blur-1', type: 'tab_blur', offset: 60, metadata: {} },
    { id: 'focus-1', type: 'tab_focus', offset: 70, metadata: {} },
    { id: 'paste-1', type: 'paste', offset: 120, metadata: { length: 7 } },
    { id: 'snapshot-1', type: 'snapshot', offset: 150, metadata: { codeLength: 80 } },
  ] as const;

  for (const event of eventsToStore) {
    events.create({
      id: `${sessionId}:${event.id}`,
      sessionId,
      type: event.type,
      timestamp: new Date(
        Date.parse(startedAt) + event.offset * 1000
      ).toISOString(),
      metadata: event.metadata,
    });
  }
}

describe('GET /api/reviewer/sessions/[sessionId]', () => {
  beforeAll(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM events; DELETE FROM sessions;');
  });

  it('refuses a request without a reviewer cookie', async () => {
    seed();

    expect((await detailRequest('session-1', null)).status).toBe(401);
  });

  it('returns 404 for an unknown session', async () => {
    expect(
      (await detailRequest('missing', authorizedCookie())).status
    ).toBe(404);
  });

  it('returns the session, submission, events and activity', async () => {
    seed();

    const response = await detailRequest('session-1', authorizedCookie());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.session.candidateName).toBe('Asha Rao');
    expect(body.submission).toMatchObject({
      language: 'javascript',
      reason: 'expired',
      codeLength: 40,
      code: 'function summariseSales() { return {}; }',
    });
    expect(body.events).toHaveLength(4);
    expect(body.activity.summary.blurCount).toBe(1);
    expect(body.activity.summary.pasteCount).toBe(1);
    expect(body.activity.flagCount).toBe(1);
    expect(body.timeline).toHaveLength(5);
    expect(body.timeline[4].kind).toBe('submission');
  });

  it('never returns the candidate token hash or the secret', async () => {
    seed();

    const response = await detailRequest('session-1', authorizedCookie());
    const text = JSON.stringify(await response.json());

    expect(text).not.toContain(TOKEN_HASH);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('candidate_token_hash');
  });

  it('reports an expired status from the server clock', async () => {
    const sessions = createSessionRepository(db);

    sessions.create({
      id: 'session-expired',
      candidateName: 'Bilal Khan',
      candidateEmail: 'bilal@example.com',
      candidateTokenHash: hashCandidateToken('other'),
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
      expiresAt: new Date(Date.now() - 15 * 60_000).toISOString(),
    });

    const body = await (
      await detailRequest('session-expired', authorizedCookie())
    ).json();

    expect(body.session.status).toBe('expired');
    expect(body.submission).toBeNull();
  });
});
