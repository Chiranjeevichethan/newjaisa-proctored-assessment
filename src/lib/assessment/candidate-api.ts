/** Browser helpers for the candidate assessment APIs. */

import type {
  EvaluationCaseResult,
  EvaluationStatus,
  EvaluationVerdict,
} from '@/domain/questions';
import type {
  ProctoringEvidenceEventType,
  SubmissionLanguage,
} from '@/domain/types';
import type { PublicTestSummary } from '@/lib/evaluation/public-tests';

export type SubmissionReason = 'manual' | 'expired';

export type ServerSubmissionReason = SubmissionReason | 'tab_policy';

export type CandidateEventType =
  | 'tab_blur'
  | 'tab_focus'
  | 'paste'
  | 'snapshot'
  | 'fullscreen_exit'
  | 'fullscreen_enter'
  | 'screen_share_interrupted'
  | 'screen_share_restored'
  | 'camera_interrupted'
  | 'camera_restored'
  | 'multiple_faces'
  | 'face_absent'
  | 'phone_detected';

export interface CandidateEventInput {
  readonly type: CandidateEventType;
  readonly timestamp: string;
  readonly metadata: Record<string, unknown>;
}

export type SaveDraftOutcome =
  | { readonly ok: true; readonly savedAt: string }
  | { readonly ok: false; readonly message: string };

export interface CandidateHiddenEvaluationSummary {
  readonly status: EvaluationStatus;
  readonly verdict: EvaluationVerdict | null;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly message: string | null;
  readonly cases: readonly EvaluationCaseResult[];
}

export interface CandidateSubmissionEvaluation {
  readonly passedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly publicTests: PublicTestSummary;
  readonly hiddenTests: CandidateHiddenEvaluationSummary;
}

export type SubmitOutcome =
  | {
      readonly ok: true;
      readonly submittedAt: string;
      readonly evaluation: CandidateSubmissionEvaluation | null;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly submittedAt: string | null;
    };

export interface RunCodeResult {
  readonly status:
    | 'accepted'
    | 'wrong_answer'
    | 'compile_error'
    | 'runtime_error'
    | 'timeout'
    | 'provider_error';
  readonly stdout: string;
  readonly stderr: string;
  readonly compileOutput: string;
  readonly timeMs: number | null;
  readonly memoryKb: number | null;
  readonly message: string | null;
  readonly publicTests?: PublicTestSummary;
}

export type RunCodeOutcome =
  | { readonly ok: true; readonly result: RunCodeResult }
  | { readonly ok: false; readonly code: string; readonly message: string };

export interface AutomaticSubmissionNotice {
  readonly submittedAt: string;
  readonly reason: ServerSubmissionReason;
}

/** Result of a proctoring event call. */
export interface EventRecordOutcome {
  readonly ok: boolean;
  /** Genuine tab departures, when the server counted them. */
  readonly departures: number | null;
  readonly warning: boolean;
  /** Set when the server applied the tab-switch policy. */
  readonly submission: AutomaticSubmissionNotice | null;
}

function readJsonObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

async function readResponseBody(
  response: Response
): Promise<Record<string, unknown> | null> {
  try {
    return readJsonObject(await response.json());
  } catch {
    return null;
  }
}

function readMessage(
  body: Record<string, unknown> | null,
  fallback: string
): string {
  return typeof body?.message === 'string' ? body.message : fallback;
}

function createEventId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Saves the draft. The server never changes the expiry from this call. */
export async function saveDraft(
  sessionId: string,
  code: string,
  language: SubmissionLanguage
): Promise<SaveDraftOutcome> {
  try {
    const response = await fetch(
      `/api/sessions/${encodeURIComponent(sessionId)}/draft`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, language }),
        cache: 'no-store',
        credentials: 'same-origin',
      }
    );

    const body = await readResponseBody(response);

    if (response.ok && typeof body?.savedAt === 'string') {
      return { ok: true, savedAt: body.savedAt };
    }

    return {
      ok: false,
      message: readMessage(body, 'The draft could not be saved.'),
    };
  } catch {
    return {
      ok: false,
      message: 'Network problem. Your code stays in this tab.',
    };
  }
}

/**
 * Sends one proctoring event. `keepalive` lets a blur event leave the page with
 * the request. The event id is random, so a retry is safe: the server ignores a
 * duplicate id.
 */
export async function recordEvent(
  sessionId: string,
  event: CandidateEventInput
): Promise<EventRecordOutcome> {
  try {
    const response = await fetch('/api/sessions/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        eventId: createEventId(),
        type: event.type,
        timestamp: event.timestamp,
        metadata: event.metadata,
      }),
      cache: 'no-store',
      credentials: 'same-origin',
      keepalive: true,
    });

    if (!response.ok) {
      return { ok: false, departures: null, warning: false, submission: null };
    }

    const body = await readResponseBody(response);
    const submission = readJsonObject(body?.automaticSubmission);

    return {
      ok: true,
      departures:
        typeof body?.departures === 'number' ? body.departures : null,
      warning: body?.warning === true,
      submission:
        submission !== null && typeof submission.submittedAt === 'string'
          ? {
              submittedAt: submission.submittedAt,
              reason:
                submission.reason === 'expired' ||
                submission.reason === 'manual' ||
                submission.reason === 'tab_policy'
                  ? submission.reason
                  : 'tab_policy',
            }
          : null,
    };
  } catch {
    return { ok: false, departures: null, warning: false, submission: null };
  }
}

