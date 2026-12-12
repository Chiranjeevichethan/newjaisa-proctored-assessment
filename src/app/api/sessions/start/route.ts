import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { calculateExpiresAt } from '@/domain/session';
import {
  generateCandidateToken,
  hashCandidateToken,
} from '@/lib/server/candidate-token';
import { serializeCandidateTokenCookie } from '@/lib/server/session-cookie';

export const MAX_CANDIDATE_NAME_LENGTH = 100;
export const MAX_CANDIDATE_EMAIL_LENGTH = 254;

/**
 * Only the candidate's identity is accepted. The start time, the expiry time,
 * the session id and the token are all made on the server, so a strict schema
 * refuses any client attempt to send them.
 */
const startSessionSchema = z
  .object({
    candidateName: z
      .string()
      .trim()
      .min(1, 'Candidate name is required')
      .max(
        MAX_CANDIDATE_NAME_LENGTH,
        `Candidate name must be ${MAX_CANDIDATE_NAME_LENGTH} characters or less`
      ),
    candidateEmail: z
      .string()
      .trim()
      .toLowerCase()
      .max(
        MAX_CANDIDATE_EMAIL_LENGTH,
        `Candidate email must be ${MAX_CANDIDATE_EMAIL_LENGTH} characters or less`
      )
      .pipe(z.email('Candidate email must be a valid email address')),
  })
  .strict();

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return Response.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...extraHeaders },
  });
}

/**
 * Starts an assessment session.
 *
 * The server clock is authoritative: the start time is now, and the expiry is
 * exactly 15 minutes later. The candidate token goes into an HttpOnly cookie,
 * so page scripts and localStorage never see it. Only its hash is stored.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { error: 'invalid_json', message: 'Request body must be valid JSON' },
      400
    );
  }

  const parsed = startSessionSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'Candidate name and email are required',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const { candidateName, candidateEmail } = parsed.data;

  // Server time is the only clock used for the session window.
  const serverTime = new Date().toISOString();
  const sessionId = randomUUID();
  const candidateToken = generateCandidateToken();

  try {
    const repository = createSessionRepository(db);
    const question = createQuestionRepository(db).findAssignableQuestion();
    // The question can set a longer or shorter limit. The published default
    // keeps the original 15 minutes.
    const expiresAt =
      question === null
        ? calculateExpiresAt(serverTime)
        : new Date(
            Date.parse(serverTime) + question.timeLimitSeconds * 1000
          ).toISOString();

    const session = repository.create({
      id: sessionId,
      candidateName,
      candidateEmail,
      candidateTokenHash: hashCandidateToken(candidateToken),
      startedAt: serverTime,
      expiresAt,
      questionVersionId: question?.versionId,
    });

    return jsonResponse(
      {
        sessionId: session.id,
        expiresAt: session.expiresAt,
        serverTime: session.startedAt,
      },
      201,
      {
        'Set-Cookie': serializeCandidateTokenCookie(candidateToken, {
          secure: process.env.NODE_ENV === 'production',
          maxAgeSeconds: Math.max(
            60,
            Math.round((Date.parse(expiresAt) - Date.parse(serverTime)) / 1000)
          ),
        }),
      }
    );
  } catch (error) {
    // Log the error only. Never log the request body or the raw token.
    console.error('Failed to create an assessment session', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'Could not create the session. Try again.',
      },
      500
    );
  }
}
