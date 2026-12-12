import { test, expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

test.describe.configure({ mode: 'serial' });

const REVIEWER_SECRET = 'e2e-reviewer-secret-0123456789';
const DATABASE_PATH = path.join(process.cwd(), 'data', 'assessment.db');
const SUBMITTED_CODE =
  'function summariseSales(records) { return records.length; }';

let createdSessionIds: string[] = [];

function openDatabase(): Database.Database {
  const database = new Database(DATABASE_PATH);
  database.pragma('foreign_keys = ON');

  return database;
}

function deleteSessions(ids: string[]): void {
  if (ids.length === 0) {
    return;
  }

  const database = openDatabase();

  try {
    const statement = database.prepare('DELETE FROM sessions WHERE id = ?');

    for (const id of ids) {
      statement.run(id);
    }
  } finally {
    database.close();
  }
}

interface SeededSession {
  readonly sessionId: string;
  readonly candidateName: string;
  readonly candidateEmail: string;
}

function seedReviewSession(): SeededSession {
  const database = openDatabase();
  const sessionId = randomUUID();
  const suffix = randomUUID().slice(0, 8);
  const candidateName = `Reviewer E2E Candidate ${suffix}`;
  const candidateEmail = `reviewer.e2e.${suffix}@example.com`;
  const now = Date.now();
  const startedAt = new Date(now - 20 * 60_000).toISOString();
  const expiresAt = new Date(now - 5 * 60_000).toISOString();
  const submittedAt = new Date(now - 6 * 60_000).toISOString();

  try {
    database
      .prepare(
        `INSERT INTO sessions (
           id, candidate_name, candidate_email, status,
           started_at, expires_at, candidate_token_hash,
           submitted_at, score, reviewer_note, flagged_count, created_at
         ) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, NULL, NULL, 0, ?)`
      )
      .run(
        sessionId,
        candidateName,
        candidateEmail,
        startedAt,
        expiresAt,
        createHash('sha256').update(`token-${suffix}`, 'utf8').digest('hex'),
        submittedAt,
        startedAt
      );

    database
      .prepare(
        `INSERT INTO submissions (
           id, session_id, code, language, submission_reason, submitted_at
         ) VALUES (?, ?, ?, 'javascript', 'manual', ?)`
      )
      .run(randomUUID(), sessionId, SUBMITTED_CODE, submittedAt);

    const insertEvent = database.prepare(
      `INSERT INTO events (
         id, session_id, event_type, event_timestamp, metadata
       ) VALUES (?, ?, ?, ?, ?)`
    );

    const events: ReadonlyArray<{
      readonly type: string;
      readonly offsetSeconds: number;
      readonly metadata: Record<string, number>;
    }> = [
      { type: 'tab_blur', offsetSeconds: 30, metadata: {} },
      { type: 'tab_focus', offsetSeconds: 75, metadata: {} },
      { type: 'tab_blur', offsetSeconds: 120, metadata: {} },
      { type: 'tab_focus', offsetSeconds: 140, metadata: {} },
      { type: 'tab_blur', offsetSeconds: 180, metadata: {} },
      { type: 'paste', offsetSeconds: 240, metadata: { length: 11 } },
      { type: 'snapshot', offsetSeconds: 300, metadata: { codeLength: 54 } },
    ];

    for (const [index, event] of events.entries()) {
      insertEvent.run(
        `${sessionId}:e2e-event-${index}`,
        sessionId,
        event.type,
        new Date(
          Date.parse(startedAt) + event.offsetSeconds * 1000
        ).toISOString(),
        JSON.stringify(event.metadata)
      );
    }
  } finally {
    database.close();
  }

  return { sessionId, candidateName, candidateEmail };
}

function readReview(sessionId: string): {
  score: number | null;
  note: string | null;
} {
  const database = openDatabase();

  try {
    const row = database
      .prepare('SELECT score, reviewer_note FROM sessions WHERE id = ?')
      .get(sessionId) as
      | { score: number | null; reviewer_note: string | null }
      | undefined;

    return { score: row?.score ?? null, note: row?.reviewer_note ?? null };
  } finally {
    database.close();
  }
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/reviewer/login');
  await page.getByLabel('Reviewer secret').fill(REVIEWER_SECRET);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/reviewer$/, { timeout: 20_000 });
}

test.afterEach(() => {
  deleteSessions(createdSessionIds);
  createdSessionIds = [];
});

test('unauthenticated reviewer access is denied', async ({ page }) => {
  await page.goto('/reviewer');

  await expect(page).toHaveURL(/\/reviewer\/login/, { timeout: 20_000 });
  await expect(
    page.getByRole('heading', { name: 'Reviewer sign in' })
  ).toBeVisible();

  const response = await page.request.get('/api/reviewer/sessions');

  expect(response.status()).toBe(401);
});

test('reviewer signs in, sees the roster and opens a candidate', async ({
  page,
}) => {
  const seeded = seedReviewSession();
  createdSessionIds.push(seeded.sessionId);

  await signIn(page);

  await expect(
    page.getByRole('heading', { name: 'Candidate assessments' })
  ).toBeVisible();

  await page.getByLabel('Search').fill(seeded.candidateName);
  await expect(
    page
      .getByRole('table')
      .getByText(seeded.candidateEmail, { exact: true })
  ).toBeVisible();

  await page
    .getByRole('link', { name: seeded.candidateName })
    .first()
    .click();

  await expect(page).toHaveURL(
    new RegExp(`/reviewer/${seeded.sessionId}$`),
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole('heading', { name: seeded.candidateName })
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Submitted code' })
  ).toBeVisible();
  await expect(page.locator('.cm-content')).toContainText(
    'function summariseSales'
  );
  await expect(page.getByText('Left the assessment tab').first()).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Activity signals' })
  ).toBeVisible();
  await expect(page.getByText('3 tab departures')).toBeVisible();
});

test('reviewer score and notes survive a reload', async ({ page }) => {
  const seeded = seedReviewSession();
  createdSessionIds.push(seeded.sessionId);

  await signIn(page);
  await page.goto(`/reviewer/${seeded.sessionId}`);

  await page.getByTestId('review-score').fill('87');
  await page
    .getByTestId('review-notes')
    .fill('Clear naming and strong edge-case tests.');
  await page.getByTestId('review-save').click();

  await expect(page.getByTestId('review-status')).toHaveText('Review saved.');

  await page.reload();

  await expect(page.getByTestId('review-score')).toHaveValue('87');
  await expect(page.getByTestId('review-notes')).toHaveValue(
    'Clear naming and strong edge-case tests.'
  );
  await expect(page.getByText('Scored 87/100')).toBeVisible();

  expect(readReview(seeded.sessionId)).toEqual({
    score: 87,
    note: 'Clear naming and strong edge-case tests.',
  });
});
