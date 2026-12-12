import { describe, it, expect, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { createSubmissionRepository } from '@/db/repositories/submission-repository';
import { DEFAULT_PROCTORING_POLICY } from '@/domain/constants';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import { POST } from '../route';

const TOKEN = 'event-candidate-token';
const repository = createSessionRepository(db);
const events = createEventRepository(db);
const MINUTE_MS = 60_000;

function insertSession(
  options: { startedAgoMs?: number; expiresInMs?: number; token?: string } = {}
): string {
  const id = randomUUID();
  const now = Date.now();

  repository.create({
    id,
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: hashCandidateToken(options.token ?? TOKEN),
    startedAt: new Date(now - (options.startedAgoMs ?? MINUTE_MS)).toISOString(),
    expiresAt: new Date(now + (options.expiresInMs ?? 10 * MINUTE_MS)).toISOString(),
  });

  return id;
}

function eventBody(
  sessionId: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    sessionId,
    eventId: randomUUID(),
    type: 'paste',
    timestamp: new Date().toISOString(),
    metadata: { length: 5 },
    ...overrides,
  };
}

function postEvent(body: unknown, token: string | null = TOKEN) {
  return POST(
    new Request('http://localhost/api/sessions/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token === null
          ? {}
          : { cookie: `${CANDIDATE_TOKEN_COOKIE}=${encodeURIComponent(token)}` }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

describe('POST /api/sessions/events', () => {
  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM events; DELETE FROM sessions;');
    createPolicyRepository(db).update(
      DEFAULT_PROCTORING_POLICY,
      new Date().toISOString()
    );
  });

  it('accepts a paste event and stores only its length', async () => {
    const sessionId = insertSession();
    const body = eventBody(sessionId);

    const response = await postEvent(body);
    const stored = events.findBySessionId(sessionId);

    expect(response.status).toBe(201);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.metadata).toEqual({ length: 5 });
    expect(stored[0]?.id).toBe(`${sessionId}:${body.eventId}`);
  });

  it('accepts tab and snapshot events', async () => {
    const sessionId = insertSession();

    expect(
      (await postEvent(eventBody(sessionId, { type: 'tab_blur', metadata: {} })))
        .status
    ).toBe(201);
    expect(
      (await postEvent(eventBody(sessionId, { type: 'tab_focus', metadata: {} })))
        .status
    ).toBe(201);
    expect(
      (
        await postEvent(
          eventBody(sessionId, { type: 'snapshot', metadata: { codeLength: 42 } })
        )
      ).status
    ).toBe(201);

    expect(events.findBySessionId(sessionId)).toHaveLength(3);
  });

  it('treats a duplicate event id as safe', async () => {
    const sessionId = insertSession();
    const body = eventBody(sessionId);

    const first = await postEvent(body);
    const second = await postEvent(body);
    const secondBody = await second.json();

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(secondBody.duplicate).toBe(true);
    expect(events.findBySessionId(sessionId)).toHaveLength(1);
  });

  it('refuses clipboard contents in paste metadata', async () => {
    const sessionId = insertSession();

    const response = await postEvent(
      eventBody(sessionId, {
        metadata: { length: 5, content: 'copied secret text' },
      })
    );

    expect(response.status).toBe(400);
    expect(events.findBySessionId(sessionId)).toHaveLength(0);
  });

  it('refuses an unsupported event type', async () => {
    const sessionId = insertSession();

    expect(
      (await postEvent(eventBody(sessionId, { type: 'submission' }))).status
    ).toBe(400);
  });

  it('refuses a paste event without a length', async () => {
    const sessionId = insertSession();

    expect(
      (await postEvent(eventBody(sessionId, { metadata: {} }))).status
    ).toBe(400);
  });

  it('refuses an event at the exact expiry instant', async () => {
    const sessionId = insertSession();
    const session = repository.findById(sessionId);

    const response = await postEvent(
      eventBody(sessionId, { timestamp: session?.expiresAt })
    );

    expect(response.status).toBe(400);
  });

  it('refuses an event after expiry', async () => {
    const sessionId = insertSession({
      startedAgoMs: 20 * MINUTE_MS,
      expiresInMs: -MINUTE_MS,
    });

    expect((await postEvent(eventBody(sessionId))).status).toBe(400);
  });

  it('refuses an event before the session started', async () => {
    const sessionId = insertSession({
      startedAgoMs: -MINUTE_MS,
      expiresInMs: 16 * MINUTE_MS,
    });
    const session = repository.findById(sessionId);

    const response = await postEvent(
      eventBody(sessionId, {
        timestamp: new Date(
          Date.parse(session?.startedAt ?? '') - 1
        ).toISOString(),
      })
    );

    expect(response.status).toBe(400);
  });

  it('accepts an event at the exact start instant', async () => {
    const sessionId = insertSession();
    const session = repository.findById(sessionId);

    const response = await postEvent(
      eventBody(sessionId, { timestamp: session?.startedAt })
    );

    expect(response.status).toBe(201);
  });

  it('refuses a loose timestamp', async () => {
    const sessionId = insertSession();

    expect(
      (await postEvent(eventBody(sessionId, { timestamp: '12/12/2026 10:00' })))
        .status
    ).toBe(400);
  });

  it('refuses a request without the candidate cookie', async () => {
    const sessionId = insertSession();

    expect((await postEvent(eventBody(sessionId), null)).status).toBe(401);
  });

  it("refuses another candidate's session", async () => {
    const sessionId = insertSession();
    insertSession({ token: 'other-candidate-token' });

    const response = await postEvent(
      eventBody(sessionId),
      'other-candidate-token'
    );

    expect(response.status).toBe(401);
    expect(events.findBySessionId(sessionId)).toHaveLength(0);
  });

  it('returns 404 for an unknown session', async () => {
    expect((await postEvent(eventBody(randomUUID()))).status).toBe(404);
  });

  it('refuses events after submission', async () => {
    const sessionId = insertSession();
    repository.updateStatus(sessionId, 'submitted');

    expect((await postEvent(eventBody(sessionId))).status).toBe(409);
  });

  it('rejects invalid JSON', async () => {
    expect((await postEvent('not json')).status).toBe(400);
  });

  it('returns the departure count and does not double count a repeated blur', async () => {
    const sessionId = insertSession();

    const first = await (
      await postEvent(
        eventBody(sessionId, { type: 'tab_blur', metadata: {} })
      )
    ).json();
    const second = await (
      await postEvent(
        eventBody(sessionId, { type: 'tab_blur', metadata: {} })
      )
    ).json();

    expect(first.departures).toBe(1);
    expect(second.departures).toBe(1);
  });

  it('warns the candidate at the warning threshold', async () => {
    createPolicyRepository(db).update(
      { warningThreshold: 1, autoSubmitThreshold: 6, autoSubmitEnabled: true },
      new Date().toISOString()
    );
    const sessionId = insertSession();

    const body = await (
      await postEvent(
        eventBody(sessionId, { type: 'tab_blur', metadata: {} })
      )
    ).json();

    expect(body.warning).toBe(true);
    expect(body.policy).toMatchObject({
      warningThreshold: 1,
      autoSubmitThreshold: 6,
      autoSubmitEnabled: true,
    });
  });

  it('auto-submits the latest saved draft at the tab threshold', async () => {
    createPolicyRepository(db).update(
      { warningThreshold: 1, autoSubmitThreshold: 2, autoSubmitEnabled: true },
      new Date().toISOString()
    );
    const sessionId = insertSession();
    const draftCode = 'def summarise_sales(records):\n    return {}';

    repository.saveDraft(
      sessionId,
      draftCode,
      'python',
      new Date().toISOString()
    );

    await postEvent(eventBody(sessionId, { type: 'tab_blur', metadata: {} }));
    await postEvent(eventBody(sessionId, { type: 'tab_focus', metadata: {} }));
    const response = await postEvent(
      eventBody(sessionId, { type: 'tab_blur', metadata: {} })
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.departures).toBe(2);
    expect(body.automaticSubmission).toMatchObject({
      reason: 'tab_policy',
      language: 'python',
    });

    const submission = createSubmissionRepository(db).findBySessionId(
      sessionId
    );

    expect(submission?.reason).toBe('tab_policy');
    expect(submission?.language).toBe('python');
    expect(submission?.code).toBe(draftCode);
    expect(repository.findById(sessionId)?.status).toBe('submitted');
  });

  it('does not auto-submit when the policy is disabled', async () => {
    createPolicyRepository(db).update(
      { warningThreshold: 1, autoSubmitThreshold: 2, autoSubmitEnabled: false },
      new Date().toISOString()
    );
    const sessionId = insertSession();

    await postEvent(eventBody(sessionId, { type: 'tab_blur', metadata: {} }));
    await postEvent(eventBody(sessionId, { type: 'tab_focus', metadata: {} }));
    const body = await (
      await postEvent(
        eventBody(sessionId, { type: 'tab_blur', metadata: {} })
      )
    ).json();

    expect(body.departures).toBe(2);
    expect(body.automaticSubmission).toBeNull();
    expect(repository.findById(sessionId)?.status).toBe('in_progress');
    expect(
      createSubmissionRepository(db).findBySessionId(sessionId)
    ).toBeNull();
  });

  it('cannot create a duplicate automatic submission', async () => {
    createPolicyRepository(db).update(
      { warningThreshold: 1, autoSubmitThreshold: 1, autoSubmitEnabled: true },
      new Date().toISOString()
    );
    const sessionId = insertSession();

    await postEvent(eventBody(sessionId, { type: 'tab_blur', metadata: {} }));

    const lateEvent = await postEvent(
      eventBody(sessionId, { type: 'tab_focus', metadata: {} })
    );
    const count = db
      .prepare('SELECT COUNT(*) AS total FROM submissions WHERE session_id = ?')
      .get(sessionId) as { total: number };

    expect(lateEvent.status).toBe(409);
    expect(count.total).toBe(1);
  });
});
