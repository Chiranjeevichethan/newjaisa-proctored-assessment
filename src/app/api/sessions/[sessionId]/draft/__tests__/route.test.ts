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
import { PUT } from '../route';

const TOKEN = 'draft-candidate-token';
const repository = createSessionRepository(db);
const MINUTE_MS = 60_000;

function insertSession(
  options: { startedAgoMs?: number; expiresInMs?: number; token?: string } = {}
): string {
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

function putRequest(
  sessionId: string,
  body: unknown,
  token: string | null = TOKEN
) {
  const payload =
    typeof body === 'object' && body !== null && !('language' in body)
      ? { ...body, language: 'javascript' }
      : body;

  return PUT(
    new Request(`http://localhost/api/sessions/${sessionId}/draft`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(token === null
          ? {}
          : { cookie: `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(token)}` }),
      },
      body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    }),
    { params: Promise.resolve({ sessionId }) }
  );
}

describe('PUT /api/sessions/[sessionId]/draft', () => {
  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM events; DELETE FROM sessions;');
  });

  it('saves the draft and returns the server time', async () => {
    const sessionId = insertSession();

    const response = await putRequest(sessionId, { code: 'const a = 1;' });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.savedAt).toBe(body.serverTime);
    expect(repository.findDraft(sessionId)?.code).toBe('const a = 1;');
  });

  it('saves the selected language with the draft', async () => {
    const sessionId = insertSession();

    const body = await (
      await putRequest(sessionId, {
        code: 'def summarise_sales(records):\n    return {}',
        language: 'python',
      })
    ).json();

    expect(body.language).toBe('python');
    expect(repository.findDraft(sessionId)).toMatchObject({
      language: 'python',
    });
  });

  it('rejects an unsupported language', async () => {
    const sessionId = insertSession();

    const response = await putRequest(sessionId, {
      code: 'console.log(1)',
      language: 'ruby',
    });

    expect(response.status).toBe(400);
    expect(repository.findDraft(sessionId)).toBeNull();
  });

  it('rejects a missing language', async () => {
    const sessionId = insertSession();

    const response = await putRequest(sessionId, {
      code: 'console.log(1)',
      language: undefined,
    });

    expect(response.status).toBe(400);
  });

  it('never changes the expiry', async () => {
    const sessionId = insertSession();
    const before = repository.findById(sessionId);

    const body = await (await putRequest(sessionId, { code: 'x' })).json();

    expect(body.expiresAt).toBe(before?.expiresAt);
    expect(repository.findById(sessionId)?.expiresAt).toBe(before?.expiresAt);
  });

  it('accepts an empty draft', async () => {
    const sessionId = insertSession();

    expect((await putRequest(sessionId, { code: '' })).status).toBe(200);
    expect(repository.findDraft(sessionId)?.code).toBe('');
  });

  it('rejects invalid JSON', async () => {
    const sessionId = insertSession();

    expect((await putRequest(sessionId, 'not json')).status).toBe(400);
  });

  it('rejects a missing code field', async () => {
    const sessionId = insertSession();

    expect((await putRequest(sessionId, {})).status).toBe(400);
  });

  it('rejects code over the maximum length', async () => {
    const sessionId = insertSession();

    const response = await putRequest(sessionId, { code: 'a'.repeat(50_001) });

    expect(response.status).toBe(400);
  });

  it('rejects a request without the candidate cookie', async () => {
    const sessionId = insertSession();

    expect(
      (await putRequest(sessionId, { code: 'x' }, null)).status
    ).toBe(401);
  });

  it("rejects another candidate's token", async () => {
    const sessionId = insertSession();
    insertSession({ token: 'other-candidate-token' });

    expect(
      (await putRequest(sessionId, { code: 'x' }, 'other-candidate-token'))
        .status
    ).toBe(401);
  });

  it('returns 404 for an unknown session', async () => {
    expect(
      (await putRequest(randomUUID(), { code: 'x' })).status
    ).toBe(404);
  });

  it('rejects an expired session', async () => {
    const sessionId = insertSession({
      startedAgoMs: 20 * MINUTE_MS,
      expiresInMs: -MINUTE_MS,
    });

    const response = await putRequest(sessionId, { code: 'late' });

    expect(response.status).toBe(410);
    expect(repository.findDraft(sessionId)).toBeNull();
  });

  it('rejects a submitted session', async () => {
    const sessionId = insertSession();
    repository.updateStatus(sessionId, 'submitted');

    expect(
      (await putRequest(sessionId, { code: 'late' })).status
    ).toBe(409);
  });
});
