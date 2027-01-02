// UI/UX и базовая доступность (WCAG 2.2): smoke-проверки ключевых сценариев.
// @ts-nocheck
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const distFile = path.resolve(process.cwd(), 'dist', 'itsnotes.html');
const appUrl = pathToFileURL(distFile).href;

test.use({ reducedMotion: 'reduce' });

test('домой: стартовый экран начинается с «Сегодня» и не дублирует логотип', async ({ page }) => {
  await page.goto(appUrl);
  await expect(page.locator('.today-panel h1')).toHaveText('Сегодня');
  await expect(page.locator('.start__title')).toBeHidden();
  await expect(page.locator('.topbar__home')).toBeVisible();
  await page.locator('.topbar__home').click();
  await expect(page.locator('#today')).toBeVisible();
});

test('фильтры сайдбара открываются кнопкой «Фильтры»', async ({ page }) => {
  await page.goto(appUrl);
  const trigger = page.locator('.filterbar__trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(page.locator('#sidebar-filter-panel')).toBeVisible();
  await expect(page.locator('#sidebar-filter-panel select')).toHaveCount(2);
  await trigger.click();
  await expect(page.locator('#sidebar-filter-panel')).toHaveCount(0);
});

test('контекстное меню страницы содержит эмодзи и иконки', async ({ page }) => {
  await page.goto(appUrl);
  const row = page.locator('.sidebar .tree__label, .sidebar .side__link').first();
  await expect(row).toBeVisible();
  await row.click({ button: 'right' });
  await expect(page.locator('.ctx')).toBeVisible();
  await expect(page.locator('.ctx__item', { hasText: 'Эмодзи…' })).toBeVisible();
  await expect(page.locator('.ctx__item', { hasText: 'Иконка…' })).toBeVisible();
  await page.locator('.ctx__item', { hasText: 'Эмодзи…' }).click();
  await expect(page.locator('.icon-picker')).toBeVisible();
});

test('меню вкладок отключается и включается в настройках', async ({ page }) => {
  await page.goto(appUrl);
  await page.locator('.topbar__icon').last().click();
  await expect(page.locator('.settings-modal')).toBeVisible();
  await page.locator('.settings-nav__item', { hasText: 'Внешний вид' }).click();
  const toggle = page.getByLabel('Показывать меню вкладок');
  await expect(toggle).toBeVisible();
  await toggle.uncheck();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.locator('.app')).toHaveAttribute('data-tabs-hidden', 'true');
  // Повторное открытие настроек и включение вкладок
  await page.locator('.topbar__icon').last().click();
  await expect(page.locator('.settings-modal')).toBeVisible();
  await page.locator('.settings-nav__item', { hasText: 'Внешний вид' }).click();
  const toggle2 = page.getByLabel('Показывать меню вкладок');
  await toggle2.check();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.locator('.app')).toHaveAttribute('data-tabs-hidden', 'false');
});

test('WCAG 2.2 базово: доступные имена, размер целей и видимый фокус', async ({ page }) => {
  await page.goto(appUrl);
  const unnamed = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('button, a[href], input, select, textarea'));
    return nodes
      .filter((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .filter((el) => {
        const aria = el.getAttribute('aria-label') || el.getAttribute('title');
        const text = (el.textContent || '').trim();
        const labelled = (el as HTMLInputElement).labels && (el as HTMLInputElement).labels.length > 0;
        return !aria && !text && !labelled;
      }).length;
  });
  expect(unnamed).toBe(0);
  const small = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.topbar button, .sidebar button'));
    return nodes
      .filter((el) => !(el as HTMLButtonElement).disabled && !el.classList.contains('is-empty') && el.getAttribute('aria-hidden') !== 'true')
      .filter((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 24 || r.height < 24);
      })
      .map((el) => (el as HTMLElement).className || el.tagName);
  });
  expect(small).toEqual([]);
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return '';
    const s = getComputedStyle(el);
    return `${s.outlineStyle} ${s.outlineWidth}`;
  });
  expect(outline).not.toContain('none');
});

test('быстрый захват открывается по Ctrl+Shift+Space и вкладка «Карточки» доступна', async ({ page }) => {
  await page.goto(appUrl);
  await page.keyboard.press('Control+Shift+Space');
  await expect(page.locator('.search.dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Быстрый захват' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Текст быстрого захвата')).toBeVisible();
  await page.getByRole('button', { name: 'Карточки', exact: true }).click();
  await expect(page.getByText('Вопрос новой карточки')).toBeVisible();
  await page.getByPlaceholder('Q: …').fill('2 + 2 = ?');
  await page.getByPlaceholder('A: …').fill('4');
  await page.getByRole('button', { name: 'Добавить карточку' }).click();
  await expect(page.getByText('Карточка добавлена')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Показать ответ' })).toBeVisible();
});

test('Esc закрывает панель фильтров, контекстное меню и диалог поиска', async ({ page }) => {
  await page.goto(appUrl);
  await page.locator('.filterbar__trigger').click();
  await expect(page.locator('#sidebar-filter-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#sidebar-filter-panel')).toHaveCount(0);

  const row = page.locator('.sidebar .tree__label, .sidebar .side__link').first();
  await row.click({ button: 'right' });
  await expect(page.locator('.ctx')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ctx')).toHaveCount(0);

  await page.keyboard.press('Control+p');
  await expect(page.locator('.search__input')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.search__input')).toHaveCount(0);
});

test('клик по пустой иконке документа в сайдбаре открывает меню эмодзи', async ({ page }) => {
  await page.goto(appUrl);
  const iconBtn = page.locator('.sidebar .page-icon-btn').first();
  await expect(iconBtn).toBeVisible();
  await iconBtn.click();
  await expect(page.locator('.icon-picker')).toBeVisible();
  await expect(page.locator('.icon-picker__emoji').first()).toBeVisible();
  await page.locator('.icon-picker__emoji').first().click();
  await expect(page.locator('.icon-picker')).toHaveCount(0);
  await expect(page.locator('.sidebar .page-icon-btn.is-set').first()).toBeVisible();
});
