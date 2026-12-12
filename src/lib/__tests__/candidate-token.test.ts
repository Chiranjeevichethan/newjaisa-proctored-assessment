import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  CANDIDATE_TOKEN_BYTES,
  generateCandidateToken,
  hashCandidateToken,
  verifyCandidateToken,
} from '../server/candidate-token';

describe('generateCandidateToken', () => {
  it('creates a URL-safe token of the expected length', () => {
    const token = generateCandidateToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).toHaveLength(43); // 32 bytes in base64url, no padding
  });

  it('decodes to the configured number of random bytes', () => {
    const token = generateCandidateToken();
    const decoded = Buffer.from(token, 'base64url');

    expect(decoded).toHaveLength(CANDIDATE_TOKEN_BYTES);
  });

  it('does not repeat tokens', () => {
    const tokens = new Set(
      Array.from({ length: 100 }, () => generateCandidateToken())
    );

    expect(tokens.size).toBe(100);
  });
});

describe('hashCandidateToken', () => {
  it('returns the SHA-256 hash as 64 lowercase hex characters', () => {
    const hash = hashCandidateToken('token-value');

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('matches the SHA-256 of the token', () => {
    const token = generateCandidateToken();
    const expected = createHash('sha256').update(token, 'utf8').digest('hex');

    expect(hashCandidateToken(token)).toBe(expected);
  });

  it('is stable for the same token', () => {
    const token = generateCandidateToken();

    expect(hashCandidateToken(token)).toBe(hashCandidateToken(token));
  });

  it('gives different hashes for different tokens', () => {
    const first = hashCandidateToken('token-one');
    const second = hashCandidateToken('token-two');

    expect(first).not.toBe(second);
  });

  it('does not contain the raw token', () => {
    const token = generateCandidateToken();

    expect(hashCandidateToken(token)).not.toContain(token);
  });
});

describe('verifyCandidateToken', () => {
  it('accepts a token that matches the stored hash', () => {
    const token = generateCandidateToken();

    expect(verifyCandidateToken(token, hashCandidateToken(token))).toBe(true);
  });

  it('rejects a different token', () => {
    const token = generateCandidateToken();
    const otherToken = generateCandidateToken();

    expect(verifyCandidateToken(otherToken, hashCandidateToken(token))).toBe(
      false
    );
  });

  it('rejects an empty token', () => {
    const token = generateCandidateToken();

    expect(verifyCandidateToken('', hashCandidateToken(token))).toBe(false);
  });

  it('rejects a hash of the wrong length', () => {
    expect(verifyCandidateToken('token', 'abc')).toBe(false);
  });

  it('rejects an empty hash', () => {
    expect(verifyCandidateToken('token', '')).toBe(false);
  });
});
