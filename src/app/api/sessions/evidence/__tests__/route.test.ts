import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import { POST } from '../route';

const TOKEN = 'evidence-candidate-token';
const sessions = createSessionRepository(db);
const evidenceRepo = createEvidenceRepository(db);
const eventRepo = createEventRepository(db);

let tempStorageDir = '';

function insertSession(
  overrides: { token?: string; expiresInMs?: number; status?: 'in_progress' | 'submitted' } = {}
): string {
  const id = randomUUID();
  const now = Date.now();

  sessions.create({
    id,
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: hashCandidateToken(overrides.token ?? TOKEN),
    startedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + (overrides.expiresInMs ?? 10 * 60_000)).toISOString(),
  });

  if (overrides.status === 'submitted') {
    sessions.updateStatus(id, 'submitted');
  }

  return id;
}

function validJpegBlob(): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])], {
    type: 'image/jpeg',
  });
}

function makeUploadRequest(
  sessionId: string,
  options: {
    token?: string | null;
    eventType?: string;
    blob?: Blob;
    capturedAt?: string;
    faceCount?: string;
    confidence?: string;
  } = {}
) {
  const form = new FormData();
  form.set('sessionId', sessionId);
  form.set('eventId', randomUUID());
  form.set('eventType', options.eventType ?? 'multiple_faces');
  form.set('capturedAt', options.capturedAt ?? new Date().toISOString());
  if (options.faceCount !== undefined) {
    form.set('faceCount', options.faceCount);
  }
  if (options.confidence !== undefined) {
    form.set('confidence', options.confidence);
  }
  form.set('image', options.blob ?? validJpegBlob(), 'snapshot.jpg');

  return POST(
    new Request('http://localhost/api/sessions/evidence', {
      method: 'POST',
      headers:
        options.token === null
          ? {}
          : {
              cookie: `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(
                options.token ?? TOKEN
              )}`,
            },
      body: form,
    })
  );
}

describe('POST /api/sessions/evidence', () => {
  beforeEach(() => {
    tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-api-evidence-'));
    process.env.EVIDENCE_STORAGE_DIR = tempStorageDir;
    db.exec('DELETE FROM proctoring_evidence; DELETE FROM events; DELETE FROM sessions;');
  });

  afterEach(() => {
    delete process.env.EVIDENCE_STORAGE_DIR;
    if (tempStorageDir) {
      fs.rmSync(tempStorageDir, { recursive: true, force: true });
    }
  });

  it('stores a valid snapshot privately and records metadata + event', async () => {
    const sessionId = insertSession();

    const response = await makeUploadRequest(sessionId, {
      eventType: 'multiple_faces',
      faceCount: '2',
      confidence: '0.89',
    });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(typeof body.evidenceId).toBe('string');

    const storedEvidence = evidenceRepo.findBySessionId(sessionId);
    expect(storedEvidence).toHaveLength(1);
    expect(storedEvidence[0]?.faceCount).toBe(2);
    expect(storedEvidence[0]?.confidence).toBeCloseTo(0.89, 2);
    expect(
      fs.existsSync(path.join(tempStorageDir, storedEvidence[0]!.storageKey))
    ).toBe(true);

    const events = eventRepo.findBySessionId(sessionId);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('multiple_faces');
  });

  it('blocks unauthenticated or cross-session candidate uploads', async () => {
    const sessionId = insertSession();
    insertSession({ token: 'other-candidate' });

    expect((await makeUploadRequest(sessionId, { token: null })).status).toBe(401);
    expect(
      (await makeUploadRequest(sessionId, { token: 'other-candidate' })).status
    ).toBe(401);
    expect(evidenceRepo.findBySessionId(sessionId)).toHaveLength(0);
  });

  it('rejects non-image payloads masquerading as JPEG', async () => {
    const sessionId = insertSession();
    const fakeBlob = new Blob(['<script>alert(1)</script>'], {
      type: 'image/jpeg',
    });

    const response = await makeUploadRequest(sessionId, { blob: fakeBlob });
    expect(response.status).toBe(400);
    expect(evidenceRepo.findBySessionId(sessionId)).toHaveLength(0);
  });

  it('rejects uploads for submitted or expired sessions', async () => {
    const submittedId = insertSession({ status: 'submitted', token: 'submitted-token' });
    const expiredId = insertSession({ expiresInMs: -5_000, token: 'expired-token' });

    expect((await makeUploadRequest(submittedId, { token: 'submitted-token' })).status).toBe(409);
    expect((await makeUploadRequest(expiredId, { token: 'expired-token' })).status).toBe(410);
  });
});