/**
 * Runs code against a visible sample input. The server owns the endpoint,
 * language id and limits; the browser sends only code, language and stdin.
 */
export async function runCandidateCode(
  sessionId: string,
  code: string,
  language: SubmissionLanguage,
  stdin: string
): Promise<RunCodeOutcome> {
  try {
    const response = await fetch('/api/sessions/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, code, language, stdin }),
      cache: 'no-store',
      credentials: 'same-origin',
    });

    const body = await readResponseBody(response);
    const run = readJsonObject(body?.result);
    const publicTestsRaw = readJsonObject(body?.publicTests);
    const publicTests =
      publicTestsRaw !== null && Array.isArray(publicTestsRaw.cases)
        ? (publicTestsRaw as unknown as PublicTestSummary)
        : undefined;

    if (
      response.ok &&
      run !== null &&
      typeof run.status === 'string' &&
      typeof run.stdout === 'string'
    ) {
      return {
        ok: true,
        result: {
          status: run.status as RunCodeResult['status'],
          stdout: run.stdout,
          stderr: typeof run.stderr === 'string' ? run.stderr : '',
          compileOutput:
            typeof run.compileOutput === 'string' ? run.compileOutput : '',
          timeMs: typeof run.timeMs === 'number' ? run.timeMs : null,
          memoryKb: typeof run.memoryKb === 'number' ? run.memoryKb : null,
          message: typeof run.message === 'string' ? run.message : null,
          publicTests,
        },
      };
    }

    return {
      ok: false,
      code: typeof body?.error === 'string' ? body.error : 'unknown_error',
      message: readMessage(body, 'The code could not be run.'),
    };
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message: 'Network problem. The code was not run.',
    };
  }
}

export type UploadEvidenceOutcome =
  | {
      readonly ok: true;
      readonly status: number;
      readonly evidenceId: string;
      readonly expiresAt: string;
    }
  | { readonly ok: false; readonly status: number | null; readonly message: string };

/**
 * Uploads one still webcam snapshot for a confirmed proctoring alert or
 * interruption through the authenticated candidate API.
 */
export async function uploadProctoringEvidence(input: {
  readonly sessionId: string;
  readonly eventType: ProctoringEvidenceEventType;
  readonly capturedAt: string;
  readonly imageBlob: Blob;
  readonly faceCount?: number | null;
  readonly confidence?: number | null;
  readonly details?: Record<string, unknown>;
}): Promise<UploadEvidenceOutcome> {
  try {
    const formData = new FormData();
    formData.set('sessionId', input.sessionId);
    formData.set('eventId', createEventId());
    formData.set('eventType', input.eventType);
    formData.set('capturedAt', input.capturedAt);
    formData.set('image', input.imageBlob, 'snapshot.jpg');

    if (input.faceCount !== undefined && input.faceCount !== null) {
      formData.set('faceCount', String(input.faceCount));
    }

    if (input.confidence !== undefined && input.confidence !== null) {
      formData.set('confidence', String(input.confidence));
    }

    if (input.details !== undefined) {
      formData.set('details', JSON.stringify(input.details));
    }

    const response = await fetch('/api/sessions/evidence', {
      method: 'POST',
      body: formData,
      cache: 'no-store',
      credentials: 'same-origin',
    });

    const body = await readResponseBody(response);

    if (
      response.ok &&
      typeof body?.evidenceId === 'string' &&
      typeof body?.expiresAt === 'string'
    ) {
      return {
        ok: true,
        status: response.status,
        evidenceId: body.evidenceId,
        expiresAt: body.expiresAt,
      };
    }

    return {
      ok: false,
      status: response.status,
      message: readMessage(body, 'Could not upload proctoring snapshot.'),
    };
  } catch {
    return {
      ok: false,
      status: null,
      message: 'Network problem while uploading proctoring snapshot.',
    };
  }
}

/** Final submission. Safe to retry: a duplicate returns `already_submitted`. */
export async function submitAssessment(
  sessionId: string,
  code: string,
  language: SubmissionLanguage,
  reason: SubmissionReason
): Promise<SubmitOutcome> {
  try {
    const response = await fetch('/api/sessions/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, code, language, reason }),
      cache: 'no-store',
      credentials: 'same-origin',
    });

    const body = await readResponseBody(response);

    if (response.ok && typeof body?.submittedAt === 'string') {
      const evaluationObj = readJsonObject(body?.evaluation);
      return {
        ok: true,
        submittedAt: body.submittedAt,
        evaluation:
          evaluationObj !== null
            ? (evaluationObj as unknown as CandidateSubmissionEvaluation)
            : null,
      };
    }

    return {
      ok: false,
      code: typeof body?.error === 'string' ? body.error : 'unknown_error',
      message: readMessage(body, 'Your submission was not saved. Try again.'),
      submittedAt:
        typeof body?.submittedAt === 'string' ? body.submittedAt : null,
    };
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message: 'Network problem. Your submission was not saved.',
      submittedAt: null,
    };
  }
}
