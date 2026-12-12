import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { SESSION_STATUS } from '@/domain/constants';
import { getEffectiveStatus } from '@/domain/session';
import { authenticateSessionRequest } from '@/lib/server/api-auth';
import {
  countTabDepartures,
  toProctoringPolicyView,
} from '@/lib/proctoring/tab-policy';
import {
  jsonResponse,
  notFoundResponse,
  unauthorizedResponse,
} from '@/lib/server/api-response';

interface RouteContext {
  readonly params: Promise<{ sessionId: string }>;
}

/**
 * Resumes an assessment. The candidate token is checked first, so a session id
 * alone reveals nothing. Status and timestamps come from the server.
 */
export async function GET(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const { sessionId } = await context.params;
  const repository = createSessionRepository(db);

  const auth = authenticateSessionRequest({ request, sessionId, repository });

  if (!auth.ok) {
    return auth.reason === 'not_found'
      ? notFoundResponse()
      : unauthorizedResponse();
  }

  const session = auth.session;
  const serverTime = new Date().toISOString();
  const status = getEffectiveStatus(session, serverTime);

  if (status === SESSION_STATUS.SUBMITTED) {
    return jsonResponse(
      {
        error: 'already_submitted',
        status,
        submittedAt: session.submittedAt,
        serverTime,
      },
      409
    );
  }

  if (status === SESSION_STATUS.EXPIRED) {
    return jsonResponse(
      {
        error: 'session_expired',
        status,
        expiresAt: session.expiresAt,
        serverTime,
      },
      410
    );
  }

  const policy = createPolicyRepository(db).get();
  const events = createEventRepository(db).findBySessionId(session.id);
  const questionRepository = createQuestionRepository(db);
  // The session keeps the version it was given. If it has none (an older row),
  // the current published question is shown.
  const question =
    questionRepository.findQuestionForSession(session.id) ??
    questionRepository.findAssignableQuestion();

  return jsonResponse(
    {
      sessionId: session.id,
      question: question === null ? null : { ...question },
      candidateName: session.candidateName,
      candidateEmail: session.candidateEmail,
      status,
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
      serverTime,
      draft: repository.findDraft(session.id),
      policy: toProctoringPolicyView(policy),
      departures: countTabDepartures(events),
    },
    200
  );
}
