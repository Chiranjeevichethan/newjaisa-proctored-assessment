import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import {
  EVIDENCE_EVENT_TYPES,
  MAX_EVIDENCE_BYTES,
  SESSION_STATUS,
} from '@/domain/constants';
import { getEffectiveStatus } from '@/domain/session';
import { parseIsoTimestamp } from '@/domain/timestamps';
import type { ProctoringEvidenceEventType } from '@/domain/types';
import { authenticateSessionRequest } from '@/lib/server/api-auth';
import {
  jsonResponse,
  notFoundResponse,
  unauthorizedResponse,
} from '@/lib/server/api-response';
import {
  buildEvidenceStorageKey,
  calculateEvidenceExpiry,
  deleteEvidenceFile,
  getEvidenceRetentionDays,
  validateEvidenceImage,
  writeEvidenceFile,
} from '@/lib/server/evidence-storage';
import { evidenceUploadRateLimiter } from '@/lib/server/rate-limit';

const CLIENT_EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

const metadataSchema = z
  .object({
    sessionId: z.string().min(1).max(100),
    eventId: z
      .string()
      .regex(
        CLIENT_EVENT_ID_PATTERN,
        'eventId must be 8 to 64 letters, digits, dashes or underscores'
      )
      .optional(),
    eventType: z.enum(EVIDENCE_EVENT_TYPES),
    capturedAt: z.string().min(1).max(40),
    faceCount: z.number().int().min(0).max(50).nullable().optional(),
    confidence: z.number().min(0).max(1).nullable().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

function parseOptionalNumber(raw: FormDataEntryValue | null): number | null | undefined {
  if (raw === null || typeof raw !== 'string' || raw.trim() === '') {
    return undefined;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function parseOptionalDetails(
  raw: FormDataEntryValue | null
): Record<string, unknown> | undefined {
  if (raw === null || typeof raw !== 'string' || raw.trim() === '') {
    return undefined;
  }

  const parsed = JSON.parse(raw) as unknown;

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid details');
  }

  return parsed as Record<string, unknown>;
}

function toEventMetadata(
  eventType: ProctoringEvidenceEventType,
  evidenceId: string,
  faceCount: number | null,
  confidence: number | null,
  details: Record<string, unknown>
): Record<string, unknown> {
  if (eventType === 'multiple_faces' || eventType === 'face_absent') {
    return {
      faceCount: faceCount ?? (eventType === 'face_absent' ? 0 : 2),
      ...(confidence === null ? {} : { confidence }),
      evidenceId,
    };
  }

  if (eventType === 'phone_detected') {
    return {
      confidence: confidence ?? 0.5,
      ...(typeof details.label === 'string' && details.label.trim()
        ? { label: details.label.trim().slice(0, 60) }
        : {}),
      evidenceId,
    };
  }

  if (eventType === 'screen_share_interrupted') {
    return {
      ...(typeof details.reason === 'string' && details.reason.trim()
        ? { reason: details.reason.trim().slice(0, 200) }
        : {}),
      ...(typeof details.displaySurface === 'string' &&
      details.displaySurface.trim()
        ? { displaySurface: details.displaySurface.trim().slice(0, 40) }
        : {}),
      evidenceId,
    };
  }

  return {
    ...(typeof details.reason === 'string' && details.reason.trim()
      ? { reason: details.reason.trim().slice(0, 200) }
      : {}),
    evidenceId,
  };
}

/**
 * Authenticated endpoint for candidate webcam snapshot evidence uploads.
 * Only accepts an image for the authenticated candidate's open session and
 * stores the bytes privately outside public/.
 */
export async function POST(request: Request): Promise<Response> {
  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return jsonResponse(
      {
        error: 'invalid_form_data',
        message: 'Request body must be multipart form data.',
      },
      400
    );
  }

  const fileEntry = formData.get('image');
  const sessionIdEntry = formData.get('sessionId');
  const eventIdEntry = formData.get('eventId');
  const eventTypeEntry = formData.get('eventType');
  const capturedAtEntry = formData.get('capturedAt');

  let parsedDetails: Record<string, unknown> | undefined;
  try {
    parsedDetails = parseOptionalDetails(formData.get('details'));
  } catch {
    return jsonResponse(
      { error: 'invalid_input', message: 'Invalid details metadata.' },
      400
    );
  }

  const parsed = metadataSchema.safeParse({
    sessionId: typeof sessionIdEntry === 'string' ? sessionIdEntry : '',
    eventId:
      typeof eventIdEntry === 'string' && eventIdEntry.trim().length > 0
        ? eventIdEntry.trim()
        : undefined,
    eventType: typeof eventTypeEntry === 'string' ? eventTypeEntry : '',
    capturedAt: typeof capturedAtEntry === 'string' ? capturedAtEntry : '',
    faceCount: parseOptionalNumber(formData.get('faceCount')),
    confidence: parseOptionalNumber(formData.get('confidence')),
    details: parsedDetails,
  });

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'Evidence metadata is invalid.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const { sessionId, eventType, capturedAt } = parsed.data;
  const eventId = parsed.data.eventId ?? randomUUID();
  const faceCount = parsed.data.faceCount ?? null;
  const confidence = parsed.data.confidence ?? null;
  const details = parsed.data.details ?? {};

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
        serverTime,
      },
      410
    );
  }

  const capturedMs = parseIsoTimestamp(capturedAt);
  const startedMs = parseIsoTimestamp(auth.session.startedAt);
  const expiresMs = parseIsoTimestamp(auth.session.expiresAt);

  if (
    capturedMs === null ||
    startedMs === null ||
    expiresMs === null ||
    capturedMs < startedMs ||
    capturedMs >= expiresMs
  ) {
    return jsonResponse(
      {
        error: 'invalid_timestamp',
        message: 'Evidence timestamp is outside the active session window.',
        serverTime,
      },
      400
    );
  }

  const limit = evidenceUploadRateLimiter.consume(sessionId);

  if (!limit.allowed) {
    return jsonResponse(
      {
        error: 'rate_limited',
        message: `Too many snapshot uploads. Retry in ${limit.retryAfterSeconds} seconds.`,
        retryAfterSeconds: limit.retryAfterSeconds,
        serverTime,
      },
      429
    );
  }

  if (
    fileEntry === null ||
    typeof fileEntry === 'string' ||
    typeof (fileEntry as Blob).arrayBuffer !== 'function'
  ) {
    return jsonResponse(
      { error: 'missing_image', message: 'A webcam snapshot image is required.' },
      400
    );
  }

  const blob = fileEntry as Blob;

  if (blob.size > MAX_EVIDENCE_BYTES) {
    return jsonResponse(
      {
        error: 'image_too_large',
        message: `Snapshot exceeds ${Math.round(MAX_EVIDENCE_BYTES / 1024)} KB.`,
        serverTime,
      },
      413
    );
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const imageCheck = validateEvidenceImage(bytes, blob.type);

  if (!imageCheck.valid) {
    return jsonResponse(
      {
        error: 'invalid_image',
        message: imageCheck.message,
        serverTime,
      },
      400
    );
  }

  const evidenceId = randomUUID();
  const normalizedCapturedAt = new Date(capturedMs).toISOString();
  const storageKey = buildEvidenceStorageKey(
    sessionId,
    evidenceId,
    imageCheck.mimeType
  );
  const expiresAt = calculateEvidenceExpiry(
    normalizedCapturedAt,
    getEvidenceRetentionDays()
  );

  try {
    writeEvidenceFile(storageKey, bytes);

    const evidenceRepo = createEvidenceRepository(db);
    const eventRepo = createEventRepository(db);

    const record = evidenceRepo.create({
      id: evidenceId,
      sessionId,
      eventType,
      capturedAt: normalizedCapturedAt,
      faceCount,
      confidence,
      mimeType: imageCheck.mimeType,
      byteSize: bytes.byteLength,
      storageKey,
      details,
      expiresAt,
      createdAt: serverTime,
    });

    eventRepo.create({
      id: `${sessionId}:${eventId}`,
      sessionId,
      type: eventType,
      timestamp: normalizedCapturedAt,
      metadata: toEventMetadata(
        eventType,
        record.id,
        faceCount,
        confidence,
        details
      ),
    });

    if (process.env.NODE_ENV === 'development') {
      console.debug(
        `[Evidence API] Stored ${record.eventType} (${record.byteSize} bytes) id=${record.id} session=${sessionId}`
      );
    }

    return jsonResponse(
      {
        evidenceId: record.id,
        eventType: record.eventType,
        capturedAt: record.capturedAt,
        expiresAt: record.expiresAt,
        serverTime,
      },
      201
    );
  } catch (error) {
    deleteEvidenceFile(storageKey);
    console.error('Failed to store proctoring evidence', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'Could not store proctoring snapshot.',
        serverTime,
      },
      500
    );
  }
}
