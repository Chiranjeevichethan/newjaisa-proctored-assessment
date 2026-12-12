import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import {
  createSubmissionRepository,
  DuplicateSubmissionError,
} from '@/db/repositories/submission-repository';
import {
  DEFAULT_PROGRAMMING_LANGUAGE,
  EVENT_TYPES,
  SESSION_STATUS,
} from '@/domain/constants';
import { getEffectiveStatus } from '@/domain/session';
import { validateTelemetryEvent } from '@/domain/telemetry';
import { evaluateStoredSubmission } from '@/lib/evaluation/evaluate-submission';
import type { SubmissionLanguage } from '@/domain/types';
import {
  countTabDepartures,
  isWarningReached,
  shouldAutoSubmitForTabs,
  toProctoringPolicyView,
} from '@/lib/proctoring/tab-policy';
import { authenticateSessionRequest } from '@/lib/server/api-auth';
import {
  invalidJsonResponse,
  jsonResponse,
  notFoundResponse,
  unauthorizedResponse,
} from '@/lib/server/api-response';

const CLIENT_EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

const eventSchema = z
  .object({
    sessionId: z.string().min(1).max(100),
    eventId: z
      .string()
      .regex(
        CLIENT_EVENT_ID_PATTERN,
        'eventId must be 8 to 64 letters, digits, dashes or underscores'
      ),
    type: z.enum([
      EVENT_TYPES.TAB_BLUR,
      EVENT_TYPES.TAB_FOCUS,
      EVENT_TYPES.PASTE,
      EVENT_TYPES.SNAPSHOT,
      EVENT_TYPES.FULLSCREEN_EXIT,
      EVENT_TYPES.FULLSCREEN_ENTER,
      EVENT_TYPES.SCREEN_SHARE_INTERRUPTED,
      EVENT_TYPES.SCREEN_SHARE_RESTORED,
      EVENT_TYPES.CAMERA_INTERRUPTED,
      EVENT_TYPES.CAMERA_RESTORED,
      EVENT_TYPES.MULTIPLE_FACES,
      EVENT_TYPES.FACE_ABSENT,
      EVENT_TYPES.PHONE_DETECTED,
    ]),
    timestamp: z.string().min(1).max(40),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

interface AutomaticSubmission {
  readonly submittedAt: string;
  readonly reason: 'tab_policy';
  readonly language: SubmissionLanguage;
}

/**
 * Records one proctoring event for the candidate's own session.
 *
 * Tab events also run the tab-switch policy on the server. When the automatic
 * submission threshold is reached, the server stores the latest saved draft
 * and closes the session. The browser cannot set thresholds or decide this.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = eventSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The event was not accepted.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const { sessionId, eventId, type, timestamp, metadata } = parsed.data;
  const repository = createSessionRepository(db);
  const auth = authenticateSessionRequest({ request, sessionId, repository });

  if (!auth.ok) {
    return auth.reason === 'not_found'
      ? notFoundResponse()
      : unauthorizedResponse();
  }

  const serverTime = new Date().toISOString();
  const effectiveStatus = getEffectiveStatus(auth.session, serverTime);

  if (effectiveStatus === SESSION_STATUS.SUBMITTED) {
    return jsonResponse(
      {
        error: 'already_submitted',
        message: 'This assessment is closed.',
        serverTime,
      },
      409
    );
  }

  const validation = validateTelemetryEvent(
    {
      id: eventId,
      sessionId,
      type,
      timestamp,
      metadata: metadata ?? {},
    },
    {
      sessionId,
      timing: {
        startedAt: auth.session.startedAt,
        expiresAt: auth.session.expiresAt,
      },
    }
  );

  if (!validation.valid) {
    return jsonResponse(
      {
        error: 'invalid_event',
        message: 'The event did not pass validation.',
        issues: validation.errors,
        serverTime,
      },
      400
    );
  }

  const eventRepository = createEventRepository(db);

  const created = eventRepository.create({
    id: `${sessionId}:${eventId}`,
    sessionId,
    type: validation.value.type,
    timestamp: validation.value.timestamp,
    metadata: validation.value.metadata as Record<string, unknown>,
  });

  let departures: number | null = null;
  let policy: ReturnType<typeof toProctoringPolicyView> | null = null;
  let warning = false;
  let automaticSubmission: AutomaticSubmission | null = null;

  if (
    validation.value.type === EVENT_TYPES.TAB_BLUR ||
    validation.value.type === EVENT_TYPES.TAB_FOCUS
  ) {
    const policyRecord = createPolicyRepository(db).get();
    policy = toProctoringPolicyView(policyRecord);
    departures = countTabDepartures(
      eventRepository.findBySessionId(sessionId)
    );
    warning = isWarningReached(departures, policyRecord);

    if (
      shouldAutoSubmitForTabs({
        departures,
        policy: policyRecord,
        status: getEffectiveStatus(auth.session, serverTime),
      })
    ) {
      const draft = repository.findDraft(sessionId);
      const submissions = createSubmissionRepository(db);

      try {
        const submission = submissions.createForSession({
          id: randomUUID(),
          sessionId,
          code: draft?.code ?? '',
          language: draft?.language ?? DEFAULT_PROGRAMMING_LANGUAGE,
          reason: 'tab_policy',
          submittedAt: serverTime,
        });

        automaticSubmission = {
          submittedAt: submission.submittedAt,
          reason: 'tab_policy',
          language: submission.language,
        };

        try {
          await evaluateStoredSubmission({ database: db, submission });
        } catch (evaluationError) {
          console.error(
            'Automatic submission evaluation failed',
            evaluationError instanceof Error
              ? evaluationError.name
              : 'unknown error'
          );
        }
      } catch (error) {
        if (!(error instanceof DuplicateSubmissionError)) {
          throw error;
        }

        const existing = submissions.findBySessionId(sessionId);

        if (existing !== null) {
          automaticSubmission = {
            submittedAt: existing.submittedAt,
            reason: 'tab_policy',
            language: existing.language,
          };
        }
      }
    }
  }

  return jsonResponse(
    {
      accepted: true,
      duplicate: created.duplicate,
      eventId,
      departures,
      policy,
      warning,
      automaticSubmission,
      serverTime,
    },
    created.duplicate ? 200 : 201
  );
}
