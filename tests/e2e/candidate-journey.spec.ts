import { test, expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { installProctoringMediaMock } from './helpers/proctoring-mock';

test.describe.configure({ mode: 'serial' });

const DATABASE_PATH = path.join(process.cwd(), 'data', 'assessment.db');
const COOKIE_NAME = 'nj_candidate_token';

let createdSessionIds: string[] = [];

function toSeconds(timerText: string): number {
  const [minutes, seconds] = timerText.split(':').map(Number);

  return minutes * 60 + seconds;
}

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

function insertExpiredSession(
  sessionId: string,
  token: string,
  draftCode: string
): void {
  const database = openDatabase();
  const now = Date.now();

  try {
    database
      .prepare(
        `INSERT INTO sessions (
           id, candidate_name, candidate_email, status,
           started_at, expires_at, candidate_token_hash,
           draft_code, draft_updated_at, created_at
         ) VALUES (?, ?, ?, 'in_progress', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sessionId,
        'Expired Candidate',
        'expired.candidate@example.com',
        new Date(now - 20 * 60_000).toISOString(),
        new Date(now - 5 * 60_000).toISOString(),
        createHash('sha256').update(token, 'utf8').digest('hex'),
        draftCode,
        new Date(now - 6 * 60_000).toISOString(),
        new Date(now - 20 * 60_000).toISOString()
      );
  } finally {
    database.close();
  }
}

function readSubmittedCode(sessionId: string): string | null {
  const database = openDatabase();

  try {
    const row = database
      .prepare('SELECT code FROM submissions WHERE session_id = ?')
      .get(sessionId) as { code: string } | undefined;

    return row?.code ?? null;
  } finally {
    database.close();
  }
}

async function startAssessment(page: Page): Promise<string> {
  await installProctoringMediaMock(page);
  await page.goto('/');
  await page.getByLabel('Full name').fill('E2E Candidate');
  await page.getByLabel('Email address').fill('e2e.candidate@example.com');
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-status')).toHaveText('Camera active');
  await page.getByTestId('share-screen-button').click();
  await expect(page.getByTestId('screen-status')).toContainText(
    'Entire screen sharing active'
  );
  await page.getByRole('checkbox').check();
  await page.getByTestId('start-assessment-button').click();

  await page.waitForURL(/\/assessment\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  return new URL(page.url()).pathname.split('/').pop() ?? '';
}

test.afterEach(() => {
  deleteSessions(createdSessionIds);
  createdSessionIds = [];
});

test('candidate starts, autosaves, resumes after refresh and submits', async ({
  page,
}) => {
  const sessionId = await startAssessment(page);

  expect(sessionId).not.toBe('');
  createdSessionIds.push(sessionId);

  await expect(page.getByTestId('remaining-time')).toHaveText(/^1[45]:\d{2}$/);
  await expect(page.getByTestId('assessment-started-time')).toHaveText(
    /^\d{2}:\d{2} IST$/
  );
  await expect(page.getByTestId('assessment-ends-time')).toHaveText(
    /^\d{2}:\d{2} IST$/
  );
  await expect(page.getByTestId('save-status')).toHaveText('Autosave on');

  await page.locator('.cm-content').click();
  await page.keyboard.type(
    'function summariseSales(records) { return records.length; }'
  );

  await expect(page.getByTestId('save-status')).toContainText('Saved', {
    timeout: 15_000,
  });

  const timerBeforeReload = await page.getByTestId('remaining-time').innerText();

  await page.reload();

  await expect(page.locator('.cm-content')).toContainText('summariseSales', {
    timeout: 20_000,
  });

  const timerAfterReload = await page.getByTestId('remaining-time').innerText();

  expect(timerAfterReload).not.toBe('15:00');
  expect(toSeconds(timerAfterReload)).toBeLessThanOrEqual(
    toSeconds(timerBeforeReload) + 1
  );

  await page.getByTestId('submit-button').click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.getByTestId('confirm-submit').click();
  await expect(page.getByTestId('submitted-panel')).toBeVisible({
    timeout: 20_000,
  });

  expect(readSubmittedCode(sessionId)).toContain('summariseSales');

  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Assessment already submitted' })
  ).toBeVisible({ timeout: 20_000 });
});

test('an expired session submits the saved draft automatically', async ({
  page,
  context,
}) => {
  const sessionId = randomUUID();
  const token = 'e2e-expired-candidate-token';
  const draftCode = 'function summariseSales(records) { return {}; }';

  createdSessionIds.push(sessionId);
  insertExpiredSession(sessionId, token, draftCode);

  await context.addCookies([
    { name: COOKIE_NAME, value: token, url: 'http://localhost:3000' },
  ]);

  await page.goto(`/assessment/${sessionId}`);

  await expect(page.getByTestId('submitted-panel')).toBeVisible({
    timeout: 20_000,
  });

  expect(readSubmittedCode(sessionId)).toBe(draftCode);
});
