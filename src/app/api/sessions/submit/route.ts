import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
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
import { evaluatePublicExamples } from '@/lib/evaluation/public-tests';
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
    let evaluationSummary: Record<string, unknown> | null = null;
    try {
      const hiddenEval = await evaluateStoredSubmission({
        database: db,
        submission,
      });

      const question =
        createQuestionRepository(db).findQuestionForSession(sessionId);

      const publicEval =
        question !== null && question.languages.includes(language)
          ? (
              await evaluatePublicExamples({
                examples: question.examples,
                language,
                sourceCode: code,
                question: {
                  sqlSchema: question.sqlSchema,
                  sqlSampleData: question.sqlSampleData,
                },
              })
            ).summary
          : { passedCount: 0, failedCount: 0, totalCount: 0, cases: [] };

      evaluationSummary = {
        passedCount: publicEval.passedCount + hiddenEval.passedCount,
        failedCount: publicEval.failedCount + hiddenEval.failedCount,
        totalCount: publicEval.totalCount + hiddenEval.totalCount,
        publicTests: publicEval,
        hiddenTests: {
          status: hiddenEval.status,
          verdict: hiddenEval.verdict,
          passedCount: hiddenEval.passedCount,
          failedCount: hiddenEval.failedCount,
          totalCount: hiddenEval.totalCount,
          message: hiddenEval.message,
          // Safe status-only metadata; never includes hidden inputs or expected outputs.
          cases: hiddenEval.cases,
        },
      };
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
        evaluation: evaluationSummary,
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
