import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/db';
import { createSessionRepository } from '@/db/repositories/session-repository';
import {
  createSubmissionRepository,
  DuplicateSubmissionError,
} from '@/db/repositories/submission-repository';
import { MAX_CODE_LENGTH, SESSION_STATUS } from '@/domain/constants';
import {
  DEFAULT_LANGUAGE,
  programmingLanguageSchema,
} from '@/lib/assessment/languages';
import { decideSubmission } from '@/lib/assessment/submission-policy';
import { evaluateStoredSubmission } from '@/lib/evaluation/evaluate-submission';
import { authenticateSessionRequest } from '@/lib/server/api-auth';
import {
  invalidJsonResponse,
  jsonResponse,
  notFoundResponse,
  unauthorizedResponse,
} from '@/lib/server/api-response';

const submitSchema = z
  .object({
    sessionId: z.string().min(1).max(100),
    code: z.string().max(MAX_CODE_LENGTH * 2),
    reason: z.enum(['manual', 'expired']),
    language: programmingLanguageSchema.optional(),
  })
  .strict();

const DECISION_STATUS: Record<string, number> = {
  already_submitted: 409,
  session_expired: 409,
  empty_code: 400,
  code_too_long: 400,
};

/**
 * Final submission. A manual submission needs a session that is still open; an
 * automatic submission is accepted at the expiry instant. Candidate code is
 * stored as text and is never run.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = submitSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The submission could not be accepted.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const { sessionId, code, reason } = parsed.data;
  const language = parsed.data.language ?? DEFAULT_LANGUAGE;
  const repository = createSessionRepository(db);
  const auth = authenticateSessionRequest({ request, sessionId, repository });

  if (!auth.ok) {
    return auth.reason === 'not_found'
      ? notFoundResponse()
      : unauthorizedResponse();
  }

  const submissionRepository = createSubmissionRepository(db);
  const existingSubmission = submissionRepository.findBySessionId(sessionId);
  const serverTime = new Date().toISOString();

  const decision = decideSubmission({
    session: auth.session,
    existingSubmission,
    code,
    reason,
    now: serverTime,
  });

  if (!decision.allowed) {
    return jsonResponse(
      {
        error: decision.code,
        message: decision.message,
        status:
          decision.code === 'already_submitted'
            ? SESSION_STATUS.SUBMITTED
            : auth.session.status,
        submittedAt: existingSubmission?.submittedAt ?? null,
        serverTime,
      },
      DECISION_STATUS[decision.code] ?? 400
    );
  }

  try {
    const submission = submissionRepository.createForSession({
      id: randomUUID(),
      sessionId,
      code,
      language,
      reason,
      submittedAt: serverTime,
    });

    // Evaluation is separate from the submission and never changes its code.
    // A failure here must not turn a saved submission into an error.
    try {
      await evaluateStoredSubmission({ database: db, submission });
    } catch (error) {
      console.error(
        'Submission evaluation failed',
        error instanceof Error ? error.name : 'unknown error'
      );
    }

    return jsonResponse(
      {
        sessionId,
        status: SESSION_STATUS.SUBMITTED,
        submittedAt: submission.submittedAt,
        language: submission.language,
        serverTime,
      },
      201
    );
  } catch (error) {
    if (error instanceof DuplicateSubmissionError) {
      const duplicate = submissionRepository.findBySessionId(sessionId);

      return jsonResponse(
        {
          error: 'already_submitted',
          message: 'This assessment already has a submission.',
          status: SESSION_STATUS.SUBMITTED,
          submittedAt: duplicate?.submittedAt ?? null,
          serverTime,
        },
        409
      );
    }

    console.error('Failed to submit an assessment', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'Could not save your submission. Try again.',
        serverTime,
      },
      500
    );
  }
}
