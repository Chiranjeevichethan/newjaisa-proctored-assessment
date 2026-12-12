import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { initializeDatabase } from '@/db/schema';
import {
  createSessionRepository,
  type SessionRepository,
} from '@/db/repositories/session-repository';
import {
  authenticateSessionRequest,
  readCandidateToken,
  readCookieValue,
} from '../server/api-auth';
import { hashCandidateToken } from '../server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '../server/session-cookie';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';
const TOKEN = 'valid-candidate-token';

describe('readCookieValue', () => {
  it('reads a single cookie', () => {
    expect(readCookieValue('a=1', 'a')).toBe('1');
  });

  it('reads a cookie from a list', () => {
    expect(
      readCookieValue('first=one; nj_candidate_token=abc; last=two', 'nj_candidate_token')
    ).toBe('abc');
  });

  it('decodes an encoded value', () => {
    expect(readCookieValue('token=a%20b', 'token')).toBe('a b');
  });

  it('returns null for a missing cookie', () => {
    expect(readCookieValue('a=1', 'b')).toBeNull();
    expect(readCookieValue(null, 'a')).toBeNull();
    expect(readCookieValue('', 'a')).toBeNull();
  });

  it('returns null for a malformed value', () => {
    expect(readCookieValue('token=%E0%A4%A', 'token')).toBeNull();
  });
});

describe('readCandidateToken', () => {
  it('reads the candidate cookie from the request', () => {
    const request = new Request('http://localhost/api/sessions/x', {
      headers: { cookie: `${CANDIDATE_TOKEN_COOKIE}=abc123` },
    });

    expect(readCandidateToken(request)).toBe('abc123');
  });

  it('returns null without a cookie header', () => {
    expect(
      readCandidateToken(new Request('http://localhost/api/sessions/x'))
    ).toBeNull();
  });
});

describe('authenticateSessionRequest', () => {
  let database: Database.Database;
  let repository: SessionRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    repository = createSessionRepository(database);

    repository.create({
      id: 'session-1',
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      candidateTokenHash: hashCandidateToken(TOKEN),
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
    });
  });

  afterEach(() => {
    database.close();
  });

  function requestWithToken(token?: string): Request {
    return new Request('http://localhost/api/sessions/session-1', {
      headers:
        token === undefined
          ? {}
          : { cookie: `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(token)}` },
    });
  }

  it('accepts the matching token', () => {
    const result = authenticateSessionRequest({
      request: requestWithToken(TOKEN),
      sessionId: 'session-1',
      repository,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.id).toBe('session-1');
    }
  });

  it('refuses a request without a token', () => {
    expect(
      authenticateSessionRequest({
        request: requestWithToken(),
        sessionId: 'session-1',
        repository,
      })
    ).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('refuses the wrong token', () => {
    expect(
      authenticateSessionRequest({
        request: requestWithToken('some-other-token'),
        sessionId: 'session-1',
        repository,
      })
    ).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('refuses a token for another session', () => {
    repository.create({
      id: 'session-2',
      candidateName: 'Other Candidate',
      candidateEmail: 'other@example.com',
      candidateTokenHash: hashCandidateToken('other-token'),
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
    });

    expect(
      authenticateSessionRequest({
        request: requestWithToken('other-token'),
        sessionId: 'session-1',
        repository,
      })
    ).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('reports an unknown session', () => {
    expect(
      authenticateSessionRequest({
        request: requestWithToken(TOKEN),
        sessionId: 'missing',
        repository,
      })
    ).toEqual({ ok: false, reason: 'not_found' });
  });

  it('refuses an empty or oversized session id', () => {
    for (const sessionId of ['', '   ', 'x'.repeat(101)]) {
      expect(
        authenticateSessionRequest({
          request: requestWithToken(TOKEN),
          sessionId,
          repository,
        })
      ).toEqual({ ok: false, reason: 'not_found' });
    }
  });
});
