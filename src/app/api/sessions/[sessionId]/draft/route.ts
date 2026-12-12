import { z } from 'zod';
import { db } from '@/db';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { MAX_CODE_LENGTH, SESSION_STATUS } from '@/domain/constants';
import { getEffectiveStatus } from '@/domain/session';
import { programmingLanguageSchema } from '@/lib/assessment/languages';
import { authenticateSessionRequest } from '@/lib/server/api-auth';
import {
  invalidJsonResponse,
  jsonResponse,
  notFoundResponse,
  unauthorizedResponse,
} from '@/lib/server/api-response';

interface RouteContext {
  readonly params: Promise<{ sessionId: string }>;
}

const draftSchema = z
  .object({
    code: z
      .string()
      .max(
        MAX_CODE_LENGTH,
        `Code must be ${MAX_CODE_LENGTH} characters or less`
      ),
    language: programmingLanguageSchema,
  })
  .strict();

/**
 * Autosaves the candidate's code. The update touches the draft columns only,
 * so the assessment expiry can never move.
 */
export async function PUT(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const { sessionId } = await context.params;

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = draftSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The draft could not be saved.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const repository = createSessionRepository(db);
  const auth = authenticateSessionRequest({ request, sessionId, repository });

  if (!auth.ok) {
    return auth.reason === 'not_found'
      ? notFoundResponse()
      : unauthorizedResponse();
  }

  const serverTime = new Date().toISOString();
  const status = getEffectiveStatus(auth.session, serverTime);

  if (status === SESSION_STATUS.SUBMITTED) {
    return jsonResponse(
      {
        error: 'already_submitted',
        message: 'This assessment is already submitted.',
        serverTime,
      },
      409
    );
  }

  if (status === SESSION_STATUS.EXPIRED) {
    return jsonResponse(
      {
        error: 'session_expired',
        message: 'The assessment time is over.',
        expiresAt: auth.session.expiresAt,
        serverTime,
      },
      410
    );
  }

  const session = repository.saveDraft(
    sessionId,
    parsed.data.code,
    parsed.data.language,
    serverTime
  );

  if (session === null) {
    return jsonResponse(
      {
        error: 'session_closed',
        message: 'This assessment cannot be edited any more.',
        serverTime,
      },
      409
    );
  }

  return jsonResponse(
    {
      savedAt: serverTime,
      expiresAt: session.expiresAt,
      language: parsed.data.language,
      serverTime,
    },
    200
  );
}
