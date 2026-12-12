import { jsonResponse } from '@/lib/server/api-response';
import { serializeReviewerLogoutCookie } from '@/lib/server/reviewer-auth';

/** Clears the reviewer session cookie. */
export async function POST(): Promise<Response> {
  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': serializeReviewerLogoutCookie(),
  });
}
