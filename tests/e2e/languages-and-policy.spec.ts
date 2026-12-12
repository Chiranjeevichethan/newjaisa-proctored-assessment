import { test, expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';
import { installProctoringMediaMock } from './helpers/proctoring-mock';

test.describe.configure({ mode: 'serial' });

const DATABASE_PATH = path.join(process.cwd(), 'data', 'assessment.db');
const REVIEWER_SECRET = 'e2e-reviewer-secret-0123456789';

let createdSessionIds: string[] = [];

interface Policy {
  readonly warningThreshold: number;
  readonly autoSubmitThreshold: number;
  readonly autoSubmitEnabled: boolean;
}

function openDatabase(): Database.Database {
  const database = new Database(DATABASE_PATH);
  database.pragma('foreign_keys = ON');

  return database;
}

function setPolicy(policy: Policy): void {
  const database = openDatabase();

  try {
    database
      .prepare(
        `UPDATE proctoring_policy
         SET warning_threshold = ?,
             auto_submit_threshold = ?,
             auto_submit_enabled = ?,
             updated_at = ?
         WHERE id = 1`
      )
      .run(
        policy.warningThreshold,
        policy.autoSubmitThreshold,
        policy.autoSubmitEnabled ? 1 : 0,
        new Date().toISOString()
      );
  } finally {
    database.close();
  }
}

function resetPolicy(): void {
  setPolicy({
    warningThreshold: 3,
    autoSubmitThreshold: 6,
    autoSubmitEnabled: true,
  });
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

function readSession(sessionId: string): {
  status: string;
  draftLanguage: string | null;
} {
  const database = openDatabase();

  try {
    const row = database
      .prepare('SELECT status, draft_language FROM sessions WHERE id = ?')
      .get(sessionId) as
      | { status: string; draft_language: string | null }
      | undefined;

    return {
      status: row?.status ?? 'missing',
      draftLanguage: row?.draft_language ?? null,
    };
  } finally {
    database.close();
  }
}

function readSubmission(sessionId: string): {
  reason: string | null;
  language: string;
  code: string;
} | null {
  const database = openDatabase();

  try {
    const row = database
      .prepare(
        `SELECT submission_reason, language, code
         FROM submissions WHERE session_id = ?`
      )
      .get(sessionId) as
      | { submission_reason: string | null; language: string; code: string }
      | undefined;

    return row === undefined
      ? null
      : {
          reason: row.submission_reason,
          language: row.language,
          code: row.code,
        };
  } finally {
    database.close();
  }
}

function countEvents(sessionId: string): number {
  const database = openDatabase();

  try {
    const row = database
      .prepare('SELECT COUNT(*) AS total FROM events WHERE session_id = ?')
      .get(sessionId) as { total: number };

    return row.total;
  } finally {
    database.close();
  }
}

async function startCandidate(page: Page): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 8);

  await installProctoringMediaMock(page);
  await page.goto('/');
  await page.getByLabel('Full name').fill(`Policy Candidate ${suffix}`);
  await page
    .getByLabel('Email address')
    .fill(`policy.${suffix}@example.com`);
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

async function leaveTab(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
  });
  await page.waitForTimeout(250);
}

async function returnToTab(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForTimeout(250);
}

async function leaveAndReturn(page: Page, times: number): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await leaveTab(page);
    await returnToTab(page);
  }
}

test.beforeEach(() => {
  resetPolicy();
});

test.afterEach(() => {
  deleteSessions(createdSessionIds);
  createdSessionIds = [];
  resetPolicy();
});

test('language and code restore after a refresh', async ({ page }) => {
  const sessionId = await startCandidate(page);
  createdSessionIds.push(sessionId);

  const languageSelect = page.getByTestId('language-select');

  await expect(languageSelect).toHaveValue('javascript');
  await expect(page.locator('.cm-content')).toContainText('summariseSales');

  await languageSelect.selectOption('python');

  await expect(languageSelect).toHaveValue('python');
  await expect(page.locator('.cm-content')).toContainText(
    'def summarise_sales'
  );

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n# e2e python marker');

  await expect(page.getByTestId('save-status')).toContainText('Saved', {
    timeout: 15_000,
  });

  await page.reload();

  await expect(languageSelect).toHaveValue('python');
  await expect(page.locator('.cm-content')).toContainText(
    '# e2e python marker'
  );
  await expect(page.getByTestId('submit-button')).toBeVisible();

  expect(readSession(sessionId).status).toBe('in_progress');
  expect(readSession(sessionId).draftLanguage).toBe('python');
});

test('the candidate sees a warning at the warning threshold', async ({
  page,
}) => {
  const sessionId = await startCandidate(page);
  createdSessionIds.push(sessionId);

  await expect(page.getByTestId('policy-warning')).toHaveCount(0);

  await leaveAndReturn(page, 3);

  await expect(page.getByTestId('policy-warning')).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId('policy-warning')).toContainText(
    'At 6 departures'
  );
  await expect(page.getByTestId('submit-button')).toBeVisible();
  expect(readSession(sessionId).status).toBe('in_progress');
});

test('the server submits the draft at the automatic threshold', async ({
  page,
}) => {
  setPolicy({
    warningThreshold: 2,
    autoSubmitThreshold: 3,
    autoSubmitEnabled: true,
  });

  const sessionId = await startCandidate(page);
  createdSessionIds.push(sessionId);

  await leaveAndReturn(page, 3);

  await expect(page.getByTestId('submitted-panel')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('submitted-panel')).toContainText(
    'submitted automatically'
  );

  const submission = readSubmission(sessionId);

  expect(readSession(sessionId).status).toBe('submitted');
  expect(submission?.reason).toBe('tab_policy');
  expect(submission?.language).toBe('javascript');
});

test('disabling automatic submission still records departures', async ({
  page,
}) => {
  setPolicy({
    warningThreshold: 2,
    autoSubmitThreshold: 3,
    autoSubmitEnabled: false,
  });

  const sessionId = await startCandidate(page);
  createdSessionIds.push(sessionId);

  await leaveAndReturn(page, 4);

  await expect(page.getByTestId('policy-warning')).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId('policy-warning')).toContainText(
    'recorded and shown to the reviewer'
  );

  expect(readSession(sessionId).status).toBe('in_progress');
  expect(readSubmission(sessionId)).toBeNull();
  expect(countEvents(sessionId)).toBeGreaterThanOrEqual(8);

  const login = await page.request.post('/api/reviewer/auth/login', {
    data: { secret: REVIEWER_SECRET },
  });
  expect(login.ok()).toBe(true);

  const rosterResponse = await page.request.get('/api/reviewer/sessions');
  const roster = (await rosterResponse.json()) as {
    sessions: Array<{
      sessionId: string;
      tabSwitchCount: number;
      status: string;
    }>;
  };
  const entry = roster.sessions.find(
    (session) => session.sessionId === sessionId
  );

  expect(entry?.tabSwitchCount).toBe(4);
  expect(entry?.status).toBe('in_progress');
});
