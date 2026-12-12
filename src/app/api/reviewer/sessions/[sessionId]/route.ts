import { db } from '@/db';
import { createEvaluationRepository } from '@/db/repositories/evaluation-repository';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { getEffectiveStatus } from '@/domain/session';
import { jsonResponse, notFoundResponse } from '@/lib/server/api-response';
import { getEvidenceRetentionDays } from '@/lib/server/evidence-storage';
import { requireReviewer } from '@/lib/server/reviewer-api';
import {
  buildActivityReview,
  buildActivityTimeline,
} from '@/lib/reviewer/activity';
import { buildProctoringEvidenceSummary } from '@/lib/reviewer/proctoring-evidence';

interface RouteContext {
  readonly params: Promise<{ sessionId: string }>;
}

/**
 * One session with candidate info, the submitted code, telemetry, activity
 * summary and the review result. The candidate token and reviewer secret are
 * never part of the response.
 */
export async function GET(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const { sessionId } = await context.params;

  try {
    const record = createReviewerRepository(db).findSession(sessionId);

    if (record === null) {
      return notFoundResponse();
    }

    const serverTime = new Date().toISOString();
    const events = createEventRepository(db).findBySessionId(sessionId);
    const evidence = createEvidenceRepository(db).findBySessionId(sessionId);
    const activity = buildActivityReview(events);
    const { session, submission } = record;
    const proctoringEvidence = buildProctoringEvidenceSummary(
      evidence,
      events,
      session.startedAt
    );

    return jsonResponse(
      {
        session: {
          ...session,
          status: getEffectiveStatus(session, serverTime),
        },
        submission:
          submission === null
            ? null
            : {
                id: submission.id,
                language: submission.language,
                reason: submission.reason,
                submittedAt: submission.submittedAt,
                codeLength: submission.code.length,
                code: submission.code,
              },
        events,
        activity: {
          summary: activity.summary,
          warnings: activity.warnings,
          flagCount: activity.flagCount,
        },
        timeline: buildActivityTimeline(
          events,
          submission,
          session.startedAt
        ),
        proctoringEvidence: {
          retentionDays: getEvidenceRetentionDays(),
          ...proctoringEvidence,
        },
        evaluation:
          submission === null
            ? null
            : createEvaluationRepository(db).findBySubmissionId(
                submission.id
              ),
        serverTime,
      },
      200
    );
  } catch (error) {
    console.error('Failed to load a reviewer session', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'The session could not be loaded.',
      },
      500
    );
  }
}
