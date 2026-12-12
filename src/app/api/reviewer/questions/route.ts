import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { jsonResponse } from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';
import { questionInputSchema } from '@/lib/questions/validation';

/** Lists every question. Hidden test cases are not part of a list entry. */
export async function GET(request: Request): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  try {
    const questions = createQuestionRepository(db).list();

    return jsonResponse({ questions }, 200);
  } catch (error) {
    console.error('Failed to load questions', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The questions could not be loaded.' },
      500
    );
  }
}

/** Creates a draft question with its first version. */
export async function POST(request: Request): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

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
    const created = createQuestionRepository(db).create(parsed.data);

    return jsonResponse(created, 201);
  } catch (error) {
    console.error('Failed to create a question', error);

    return jsonResponse(
      { error: 'internal_error', message: 'The question could not be saved.' },
      500
    );
  }
}
