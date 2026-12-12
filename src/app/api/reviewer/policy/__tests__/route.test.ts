import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { DEFAULT_PROCTORING_POLICY } from '@/domain/constants';
import {
  createReviewerSessionToken,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';
import { GET, PATCH } from '../route';

const SECRET = 'reviewer-policy-secret-0123456789';

function authorizedCookie(): string {
  return `${REVIEWER_SESSION_COOKIE}=${
    createReviewerSessionToken(SECRET).token
  }`;
}

function getPolicy(cookie: string | null = authorizedCookie()) {
  return GET(
    new Request('http://localhost/api/reviewer/policy', {
      headers: cookie === null ? {} : { cookie },
    })
  );
}

function patchPolicy(
  body: unknown,
  cookie: string | null = authorizedCookie()
) {
  return PATCH(
    new Request('http://localhost/api/reviewer/policy', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie === null ? {} : { cookie }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

describe('/api/reviewer/policy', () => {
  beforeAll(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  beforeEach(() => {
    createPolicyRepository(db).update(
      DEFAULT_PROCTORING_POLICY,
      new Date().toISOString()
    );
  });

  it('refuses both methods without a reviewer cookie', async () => {
    expect((await getPolicy(null)).status).toBe(401);
    expect((await patchPolicy({ ...DEFAULT_PROCTORING_POLICY }, null)).status).toBe(
      401
    );
  });

  it('returns the active policy', async () => {
    const response = await getPolicy();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.policy).toEqual(DEFAULT_PROCTORING_POLICY);
  });

  it('stores a valid policy', async () => {
    const response = await patchPolicy({
      warningThreshold: 2,
      autoSubmitThreshold: 4,
      autoSubmitEnabled: false,
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.policy).toEqual({
      warningThreshold: 2,
      autoSubmitThreshold: 4,
      autoSubmitEnabled: false,
    });
    expect(createPolicyRepository(db).get()).toMatchObject(body.policy);
  });

  it('refuses an automatic threshold that is not after the warning', async () => {
    const response = await patchPolicy({
      warningThreshold: 5,
      autoSubmitThreshold: 5,
      autoSubmitEnabled: true,
    });

    expect(response.status).toBe(400);
    expect(createPolicyRepository(db).get()).toMatchObject(
      DEFAULT_PROCTORING_POLICY
    );
  });

  it('refuses invalid values and unknown fields', async () => {
    const invalidBodies = [
      { warningThreshold: 0, autoSubmitThreshold: 5, autoSubmitEnabled: true },
      { warningThreshold: 2, autoSubmitThreshold: 1, autoSubmitEnabled: true },
      { warningThreshold: 2.5, autoSubmitThreshold: 5, autoSubmitEnabled: true },
      { warningThreshold: 2, autoSubmitThreshold: 5, autoSubmitEnabled: 'yes' },
      {
        warningThreshold: 2,
        autoSubmitThreshold: 5,
        autoSubmitEnabled: true,
        secret: 'nope',
      },
    ];

    for (const body of invalidBodies) {
      expect((await patchPolicy(body)).status).toBe(400);
    }
  });

  it('refuses invalid JSON', async () => {
    expect((await patchPolicy('not json')).status).toBe(400);
  });

  it('never returns the reviewer secret', async () => {
    const text = JSON.stringify(await (await getPolicy()).json());

    expect(text).not.toContain(SECRET);
  });
});
