import { cookies } from 'next/headers';
import {
  isReviewerCookieAuthorized,
  REVIEWER_SESSION_COOKIE,
} from './reviewer-auth';

/** Checks reviewer authentication for a server-rendered page. */
export async function isReviewerPageAuthorized(): Promise<boolean> {
  const cookieStore = await cookies();

  return isReviewerCookieAuthorized(
    cookieStore.get(REVIEWER_SESSION_COOKIE)?.value
  );
}
