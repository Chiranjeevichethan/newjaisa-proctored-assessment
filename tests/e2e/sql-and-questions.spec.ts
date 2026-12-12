import { test, expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { installProctoringMediaMock } from './helpers/proctoring-mock';

test.describe.configure({ mode: 'serial' });

const REVIEWER_SECRET = 'e2e-reviewer-secret-0123456789';
const DATABASE_PATH = path.join(process.cwd(), 'data', 'assessment.db');
const HIDDEN_SENTINEL = 'HIDDEN_SQL_SENTINEL_999';

let createdSessionIds: string[] = [];
let createdQuestionIds: string[] = [];

function openDatabase(): Database.Database {
  const database = new Database(DATABASE_PATH);
  database.pragma('foreign_keys = ON');
  return database;
}

function cleanupTestRecords(): void {
  const database = openDatabase();
  try {
    for (const sessionId of createdSessionIds) {
      database.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    }
    for (const questionId of createdQuestionIds) {
      database.prepare('DELETE FROM questions WHERE id = ?').run(questionId);
    }
    const publishedCount = (
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM questions WHERE status = 'published'"
        )
        .get() as { count: number }
    ).count;

    if (publishedCount === 0) {
      database
        .prepare(
          `UPDATE questions
           SET status = 'published'
           WHERE id = 'question-default'`
        )
        .run();
    }
  } finally {
    database.close();
  }
}

async function signInReviewer(page: Page): Promise<void> {
  await page.goto('/reviewer/login');
  await page.getByLabel('Reviewer secret').fill(REVIEWER_SECRET);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/reviewer$/, { timeout: 20_000 });
}

test.afterEach(() => {
  cleanupTestRecords();
  createdSessionIds = [];
  createdQuestionIds = [];
});

test('reviewer creates and assigns an SQL question, candidate runs SQL securely without hidden test leakage', async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 6);
  const title = `SQL Top Employees ${suffix}`;

  await signInReviewer(page);
  await page.goto('/reviewer/questions/new');

  await page.getByTestId('question-title').fill(title);
  await page.getByTestId('question-topic').fill('SQL Aggregation');
  await page.getByTestId('question-difficulty').selectOption('easy');
  await page
    .getByTestId('question-description')
    .fill('Return employee names ordered by id ascending.');
  await page.getByTestId('question-input-format').fill('Table: employees(id, name)');
  await page.getByTestId('question-output-format').fill('Columns: name');

  // Select SQL and uncheck JavaScript if checked
  await page.getByTestId('question-language-sql').check();
  const jsCheckbox = page.getByTestId('question-language-javascript');
  if (await jsCheckbox.isChecked()) {
    await jsCheckbox.uncheck();
  }

  await expect(page.getByTestId('sql-schema')).toBeVisible();
  await page
    .getByTestId('sql-schema')
    .fill('CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT NOT NULL);');
  await page
    .getByTestId('sql-sample-data')
    .fill("INSERT INTO employees (id, name) VALUES (1, 'Alice'), (2, 'Bob');");

  await page
    .getByTestId('example-input-0')
    .fill("INSERT INTO employees (id, name) VALUES (1, 'Alice'), (2, 'Bob');");
  await page
    .getByTestId('example-output-0')
    .fill('[{"name":"Alice"},{"name":"Bob"}]');

  await page
    .getByTestId('hidden-input-0')
    .fill(
      `INSERT INTO employees (id, name) VALUES (1, '${HIDDEN_SENTINEL}');`
    );
  await page
    .getByTestId('hidden-expected-0')
    .fill(`[{"name":"${HIDDEN_SENTINEL}"}]`);

  await page.getByTestId('save-question').click();
  await page.waitForURL(/\/reviewer\/questions\/(?!new)[^/]+$/, {
    timeout: 20_000,
  });

  const questionId = new URL(page.url()).pathname.split('/').pop() ?? '';
  createdQuestionIds.push(questionId);

  await page.reload();
  await page.getByTestId('publish-question').click();
  await expect(page.getByTestId('question-status')).toHaveText('Published', {
    timeout: 20_000,
  });

  await page.goto('/reviewer/questions');
  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByText('1 public · 1 hidden').first()).toBeVisible();

  // Candidate starts assessment with the newly assigned SQL question
  await installProctoringMediaMock(page);
  await page.goto('/');
  await page.getByLabel('Full name').fill(`SQL Candidate ${suffix}`);
  await page
    .getByLabel('Email address')
    .fill(`sql.candidate.${suffix}@example.com`);
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-status')).toHaveText('Camera active');
  await page.getByTestId('share-screen-button').click();
  await expect(page.getByTestId('screen-status')).toContainText(
    'Entire screen sharing active'
  );
  await page.getByRole('checkbox').check();
  await page.getByTestId('start-assessment-button').click();

  await page.waitForURL(/\/assessment\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const sessionId = new URL(page.url()).pathname.split('/').pop() ?? '';
  createdSessionIds.push(sessionId);

  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByText('SQL Aggregation')).toBeVisible();
  await expect(page.getByText('CREATE TABLE employees')).toBeVisible();

  // Verify candidate API does NOT leak hidden test case sentinel
  const sessionResponse = await page.request.get(`/api/sessions/${sessionId}`);
  expect(sessionResponse.ok()).toBe(true);
  const sessionPayloadText = await sessionResponse.text();
  expect(sessionPayloadText).not.toContain(HIDDEN_SENTINEL);
  expect(sessionPayloadText).not.toContain('hiddenTestCases');

  // Select SQL in the candidate language selector
  await page.getByLabel('Programming language').selectOption('sql');
  await expect(page.getByRole('heading', { name: 'Run SQL query' })).toBeVisible();

  // Write and run a real SQL query in the CodeMirror editor
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('SELECT name FROM employees ORDER BY id;');

  await page.getByTestId('run-button').click();
  const runOutput = page.getByTestId('run-result');
  await expect(runOutput).toContainText('Alice', { timeout: 20_000 });
  await expect(runOutput).toContainText('Bob');
  await expect(runOutput).not.toContainText(HIDDEN_SENTINEL);
  await expect(page.getByTestId('run-tests-summary')).toContainText(
    'Passed: 1 · Failed: 0 · Total: 1'
  );

  // Submit the SQL assessment
  await page.getByTestId('submit-button').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByTestId('confirm-submit').click();
  await expect(page.getByTestId('submitted-panel')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('submit-tests-summary')).toContainText(
    'Passed: 2 · Failed: 0 · Total: 2'
  );
  await expect(page.getByTestId('submit-hidden-summary')).toContainText(
    '1 / 1 passed'
  );
  await expect(page.getByTestId('submit-evaluation-panel')).not.toContainText(
    HIDDEN_SENTINEL
  );
});

