import { db } from '@/db';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { proctoringPolicySchema } from '@/lib/proctoring/policy';
import { toProctoringPolicyView } from '@/lib/proctoring/tab-policy';
import {
  invalidJsonResponse,
  jsonResponse,
} from '@/lib/server/api-response';
import { requireReviewer } from '@/lib/server/reviewer-api';

/** The active proctoring policy. */
export async function GET(request: Request): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  const policy = createPolicyRepository(db).get();

  return jsonResponse({ policy: toProctoringPolicyView(policy) }, 200);
}

/**
 * Updates the proctoring policy. Values are validated here, and the relation
 * between the warning and automatic submission thresholds is enforced.
 */
export async function PATCH(request: Request): Promise<Response> {
  const failure = requireReviewer(request);

  if (failure !== null) {
    return failure;
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJsonResponse();
  }

  const parsed = proctoringPolicySchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse(
      {
        error: 'invalid_input',
        message: 'The policy could not be saved.',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      400
    );
  }

  try {
    const policy = createPolicyRepository(db).update(
      parsed.data,
      new Date().toISOString()
    );

    return jsonResponse(
      {
        policy: toProctoringPolicyView(policy),
        updatedAt: policy.updatedAt,
        serverTime: new Date().toISOString(),
      },
      200
    );
  } catch (error) {
    console.error('Failed to save the proctoring policy', error);

    return jsonResponse(
      {
        error: 'internal_error',
        message: 'The policy could not be saved. Try again.',
      },
      500
    );
  }
}
