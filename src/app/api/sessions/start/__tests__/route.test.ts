import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { initializeDatabase } from '@/db/schema';
import { POST } from '../route';

const VALID_BODY = {
  candidateName: 'Asha Rao',
  candidateEmail: 'asha@example.com',
};

interface SessionRow {
  candidate_name: string;
  candidate_email: string;
  candidate_token_hash: string;
  status: string;
  started_at: string;
  expires_at: string;
}

function startRequest(body: unknown) {
  return POST(
    new Request('http://localhost/api/sessions/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

function countSessions(): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM sessions')
    .get() as { count: number };

  return row.count;
}

function readCookieToken(response: Response): string {
  const setCookie = response.headers.get('Set-Cookie') ?? '';
  const match = /nj_candidate_token=([^;]+)/.exec(setCookie);

  return match === null ? '' : decodeURIComponent(match[1]);
}

function readSession(id: string): SessionRow | undefined {
  return db
    .prepare(
      `SELECT candidate_name, candidate_email, candidate_token_hash,
              status, started_at, expires_at
       FROM sessions WHERE id = ?`
    )
    .get(id) as SessionRow | undefined;
}

describe('POST /api/sessions/start', () => {
  beforeEach(() => {
    db.exec('DELETE FROM sessions');
  });

  it('creates a session and returns 201', async () => {
    const response = await startRequest(VALID_BODY);

    expect(response.status).toBe(201);
  });

  it('returns the session id, expiry and server time', async () => {
    const response = await startRequest(VALID_BODY);
    const body = await response.json();

    expect(Object.keys(body).sort()).toEqual([
      'expiresAt',
      'serverTime',
      'sessionId',
    ]);

    expect(body.sessionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(typeof body.expiresAt).toBe('string');
    expect(typeof body.serverTime).toBe('string');
  });

  it('does not put the raw token in the response body', async () => {
    const response = await startRequest(VALID_BODY);
    const body = await response.json();
    const token = readCookieToken(response);

    expect(token).not.toBe('');
    expect(body).not.toHaveProperty('candidateToken');
    expect(JSON.stringify(body)).not.toContain(token);
  });

  it('sets the token as an HttpOnly, SameSite cookie', async () => {
    const response = await startRequest(VALID_BODY);
    const setCookie = response.headers.get('Set-Cookie') ?? '';

    expect(setCookie).toContain('nj_candidate_token=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=900');
    expect(setCookie.toLowerCase()).not.toContain('secure');
    expect(readCookieToken(response)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('sets the expiry exactly 15 minutes after the start', async () => {
    const response = await startRequest(VALID_BODY);
    const body = await response.json();

    const elapsedMs =
      Date.parse(body.expiresAt) - Date.parse(body.serverTime);

    expect(elapsedMs).toBe(15 * 60 * 1000);
  });

  it('sets the server start time close to now', async () => {
    const before = Date.now();
    const response = await startRequest(VALID_BODY);
    const body = await response.json();

    const startedAtMs = Date.parse(body.serverTime);

    expect(startedAtMs).toBeGreaterThanOrEqual(before - 1000);
    expect(startedAtMs).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('marks the response as not cacheable', async () => {
    const response = await startRequest(VALID_BODY);

    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('persists the session with the token hash only', async () => {
    const response = await startRequest(VALID_BODY);
    const body = await response.json();
    const token = readCookieToken(response);

    const session = readSession(body.sessionId);

    expect(session).toBeDefined();
    expect(session?.status).toBe('in_progress');
    expect(session?.candidate_name).toBe('Asha Rao');
    expect(session?.candidate_email).toBe('asha@example.com');
    expect(session?.started_at).toBe(body.serverTime);
    expect(session?.expires_at).toBe(body.expiresAt);

    const expectedHash = createHash('sha256')
      .update(token, 'utf8')
      .digest('hex');

    expect(session?.candidate_token_hash).toBe(expectedHash);
    expect(session?.candidate_token_hash).not.toBe(token);
  });

  it('trims the name and lowercases the email', async () => {
    const response = await startRequest({
      candidateName: '  Asha Rao  ',
      candidateEmail: '  ASHA@Example.COM  ',
    });
    const body = await response.json();

    const session = readSession(body.sessionId);

    expect(session?.candidate_name).toBe('Asha Rao');
    expect(session?.candidate_email).toBe('asha@example.com');
  });

  it('rejects a body that is not JSON', async () => {
    const response = await startRequest('not json');
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe('invalid_json');
  });

  it('rejects a missing name', async () => {
    const response = await startRequest({ candidateEmail: 'asha@example.com' });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe('invalid_input');
    expect(body.issues[0].path).toBe('candidateName');
  });

  it('rejects a missing email', async () => {
    const response = await startRequest({ candidateName: 'Asha Rao' });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.issues[0].path).toBe('candidateEmail');
  });

  it('rejects an invalid email', async () => {
    const response = await startRequest({
      candidateName: 'Asha Rao',
      candidateEmail: 'asha-at-example',
    });

    expect(response.status).toBe(400);
  });

  it('rejects a whitespace-only name', async () => {
    const response = await startRequest({
      candidateName: '   ',
      candidateEmail: 'asha@example.com',
    });

    expect(response.status).toBe(400);
  });

  it('rejects a name that is not a string', async () => {
    const response = await startRequest({
      candidateName: 42,
      candidateEmail: 'asha@example.com',
    });

    expect(response.status).toBe(400);
  });

  it('rejects a name that is too long', async () => {
    const response = await startRequest({
      candidateName: 'a'.repeat(101),
      candidateEmail: 'asha@example.com',
    });

    expect(response.status).toBe(400);
  });

  it('rejects client-supplied times and does not create a session', async () => {
    const before = countSessions();

    const response = await startRequest({
      ...VALID_BODY,
      startedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-01T05:00:00.000Z',
    });

    expect(response.status).toBe(400);
    expect(countSessions()).toBe(before);
  });

  it('rejects a body that is an array', async () => {
    const response = await startRequest([VALID_BODY]);

    expect(response.status).toBe(400);
  });

  describe('database failure', () => {
    afterEach(() => {
      initializeDatabase(db);
    });

    it('returns a safe 500 response without internal details', async () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      db.exec('DROP TABLE sessions');

      const response = await startRequest(VALID_BODY);
      const body = await response.json();
      const text = JSON.stringify(body);

      expect(response.status).toBe(500);
      expect(body).toEqual({
        error: 'internal_error',
        message: 'Could not create the session. Try again.',
      });
      expect(text).not.toContain('SQLITE');
      expect(text).not.toContain('stack');

      consoleError.mockRestore();
    });
  });
});
