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
import { createSubmissionRepository } from '@/db/repositories/submission-repository';
import { MAX_CODE_LENGTH } from '@/domain/constants';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import { POST } from '../route';

const TOKEN = 'submit-candidate-token';
const repository = createSessionRepository(db);
const submissions = createSubmissionRepository(db);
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

function submitRequest(
  body: unknown,
  token: string | null = TOKEN
) {
  return POST(
    new Request('http://localhost/api/sessions/submit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token === null
          ? {}
          : { cookie: `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(token)}` }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

describe('POST /api/sessions/submit', () => {
  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM events; DELETE FROM sessions;');
  });

  it('accepts a manual submission', async () => {
    const sessionId = insertSession();

    const response = await submitRequest({
      sessionId,
      code: 'const answer = 42;',
      reason: 'manual',
    });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.status).toBe('submitted');

    const submission = submissions.findBySessionId(sessionId);

    expect(submission?.code).toBe('const answer = 42;');
    expect(submission?.language).toBe('javascript');
    expect(submission?.reason).toBe('manual');

    const session = repository.findById(sessionId);

    expect(session?.status).toBe('submitted');
    expect(session?.submittedAt).toBe(body.submittedAt);
  });

  it('stores the selected language with the submission', async () => {
    const sessionId = insertSession();

    const response = await submitRequest({
      sessionId,
      code: 'class Solution {}',
      reason: 'manual',
      language: 'java',
    });

    expect(response.status).toBe(201);
    expect(submissions.findBySessionId(sessionId)?.language).toBe('java');
  });

  it('refuses an unsupported language', async () => {
    const sessionId = insertSession();

    const response = await submitRequest({
      sessionId,
      code: 'puts 1',
      reason: 'manual',
      language: 'ruby',
    });

    expect(response.status).toBe(400);
    expect(submissions.findBySessionId(sessionId)).toBeNull();
  });

  it('stores candidate code without running it', async () => {
    const sessionId = insertSession();
    const code = "require('fs').rmSync('/', { recursive: true });";

    await submitRequest({ sessionId, code, reason: 'manual' });

    expect(submissions.findBySessionId(sessionId)?.code).toBe(code);
  });

  it('refuses a duplicate submission', async () => {
    const sessionId = insertSession();
    const request = {
      sessionId,
      code: 'first',
      reason: 'manual',
    };

    expect((await submitRequest(request)).status).toBe(201);

    const duplicate = await submitRequest({ ...request, code: 'second' });
    const body = await duplicate.json();

    expect(duplicate.status).toBe(409);
    expect(body.error).toBe('already_submitted');
    expect(submissions.findBySessionId(sessionId)?.code).toBe('first');
  });

  it('refuses a manual submission after expiry', async () => {
    const sessionId = insertSession({
      startedAgoMs: 20 * MINUTE_MS,
      expiresInMs: -MINUTE_MS,
    });

    const response = await submitRequest({
      sessionId,
      code: 'late code',
      reason: 'manual',
    });
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toBe('session_expired');
    expect(submissions.findBySessionId(sessionId)).toBeNull();
  });

  it('accepts an automatic submission after expiry', async () => {
    const sessionId = insertSession({
      startedAgoMs: 20 * MINUTE_MS,
      expiresInMs: -MINUTE_MS,
    });

    const response = await submitRequest({
      sessionId,
      code: 'autosaved code',
      reason: 'expired',
    });

    expect(response.status).toBe(201);
    expect(submissions.findBySessionId(sessionId)?.code).toBe(
      'autosaved code'
    );
    expect(submissions.findBySessionId(sessionId)?.reason).toBe('expired');
    expect(repository.findById(sessionId)?.status).toBe('submitted');
  });

  it('accepts an automatic submission with empty code', async () => {
    const sessionId = insertSession({
      startedAgoMs: 20 * MINUTE_MS,
      expiresInMs: -MINUTE_MS,
    });

    expect(
      (
        await submitRequest({
          sessionId,
          code: '',
          reason: 'expired',
        })
      ).status
    ).toBe(201);
  });

  it('refuses an empty manual submission', async () => {
    const sessionId = insertSession();

    const response = await submitRequest({
      sessionId,
      code: '   ',
      reason: 'manual',
    });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe('empty_code');
  });

  it('refuses code over the maximum length', async () => {
    const sessionId = insertSession();

    const response = await submitRequest({
      sessionId,
      code: 'a'.repeat(MAX_CODE_LENGTH + 1),
      reason: 'manual',
    });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe('code_too_long');
  });

  it('refuses an unknown submission reason', async () => {
    const sessionId = insertSession();

    const response = await submitRequest({
      sessionId,
      code: 'code',
      reason: 'whenever',
    });

    expect(response.status).toBe(400);
  });

  it('refuses a request without the candidate cookie', async () => {
    const sessionId = insertSession();

    const response = await submitRequest(
      { sessionId, code: 'code', reason: 'manual' },
      null
    );

    expect(response.status).toBe(401);
    expect(submissions.findBySessionId(sessionId)).toBeNull();
  });

  it("refuses another candidate's session", async () => {
    const sessionId = insertSession();
    insertSession({ token: 'other-candidate-token' });

    const response = await submitRequest(
      { sessionId, code: 'code', reason: 'manual' },
      'other-candidate-token'
    );

    expect(response.status).toBe(401);
    expect(submissions.findBySessionId(sessionId)).toBeNull();
  });

  it('returns 404 for an unknown session', async () => {
    const response = await submitRequest({
      sessionId: randomUUID(),
      code: 'code',
      reason: 'manual',
    });

    expect(response.status).toBe(404);
  });

  it('rejects invalid JSON', async () => {
    expect((await submitRequest('not json')).status).toBe(400);
  });
});
