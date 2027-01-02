import { tr } from './i18n';
import type { Page } from './types';

/**
 * Нечёткая оценка совпадения: query должна быть подпоследовательностью text
 * (без учёта регистра). Возвращает 0 при отсутствии совпадения; чем больше — тем лучше:
 * подряд идущие буквы, начало слова, точное вхождение и совпадение с начала строки дают бонусы.
 */
export function fuzzyScore(query: string, text: string): number {
  const q = (query ?? '').trim().toLowerCase();
  const t = (text ?? '').toLowerCase();
  if (!q || !t) return 0;
  let qi = 0;
  let score = 0;
  let prevMatch = -2;
  let firstMatch = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] !== q[qi]) continue;
    if (firstMatch < 0) firstMatch = ti;
    let add = 1;
    if (ti === prevMatch + 1) add += 4;
    const prevCh = ti > 0 ? t[ti - 1] : ' ';
    if (ti === 0 || /[\s\-_/.,:;()]/.test(prevCh)) add += 6;
    score += add;
    prevMatch = ti;
    qi += 1;
  }
  if (qi < q.length) return 0;
  if (t.includes(q)) score += 40;
  if (firstMatch === 0) score += 15;
  score -= Math.round((t.length - q.length) * 0.05);
  return Math.max(1, score);
}

export interface FrecencyEntry {
  count: number;
  last: number;
}

/** Ключ страницы для frecency/недавних (совпадает с keyOf из core/pages). */
export function frecencyKeyOf(page: Page): string {
  return page.fileName ?? page.id;
}

/** Увеличивает счётчик открытий и обновляет время последнего открытия. */
export function touchFrecency(
  map: Record<string, FrecencyEntry>,
  key: string,
  now: number = Date.now(),
): Record<string, FrecencyEntry> {
  const prev = map[key];
  return { ...map, [key]: { count: (prev?.count ?? 0) + 1, last: now } };
}

/** Оценка frecency: частота с экспоненциальным затуханием (полураспад — 14 дней). */
export function frecencyScore(entry: FrecencyEntry | undefined, now: number = Date.now()): number {
  if (!entry) return 0;
  const days = Math.max(0, (now - entry.last) / 86_400_000);
  const decay = Math.pow(0.5, days / 14);
  return entry.count * (0.25 + 0.75 * decay);
}

export interface RankedPageHit {
  page: Page;
  score: number;
}

/**
 * Ранжирует страницы по заголовку (fuzzy) и тегам с учётом frecency.
 * При пустом запросе возвращает только страницы с ненулевой frecency (недавние/частые).
 */
export function rankPages(
  pages: Page[],
  query: string,
  opts: { frecency?: Record<string, FrecencyEntry>; now?: number; limit?: number } = {},
): RankedPageHit[] {
  const q = (query ?? '').trim();
  const now = opts.now ?? Date.now();
  const frec = opts.frecency ?? {};
  const out: RankedPageHit[] = [];
  for (const page of pages) {
    const title = page.title || tr("Без названия");
    const f = frecencyScore(frec[frecencyKeyOf(page)], now);
    if (!q) {
      if (f > 0) out.push({ page, score: f });
      continue;
    }
    const titleScore = fuzzyScore(q, title);
    const tags = (page.tags ?? []).join(' ');
    const tagScore = tags ? fuzzyScore(q, tags) * 0.4 : 0;
    const base = titleScore > 0 ? titleScore : tagScore;
    if (base <= 0) continue;
    out.push({ page, score: base + Math.min(30, f * 3) });
  }
  out.sort(
    (a, b) =>
      b.score - a.score || (a.page.title || '').localeCompare(b.page.title || '', 'ru'),
  );
  return typeof opts.limit === 'number' ? out.slice(0, opts.limit) : out;
}

export interface HeadingHit {
  page: Page;
  blockId: string;
  text: string;
  level: 'h1' | 'h2' | 'h3';
  score: number;
}

/** Поиск по заголовкам h1–h3 всех страниц (режим `#` в Ctrl+P). */
export function searchHeadings(
  pages: Page[],
  query: string,
  opts: { frecency?: Record<string, FrecencyEntry>; now?: number; limit?: number } = {},
): HeadingHit[] {
  const q = (query ?? '').trim();
  if (!q) return [];
  const now = opts.now ?? Date.now();
  const frec = opts.frecency ?? {};
  const hits: HeadingHit[] = [];
  for (const page of pages) {
    const f = frecencyScore(frec[frecencyKeyOf(page)], now);
    for (const b of page.blocks ?? []) {
      if (b.type !== 'h1' && b.type !== 'h2' && b.type !== 'h3') continue;
      const text = b.text ?? '';
      const s = fuzzyScore(q, text);
      if (s <= 0) continue;
      hits.push({ page, blockId: b.id, text, level: b.type, score: s + Math.min(20, f * 2) });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return typeof opts.limit === 'number' ? hits.slice(0, opts.limit) : hits;
}
