import { ASSESSMENT_DURATION_SECONDS } from '@/domain/constants';

/**
 * The candidate access token is kept in an HttpOnly cookie. JavaScript in the
 * browser cannot read it, and it never goes to localStorage.
 */
export const CANDIDATE_TOKEN_COOKIE = 'nj_candidate_token';

export interface CandidateTokenCookieOptions {
  /** Set `Secure` in production so the cookie only travels over HTTPS. */
  readonly secure: boolean;
  readonly maxAgeSeconds?: number;
}

/** Builds the `Set-Cookie` value for a new candidate token. */
export function serializeCandidateTokenCookie(
  token: string,
  options: CandidateTokenCookieOptions
): string {
  const maxAgeSeconds = options.maxAgeSeconds ?? ASSESSMENT_DURATION_SECONDS;

  const parts = [
    `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];

  if (options.secure) {
    parts.push('Secure');
  }

  return parts.join('; ');
}
