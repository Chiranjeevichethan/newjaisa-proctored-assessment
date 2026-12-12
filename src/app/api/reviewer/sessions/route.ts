import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { jsonResponse } from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';
import {
  buildRoster,
  computeRosterCounts,
  groupEventsBySession,
} from '@/lib/reviewer/roster';

/** The reviewer roster with live counts. No candidate token is returned. */
export async function GET(request: Request): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  try {
    const now = new Date().toISOString();
    const records = createReviewerRepository(db).listSessions();
    const eventsBySession = groupEventsBySession(
      createEventRepository(db).findAll()
    );
    const sessions = buildRoster(records, eventsBySession, now);

    return jsonResponse(
      {
        sessions,
        counts: computeRosterCounts(sessions),
        serverTime: now,
      },
      200
    );
  } catch (error) {
    console.error('Failed to load the reviewer roster', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'The sessions could not be loaded.',
      },
      500
    );
  }
}
