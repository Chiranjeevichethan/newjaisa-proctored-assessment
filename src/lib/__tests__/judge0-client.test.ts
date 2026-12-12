import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  createJudge0Client,
  readJudge0Config,
  type Judge0Config,
} from '../judge0/client';
import {
  DEFAULT_JUDGE0_LANGUAGE_IDS,
  getJudge0LanguageId,
  resolveJudge0LanguageIds,
} from '../judge0/languages';

function baseConfig(overrides: Partial<Judge0Config> = {}): Judge0Config {
  return {
    baseUrl: 'https://judge0.example.test',
    apiKey: 'secret-key',
    authHeader: 'X-Auth-Token',
    apiHost: null,
    pollIntervalMs: 5,
    pollTimeoutMs: 200,
    requestTimeoutMs: 1_000,
    cpuTimeLimitSeconds: 4,
    memoryLimitKb: 64_000,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Judge0 configuration', () => {
  it('is disabled without JUDGE0_API_URL', () => {
    expect(readJudge0Config({})).toBeNull();
    expect(readJudge0Config({ JUDGE0_API_URL: '   ' })).toBeNull();
  });

  it('rejects a URL that is not http or https', () => {
    expect(readJudge0Config({ JUDGE0_API_URL: 'ftp://judge0' })).toBeNull();
    expect(readJudge0Config({ JUDGE0_API_URL: 'not a url' })).toBeNull();
  });

  it('reads the endpoint and optional settings', () => {
    const config = readJudge0Config({
      JUDGE0_API_URL: 'https://judge0.example.test/',
      JUDGE0_API_KEY: 'key',
      JUDGE0_AUTH_HEADER: 'X-RapidAPI-Key',
      JUDGE0_API_HOST: 'judge0.p.rapidapi.com',
      JUDGE0_POLL_TIMEOUT_MS: '9000',
      JUDGE0_CPU_TIME_LIMIT_SECONDS: '3',
      JUDGE0_MEMORY_LIMIT_KB: '256000',
    });

    expect(config).toMatchObject({
      baseUrl: 'https://judge0.example.test',
      apiKey: 'key',
      authHeader: 'X-RapidAPI-Key',
      apiHost: 'judge0.p.rapidapi.com',
      pollTimeoutMs: 9_000,
      cpuTimeLimitSeconds: 3,
      memoryLimitKb: 256_000,
    });
  });

  it('clamps unsafe limits', () => {
    const config = readJudge0Config({
      JUDGE0_API_URL: 'https://judge0.example.test',
      JUDGE0_POLL_TIMEOUT_MS: '9999999',
      JUDGE0_CPU_TIME_LIMIT_SECONDS: '999',
    });

    expect(config?.pollTimeoutMs).toBe(60_000);
    expect(config?.cpuTimeLimitSeconds).toBe(30);
  });
});

describe('Judge0 language ids', () => {
  it('uses the verified Judge0 CE ids', () => {
    expect(DEFAULT_JUDGE0_LANGUAGE_IDS).toEqual({
      c: 50,
      cpp: 54,
      java: 62,
      javascript: 63,
      python: 71,
      sql: 82,
    });
  });

  it('accepts environment overrides for any supported language', () => {
    const ids = resolveJudge0LanguageIds(
      JSON.stringify({ python: 92, ruby: 1, c: 'x' })
    );

    expect(ids.python).toBe(92);
    expect(ids.c).toBe(50);
    expect(getJudge0LanguageId('java', JSON.stringify({ java: 91 }))).toBe(91);
  });

  it('ignores invalid override JSON', () => {
    expect(resolveJudge0LanguageIds('not json')).toEqual(
      DEFAULT_JUDGE0_LANGUAGE_IDS
    );
  });
});

