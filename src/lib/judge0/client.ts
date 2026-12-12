import type { Judge0Client, Judge0RunResult } from './types';

/** Server-side Judge0 settings. Nothing here is sent to the browser. */
export interface Judge0Config {
  readonly baseUrl: string;
  readonly apiKey: string | null;
  readonly authHeader: string;
  readonly apiHost: string | null;
  readonly pollIntervalMs: number;
  readonly pollTimeoutMs: number;
  readonly requestTimeoutMs: number;
  readonly cpuTimeLimitSeconds: number;
  readonly memoryLimitKb: number;
}

export const MAX_JUDGE0_STDIN_LENGTH = 10_000;

const DEFAULT_POLL_INTERVAL_MS = 700;
const DEFAULT_POLL_TIMEOUT_MS = 15_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_CPU_TIME_LIMIT_SECONDS = 5;
const DEFAULT_MEMORY_LIMIT_KB = 128_000;

function readPositiveInteger(
  value: string | undefined,
  fallback: number,
  max: number
): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.min(parsed, max);
}

/**
 * Builds the client configuration from the environment. The endpoint is never
 * hardcoded: `JUDGE0_API_URL` is required. A missing URL disables execution
 * with a clear message instead of breaking the assessment.
 */
export function readJudge0Config(
  env: Record<string, string | undefined> = process.env
): Judge0Config | null {
  const rawUrl = env.JUDGE0_API_URL?.trim() ?? '';

  if (rawUrl.length === 0) {
    return null;
  }

  let baseUrl: string;

  try {
    const parsed = new URL(rawUrl);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    baseUrl = parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }

  const apiKey = env.JUDGE0_API_KEY?.trim() ?? '';

  return {
    baseUrl,
    apiKey: apiKey.length > 0 ? apiKey : null,
    authHeader: env.JUDGE0_AUTH_HEADER?.trim() || 'X-Auth-Token',
    apiHost: env.JUDGE0_API_HOST?.trim() || null,
    pollIntervalMs: readPositiveInteger(
      env.JUDGE0_POLL_INTERVAL_MS,
      DEFAULT_POLL_INTERVAL_MS,
      5_000
    ),
    pollTimeoutMs: readPositiveInteger(
      env.JUDGE0_POLL_TIMEOUT_MS,
      DEFAULT_POLL_TIMEOUT_MS,
      60_000
    ),
    requestTimeoutMs: readPositiveInteger(
      env.JUDGE0_REQUEST_TIMEOUT_MS,
      DEFAULT_REQUEST_TIMEOUT_MS,
      30_000
    ),
    cpuTimeLimitSeconds: readPositiveInteger(
      env.JUDGE0_CPU_TIME_LIMIT_SECONDS,
      DEFAULT_CPU_TIME_LIMIT_SECONDS,
      30
    ),
    memoryLimitKb: readPositiveInteger(
      env.JUDGE0_MEMORY_LIMIT_KB,
      DEFAULT_MEMORY_LIMIT_KB,
      512_000
    ),
  };
}

function buildHeaders(config: Judge0Config): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (config.apiKey !== null) {
    headers[config.authHeader] = config.apiKey;
  }

  if (config.apiHost !== null) {
    headers['X-RapidAPI-Host'] = config.apiHost;
  }

  return headers;
}

function providerError(message: string): Judge0RunResult {
  return {
    status: 'provider_error',
    statusId: null,
    stdout: '',
    stderr: '',
    compileOutput: '',
    timeMs: null,
    memoryKb: null,
    message,
  };
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

interface Judge0StatusPayload {
  readonly id?: unknown;
  readonly description?: unknown;
}

interface Judge0ResponsePayload {
  readonly token?: unknown;
  readonly stdout?: unknown;
  readonly stderr?: unknown;
  readonly compile_output?: unknown;
  readonly time?: unknown;
  readonly memory?: unknown;
  readonly status?: Judge0StatusPayload;
  readonly message?: unknown;
}

function terminalStatusResult(
  payload: Judge0ResponsePayload,
  statusId: number
): Judge0RunResult {
  const base = {
    statusId,
    stdout: readString(payload.stdout),
    stderr: readString(payload.stderr),
    compileOutput: readString(payload.compile_output),
    timeMs: readNumber(payload.time) === null
      ? null
      : Math.round((readNumber(payload.time) ?? 0) * 1000),
    memoryKb: readNumber(payload.memory),
    message: null as string | null,
  };

  if (statusId === 3) {
    return { ...base, status: 'accepted' };
  }

  if (statusId === 4) {
    return { ...base, status: 'wrong_answer' };
  }

  if (statusId === 5) {
    return {
      ...base,
      status: 'timeout',
      message: 'The code exceeded the time limit.',
    };
  }

  if (statusId === 6) {
    return { ...base, status: 'compile_error', message: 'Compilation failed.' };
  }

  if (statusId >= 7 && statusId <= 12) {
    return {
      ...base,
      status: 'runtime_error',
      message:
        readString(payload.stderr).trim() ||
        readString(payload.status?.description) ||
        'The code stopped with a runtime error.',
    };
  }

  return {
    ...base,
    status: 'provider_error',
    message:
      readString(payload.status?.description) ||
      'The code provider reported an internal error.',
  };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Creates a Judge0 client that submits without `wait=true` and polls the
 * result endpoint with a fixed interval and a bounded deadline.
 */
export function createJudge0Client(config: Judge0Config): Judge0Client {
  const headers = buildHeaders(config);

  return {
    async run(input) {
      let submitResponse: Response;

      try {
        submitResponse = await fetch(
          `${config.baseUrl}/submissions?base64_encoded=false&wait=false`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              source_code: input.sourceCode,
              language_id: input.languageId,
              stdin: input.stdin,
              cpu_time_limit: config.cpuTimeLimitSeconds,
              memory_limit: config.memoryLimitKb,
            }),
            signal: AbortSignal.timeout(config.requestTimeoutMs),
            cache: 'no-store',
          }
        );
      } catch {
        return providerError('The code provider could not be reached.');
      }

      if (!submitResponse.ok) {
        return providerError(
          `The code provider refused the request (HTTP ${submitResponse.status}).`
        );
      }

      const submitted = (await readJson(submitResponse)) as
        | Judge0ResponsePayload
        | null;
      const token = readString(submitted?.token);

      if (token.length === 0) {
        return providerError('The code provider did not return a token.');
      }

      const deadline = Date.now() + config.pollTimeoutMs;

      while (Date.now() < deadline) {
        await sleep(config.pollIntervalMs);

        let statusResponse: Response;

        try {
          statusResponse = await fetch(
            `${config.baseUrl}/submissions/${encodeURIComponent(token)}` +
              '?base64_encoded=false&fields=status,stdout,stderr,' +
              'compile_output,time,memory',
            {
              headers,
              signal: AbortSignal.timeout(config.requestTimeoutMs),
              cache: 'no-store',
            }
          );
        } catch {
          return providerError('The code provider stopped responding.');
        }

        if (!statusResponse.ok) {
          return providerError(
            `The code provider could not return the result (HTTP ${statusResponse.status}).`
          );
        }

        const payload = (await readJson(statusResponse)) as
          | Judge0ResponsePayload
          | null;
        const statusId = readNumber(payload?.status?.id);

        if (statusId === null) {
          return providerError('The code provider returned an unknown status.');
        }

        if (statusId === 1 || statusId === 2) {
          continue;
        }

        return terminalStatusResult(payload ?? {}, statusId);
      }

      return providerError('The code provider did not finish in time.');
    },
  };
}
