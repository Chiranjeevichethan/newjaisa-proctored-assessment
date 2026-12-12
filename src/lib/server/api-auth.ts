import type { SessionRepository } from '@/db/repositories/session-repository';
import type { AssessmentSession } from '@/domain/types';
import { verifyCandidateToken } from './candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from './session-cookie';

const MAX_SESSION_ID_LENGTH = 100;

/** Reads one cookie value from a raw `Cookie` header. */
export function readCookieValue(
  cookieHeader: string | null,
  name: string
): string | null {
  if (cookieHeader === null || cookieHeader.trim().length === 0) {
    return null;
  }

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');

    if (separator === -1) {
      continue;
    }

    if (part.slice(0, separator).trim() !== name) {
      continue;
    }

    const value = part.slice(separator + 1).trim();

    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  return null;
}

/** The raw candidate token from the HttpOnly cookie, if the request has one. */
export function readCandidateToken(request: Request): string | null {
  return readCookieValue(
    request.headers.get('cookie'),
    CANDIDATE_TOKEN_COOKIE
  );
}

export type SessionAuthFailure = 'not_found' | 'unauthorized';

export type SessionAuthResult =
  | { readonly ok: true; readonly session: AssessmentSession }
  | { readonly ok: false; readonly reason: SessionAuthFailure };

export interface AuthenticateSessionInput {
  readonly request: Request;
  readonly sessionId: string;
  readonly repository: SessionRepository;
}

/**
 * Loads a session and proves that the request comes from its candidate. The
 * raw cookie token is hashed and compared with the stored hash, so a candidate
 * can never act on another session by changing the session id.
 */
export function authenticateSessionRequest({
  request,
  sessionId,
  repository,
}: AuthenticateSessionInput): SessionAuthResult {
  if (
    sessionId.trim().length === 0 ||
    sessionId.length > MAX_SESSION_ID_LENGTH
  ) {
    return { ok: false, reason: 'not_found' };
  }

  const session = repository.findById(sessionId);

  if (session === null) {
    return { ok: false, reason: 'not_found' };
  }

  const token = readCandidateToken(request);
  const tokenHash = repository.findTokenHashById(sessionId);

  if (
    token === null ||
    tokenHash === null ||
    !verifyCandidateToken(token, tokenHash)
  ) {
    return { ok: false, reason: 'unauthorized' };
  }

  return { ok: true, session };
}
