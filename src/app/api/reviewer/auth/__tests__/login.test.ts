import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { POST as login } from '../login/route';
import { POST as logout } from '../logout/route';
import { REVIEWER_SESSION_COOKIE } from '@/lib/server/reviewer-auth';

const SECRET = 'api-reviewer-secret-0123456789';

function loginRequest(body: unknown): Request {
  return new Request('http://localhost/api/reviewer/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/reviewer/auth/login', () => {
  beforeEach(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterEach(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  it('sets a signed HttpOnly cookie for the correct secret', async () => {
    const response = await login(loginRequest({ secret: SECRET }));
    const body = await response.json();
    const cookie = response.headers.get('set-cookie') ?? '';

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(cookie).toContain(`${REVIEWER_SESSION_COOKIE}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).not.toContain(SECRET);
  });

  it('refuses a wrong secret', async () => {
    const response = await login(loginRequest({ secret: 'wrong-secret-value' }));

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('refuses invalid JSON', async () => {
    expect((await login(loginRequest('not json'))).status).toBe(400);
  });

  it('refuses a missing secret field', async () => {
    expect((await login(loginRequest({}))).status).toBe(400);
  });

  it('refuses extra fields', async () => {
    expect(
      (await login(loginRequest({ secret: SECRET, admin: true }))).status
    ).toBe(400);
  });

  it('fails closed when reviewer access is not configured', async () => {
    delete process.env.REVIEWER_ACCESS_SECRET;

    const response = await login(loginRequest({ secret: SECRET }));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toBe('reviewer_auth_not_configured');
  });
});

describe('POST /api/reviewer/auth/logout', () => {
  it('clears the reviewer cookie', async () => {
    const response = await logout();
    const cookie = response.headers.get('set-cookie') ?? '';

    expect(response.status).toBe(200);
    expect(cookie).toContain(`${REVIEWER_SESSION_COOKIE}=`);
    expect(cookie).toContain('Max-Age=0');
  });
});
