import { describe, it, expect, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import { GET } from '../route';

const TOKEN = 'resume-candidate-token';
const repository = createSessionRepository(db);
const MINUTE_MS = 60_000;

interface SessionOptions {
  readonly startedAgoMs?: number;
  readonly expiresInMs?: number;
  readonly token?: string;
}

function insertSession(options: SessionOptions = {}): string {
  const id = randomUUID();
  const now = Date.now();

  repository.create({
    id,
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: hashCandidateToken(options.token ?? TOKEN),
    startedAt: new Date(now - (options.startedAgoMs ?? MINUTE_MS)).toISOString(),
    expiresAt: new Date(now + (options.expiresInMs ?? 10 * MINUTE_MS)).toISOString(),
  });

  return id;
}

function getRequest(sessionId: string, token: string | null = TOKEN) {
  return GET(
    new Request(`http://localhost/api/sessions/${sessionId}`, {
      headers:
        token === null
          ? {}
          : { cookie: `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(token)}` },
    }),
    { params: Promise.resolve({ sessionId }) }
  );
}

describe('GET /api/sessions/[sessionId]', () => {
  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM events; DELETE FROM sessions;');
  });

  it('returns the session for its candidate', async () => {
    const sessionId = insertSession();
    const session = repository.findById(sessionId);

    const response = await getRequest(sessionId);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      sessionId,
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      status: 'in_progress',
      startedAt: session?.startedAt,
      expiresAt: session?.expiresAt,
      serverTime: expect.any(String),
      draft: null,
      policy: {
        warningThreshold: 3,
        autoSubmitThreshold: 6,
        autoSubmitEnabled: true,
      },
      departures: 0,
    });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns the latest saved draft', async () => {
    const sessionId = insertSession();
    repository.saveDraft(
      sessionId,
      'def summarise_sales(records):\n    return {}',
      'python',
      '2026-12-12T10:05:00.000Z'
    );

    const body = await (await getRequest(sessionId)).json();

    expect(body.draft).toEqual({
      code: 'def summarise_sales(records):\n    return {}',
      language: 'python',
      updatedAt: '2026-12-12T10:05:00.000Z',
    });
  });

  it('keeps the same expiry across calls', async () => {
    const sessionId = insertSession();

    const first = await (await getRequest(sessionId)).json();
    const second = await (await getRequest(sessionId)).json();

    expect(second.expiresAt).toBe(first.expiresAt);
    expect(second.startedAt).toBe(first.startedAt);
  });

  it('rejects a request without the candidate cookie', async () => {
    const sessionId = insertSession();

    expect((await getRequest(sessionId, null)).status).toBe(401);
  });

  it('rejects a wrong candidate token', async () => {
    const sessionId = insertSession();

    expect((await getRequest(sessionId, 'wrong-token')).status).toBe(401);
  });

  it("rejects another candidate's token", async () => {
    const sessionId = insertSession();
    insertSession({ token: 'other-candidate-token' });

    expect((await getRequest(sessionId, 'other-candidate-token')).status).toBe(
      401
    );
  });

  it('returns 404 for an unknown session', async () => {
    const response = await getRequest(randomUUID());

    expect(response.status).toBe(404);
  });

  it('rejects a submitted session', async () => {
    const sessionId = insertSession();
    repository.updateStatus(sessionId, 'submitted');

    const response = await getRequest(sessionId);
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toBe('already_submitted');
  });

  it('rejects an expired session', async () => {
    const sessionId = insertSession({
      startedAgoMs: 20 * MINUTE_MS,
      expiresInMs: -5 * MINUTE_MS,
    });

    const response = await getRequest(sessionId);
    const body = await response.json();

    expect(response.status).toBe(410);
    expect(body.error).toBe('session_expired');
  });
});
