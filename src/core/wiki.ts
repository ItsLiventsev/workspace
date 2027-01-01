import type { Page } from './types';

/** Регулярное выражение для wiki-ссылок вида [[Заголовок]] или [[Заголовок|Подпись]]. */
export const WIKI_RE = /\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g;

/** Встраивание (наследование содержимого): ![[Заголовок]] или ![[Заголовок|Подпись]]. */
export const EMBED_RE = /!\[\[([^\[\]|#]+?)(?:\|[^\[\]]+?)?\]\]/g;

/** Блок целиком является встраиванием страницы. */
export const EMBED_FULL_RE = /^\s*!\[\[([^\[\]|#]+?)(?:\|[^\[\]]+?)?\]\]\s*$/;

/** Предел вложенности встраиваний (защита от рекурсии). */
export const EMBED_MAX_DEPTH = 3;

/** Инлайн-тег в тексте: #тег (в начале строки или после пробела/скобки). */
export const INLINE_TAG_RE = /(^|[\s(])#([\p{L}\d_][\p{L}\d_-]*)/gu;

/** Извлекает цели встраиваний ![[…]] из текста (без подписи). */
export function extractEmbeds(text: string): string[] {
  const seen = new Map<string, string>();
  for (const m of (text ?? '').matchAll(EMBED_RE)) {
    const raw = (m[1] ?? '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()];
}

/** Извлекает инлайн-теги #тег из текста (дубли отбрасываются, регистр сохраняется). */
export function extractInlineTags(text: string): string[] {
  const seen = new Map<string, string>();
  for (const m of (text ?? '').matchAll(INLINE_TAG_RE)) {
    const raw = (m[2] ?? '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()];
}

/** Все теги страницы: свойства page.tags + инлайн-теги из текста блоков. */
export function pageAllTags(page: Page): string[] {
  const seen = new Map<string, string>();
  for (const t of page.tags ?? []) {
    const k = t.toLowerCase();
    if (!seen.has(k)) seen.set(k, t);
  }
  for (const b of page.blocks ?? []) {
    if (b.type === 'code' || b.type === 'canvas' || b.type === 'db') continue;
    for (const t of extractInlineTags(b.text ?? '')) {
      const k = t.toLowerCase();
      if (!seen.has(k)) seen.set(k, t);
    }
  }
  return [...seen.values()];
}

/** Целевые страницы встраиваний ![[…]] по всем блокам страницы. */
export function pageEmbeds(page: Page): string[] {
  const seen = new Map<string, string>();
  for (const b of page.blocks ?? []) {
    if (b.type === 'code' || b.type === 'canvas') continue;
    for (const t of extractEmbeds(b.text ?? '')) {
      const key = t.toLowerCase();
      if (!seen.has(key)) seen.set(key, t);
    }
  }
  return [...seen.values()];
}

export interface ResolvedLink {
  title: string;
  page?: Page;
}

/** Исходящие ссылки страницы с привязкой к существующим страницам. */
export function outgoingLinks(pages: Page[], page: Page): ResolvedLink[] {
  return pageWikiLinks(page).map((title) => ({
    title,
    page: findPageByTitle(pages, title),
  }));
}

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
