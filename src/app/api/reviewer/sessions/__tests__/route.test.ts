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

const SECRET = 'reviewer-list-secret-0123456789';
const TOKEN_HASH = hashCandidateToken('candidate-token');

function authorizedCookie(): string {
  return `${REVIEWER_SESSION_COOKIE}=${
    createReviewerSessionToken(SECRET).token
  }`;
}

function listRequest(cookie: string | null): Request {
  return new Request('http://localhost/api/reviewer/sessions', {
    headers: cookie === null ? {} : { cookie },
  });
}

function seed() {
  const sessions = createSessionRepository(db);
  const submissions = createSubmissionRepository(db);
  const events = createEventRepository(db);
  const now = Date.now();

  sessions.create({
    id: 'session-1',
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: TOKEN_HASH,
    startedAt: new Date(now - 10 * 60_000).toISOString(),
    expiresAt: new Date(now + 5 * 60_000).toISOString(),
  });
  sessions.create({
    id: 'session-2',
    candidateName: 'Bilal Khan',
    candidateEmail: 'bilal@example.com',
    candidateTokenHash: hashCandidateToken('other-token'),
    startedAt: new Date(now - 30 * 60_000).toISOString(),
    expiresAt: new Date(now - 15 * 60_000).toISOString(),
  });

  submissions.createForSession({
    id: 'submission-1',
    sessionId: 'session-1',
    code: 'const answer = 42;',
    language: 'javascript',
    reason: 'manual',
    submittedAt: new Date(now - 5 * 60_000).toISOString(),
  });

  const eventsToStore = [
    { id: 'blur-1', type: 'tab_blur', offset: 60 },
    { id: 'focus-1', type: 'tab_focus', offset: 80 },
    { id: 'blur-2', type: 'tab_blur', offset: 120 },
    { id: 'focus-2', type: 'tab_focus', offset: 140 },
    { id: 'blur-3', type: 'tab_blur', offset: 180 },
    { id: 'focus-3', type: 'tab_focus', offset: 200 },
    { id: 'paste-1', type: 'paste', offset: 240 },
  ] as const;

  for (const event of eventsToStore) {
    events.create({
      id: `session-1:${event.id}`,
      sessionId: 'session-1',
      type: event.type,
      timestamp: new Date(now - 10 * 60_000 + event.offset * 1000).toISOString(),
      metadata: event.type === 'paste' ? { length: 12 } : {},
    });
  }
}

describe('GET /api/reviewer/sessions', () => {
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
    const response = await GET(listRequest(null));

    expect(response.status).toBe(401);
  });

  it('refuses a tampered cookie', async () => {
    const response = await GET(
      listRequest(`${REVIEWER_SESSION_COOKIE}=tampered.token`)
    );

    expect(response.status).toBe(401);
  });

  it('returns the real sessions with counts', async () => {
    const response = await GET(listRequest(authorizedCookie()));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.sessions).toHaveLength(2);
    expect(body.counts).toMatchObject({
      total: 2,
      submitted: 1,
      expired: 1,
      flagged: 1,
    });

    const asha = body.sessions.find(
      (entry: { candidateName: string }) => entry.candidateName === 'Asha Rao'
    );

    expect(asha).toMatchObject({
      candidateEmail: 'asha@example.com',
      status: 'submitted',
      submissionReason: 'manual',
      tabSwitchCount: 3,
      pasteCount: 1,
      pastedCharacters: 12,
      flagCount: 2,
    });
  });

  it('returns no candidate token hash or reviewer secret', async () => {
    const response = await GET(listRequest(authorizedCookie()));
    const text = JSON.stringify(await response.json());

    expect(text).not.toContain(TOKEN_HASH);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('candidate_token_hash');
  });

  it('fails closed when reviewer access is not configured', async () => {
    const secret = process.env.REVIEWER_ACCESS_SECRET;
    delete process.env.REVIEWER_ACCESS_SECRET;

    const response = await GET(listRequest(authorizedCookie()));

    process.env.REVIEWER_ACCESS_SECRET = secret;

    expect(response.status).toBe(503);
  });
});
