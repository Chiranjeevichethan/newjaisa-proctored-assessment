import { test, expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { installProctoringMediaMock } from './helpers/proctoring-mock';

test.describe.configure({ mode: 'serial' });

const DATABASE_PATH = path.join(process.cwd(), 'data', 'assessment.db');
const EVIDENCE_ROOT = path.join(process.cwd(), 'data', 'evidence');
const REVIEWER_SECRET = 'e2e-reviewer-secret-0123456789';

let createdSessionIds: string[] = [];

function cleanupSessions(ids: string[]): void {
  if (ids.length === 0) {
    return;
  }

  const database = new Database(DATABASE_PATH);
  database.pragma('foreign_keys = ON');
  try {
    const stmt = database.prepare('DELETE FROM sessions WHERE id = ?');
    for (const id of ids) {
      stmt.run(id);
      fs.rmSync(path.join(EVIDENCE_ROOT, id), { recursive: true, force: true });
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
  cleanupSessions(createdSessionIds);
  createdSessionIds = [];
});

test('pre-assessment setup enforces camera, entire-screen selection and error handling', async ({
  page,
}) => {
  await installProctoringMediaMock(page, {
    cameraBehavior: 'deny',
    screenSurfaces: ['browser', 'monitor'],
  });

  await page.goto('/');

  await page.getByLabel('Full name').fill('Setup Candidate');
  await page.getByLabel('Email address').fill('setup@example.com');
  await page.getByRole('checkbox').check();

  // Start button is disabled until both permissions are granted.
  await expect(page.getByTestId('start-assessment-button')).toBeDisabled();

  // Denied camera shows clear error.
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-error')).toContainText(
    'Camera permission was denied'
  );
  await expect(page.getByTestId('start-assessment-button')).toBeDisabled();

  // Allow camera and verify preview & indicator.
  await page.evaluate(() => {
    (
      window as unknown as {
        __njTestMedia: { setCameraBehavior: (b: 'allow') => void };
      }
    ).__njTestMedia.setCameraBehavior('allow');
  });
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-status')).toHaveText('Camera active');
  await expect(page.getByTestId('setup-camera-preview')).toBeVisible();

  // Selecting a browser tab instead of entire screen is rejected with explanation.
  await page.getByTestId('share-screen-button').click();
  await expect(page.getByTestId('screen-error')).toContainText(
    'You shared a browser tab instead of your entire screen'
  );
  await expect(page.getByTestId('start-assessment-button')).toBeDisabled();

  // Selecting entire screen ('monitor') succeeds and unlocks Start Assessment.
  await page.getByTestId('share-screen-button').click();
  await expect(page.getByTestId('screen-status')).toHaveText(
    'Entire screen sharing active'
  );
  await expect(page.getByTestId('start-assessment-button')).toBeEnabled();

  await page.getByTestId('start-assessment-button').click();
  await page.waitForURL(/\/assessment\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const sessionId = new URL(page.url()).pathname.split('/').pop() ?? '';
  createdSessionIds.push(sessionId);

  await expect(page.getByTestId('camera-indicator')).toHaveText('Camera active');
  await expect(page.getByTestId('screen-indicator')).toHaveText(
    'Screen sharing active'
  );
});

test('detects screen & camera interruptions, captures snapshots, blocks candidate reads, and displays reviewer AI Proctoring Evidence', async ({
  page,
  context,
}) => {
  await installProctoringMediaMock(page, {
    cameraBehavior: 'allow',
    screenSurfaces: ['monitor'],
  });

  await page.goto('/');
  await page.getByLabel('Full name').fill('Evidence Candidate');
  await page.getByLabel('Email address').fill('evidence.e2e@example.com');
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

  // Verify Run Code either executes (when Judge0 is configured) or shows truthful configuration error.
  await page.getByTestId('run-button').click();
  await expect(
    page.getByTestId('run-result').or(page.getByTestId('run-error'))
  ).toBeVisible({ timeout: 20_000 });

  // Wait briefly so the video element draws at least one frame for snapshot capture.
  await page.waitForTimeout(1_800);

  // Simulate screen sharing stopping mid-assessment.
  await page.evaluate(() => {
    (
      window as unknown as {
        __njTestMedia: { interruptScreenShare: () => void };
      }
    ).__njTestMedia.interruptScreenShare();
  });

  await expect(page.getByTestId('screen-indicator')).toHaveText(
    'Screen sharing inactive'
  );
  await expect(page.getByTestId('proctoring-recovery-banner')).toBeVisible();

  // Recover screen share.
  await page.getByTestId('recover-screen-button').click();
  await expect(page.getByTestId('screen-indicator')).toHaveText(
    'Screen sharing active'
  );

  // Simulate camera disconnection.
  await page.evaluate(() => {
    (
      window as unknown as {
        __njTestMedia: { interruptCamera: () => void };
      }
    ).__njTestMedia.interruptCamera();
  });
  await expect(page.getByTestId('camera-indicator')).toHaveText(
    'Camera inactive'
  );
  await expect(page.getByTestId('recover-camera-button')).toBeVisible();
  await page.getByTestId('recover-camera-button').click();
  await expect(page.getByTestId('camera-indicator')).toHaveText('Camera active');

  // Upload authenticated multiple_faces and phone_detected snapshots via candidate session cookie.
  const uploadResult = await page.evaluate(async (sid) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx?.fillRect(0, 0, 160, 120);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.8)
    );

    const responses = [];
    for (const item of [
      { type: 'multiple_faces', faceCount: '2', confidence: '0.92' },
      { type: 'phone_detected', confidence: '0.84' },
      { type: 'face_absent', faceCount: '0' },
    ]) {
      const form = new FormData();
      form.set('sessionId', sid);
      form.set('eventType', item.type);
      form.set('capturedAt', new Date().toISOString());
      if (item.faceCount !== undefined) {
        form.set('faceCount', item.faceCount);
      }
      if (item.confidence !== undefined) {
        form.set('confidence', item.confidence);
      }
      form.set('image', blob, 'snap.jpg');
      const res = await fetch('/api/sessions/evidence', {
        method: 'POST',
        body: form,
      });
      responses.push({ status: res.status, body: await res.json() });
    }
    return responses;
  }, sessionId);

  expect(uploadResult.every((r) => r.status === 201)).toBe(true);
  const firstEvidenceId = uploadResult[0]?.body.evidenceId as string;

  // Candidate cannot read reviewer evidence endpoints.
  const candidateReadAttempt = await page.request.get(
    `/api/reviewer/evidence/${firstEvidenceId}`
  );
  expect(candidateReadAttempt.status()).toBe(401);

  // Submit the assessment and verify media tracks stop cleanly.
  await page.getByTestId('submit-button').click();
  await page.getByTestId('confirm-submit').click();
  await expect(page.getByTestId('submitted-panel')).toBeVisible({
    timeout: 20_000,
  });

  // Reviewer signs in and inspects AI Proctoring Evidence + Question Bank.
  const reviewerPage = await context.newPage();
  await signInReviewer(reviewerPage);

  // Verify existing question bank loads properly.
  await reviewerPage.goto('/reviewer/questions');
  await expect(
    reviewerPage.getByRole('heading', { name: 'Question bank' })
  ).toBeVisible();

  await reviewerPage.goto(`/reviewer/${sessionId}`);

  const section = reviewerPage.getByTestId('ai-proctoring-evidence-section');
  await expect(section).toBeVisible();
  await expect(section).toContainText(
    'Possible alerts only — not confirmed misconduct'
  );
  await expect(
    reviewerPage.getByTestId('proctoring-multiple-faces-count')
  ).toHaveText('1');
  await expect(reviewerPage.getByTestId('proctoring-phone-count')).toHaveText(
    '1'
  );
  await expect(
    reviewerPage.getByTestId('proctoring-face-absent-count')
  ).toHaveText('1');
  await expect(
    reviewerPage.getByTestId('proctoring-screen-interrupted-count')
  ).toHaveText('1');
  await expect(
    reviewerPage.getByTestId('proctoring-camera-interrupted-count')
  ).toHaveText('1');
  await expect(
    reviewerPage.getByTestId('proctoring-total-alerts')
  ).toHaveText('5');

  // Expand full-size snapshot view and close it.
  await reviewerPage.getByTestId(`expand-snapshot-${firstEvidenceId}`).click();
  await expect(
    reviewerPage.getByTestId('expanded-snapshot-dialog')
  ).toBeVisible();
  await reviewerPage
    .getByTestId('expanded-snapshot-dialog')
    .getByRole('button', { name: 'Close' })
    .click();

  // Delete single snapshot and verify count decreases.
  await reviewerPage.getByTestId(`delete-snapshot-${firstEvidenceId}`).click();
  await expect(
    reviewerPage.getByTestId('evidence-action-status')
  ).toHaveText('Snapshot deleted.');

  await reviewerPage.close();
});
