import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  REVIEWER_SESSION_COOKIE,
  REVIEWER_SESSION_TTL_SECONDS,
  createReviewerSessionToken,
  getReviewerSecret,
  isReviewerAuthConfigured,
  isReviewerCookieAuthorized,
  isReviewerRequestAuthorized,
  readReviewerToken,
  reviewerSecretMatches,
  serializeReviewerLogoutCookie,
  serializeReviewerSessionCookie,
  verifyReviewerSessionToken,
} from '../server/reviewer-auth';

const SECRET = 'test-reviewer-secret-0123456789';

describe('reviewer authentication', () => {
  beforeEach(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterEach(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  it('reads a configured secret', () => {
    expect(getReviewerSecret()).toBe(SECRET);
    expect(isReviewerAuthConfigured()).toBe(true);
  });

  it('refuses a missing or short secret', () => {
    delete process.env.REVIEWER_ACCESS_SECRET;

    expect(getReviewerSecret()).toBeNull();
    expect(isReviewerAuthConfigured()).toBe(false);

    process.env.REVIEWER_ACCESS_SECRET = 'too-short';

    expect(getReviewerSecret()).toBeNull();
    expect(isReviewerAuthConfigured()).toBe(false);
  });

  it('matches the correct secret only', () => {
    expect(reviewerSecretMatches(SECRET, SECRET)).toBe(true);
    expect(reviewerSecretMatches(`${SECRET}x`, SECRET)).toBe(false);
    expect(reviewerSecretMatches('', SECRET)).toBe(false);
  });

  it('creates a signed token that does not contain the secret', () => {
    const session = createReviewerSessionToken(SECRET, 1_000_000);

    expect(session.token.split('.')).toHaveLength(2);
    expect(session.token).not.toContain(SECRET);
    expect(session.expiresAt).toBe(
      new Date(
        1_000_000 + REVIEWER_SESSION_TTL_SECONDS * 1000
      ).toISOString()
    );
    expect(session.maxAgeSeconds).toBe(REVIEWER_SESSION_TTL_SECONDS);
  });

  it('verifies a fresh token', () => {
    const session = createReviewerSessionToken(SECRET, 1_000_000);

    expect(verifyReviewerSessionToken(session.token, SECRET, 1_000_001)).toBe(
      true
    );
  });

  it('refuses an expired token at the expiry instant', () => {
    const session = createReviewerSessionToken(SECRET, 1_000_000);
    const expiryMs = 1_000_000 + REVIEWER_SESSION_TTL_SECONDS * 1000;

    expect(verifyReviewerSessionToken(session.token, SECRET, expiryMs)).toBe(
      false
    );
  });

  it('refuses a token signed with another secret', () => {
    const session = createReviewerSessionToken(SECRET, 1_000_000);

    expect(
      verifyReviewerSessionToken(
        session.token,
        'another-reviewer-secret-9876543210',
        1_000_001
      )
    ).toBe(false);
  });

  it('refuses a changed payload or signature', () => {
    const session = createReviewerSessionToken(SECRET, 1_000_000);
    const [payload, signature] = session.token.split('.');
    const longer = Buffer.from(
      JSON.stringify({ exp: 9_999_999_999_999 }),
      'utf8'
    ).toString('base64url');

    expect(
      verifyReviewerSessionToken(`${longer}.${signature}`, SECRET, 1_000_001)
    ).toBe(false);
    expect(
      verifyReviewerSessionToken(
        `${payload}.${signature?.slice(0, -2)}aa`,
        SECRET,
        1_000_001
      )
    ).toBe(false);
  });

  it('refuses a malformed token', () => {
    for (const token of ['', 'abc', 'a.b.c', 'a.', '.b', 'not.base64']) {
      expect(verifyReviewerSessionToken(token, SECRET, 1_000_001)).toBe(false);
    }
  });

  it('serializes an HttpOnly strict cookie', () => {
    const cookie = serializeReviewerSessionCookie('token-value', 60);

    expect(cookie).toContain(`${REVIEWER_SESSION_COOKIE}=token-value`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=60');
  });

  it('adds Secure in production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    try {
      expect(serializeReviewerSessionCookie('token-value')).toContain(
        'Secure'
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('clears the cookie on logout', () => {
    const cookie = serializeReviewerLogoutCookie();

    expect(cookie).toContain(`${REVIEWER_SESSION_COOKIE}=`);
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('HttpOnly');
  });

  it('reads the token from a request cookie', () => {
    const request = new Request('http://localhost/api/reviewer/sessions', {
      headers: {
        cookie: `other=1; ${REVIEWER_SESSION_COOKIE}=abc.def; last=2`,
      },
    });

    expect(readReviewerToken(request)).toBe('abc.def');
    expect(
      readReviewerToken(
        new Request('http://localhost/api/reviewer/sessions')
      )
    ).toBeNull();
  });

  it('authorizes only a valid cookie', () => {
    const session = createReviewerSessionToken(SECRET);

    expect(isReviewerCookieAuthorized(session.token)).toBe(true);
    expect(isReviewerCookieAuthorized(undefined)).toBe(false);
    expect(isReviewerCookieAuthorized('tampered.token')).toBe(false);
  });

  it('authorizes a request with a valid cookie', () => {
    const session = createReviewerSessionToken(SECRET);
    const authorized = new Request('http://localhost/api/reviewer/sessions', {
      headers: {
        cookie: `${REVIEWER_SESSION_COOKIE}=${session.token}`,
      },
    });

    expect(isReviewerRequestAuthorized(authorized)).toBe(true);
    expect(
      isReviewerRequestAuthorized(
        new Request('http://localhost/api/reviewer/sessions')
      )
    ).toBe(false);
  });
});
