import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import {
  buildEvidenceStorageKey,
  writeEvidenceFile,
} from '@/lib/server/evidence-storage';
import {
  createReviewerSessionToken,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import {
  DELETE as deleteSingleEvidence,
  GET as getSingleEvidence,
} from '../[evidenceId]/route';
import {
  DELETE as deleteSessionEvidence,
  GET as getSessionEvidence,
} from '../../sessions/[sessionId]/evidence/route';
import { POST as purgeExpiredEvidence } from '../purge/route';

const SECRET = 'reviewer-evidence-secret-0123456789';
const sessions = createSessionRepository(db);
const evidenceRepo = createEvidenceRepository(db);

let tempStorageDir = '';

function reviewerCookie(): string {
  return `${REVIEWER_SESSION_COOKIE}=${createReviewerSessionToken(SECRET).token}`;
}

function seedEvidence(options: { expiresAt?: string } = {}) {
  const sessionId = randomUUID();
  const evidenceId = randomUUID();
  const now = new Date().toISOString();

  sessions.create({
    id: sessionId,
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: hashCandidateToken(`candidate-token-${sessionId}`),
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  });

  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const storageKey = buildEvidenceStorageKey(sessionId, evidenceId, 'image/jpeg');
  writeEvidenceFile(storageKey, bytes, tempStorageDir);

  evidenceRepo.create({
    id: evidenceId,
    sessionId,
    eventType: 'phone_detected',
    capturedAt: now,
    faceCount: 1,
    confidence: 0.78,
    mimeType: 'image/jpeg',
    byteSize: bytes.byteLength,
    storageKey,
    details: { label: 'cell phone' },
    expiresAt: options.expiresAt ?? new Date(Date.now() + 86_400_000).toISOString(),
    createdAt: now,
  });

  return { sessionId, evidenceId, storageKey, bytes };
}

describe('Reviewer evidence APIs', () => {
  beforeAll(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  beforeEach(() => {
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-rev-evidence-'));
    process.env.EVIDENCE_STORAGE_DIR = tempStorageDir;
    db.exec('DELETE FROM proctoring_evidence; DELETE FROM events; DELETE FROM sessions;');
  });

  afterEach(() => {
    delete process.env.EVIDENCE_STORAGE_DIR;
    if (tempStorageDir) {
      fs.rmSync(tempStorageDir, { recursive: true, force: true });
    }
  });

  it('denies unauthenticated and candidate access to snapshots', async () => {
    const { sessionId, evidenceId } = seedEvidence();
    const candidateHeader = `${CANDIDATE_TOKEN_COOKIE}=candidate-token-${sessionId}`;

    expect(
      (
        await getSingleEvidence(
          new Request(`http://localhost/api/reviewer/evidence/${evidenceId}`),
          { params: Promise.resolve({ evidenceId }) }
        )
      ).status
    ).toBe(401);

    expect(
      (
        await getSingleEvidence(
          new Request(`http://localhost/api/reviewer/evidence/${evidenceId}`, {
            headers: { cookie: candidateHeader },
          }),
          { params: Promise.resolve({ evidenceId }) }
        )
      ).status
    ).toBe(401);

    expect(
      (
        await getSessionEvidence(
          new Request(`http://localhost/api/reviewer/sessions/${sessionId}/evidence`, {
            headers: { cookie: candidateHeader },
          }),
          { params: Promise.resolve({ sessionId }) }
        )
      ).status
    ).toBe(401);
  });

  it('streams private snapshot bytes to authenticated reviewers and supports deletion', async () => {
    const { sessionId, evidenceId, storageKey, bytes } = seedEvidence();

    const listRes = await getSessionEvidence(
      new Request(`http://localhost/api/reviewer/sessions/${sessionId}/evidence`, {
        headers: { cookie: reviewerCookie() },
      }),
      { params: Promise.resolve({ sessionId }) }
    );
    const listBody = await listRes.json();
    expect(listRes.status).toBe(200);
    expect(listBody.summary.phoneDetectionCount).toBe(1);

    const imgRes = await getSingleEvidence(
      new Request(`http://localhost/api/reviewer/evidence/${evidenceId}`, {
        headers: { cookie: reviewerCookie() },
      }),
      { params: Promise.resolve({ evidenceId }) }
    );
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('Content-Type')).toBe('image/jpeg');
    expect(imgRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(Array.from(new Uint8Array(await imgRes.arrayBuffer()))).toEqual(
      Array.from(bytes)
    );

    const delRes = await deleteSingleEvidence(
      new Request(`http://localhost/api/reviewer/evidence/${evidenceId}`, {
        method: 'DELETE',
        headers: { cookie: reviewerCookie() },
      }),
      { params: Promise.resolve({ evidenceId }) }
    );
    expect(delRes.status).toBe(200);
    expect(evidenceRepo.findById(evidenceId)).toBeNull();
    expect(fs.existsSync(path.join(tempStorageDir, storageKey))).toBe(false);
  });

  it('deletes all session evidence and purges expired evidence', async () => {
    const expired = seedEvidence({
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const active = seedEvidence({
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const purgeRes = await purgeExpiredEvidence(
      new Request('http://localhost/api/reviewer/evidence/purge', {
        method: 'POST',
        headers: { cookie: reviewerCookie() },
      })
    );
    const purgeBody = await purgeRes.json();
    expect(purgeRes.status).toBe(200);
    expect(purgeBody.deletedCount).toBe(1);
    expect(evidenceRepo.findById(expired.evidenceId)).toBeNull();
    expect(evidenceRepo.findById(active.evidenceId)).not.toBeNull();

    const delSessionRes = await deleteSessionEvidence(
      new Request(
        `http://localhost/api/reviewer/sessions/${active.sessionId}/evidence`,
        {
          method: 'DELETE',
          headers: { cookie: reviewerCookie() },
        }
      ),
      { params: Promise.resolve({ sessionId: active.sessionId }) }
    );
    const delSessionBody = await delSessionRes.json();
    expect(delSessionRes.status).toBe(200);
    expect(delSessionBody.deletedCount).toBe(1);
    expect(evidenceRepo.findById(active.evidenceId)).toBeNull();
  });
});
