export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

/** JSON response for candidate APIs. Responses are never cached. */
export function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return Response.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...extraHeaders },
  });
}

export function unauthorizedResponse(): Response {
  return jsonResponse(
    {
      error: 'unauthorized',
      message: 'The candidate session could not be verified.',
    },
    401
  );
}

export function notFoundResponse(): Response {
  return jsonResponse(
    { error: 'not_found', message: 'This assessment session was not found.' },
    404
  );
}

export function invalidJsonResponse(): Response {
  return jsonResponse(
    { error: 'invalid_json', message: 'Request body must be valid JSON' },
    400
  );
}
