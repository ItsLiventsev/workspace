// E2E smoke-тесты itsnotes (Playwright + axe-core).
//
// Запуск:
//   npm run build
//   npx playwright install chromium   # один раз (в CI уже установлен)
//   npm run e2e
//
// @ts-nocheck
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const distFile = path.resolve(process.cwd(), 'dist', 'itsnotes.html');
const appUrl = pathToFileURL(distFile).href;

// Аудит проверяем в статичном состоянии: входные анимации не должны ловиться на полупрозрачном кадре.
test.use({ reducedMotion: 'reduce' });

test('itsnotes: страница открывается и проходит базовый axe-аудит', async ({ page }) => {
  await page.goto(appUrl);
  await expect(page.locator('.app')).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  const summary = serious.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.length,
    details: v.nodes.map((n) => ({
      target: n.target,
      html: n.html,
      failureSummary: n.failureSummary,
    })),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
});

test('itsnotes: создание новой страницы открывает редактор', async ({ page }) => {
  await page.goto(appUrl);
  const newPage = page.locator('.start__actions .btn--primary').first();
  await expect(newPage).toBeVisible();
  await newPage.click();
  await expect(page.locator('.editor__title')).toBeVisible();
});
