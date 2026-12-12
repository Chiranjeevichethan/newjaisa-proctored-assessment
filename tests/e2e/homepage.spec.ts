
import { test, expect } from '@playwright/test';

test('homepage should load successfully', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/Create Next App|NewJaisa/i);
});
