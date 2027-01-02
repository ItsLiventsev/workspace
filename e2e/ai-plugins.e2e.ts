// E2E: AI-плагины и генератор плагинов в UI (палитра, меню, панель ИИ).
// @ts-nocheck
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const distFile = path.resolve(process.cwd(), 'dist', 'itsnotes.html');
const appUrl = pathToFileURL(distFile).href;

test.use({ reducedMotion: 'reduce' });

test('генератор плагинов открывается из палитры, строит валидный черновик и показывает превью', async ({ page }) => {
  await page.goto(appUrl);
  await page.keyboard.press('Control+k');
  const input = page.locator('.palette__input');
  await expect(input).toBeVisible();
  await input.fill('генератор');
  const item = page.locator('.palette__item', { hasText: 'Генератор плагинов' });
  await expect(item).toBeVisible();
  await item.click();

  const dialog = page.locator('.plugin-gen');
  await expect(dialog).toBeVisible();
  const desc = dialog.locator('.plugin-gen__input');
  await expect(desc).toBeVisible();
  await desc.fill('счётчик слов');
  await dialog.getByRole('button', { name: 'Сгенерировать', exact: true }).click();

  await expect(dialog.locator('.plugin-gen__ok')).toContainText('Плагин валиден');
  await expect(dialog.locator('iframe.plugin-gen__preview')).toBeVisible();

  await dialog.getByRole('tab', { name: 'manifest.json' }).click();
  await expect(dialog.locator('.plugin-gen__code')).toContainText('"id"');

  await page.keyboard.press('Escape');
  await expect(page.locator('.plugin-gen')).toHaveCount(0);
});

test('AI-плагины доступны в палитре и панели ИИ', async ({ page }) => {
  await page.goto(appUrl);
  await page.locator('.today-panel .btn--primary').first().click();
  await expect(page.locator('.editor__title')).toBeVisible();

  // Открываем панель ИИ через палитру (команда из модели меню).
  await page.keyboard.press('Control+k');
  const paletteInput = page.locator('.palette__input');
  await paletteInput.fill('ИИ-помощник');
  await page.locator('.palette__item', { hasText: 'ИИ-помощник' }).first().click();
  await expect(page.locator('.dock-panel--ai')).toBeVisible();

  // Кнопка AI-плагина с aiHook.point === 'ai-action' в панели ИИ.
  const pluginBtn = page.locator('.ai-plugin-action[data-ai-plugin="action-items"]');
  await expect(pluginBtn).toBeVisible();
  await expect(pluginBtn).toContainText('Выделить задачи');
  await pluginBtn.click();
  await expect(page.locator('.dock-panel--ai .ai-error')).toContainText('ИИ не включён или не настроен');

  // Команда AI-плагина с uiHook.point === 'command-palette' в палитре.
  await page.keyboard.press('Control+k');
  const paletteInput2 = page.locator('.palette__input');
  await paletteInput2.fill('вопросы к заметке');
  const cmd = page.locator('.palette__item', { hasText: 'AI-плагин: вопросы к заметке' });
  await expect(cmd).toBeVisible();
  await cmd.click();
  await expect(page.locator('.dock-panel--ai')).toBeVisible();
  await expect(page.locator('.dock-panel--ai .ai-status, .dock-panel--ai .ai-error')).toBeVisible();
});
