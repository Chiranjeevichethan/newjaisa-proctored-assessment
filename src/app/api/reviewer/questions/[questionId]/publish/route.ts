import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { publishQuestionSchema } from '@/lib/questions/validation';
import { jsonResponse, notFoundResponse } from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';

interface RouteContext {
  readonly params: Promise<{ questionId: string }>;
}

/**
 * Publishes or unpublishes a question. Unpublishing never changes a version
 * that an existing session already uses.
 */
export async function PATCH(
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

  const parsed = publishQuestionSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The publish change was not accepted.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  try {
    const updated = createQuestionRepository(db).setPublished(
      questionId,
      parsed.data.published
    );

    return updated === null ? notFoundResponse() : jsonResponse(updated, 200);
  } catch (error) {
    console.error('Failed to change question status', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The status could not be saved.' },
      500
    );
  }
}
