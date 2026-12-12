import {
  isReviewerAuthConfigured,
  isReviewerRequestAuthorized,
} from './reviewer-auth';
import { jsonResponse } from './api-response';

const NOT_CONFIGURED_MESSAGE =
  'Reviewer access is not configured. Set REVIEWER_ACCESS_SECRET on the server.';

/**
 * Returns a response when the request may not use the reviewer API, or null
 * when it may. Used by every reviewer route handler.
 */
export function requireReviewer(request: Request): Response | null {
  if (!isReviewerAuthConfigured()) {
    return jsonResponse(
      { error: 'reviewer_auth_not_configured', message: NOT_CONFIGURED_MESSAGE },
      503
    );
  }

  if (!isReviewerRequestAuthorized(request)) {
    return jsonResponse(
      {
        error: 'unauthorized',
        message: 'Reviewer sign-in is required.',
      },
      401
    );
  }

  return null;
}

export function reviewerNotConfiguredResponse(): Response {
  return jsonResponse(
    { error: 'reviewer_auth_not_configured', message: NOT_CONFIGURED_MESSAGE },
    503
  );
}
