// Visual regression (опционально): запускается с VISUAL_REGRESSION=1.
// Базовые скриншоты создаются: VISUAL_REGRESSION=1 npx playwright test e2e/visual.e2e.ts --update-snapshots
// @ts-nocheck
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const distFile = path.resolve(process.cwd(), 'dist', 'itsnotes.html');
const appUrl = pathToFileURL(distFile).href;

test.skip(!process.env.VISUAL_REGRESSION, 'Set VISUAL_REGRESSION=1 to run screenshot regression');
test.use({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });

test('visual: стартовый экран «Сегодня», светлая тема', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('itsnotes.theme', 'light');
      localStorage.setItem('itsnotes.reduceMotion', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(appUrl);
  await expect(page.locator('.today-panel')).toBeVisible();
  await expect(page).toHaveScreenshot('today-light.png', {
    maxDiffPixelRatio: 0.03,
    animations: 'disabled',
  });
});

test('visual: тёмная тема', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('itsnotes.theme', 'dark');
      localStorage.setItem('itsnotes.reduceMotion', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(appUrl);
  await expect(page.locator('.today-panel')).toBeVisible();
  await expect(page).toHaveScreenshot('today-dark.png', {
    maxDiffPixelRatio: 0.03,
    animations: 'disabled',
  });
});
