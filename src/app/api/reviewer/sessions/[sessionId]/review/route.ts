import { z } from 'zod';
import { db } from '@/db';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { MAX_REVIEWER_NOTE_LENGTH } from '@/lib/reviewer/limits';
import {
  invalidJsonResponse,
  jsonResponse,
  notFoundResponse,
} from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';

interface RouteContext {
  readonly params: Promise<{ sessionId: string }>;
}

const reviewSchema = z
  .object({
    score: z
      .number()
      .int('Score must be a whole number')
      .min(0, 'Score must be 0 or more')
      .max(100, 'Score must be 100 or less'),
    notes: z
      .string()
      .max(
        MAX_REVIEWER_NOTE_LENGTH,
        `Notes must be ${MAX_REVIEWER_NOTE_LENGTH} characters or less`
      )
      .nullable()
      .optional(),
  })
  .strict();

/**
 * Saves the reviewer score and notes. The candidate submission is read-only,
 * so it is never changed here. A reviewer can update their own review again.
 */
export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const { sessionId } = await context.params;

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = reviewSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The review could not be saved.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  const trimmedNotes = parsed.data.notes?.trim() ?? '';

  try {
    const session = createReviewerRepository(db).updateReview(sessionId, {
      score: parsed.data.score,
      notes: trimmedNotes.length === 0 ? null : trimmedNotes,
    });

    if (session === null) {
      return notFoundResponse();
    }

    return jsonResponse(
      {
        ok: true,
        sessionId: session.id,
        score: session.score,
        notes: session.reviewerNote,
        serverTime: new Date().toISOString(),
      },
      200
    );
  } catch (error) {
    console.error('Failed to save a reviewer score', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'The review could not be saved. Try again.',
      },
      500
    );
  }
}
