/**
 * Конфигурация E2E-каркаса Playwright (см. e2e/smoke.e2e.ts).
 * Не подключается к vitest/tsc; запускается после установки @playwright/test.
 *
 * @ts-nocheck
 */
export default {
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts/,
  timeout: 30_000,
  fullyParallel: false,
  reporter: 'list',
  use: {
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
};