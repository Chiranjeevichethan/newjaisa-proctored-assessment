import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import { POST } from '../route';

const TOKEN = 'run-candidate-token';

function insertSession(
  options: {
    startedAgoMs?: number;
    expiresInMs?: number;
    status?: 'in_progress' | 'submitted';
    questionVersionId?: string;
  } = {}
): string {
  const id = randomUUID();
  const now = Date.now();

  createSessionRepository(db).create({
    id,
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: hashCandidateToken(TOKEN),
    startedAt: new Date(now - (options.startedAgoMs ?? 60_000)).toISOString(),
    expiresAt: new Date(now + (options.expiresInMs ?? 600_000)).toISOString(),
    questionVersionId: options.questionVersionId,
  });

  if (options.status === 'submitted') {
    createSessionRepository(db).updateStatus(id, 'submitted');
  }

  return id;
}

function runRequest(
  body: unknown,
  token: string | null = TOKEN
): Promise<Response> {
  return POST(
    new Request('http://localhost/api/sessions/run', {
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

function validBody(sessionId: string) {
  return {
    sessionId,
    code: 'print(1 + 2)',
    language: 'python',
    stdin: '1 2',
  };
}

const originalUrl = process.env.JUDGE0_API_URL;
const originalKey = process.env.JUDGE0_API_KEY;
const originalPollInterval = process.env.JUDGE0_POLL_INTERVAL_MS;

describe('POST /api/sessions/run', () => {
  beforeEach(() => {
    db.exec('DELETE FROM submissions; DELETE FROM sessions;');
    delete process.env.JUDGE0_API_URL;
    delete process.env.JUDGE0_API_KEY;
    process.env.JUDGE0_POLL_INTERVAL_MS = '10';
  });

  afterEach(() => {
    vi.unstubAllGlobals();

    if (originalUrl === undefined) {
      delete process.env.JUDGE0_API_URL;
    } else {
      process.env.JUDGE0_API_URL = originalUrl;
    }

    if (originalKey === undefined) {
      delete process.env.JUDGE0_API_KEY;
    } else {
      process.env.JUDGE0_API_KEY = originalKey;
    }

    if (originalPollInterval === undefined) {
      delete process.env.JUDGE0_POLL_INTERVAL_MS;
    } else {
      process.env.JUDGE0_POLL_INTERVAL_MS = originalPollInterval;
    }
  });

  it('requires a candidate cookie', async () => {
    const sessionId = insertSession();

    expect((await runRequest(validBody(sessionId), null)).status).toBe(401);
  });

  it('returns 404 for an unknown session', async () => {
    expect((await runRequest(validBody(randomUUID()))).status).toBe(404);
  });

  it('rejects invalid bodies', async () => {
    const sessionId = insertSession();
    const invalidBodies = [
      { ...validBody(sessionId), language: 'ruby' },
      { ...validBody(sessionId), language: 42 },
      { ...validBody(sessionId), code: '' },
      { ...validBody(sessionId), code: 'x'.repeat(50_001) },
      { ...validBody(sessionId), stdin: 'x'.repeat(10_001) },
      { ...validBody(sessionId), endpoint: 'https://evil.example' },
    ];

    for (const body of invalidBodies) {
      expect((await runRequest(body)).status).toBe(400);
    }

    expect((await runRequest('not json')).status).toBe(400);
  });

  it('refuses an expired session', async () => {
    const sessionId = insertSession({ expiresInMs: -60_000 });

    expect((await runRequest(validBody(sessionId))).status).toBe(410);
  });

  it('refuses a submitted session', async () => {
    const sessionId = insertSession({ status: 'submitted' });

    expect((await runRequest(validBody(sessionId))).status).toBe(409);
  });

  it('refuses a language that the assigned question does not offer', async () => {
    const question = createQuestionRepository(db).create({
      title: 'Python only',
      description: 'Print.',
      difficulty: 'easy',
      constraints: [],
      timeLimitSeconds: 600,
      languages: ['python'],
      starterCode: {},
      examples: [],
      hiddenTestCases: [{ input: '', expectedOutput: '3' }],
    });
    const sessionId = insertSession({
      questionVersionId: question.currentVersion.id,
    });

    expect(
      (await runRequest({ ...validBody(sessionId), language: 'javascript' }))
        .status
    ).toBe(400);
  });

  it('returns a clear error when execution is not configured', async () => {
    const sessionId = insertSession();
    const response = await runRequest(validBody(sessionId));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toBe('execution_not_configured');
    expect(JSON.stringify(body)).not.toContain('JUDGE0');
  });

  it('runs code through the configured provider', async () => {
    process.env.JUDGE0_API_URL = 'https://judge0.example.test';
    process.env.JUDGE0_API_KEY = 'super-secret-judge0-key';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return Response.json({ token: 'token-1' }, { status: 201 });
        }
        return Response.json({
          status: { id: 3 },
          stdout: '3\n',
          stderr: '',
          compile_output: '',
          time: '0.01',
          memory: 800,
        });
      })
    );

    const sessionId = insertSession();
    const response = await runRequest(validBody(sessionId));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.result).toMatchObject({
      status: 'accepted',
      stdout: '3\n',
      memoryKb: 800,
    });
    expect(JSON.stringify(body)).not.toContain('super-secret-judge0-key');
  });

  it('limits repeat runs for one session', async () => {
    const sessionId = insertSession();
    const statuses: number[] = [];

    for (let index = 0; index < 9; index += 1) {
      statuses.push((await runRequest(validBody(sessionId))).status);
    }

    expect(statuses.slice(0, 8)).toEqual(Array(8).fill(503));
    expect(statuses[8]).toBe(429);
  });

  it('executes real SQL queries in isolated SQLite even when Judge0 is not configured', async () => {
    const sessionId = insertSession();
    const response = await runRequest({
      sessionId,
      language: 'sql',
      code: "SELECT 'Hello World' AS message;",
      stdin: '',
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.result.status).toBe('accepted');
    expect(body.result.stdout).toContain('Hello World');
  });

  it('forwards all 5 Judge0 languages with expected language IDs and stdin', async () => {
    process.env.JUDGE0_API_URL = 'https://judge0.example.test';
    const cases = [
      {
        language: 'javascript',
        expectedId: 63,
        code: 'console.log("Hello World");',
      },
      {
        language: 'python',
        expectedId: 71,
        code: 'print("Hello World")',
      },
      {
        language: 'java',
        expectedId: 62,
        code: 'public class Main { public static void main(String[] args) { System.out.println("Hello World"); } }',
      },
      {
        language: 'c',
        expectedId: 50,
        code: '#include <stdio.h>\nint main() { printf("Hello World"); return 0; }',
      },
      {
        language: 'cpp',
        expectedId: 54,
        code: '#include <iostream>\nint main() { std::cout << "Hello World"; return 0; }',
      },
    ] as const;

    const sessionId = insertSession();

    for (const testCase of cases) {
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return Response.json(
            { token: `tok-${testCase.language}` },
            { status: 201 }
          );
        }
        return Response.json({
          status: { id: 3 },
          stdout: 'Hello World\n',
          stderr: '',
          compile_output: '',
          time: '0.02',
          memory: 1024,
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const response = await runRequest({
        sessionId,
        language: testCase.language,
        code: testCase.code,
        stdin: 'sample-stdin',
      });
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.result).toMatchObject({
        status: 'accepted',
        stdout: 'Hello World\n',
      });
      expect(body.publicTests).toBeDefined();

      const postCalls = fetchMock.mock.calls.filter(
        ([, init]) => init?.method === 'POST'
      );
      const lastPostInit = postCalls[postCalls.length - 1]![1] as RequestInit;
      const submittedPayload = JSON.parse(String(lastPostInit.body)) as Record<
        string,
        unknown
      >;
      expect(submittedPayload).toMatchObject({
        language_id: testCase.expectedId,
        source_code: testCase.code,
        stdin: 'sample-stdin',
      });
    }
  });

  it('returns compile_error, runtime_error, timeout, and provider_error from Judge0', async () => {
    process.env.JUDGE0_API_URL = 'https://judge0.example.test';

    const errorCases = [
      {
        name: 'compile_error',
        payload: {
          status: { id: 6, description: 'Compilation Error' },
          stdout: '',
          stderr: '',
          compile_output: 'error: expected ;',
          time: null,
          memory: null,
        },
        expectedStatus: 'compile_error',
        expectedField: 'compileOutput',
        expectedText: 'error: expected ;',
      },
      {
        name: 'runtime_error',
        payload: {
          status: { id: 11, description: 'Runtime Error (NZEC)' },
          stdout: '',
          stderr: 'ZeroDivisionError: division by zero',
          compile_output: '',
          time: '0.01',
          memory: 512,
        },
        expectedStatus: 'runtime_error',
        expectedField: 'stderr',
        expectedText: 'ZeroDivisionError',
      },
      {
        name: 'timeout',
        payload: {
          status: { id: 5, description: 'Time Limit Exceeded' },
          stdout: '',
          stderr: '',
          compile_output: '',
          time: '5.0',
          memory: 1024,
        },
        expectedStatus: 'timeout',
        expectedField: 'message',
        expectedText: 'time limit',
      },
    ] as const;

    const sessionId = insertSession();

    for (const entry of errorCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
          if (init?.method === 'POST') {
            return Response.json(
              { token: `tok-${entry.name}` },
              { status: 201 }
            );
          }
          return Response.json(entry.payload);
        })
      );

      const response = await runRequest(validBody(sessionId));
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.result.status).toBe(entry.expectedStatus);
      expect(String(body.result[entry.expectedField])).toContain(
        entry.expectedText
      );
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    );
    const providerFailResponse = await runRequest(validBody(sessionId));
    const providerFailBody = await providerFailResponse.json();
    expect(providerFailResponse.status).toBe(200);
    expect(providerFailBody.result.status).toBe('provider_error');
  });
});
