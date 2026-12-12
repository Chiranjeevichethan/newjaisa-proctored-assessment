import { z } from 'zod';
import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { MAX_CODE_LENGTH, SESSION_STATUS } from '@/domain/constants';
import { getEffectiveStatus } from '@/domain/session';
import { programmingLanguageSchema } from '@/lib/assessment/languages';
import {
  createJudge0Client,
  MAX_JUDGE0_STDIN_LENGTH,
  readJudge0Config,
} from '@/lib/judge0/client';
import { getJudge0LanguageId } from '@/lib/judge0/languages';
import { evaluatePublicExamples } from '@/lib/evaluation/public-tests';
import { executeIsolatedSql } from '@/lib/sql/executor';
import { authenticateSessionRequest } from '@/lib/server/api-auth';
import {
  invalidJsonResponse,
  jsonResponse,
  notFoundResponse,
  unauthorizedResponse,
} from '@/lib/server/api-response';
import { runCodeRateLimiter } from '@/lib/server/rate-limit';

const runSchema = z
  .object({
    sessionId: z.string().min(1).max(100),
    code: z
      .string()
      .min(1, 'Write some code first')
      .max(MAX_CODE_LENGTH, 'The code is too long'),
    language: programmingLanguageSchema,
    stdin: z
      .string()
      .max(MAX_JUDGE0_STDIN_LENGTH, 'The input is too long')
      .default(''),
  })
  .strict();

/**
 * Runs candidate code on the configured Judge0 provider. The browser cannot
 * choose the provider, the language id or the limits. The request needs a live
 * candidate session, and the session's own rate limit stops runaway clicks.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = runSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The code could not be run.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const { sessionId, code, language, stdin } = parsed.data;
  const repository = createSessionRepository(db);
  const auth = authenticateSessionRequest({ request, sessionId, repository });

  if (!auth.ok) {
    return auth.reason === 'not_found'
      ? notFoundResponse()
      : unauthorizedResponse();
  }

  const serverTime = new Date().toISOString();
  const status = getEffectiveStatus(auth.session, serverTime);

  if (status === SESSION_STATUS.SUBMITTED) {
    return jsonResponse(
      {
        error: 'already_submitted',
        message: 'This assessment is already submitted.',
        serverTime,
      },
      409
    );
  }

  if (status === SESSION_STATUS.EXPIRED) {
    return jsonResponse(
      {
        error: 'session_expired',
        message: 'The assessment time is over.',
        serverTime,
      },
      410
    );
  }

  const questionRepository = createQuestionRepository(db);
  const question =
    questionRepository.findQuestionForSession(sessionId) ??
    questionRepository.findAssignableQuestion();

  if (question !== null && !question.languages.includes(language)) {
    return jsonResponse(
      {
        error: 'language_not_available',
        message: 'This question does not offer that language.',
        serverTime,
      },
      400
    );
  }

  const limit = runCodeRateLimiter.consume(sessionId);

  if (!limit.allowed) {
    return jsonResponse(
      {
        error: 'rate_limited',
        message: `Too many runs. Try again in ${limit.retryAfterSeconds} seconds.`,
        retryAfterSeconds: limit.retryAfterSeconds,
        serverTime,
      },
      429
    );
  }

  if (language === 'sql') {
    const sqlOutcome = executeIsolatedSql({
      schemaSql: question?.sqlSchema ?? '',
      seedSql:
        stdin.trim().length > 0
          ? stdin
          : (question?.sqlSampleData ?? question?.examples[0]?.input ?? ''),
      candidateSql: code,
    });

    const publicEval = await evaluatePublicExamples({
      examples: question?.examples ?? [],
      language,
      sourceCode: code,
      question: question
        ? { sqlSchema: question.sqlSchema, sqlSampleData: question.sqlSampleData }
        : null,
    });

    return jsonResponse(
      { result: sqlOutcome.run, publicTests: publicEval.summary, serverTime },
      200
    );
  }

  const config = readJudge0Config();

  if (config === null) {
    return jsonResponse(
      {
        error: 'execution_not_configured',
        message: 'Code execution is not configured on this server.',
        serverTime,
      },
      503
    );
  }

  try {
    const client = createJudge0Client(config);
    const examples = question?.examples ?? [];
    const publicEval = await evaluatePublicExamples({
      examples,
      language,
      sourceCode: code,
      question: question
        ? { sqlSchema: question.sqlSchema, sqlSampleData: question.sqlSampleData }
        : null,
      judge0: client,
    });

    const matchesFirstExample =
      examples.length > 0 && stdin === examples[0]!.input;
    const result =
      matchesFirstExample && publicEval.firstRun !== null
        ? publicEval.firstRun
        : await client.run({
            sourceCode: code,
            language,
            languageId: getJudge0LanguageId(language),
            stdin,
          });

    return jsonResponse(
      { result, publicTests: publicEval.summary, serverTime },
      200
    );
  } catch (error) {
    // Never log code or credentials.
    console.error(
      'Run code request failed',
      error instanceof Error ? error.name : 'unknown error'
    );

    return jsonResponse(
      {
        error: 'execution_failed',
        message: 'The code provider is not available. Try again later.',
        serverTime,
      },
      502
    );
  }
}
