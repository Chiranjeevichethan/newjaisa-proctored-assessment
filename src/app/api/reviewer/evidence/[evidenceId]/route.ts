import { db } from '@/db';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { jsonResponse, notFoundResponse } from '@/lib/server/api-response';
import {
  deleteEvidenceFile,
  readEvidenceFile,
} from '@/lib/server/evidence-storage';
import { requireReviewer } from '@/lib/server/reviewer-api';

interface RouteContext {
  readonly params: Promise<{ evidenceId: string }>;
}

export async function GET(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);
  if (failure !== null) {
    return failure;
  }

  const { evidenceId } = await context.params;
  const record = createEvidenceRepository(db).findById(evidenceId);

  if (record === null) {
    return notFoundResponse();
  }

  const bytes = readEvidenceFile(record.storageKey);

  if (bytes === null) {
    if (process.env.NODE_ENV === 'development') {
      console.debug(`[Reviewer Evidence] File missing for id=${evidenceId}`);
    }
    return notFoundResponse();
  }

  if (process.env.NODE_ENV === 'development') {
    console.debug(
      `[Reviewer Evidence] Serving id=${evidenceId} (${bytes.byteLength} bytes, ${record.mimeType})`
    );
  }

  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': record.mimeType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function DELETE(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);
  if (failure !== null) {
    return failure;
  }

  const { evidenceId } = await context.params;
  const deleted = createEvidenceRepository(db).deleteById(evidenceId);

  if (deleted === null) {
    return notFoundResponse();
  }

  deleteEvidenceFile(deleted.storageKey);

  return jsonResponse(
    {
      deletedId: deleted.id,
      serverTime: new Date().toISOString(),
    },
    200
  );
}
