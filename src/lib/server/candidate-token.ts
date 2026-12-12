import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Candidate access tokens.
 *
 * A raw token is returned to the candidate once, when the session starts. Only
 * its SHA-256 hash is stored in the database. Never log the raw token, and
 * never return it again after creation.
 */

/** 32 random bytes give 256 bits of entropy. */
export const CANDIDATE_TOKEN_BYTES = 32;

/** Creates a new URL-safe random token. Store only its hash. */
export function generateCandidateToken(): string {
  return randomBytes(CANDIDATE_TOKEN_BYTES).toString('base64url');
}

/**
 * Hashes a token with SHA-256, as a lowercase hex string. The hash is safe to
 * store and to compare; the token itself is not.
 */
export function hashCandidateToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Compares a raw token with a stored hash in constant time. Use this on the
 * server before it shows a session to a client.
 */
export function verifyCandidateToken(
  token: string,
  expectedHash: string
): boolean {
  const actual = Buffer.from(hashCandidateToken(token), 'utf8');
  const expected = Buffer.from(expectedHash, 'utf8');

  if (actual.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(actual, expected);
}