test('candidate switches languages, runs SQL Hello World and SQL error without submitting, and sees truthful unconfigured Judge0 error', async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 6);
  await installProctoringMediaMock(page);
  await page.goto('/');
  await page.getByLabel('Full name').fill(`MultiLang Candidate ${suffix}`);
  await page
    .getByLabel('Email address')
    .fill(`multilang.${suffix}@example.com`);
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-status')).toHaveText('Camera active');
  await page.getByTestId('share-screen-button').click();
  await expect(page.getByTestId('screen-status')).toContainText(
    'Entire screen sharing active'
  );
  await page.getByRole('checkbox').check();
  await page.getByTestId('start-assessment-button').click();

  await page.waitForURL(/\/assessment\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const sessionId = new URL(page.url()).pathname.split('/').pop() ?? '';
  createdSessionIds.push(sessionId);

  // Switch from JavaScript to SQL on the default multi-language question
  await page.getByLabel('Programming language').selectOption('sql');
  await expect(page.getByRole('heading', { name: 'Run SQL query' })).toBeVisible();

  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type("SELECT 'Hello World' AS message;");

  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('run-stdout')).toContainText('Hello World', {
    timeout: 20_000,
  });

  // Session must remain in progress (Run does not submit)
  await expect(page.getByTestId('submit-button')).toBeVisible();

  // SQL syntax / missing-table error surfaces cleanly in the UI
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('SELECT * FROM nonexistent_table;');
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('run-stderr')).toContainText('no such table', {
    timeout: 20_000,
  });

  // Switch to Python: executes live if Judge0 is configured, otherwise shows truthful error
  await page.getByLabel('Programming language').selectOption('python');
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('print("Hello World")');
  await page.getByTestId('run-button').click();
  const runResultOrError = page
    .getByTestId('run-result')
    .or(page.getByTestId('run-error'));
  await expect(runResultOrError).toBeVisible({ timeout: 20_000 });

  if (await page.getByTestId('run-result').isVisible()) {
    await expect(page.getByTestId('run-stdout')).toContainText('Hello World');
  } else {
    await expect(page.getByTestId('run-error')).toContainText(
      'Code execution is not configured on this server.'
    );
  }
});
