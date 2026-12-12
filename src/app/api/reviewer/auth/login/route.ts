import { z } from 'zod';
import { invalidJsonResponse, jsonResponse } from '@/lib/server/api-response';
import {
  createReviewerSessionToken,
  getReviewerSecret,
  reviewerSecretMatches,
  serializeReviewerSessionCookie,
} from '@/lib/server/reviewer-auth';
import { reviewerNotConfiguredResponse } from '@/lib/server/reviewer-api';

const loginSchema = z
  .object({
    secret: z.string().min(1).max(500),
  })
  .strict();

/**
 * Exchanges the server-side reviewer secret for a signed, HttpOnly session
 * cookie. The secret itself never reaches the browser.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = getReviewerSecret();

  if (secret === null) {
    return reviewerNotConfiguredResponse();
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'Enter the reviewer secret.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  if (!reviewerSecretMatches(parsed.data.secret, secret)) {
    return jsonResponse(
      {
        error: 'invalid_credentials',
        message: 'The reviewer secret is not correct.',
      },
      401
    );
  }

  const session = createReviewerSessionToken(secret);

  return jsonResponse(
    { ok: true, expiresAt: session.expiresAt },
    200,
    {
      'Set-Cookie': serializeReviewerSessionCookie(
        session.token,
        session.maxAgeSeconds
      ),
    }
  );
}
