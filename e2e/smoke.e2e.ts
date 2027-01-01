// E2E-каркас Playwright для itsnotes.
//
// Пакет @playwright/test не входит в зависимости проекта (npm test/typecheck его не требуют).
// Чтобы запустить сценарий:
//   npm i -D @playwright/test
//   npx playwright install chromium
//   npm run build
//   npx playwright test
//
// @ts-nocheck
import { test, expect } from '@playwright/test';

test('itsnotes: страница открывается', async ({ page }) => {
  await page.goto('file://' + process.cwd().replace(/\\/g, '/') + '/dist/itsnotes.html');
  await expect(page.locator('.app')).toBeVisible();
});
