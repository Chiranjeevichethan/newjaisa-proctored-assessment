import { describe, it, expect } from 'vitest';
import {
  CANDIDATE_TOKEN_COOKIE,
  serializeCandidateTokenCookie,
} from '../server/session-cookie';

describe('serializeCandidateTokenCookie', () => {
  it('writes an HttpOnly, SameSite cookie for the whole site', () => {
    const cookie = serializeCandidateTokenCookie('abc123', { secure: false });

    expect(cookie).toContain(`${CANDIDATE_TOKEN_COOKIE}=abc123`);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('lasts for the 15 minute assessment by default', () => {
    const cookie = serializeCandidateTokenCookie('abc123', { secure: false });

    expect(cookie).toContain('Max-Age=900');
  });

  it('accepts a custom max age', () => {
    const cookie = serializeCandidateTokenCookie('abc123', {
      secure: false,
      maxAgeSeconds: 60,
    });

    expect(cookie).toContain('Max-Age=60');
  });

  it('adds Secure only when asked', () => {
    expect(
      serializeCandidateTokenCookie('abc123', { secure: false })
    ).not.toContain('Secure');

    expect(
      serializeCandidateTokenCookie('abc123', { secure: true })
    ).toContain('Secure');
  });

  it('encodes characters that could break the cookie', () => {
    const cookie = serializeCandidateTokenCookie('a b;c=d', { secure: false });

    expect(cookie).toContain(
      `${CANDIDATE_TOKEN_COOKIE}=a%20b%3Bc%3Dd`
    );
  });
});
