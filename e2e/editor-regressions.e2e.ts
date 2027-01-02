// @ts-nocheck
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const distFile = path.resolve(process.cwd(), 'dist', 'itsnotes.html');
const appUrl = pathToFileURL(distFile).href;

async function slashPanelPainted(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('.slash-panel') as HTMLElement | null;
    if (!panel) return false;
    const r = panel.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const hit = document.elementFromPoint(r.x + 40, r.y + 40);
    return !!hit && !!hit.closest('.slash-panel');
  });
}

test('слэш-меню открывается, реально видно и выбирается с клавиатуры', async ({ page }) => {
  await page.goto(appUrl);
  await page.locator('.today-panel .btn--primary').first().click();
  await expect(page.locator('.editor__title')).toBeVisible();
  const block = page.locator('.block__text[data-block-id]').first();
  await block.click();
  await page.keyboard.type('/');
  const panel = page.locator('.slash-panel');
  await expect(panel).toBeVisible();
  // Регрессия: content-visibility: auto на .block обрезал /-меню paint-containment'ом,
  // хотя элемент оставался в DOM.
  expect(await slashPanelPainted(page)).toBe(true);

  await page.keyboard.type('h1');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.blocks > .block--h1')).toHaveCount(1);
});

test('WYSIWYG: Enter создаёт новый блок, ввод / открывает меню и не портит текст', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('itsnotes.wysiwyg', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(appUrl);
  await page.locator('.today-panel .btn--primary').first().click();
  await expect(page.locator('.editor__title')).toBeVisible();
  await page.locator('.block__text[data-block-id]').first().click();
  await page.keyboard.type('hello', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  await page.keyboard.type('/', { delay: 30 });
  await page.waitForTimeout(120);

  const texts = await page.evaluate(() =>
    [...document.querySelectorAll('.blocks > .block .block__text')].map(
      (el) => (el as HTMLElement).innerText,
    ),
  );
  expect(texts.slice(0, 2)).toEqual(['hello', '/']);
  await expect(page.locator('.slash-panel')).toBeVisible();
  expect(await slashPanelPainted(page)).toBe(true);
});

test('подсказка @ не обрезается контейнером блока', async ({ page }) => {
  await page.goto(appUrl);
  await page.locator('.today-panel .btn--primary').first().click();
  const block = page.locator('.block__text[data-block-id]').first();
  await block.click();
  await page.keyboard.type('@');
  const menu = page.locator('.mention-menu');
  if ((await menu.count()) > 0) {
    await expect(menu).toBeVisible();
    const painted = await page.evaluate(() => {
      const el = document.querySelector('.mention-menu') as HTMLElement | null;
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + 20, r.y + Math.min(20, r.height / 2));
      return !!hit && !!hit.closest('.mention-menu');
    });
    expect(painted).toBe(true);
  }
});
