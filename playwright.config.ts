/**
 * Конфигурация E2E-тестов Playwright (см. e2e/smoke.e2e.ts).
 * Запускается после сборки: npm run build && npm run e2e.
 * В CI используется Chromium: npx playwright install --with-deps chromium.
 * Локально можно указать браузер через PLAYWRIGHT_CHANNEL=msedge (или chrome).
 *
 * @ts-nocheck
 */
const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;

export default {
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts/,
  timeout: 30_000,
  fullyParallel: false,
  // В CI добавляем github-репортер: упавшие тесты попадают в аннотации check-run.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    headless: true,
    viewport: { width: 1280, height: 800 },
    ...(channel ? { channel } : {}),
    trace: 'retain-on-failure',
  },
};
