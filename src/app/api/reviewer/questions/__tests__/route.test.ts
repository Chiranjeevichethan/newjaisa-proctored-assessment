import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import {
  createReviewerSessionToken,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';
import { GET as listQuestions, POST as createQuestion } from '../route';
import {
  GET as getQuestion,
  PUT as updateQuestion,
} from '../[questionId]/route';
import { PATCH as publishQuestion } from '../[questionId]/publish/route';

const SECRET = 'reviewer-question-secret-0123456789';

function cookieHeader(secret = SECRET): string {
  return `${REVIEWER_SESSION_COOKIE}=${
    createReviewerSessionToken(secret).token
  }`;
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Sum two numbers',
    description: 'Read two integers and print their sum.',
    difficulty: 'easy',
    constraints: ['Read from standard input.'],
    timeLimitSeconds: 600,
    languages: ['python', 'javascript'],
    starterCode: { python: 'print(sum(map(int, input().split())))' },
    examples: [{ input: '1 2', output: '3' }],
    hiddenTestCases: [{ input: '4 5', expectedOutput: '9' }],
    ...overrides,
  };
}

function listRequest(cookie: string | null = cookieHeader()) {
  return listQuestions(
    new Request('http://localhost/api/reviewer/questions', {
      headers: cookie === null ? {} : { cookie },
    })
  );
}

function createRequest(
  body: unknown,
  cookie: string | null = cookieHeader()
) {
  return createQuestion(
    new Request('http://localhost/api/reviewer/questions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie === null ? {} : { cookie }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

function detailRequest(
  questionId: string,
  cookie: string | null = cookieHeader()
) {
  return getQuestion(
    new Request(`http://localhost/api/reviewer/questions/${questionId}`, {
      headers: cookie === null ? {} : { cookie },
    }),
    { params: Promise.resolve({ questionId }) }
  );
}

function updateRequest(
  questionId: string,
  body: unknown,
  cookie: string | null = cookieHeader()
) {
  return updateQuestion(
    new Request(`http://localhost/api/reviewer/questions/${questionId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie === null ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ questionId }) }
  );
}

function publishRequest(
  questionId: string,
  body: unknown,
  cookie: string | null = cookieHeader()
) {
  return publishQuestion(
    new Request(
      `http://localhost/api/reviewer/questions/${questionId}/publish`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(cookie === null ? {} : { cookie }),
        },
        body: JSON.stringify(body),
      }
    ),
    { params: Promise.resolve({ questionId }) }
  );
}

describe('/api/reviewer/questions', () => {
  beforeAll(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  beforeEach(() => {
    db.exec('DELETE FROM sessions; DELETE FROM questions;');
  });

  it('refuses every method without a reviewer cookie', async () => {
    expect((await listRequest(null)).status).toBe(401);
    expect((await createRequest(validBody(), null)).status).toBe(401);
    expect((await detailRequest('x', null)).status).toBe(401);
    expect((await updateRequest('x', validBody(), null)).status).toBe(401);
    expect((await publishRequest('x', { published: true }, null)).status).toBe(
      401
    );
  });

  it('creates a draft question and lists it', async () => {
    const response = await createRequest(validBody());
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.summary).toMatchObject({
      status: 'draft',
      versionNumber: 1,
      title: 'Sum two numbers',
    });
    expect(body.currentVersion.hiddenTestCases).toHaveLength(1);

    const list = await (await listRequest()).json();

    expect(list.questions).toHaveLength(1);
    expect(list.questions[0].title).toBe('Sum two numbers');
    expect(list.questions[0]).not.toHaveProperty('hiddenTestCases');
  });

  it('returns hidden tests only to a reviewer', async () => {
    const created = await (await createRequest(validBody())).json();
    const detail = await (await detailRequest(created.summary.id)).json();

    expect(detail.currentVersion.hiddenTestCases).toEqual([
      { position: 1, input: '4 5', expectedOutput: '9' },
    ]);
  });

  it('rejects invalid inputs', async () => {
    const invalidBodies = [
      validBody({ title: 'x' }),
      validBody({ difficulty: 'extreme' }),
      validBody({ languages: [] }),
      validBody({ languages: ['ruby'] }),
      validBody({ hiddenTestCases: [] }),
      validBody({ hiddenTestCases: [{ input: '1', expectedOutput: '' }] }),
      validBody({ timeLimitSeconds: 10 }),
      validBody({ starterCode: { ruby: 'puts 1' } }),
      { ...validBody(), secret: 'nope' },
    ];

    for (const body of invalidBodies) {
      expect((await createRequest(body)).status).toBe(400);
    }
  });

  it('rejects invalid JSON', async () => {
    expect((await createRequest('not json')).status).toBe(400);
  });

  it('edits a draft without a new version', async () => {
    const created = await (await createRequest(validBody())).json();
    const response = await updateRequest(
      created.summary.id,
      validBody({ title: 'Sum two integers' })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.summary.versionNumber).toBe(1);
    expect(body.currentVersion.title).toBe('Sum two integers');
  });

  it('creates a new version after publish', async () => {
    const created = await (await createRequest(validBody())).json();

    await publishRequest(created.summary.id, { published: true });
    const updated = await (
      await updateRequest(
        created.summary.id,
        validBody({ title: 'Version two title' })
      )
    ).json();

    expect(updated.summary.versionNumber).toBe(2);
    expect(updated.summary.status).toBe('published');
    expect(updated.currentVersion.title).toBe('Version two title');

    const original = await (
      await detailRequest(created.summary.id)
    ).json();

    expect(original.summary.versionNumber).toBe(2);
  });

  it('publishes and unpublishes', async () => {
    const created = await (await createRequest(validBody())).json();

    const published = await (
      await publishRequest(created.summary.id, { published: true })
    ).json();
    expect(published.summary.status).toBe('published');

    const unpublished = await (
      await publishRequest(created.summary.id, { published: false })
    ).json();
    expect(unpublished.summary.status).toBe('unpublished');
  });

  it('rejects an invalid publish body', async () => {
    const created = await (await createRequest(validBody())).json();

    expect(
      (await publishRequest(created.summary.id, { published: 'yes' })).status
    ).toBe(400);
    expect(
      (await publishRequest(created.summary.id, {})).status
    ).toBe(400);
  });

  it('returns 404 for unknown questions', async () => {
    expect((await detailRequest('missing')).status).toBe(404);
    expect((await updateRequest('missing', validBody())).status).toBe(404);
    expect(
      (await publishRequest('missing', { published: true })).status
    ).toBe(404);
  });
});
