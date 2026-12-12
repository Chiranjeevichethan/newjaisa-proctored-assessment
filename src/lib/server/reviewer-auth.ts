import {
  createHash,
  createHmac,
  timingSafeEqual,
} from 'node:crypto';
import { readCookieValue } from './api-auth';

export const REVIEWER_SESSION_COOKIE = 'nj_reviewer_session';
export const REVIEWER_SESSION_TTL_SECONDS = 8 * 60 * 60;

/** A short secret is refused instead of being trusted. */
const MIN_SECRET_LENGTH = 16;

interface ReviewerTokenPayload {
  readonly exp: number;
}

/**
 * The reviewer secret is read from the server environment. It is never sent to
 * the browser, and no fallback password exists.
 */
export function getReviewerSecret(): string | null {
  const secret = process.env.REVIEWER_ACCESS_SECRET?.trim() ?? '';

  return secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export function isReviewerAuthConfigured(): boolean {
  return getReviewerSecret() !== null;
}

/**
 * Compares two secrets in constant time. Both values are hashed first, so the
 * comparison time does not reveal the length of the configured secret.
 */
export function reviewerSecretMatches(
  provided: string,
  expected: string
): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();

  return timingSafeEqual(providedDigest, expectedDigest);
}

function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function constantTimeEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');

  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export interface ReviewerSessionToken {
  readonly token: string;
  readonly expiresAt: string;
  readonly maxAgeSeconds: number;
}

/**
 * Creates a signed session token. The cookie never holds the secret itself,
 * only an expiry time and an HMAC signature that the server can check.
 */
export function createReviewerSessionToken(
  secret: string,
  nowMs: number = Date.now()
): ReviewerSessionToken {
  const expiresAtMs = nowMs + REVIEWER_SESSION_TTL_SECONDS * 1000;
  const payload: ReviewerTokenPayload = { exp: expiresAtMs };
  const encodedPayload = Buffer.from(
    JSON.stringify(payload),
    'utf8'
  ).toString('base64url');

  return {
    token: `${encodedPayload}.${signPayload(encodedPayload, secret)}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    maxAgeSeconds: REVIEWER_SESSION_TTL_SECONDS,
  };
}

export function verifyReviewerSessionToken(
  token: string,
  secret: string,
  nowMs: number = Date.now()
): boolean {
  const parts = token.split('.');

  if (parts.length !== 2) {
    return false;
  }

  const [encodedPayload, signature] = parts;

  if (encodedPayload === undefined || signature === undefined) {
    return false;
  }

  if (!constantTimeEquals(signature, signPayload(encodedPayload, secret))) {
    return false;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<ReviewerTokenPayload>;

    return (
      typeof payload.exp === 'number' &&
      Number.isFinite(payload.exp) &&
      nowMs < payload.exp
    );
  } catch {
    return false;
  }
}

function isSecureCookieRequired(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function serializeReviewerSessionCookie(
  token: string,
  maxAgeSeconds: number = REVIEWER_SESSION_TTL_SECONDS
): string {
  const attributes = [
    `${REVIEWER_SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ];

  if (isSecureCookieRequired()) {
    attributes.push('Secure');
  }

  return attributes.join('; ');
}

export function serializeReviewerLogoutCookie(): string {
  const attributes = [
    `${REVIEWER_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];

  if (isSecureCookieRequired()) {
    attributes.push('Secure');
  }

  return attributes.join('; ');
}

/** Reads the reviewer cookie from a raw request. */
export function readReviewerToken(request: Request): string | null {
  return readCookieValue(
    request.headers.get('cookie'),
    REVIEWER_SESSION_COOKIE
  );
}

/** True when the cookie value is a valid, unexpired signed session. */
export function isReviewerCookieAuthorized(
  token: string | undefined | null,
  nowMs: number = Date.now()
): boolean {
  const secret = getReviewerSecret();

  if (secret === null || typeof token !== 'string' || token.length === 0) {
    return false;
  }

  return verifyReviewerSessionToken(token, secret, nowMs);
}

/** Checks reviewer authentication for an API request. */
export function isReviewerRequestAuthorized(
  request: Request,
  nowMs: number = Date.now()
): boolean {
  return isReviewerCookieAuthorized(readReviewerToken(request), nowMs);
}
