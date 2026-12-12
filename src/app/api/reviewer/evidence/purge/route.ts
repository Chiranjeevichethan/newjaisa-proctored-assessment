import { db } from '@/db';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { jsonResponse } from '@/lib/server/api-response';
import {
  deleteEvidenceFile,
  getEvidenceRetentionDays,
} from '@/lib/server/evidence-storage';
import { requireReviewer } from '@/lib/server/reviewer-api';

/**
 * Deletes proctoring snapshot files and rows whose retention window has expired.
 */
export async function POST(request: Request): Promise<Response> {
  const failure = requireReviewer(request);
  if (failure !== null) {
    return failure;
  }

  const now = new Date().toISOString();
  const evidenceRepo = createEvidenceRepository(db);
  const expired = evidenceRepo.findExpired(now);

  for (const item of expired) {
    deleteEvidenceFile(item.storageKey);
  }

  const deletedCount = evidenceRepo.deleteByIds(expired.map((item) => item.id));

  return jsonResponse(
    {
      deletedCount,
      retentionDays: getEvidenceRetentionDays(),
      serverTime: now,
    },
    200
  );
}
