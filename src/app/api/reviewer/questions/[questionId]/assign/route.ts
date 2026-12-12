import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { jsonResponse, notFoundResponse } from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';

interface RouteContext {
  readonly params: Promise<{ questionId: string }>;
}

/**
 * Publishes a question and marks it as the latest assignable question for new
 * candidate assessment sessions.
 */
export async function POST(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const { questionId } = await context.params;

  try {
    const assigned = createQuestionRepository(db).assignToAssessment(questionId);

    return assigned === null ? notFoundResponse() : jsonResponse(assigned, 200);
  } catch (error) {
    console.error('Failed to assign a question', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The question could not be assigned.' },
      500
    );
  }
}
