import type { Page } from './types';
import { pageAllTags } from './wiki';

export interface TagInfo {
  /** Каноническое написание тега (первое встретившееся). */
  tag: string;
  /** Сколько страниц используют этот тег (свойство или инлайн `#тег`). */
  count: number;
}

function normalizeTag(t: string): string {
  return (t ?? '').trim().replace(/^#/, '').replace(/\s+/g, ' ');
}

/**
 * Индекс всех тегов по страницам: каноническое написание и число страниц.
 * Учитываются и свойства page.tags, и инлайн-теги `#тег` в тексте (pageAllTags).
 * Сортировка: по частоте (убыв.), затем по алфавиту.
 */
export function collectTagIndex(pages: Page[]): TagInfo[] {
  const map = new Map<string, TagInfo>();
  for (const p of pages ?? []) {
    const seen = new Set<string>();
    for (const rawTag of pageAllTags(p)) {
      const raw = normalizeTag(rawTag);
      if (!raw) continue;
      const key = raw.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const cur = map.get(key);
      if (cur) cur.count += 1;
      else map.set(key, { tag: raw, count: 1 });
    }
  }
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ru'),
  );
}

/**
 * Подсказки тегов для поля ввода: подстрока без учёта регистра.
 * Сначала — теги, начинающиеся с запроса; затем по частоте и алфавиту.
 * Теги из exclude (уже добавленные на страницу) исключаются.
 * Пустой запрос возвращает самые частые теги.
 */
export function suggestTags(
  index: TagInfo[],
  query: string,
  exclude: string[] = [],
  limit = 8,
): TagInfo[] {
  const q = normalizeTag(query).toLowerCase();
  const ex = new Set((exclude ?? []).map((t) => normalizeTag(t).toLowerCase()).filter(Boolean));
  const pool = (index ?? []).filter((i) => !ex.has(i.tag.toLowerCase()));
  if (!q) return pool.slice(0, limit);
  const matches = pool.filter((i) => i.tag.toLowerCase().includes(q));
  matches.sort((a, b) => {
    const ap = a.tag.toLowerCase().startsWith(q) ? 0 : 1;
    const bp = b.tag.toLowerCase().startsWith(q) ? 0 : 1;
    return ap - bp || b.count - a.count || a.tag.localeCompare(b.tag, 'ru');
  });
  return matches.slice(0, limit);
}

/**
 * Каноническое написание введённого тега: если такой тег уже есть в индексе
 * (без учёта регистра), возвращается его существующее написание — так теги
 * «синхронизируются» между страницами и не плодятся дубли.
 */
export function canonicalTag(input: string, index: TagInfo[]): string {
  const raw = normalizeTag(input);
  if (!raw) return '';
  const key = raw.toLowerCase();
  const found = (index ?? []).find((i) => i.tag.toLowerCase() === key);
  return found ? found.tag : raw;
}
