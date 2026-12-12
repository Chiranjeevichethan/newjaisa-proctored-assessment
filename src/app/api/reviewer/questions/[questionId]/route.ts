import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { questionInputSchema } from '@/lib/questions/validation';
import { jsonResponse, notFoundResponse } from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';

interface RouteContext {
  readonly params: Promise<{ questionId: string }>;
}

/**
 * One question with hidden test cases. This route is reviewer-only; no
 * candidate route selects the same data.
 */
export async function GET(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const { questionId } = await context.params;

  try {
    const question = createQuestionRepository(db).findById(questionId);

    return question === null
      ? notFoundResponse()
      : jsonResponse(question, 200);
  } catch (error) {
    console.error('Failed to load a question', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The question could not be loaded.' },
      500
    );
  }
}

/**
 * Edits a question. The repository keeps a published or assigned version
 * unchanged and stores the edit as a new version.
 */
export async function PUT(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const { questionId } = await context.params;

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { error: 'invalid_json', message: 'Request body must be valid JSON' },
      400
    );
  }

  const parsed = questionInputSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The question was not accepted.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  try {
    const updated = createQuestionRepository(db).update(
      questionId,
      parsed.data
    );

    return updated === null ? notFoundResponse() : jsonResponse(updated, 200);
  } catch (error) {
    console.error('Failed to update a question', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The question could not be saved.' },
      500
    );
  }
}

/**
 * Deletes an unassigned question and all its versions/test cases. Questions
 * already assigned to candidate sessions cannot be deleted (unpublish instead).
 */
export async function DELETE(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const { questionId } = await context.params;

  try {
    const result = createQuestionRepository(db).delete(questionId);

    if (!result.deleted) {
      if (result.reason === 'not_found') {
        return notFoundResponse();
      }

      return jsonResponse(
        {
          error: 'question_assigned',
          message:
            'This question is assigned to existing candidate sessions and cannot be deleted. Unpublish it instead.',
        },
        409
      );
    }

    return jsonResponse({ deletedId: questionId }, 200);
  } catch (error) {
    console.error('Failed to delete a question', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The question could not be deleted.' },
      500
    );
  }
}
