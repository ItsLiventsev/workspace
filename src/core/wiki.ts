import type { Page } from './types';

/** Регулярное выражение для wiki-ссылок вида [[Заголовок]] или [[Заголовок|Подпись]]. */
export const WIKI_RE = /\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g;

/**
 * Извлекает целевые заголовки wiki-ссылок из текста.
 * Дубликаты убираются без учёта регистра, порядок первого появления сохраняется.
 * Подпись (часть после «|») никогда не включается в результат.
 */
export function extractWikiLinks(text: string): string[] {
  const seen = new Map<string, string>();
  for (const m of text.matchAll(WIKI_RE)) {
    const raw = (m[1] ?? '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()];
}

/**
 * Собирает уникальные wiki-заголовки по всем блокам страницы.
 * Блоки типа 'code' и 'canvas' игнорируются; пустые заголовки пропускаются.
 */
export function pageWikiLinks(page: Page): string[] {
  const seen = new Map<string, string>();
  for (const b of page.blocks ?? []) {
    if (b.type === 'code' || b.type === 'canvas') continue;
    for (const link of extractWikiLinks(b.text ?? '')) {
      const key = link.toLowerCase();
      if (!seen.has(key)) seen.set(key, link);
    }
  }
  return [...seen.values()];
}

/**
 * Находит страницу по заголовку (сравнение без учёта регистра и пробелов по краям).
 * Возвращает undefined, если заголовок или список страниц пусты либо совпадений нет.
 */
export function findPageByTitle(pages: Page[], title: string): Page | undefined {
  const needle = (title ?? '').trim().toLowerCase();
  if (!needle || !pages?.length) return undefined;
  return pages.find((p) => (p.title ?? '').trim().toLowerCase() === needle);
}

/**
 * Возвращает страницы, которые ссылаются на страницу-цель через wiki-ссылки.
 * Сама цель и страницы с тем же заголовком исключаются; порядок сохраняется.
 */
export function backlinksOf(pages: Page[], target: Page): Page[] {
  const needle = (target?.title ?? '').trim().toLowerCase();
  if (!needle || !pages?.length) return [];
  return pages.filter((p) => {
    if ((p?.title ?? '').trim().toLowerCase() === needle) return false;
    return pageWikiLinks(p).some((l) => l.toLowerCase() === needle);
  });
}
