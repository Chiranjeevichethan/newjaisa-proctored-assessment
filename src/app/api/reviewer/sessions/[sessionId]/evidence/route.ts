import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { buildProctoringEvidenceSummary } from '@/lib/reviewer/proctoring-evidence';
import { jsonResponse, notFoundResponse } from '@/lib/server/api-response';
import {
  deleteEvidenceFile,
  getEvidenceRetentionDays,
} from '@/lib/server/evidence-storage';
import { requireReviewer } from '@/lib/server/reviewer-api';

interface RouteContext {
  readonly params: Promise<{ sessionId: string }>;
}

export async function GET(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);
  if (failure !== null) {
    return failure;
  }

  const { sessionId } = await context.params;
  const record = createReviewerRepository(db).findSession(sessionId);

  if (record === null) {
    return notFoundResponse();
  }

  const evidence = createEvidenceRepository(db).findBySessionId(sessionId);
  const events = createEventRepository(db).findBySessionId(sessionId);
  const summary = buildProctoringEvidenceSummary(
    evidence,
    events,
    record.session.startedAt
  );

  return jsonResponse(
    {
      retentionDays: getEvidenceRetentionDays(),
      summary,
      serverTime: new Date().toISOString(),
    },
    200
  );
}

export async function DELETE(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);
  if (failure !== null) {
    return failure;
  }

  const { sessionId } = await context.params;
  const record = createReviewerRepository(db).findSession(sessionId);

  if (record === null) {
    return notFoundResponse();
  }

  const deleted = createEvidenceRepository(db).deleteBySessionId(sessionId);

  for (const item of deleted) {
    deleteEvidenceFile(item.storageKey);
  }

  return jsonResponse(
    {
      deletedCount: deleted.length,
      serverTime: new Date().toISOString(),
    },
    200
  );
}