describe('Judge0 client', () => {
  it('submits without wait=true, polls, and returns an accepted result', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ token: 'token-1' }, 201))
      .mockResolvedValueOnce(jsonResponse({ status: { id: 2 } }))
      .mockResolvedValueOnce(
        jsonResponse({
          status: { id: 3 },
          stdout: '3\n',
          stderr: '',
          compile_output: '',
          time: '0.012',
          memory: 1234,
        })
      );

    vi.stubGlobal('fetch', fetchMock);

    const result = await createJudge0Client(baseConfig()).run({
      sourceCode: 'print(1 + 2)',
      language: 'python',
      languageId: 71,
      stdin: '1 2',
    });

    expect(result).toMatchObject({
      status: 'accepted',
      statusId: 3,
      stdout: '3\n',
      timeMs: 12,
      memoryKb: 1234,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toContain('/submissions?base64_encoded=false&wait=false');
    expect(url).not.toContain('wait=true');
    expect((init.headers as Record<string, string>)['X-Auth-Token']).toBe(
      'secret-key'
    );

    const body = JSON.parse(init.body as string) as Record<string, unknown>;

    expect(body).toMatchObject({ language_id: 71, stdin: '1 2' });
    expect(body.source_code).toBe('print(1 + 2)');
    expect(body.cpu_time_limit).toBe(4);
    expect(body.memory_limit).toBe(64_000);
    expect(fetchMock.mock.calls[1]?.[0]).toContain('/submissions/token-1');
  });

  it('reads a compilation error', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ token: 't' }))
        .mockResolvedValueOnce(
          jsonResponse({
            status: { id: 6 },
            compile_output: 'error: expected ;',
          })
        )
    );

    const result = await createJudge0Client(baseConfig()).run({
      sourceCode: 'int main(',
      language: 'c',
      languageId: 50,
      stdin: '',
    });

    expect(result.status).toBe('compile_error');
    expect(result.compileOutput).toContain('expected ;');
  });

  it('reads a runtime error', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ token: 't' }))
        .mockResolvedValueOnce(
          jsonResponse({ status: { id: 11 }, stderr: 'division by zero' })
        )
    );

    const result = await createJudge0Client(baseConfig()).run({
      sourceCode: 'x',
      language: 'javascript',
      languageId: 63,
      stdin: '',
    });

    expect(result.status).toBe('runtime_error');
    expect(result.stderr).toContain('division by zero');
  });

  it('reads a time limit result', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ token: 't' }))
        .mockResolvedValueOnce(jsonResponse({ status: { id: 5 } }))
    );

    const result = await createJudge0Client(baseConfig()).run({
      sourceCode: 'while(true){}',
      language: 'javascript',
      languageId: 63,
      stdin: '',
    });

    expect(result.status).toBe('timeout');
  });

  it('gives up when polling does not finish in time', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ token: 't' }))
      .mockImplementation(async () =>
        jsonResponse({ status: { id: 2 } })
      );

    vi.stubGlobal('fetch', fetchMock);

    const result = await createJudge0Client(
      baseConfig({ pollIntervalMs: 10, pollTimeoutMs: 40 })
    ).run({
      sourceCode: 'x',
      language: 'python',
      languageId: 71,
      stdin: '',
    });

    expect(result.status).toBe('provider_error');
    expect(result.message).toContain('did not finish');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
  });

  it('handles an HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 503)));

    const result = await createJudge0Client(baseConfig()).run({
      sourceCode: 'x',
      language: 'python',
      languageId: 71,
      stdin: '',
    });

    expect(result.status).toBe('provider_error');
    expect(result.message).toContain('503');
  });

  it('handles a network failure without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const result = await createJudge0Client(baseConfig()).run({
      sourceCode: 'x',
      language: 'python',
      languageId: 71,
      stdin: '',
    });

    expect(result.status).toBe('provider_error');
    expect(result.message).toContain('could not be reached');
  });

  it('does not send an auth header when no key is set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 500));

    vi.stubGlobal('fetch', fetchMock);

    await createJudge0Client(baseConfig({ apiKey: null })).run({
      sourceCode: 'x',
      language: 'python',
      languageId: 71,
      stdin: '',
    });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;

    expect(init.headers).not.toHaveProperty('X-Auth-Token');
  });
});
