import type { Page } from './types';
import { pageAllTags } from './wiki';
import { bm25Search } from './heuristics';

export interface SearchHit {
  page: Page;
  where: 'title' | 'text' | 'tag';
  snippet: string;
  /** Блок, в котором найдено совпадение (для where === 'text'). */
  blockId?: string;
  /** Оценка BM25 (заполняется только при ранжировании BM25). */
  score?: number;
}

/** Фильтр по свойству страницы: `prop:key=value` или `prop:key!=value`. */
export interface PropertyFilter {
  key: string;
  value: string;
  /** true — исключить страницы со значением value (`!=`). */
  negate?: boolean;
}

/** Опции расширенного поиска. Все поля необязательны — старые вызовы работают как раньше. */
export interface SearchOptions {
  /** Только страницы с этим тегом (свойство или инлайн-тег). */
  tag?: string;
  /** Учитывать регистр (по умолчанию false). */
  caseSensitive?: boolean;
  /** Запрос — регулярное выражение JavaScript; при ошибке парсинга — обычный подстрочный поиск. */
  regex?: boolean;
  /** Совпадение должно быть словом целиком (Unicode-буквы/цифры). */
  word?: boolean;
  /** Дополнительные фильтры по свойствам (вместе с `prop:`-токенами из запроса). */
  properties?: PropertyFilter[] | Record<string, string>;
  /** Возвращать отдельное совпадение на каждый подходящий блок (иначе первое на страницу). */
  includeBlocks?: boolean;
  /** Ранжирование результатов: прежнее (заголовок первым) или BM25. */
  rank?: 'default' | 'bm25';
  /** Максимум результатов. */
  limit?: number;
}

/** Тег есть на странице (в свойствах или инлайн-тег #тег в тексте). */
function hasTag(page: Page, tag: string): boolean {
  const needle = (tag ?? '').replace(/^#+/, '').toLowerCase();
  return pageAllTags(page).some((t) => t.replace(/^#+/, '').toLowerCase() === needle);
}

/** Экранирует спецсимволы регулярного выражения. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Шаблон токена property-фильтра: `[prop:]key=value` / `[prop:]key!=value`
 * (значение может быть в кавычках). Префикс `prop:` выделяется отдельно.
 */
const PROPERTY_FILTER_TOKEN_RE =
  /(?:^|\s)(prop:)?([^\s=!]+)(!?=)("([^"]*)"|'([^']*)'|([^\s]+))(?=\s|$)/giu;

interface PropertyFilterToken {
  start: number;
  end: number;
  /** Ключ без префикса `prop:` (для формы `prop:key=value`). */
  prefixedKey: string | null;
  /** Ключ после снятия префикса `prop:` (для формы `key=value`). */
  bareKey: string;
  value: string;
  negate: boolean;
}

/** Канонический скан property-токенов — единственный источник для обоих парсеров. */
function scanPropertyFilterTokens(input: string): PropertyFilterToken[] {
  const src = input ?? '';
  const tokens: PropertyFilterToken[] = [];
  const re = new RegExp(PROPERTY_FILTER_TOKEN_RE.source, PROPERTY_FILTER_TOKEN_RE.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const prefix = m[1] ?? '';
    const rawKey = String(m[2] ?? '');
    const fullKey = `${prefix}${rawKey}`;
    tokens.push({
      start: m.index,
      end: m.index + m[0].length,
      prefixedKey: prefix ? rawKey : null,
      bareKey: fullKey.replace(/^prop:/i, '').trim(),
      value: String(m[5] ?? m[6] ?? m[7] ?? ''),
      negate: m[3] === '!=',
    });
  }
  return tokens;
}

/**
 * Канонический парсер property-фильтров без очистки строки:
 * `ключ=значение`, `ключ!=значение`, значения в кавычках, префикс `prop:` допускается.
 */
export function parsePropertyFilterTokens(input: string): PropertyFilter[] {
  const filters: PropertyFilter[] = [];
  for (const token of scanPropertyFilterTokens(input)) {
    if (!token.bareKey) continue;
    filters.push({ key: token.bareKey, value: token.value, negate: token.negate });
  }
  return filters;
}

/**
 * Выделяет из строки запроса фильтры свойств `prop:key=value` / `prop:key!=value`.
 * Возвращает очищенный текст запроса и список фильтров. Если фильтров нет,
 * текст запроса возвращается как есть (только trim) — обратная совместимость.
 */
export function parsePropertyFilters(query: string): { text: string; filters: PropertyFilter[] } {
  const source = query ?? '';
  const tokens = scanPropertyFilterTokens(source).filter((t) => t.prefixedKey !== null);
  if (tokens.length === 0) return { text: source.trim(), filters: [] };
  const filters: PropertyFilter[] = tokens.map((t) => ({
    key: String(t.prefixedKey),
    value: t.value,
    negate: t.negate,
  }));
  let text = '';
  let last = 0;
  for (const token of tokens) {
    text += source.slice(last, token.start) + ' ';
    last = token.end;
  }
  text = (text + source.slice(last)).replace(/\s+/g, ' ').trim();
  return { text, filters };
}

/** Приводит опции properties к массиву фильтров. */
function normalizePropertyFilters(props: SearchOptions['properties']): PropertyFilter[] {
  if (!props) return [];
  if (Array.isArray(props)) {
    return props
      .filter((f) => f && typeof f.key === 'string' && f.key.trim() !== '')
      .map((f) => ({ key: f.key, value: f.value ?? '', negate: Boolean(f.negate) }));
  }
  const out: PropertyFilter[] = [];
  for (const [key, raw] of Object.entries(props)) {
    if (!key.trim()) continue;
    const value = String(raw ?? '');
    if (value.startsWith('!=')) out.push({ key, value: value.slice(2), negate: true });
    else if (value.startsWith('=')) out.push({ key, value: value.slice(1), negate: false });
    else out.push({ key, value, negate: false });
  }
  return out;
}

/** Значение свойства страницы без учёта регистра ключа. */
function pagePropertyValue(page: Page, key: string): string | undefined {
  const props = page?.properties;
  if (!props) return undefined;
  if (Object.prototype.hasOwnProperty.call(props, key)) return props[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(props)) {
    if (k.toLowerCase() === lower) return props[k];
  }
  return undefined;
}

/** Проверяет, удовлетворяет ли страница фильтрам свойств. */
export function matchesPropertyFilters(
  page: Page,
  filters: PropertyFilter[],
  caseSensitive = false,
): boolean {
  if (!filters || filters.length === 0) return true;
  const norm = (s: string): string => {
    const t = (s ?? '').trim();
    return caseSensitive ? t : t.toLowerCase();
  };
  for (const filter of filters) {
    if (!filter || !filter.key) continue;
    const raw = pagePropertyValue(page, filter.key);
    if (raw === undefined || raw === null) {
      // Отсутствующее свойство не равно value — `!=` проходит, `=` нет.
      if (!filter.negate) return false;
      continue;
    }
    const target = norm(filter.value);
    const value = String(raw);
    const equal = (candidate: string): boolean => norm(candidate) === target;
    // Поддержка мультивыбора: значение свойства "a, b" сравнивается и по частям.
    const matched = equal(value) || value.split(',').some((part) => equal(part));
    if (filter.negate ? matched : !matched) return false;
  }
  return true;
}

interface TextMatcher {
  test(text: string): boolean;
  find(text: string): { start: number; end: number } | null;
}

/**
 * Собирает безопасный матчер текста: литерал или regex, регистр, слово целиком.
 * При некорректном regex молча откатывается к обычному подстрочному поиску.
 */
function buildMatcher(
  query: string,
  opts: { caseSensitive?: boolean; regex?: boolean; word?: boolean } = {},
): TextMatcher {
  const raw = query ?? '';
  if (!raw) {
    return { test: () => true, find: () => null };
  }
  const flags = opts.caseSensitive ? 'u' : 'iu';
  const wrapWord = (src: string): string =>
    opts.word ? `(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])` : src;

  let regex: RegExp;
  try {
    const source = wrapWord(opts.regex ? raw : escapeRegExp(raw));
    regex = new RegExp(source, flags);
  } catch {
    // Некорректный regex — обычный подстрочный поиск.
    regex = new RegExp(wrapWord(escapeRegExp(raw)), flags);
  }
  return {
    test: (text: string): boolean => regex.test(text ?? ''),
    find: (text: string): { start: number; end: number } | null => {
      const m = regex.exec(text ?? '');
      return m ? { start: m.index, end: m.index + m[0].length } : null;
    },
  };
}

/** Сниппет вокруг найденного диапазона [start, end). */
function makeMatchSnippet(text: string, start: number, end: number, radius = 40): string {
  const from = Math.max(0, start - radius);
  const to = Math.min(text.length, end + radius);
  const prefix = from > 0 ? '…' : '';
  const suffix = to < text.length ? '…' : '';
  return prefix + text.slice(from, to) + suffix;
}

function applyLimit<T>(list: T[], limit?: number): T[] {
  if (typeof limit === 'number' && Number.isFinite(limit)) {
    return list.slice(0, Math.max(0, Math.floor(limit)));
  }
  return list;
}

/** Разбор запроса и фильтры для расширенных функций поиска. */
function prepareQuery(
  query: string,
  opts: SearchOptions | undefined,
): {
  rawQuery: string;
  filters: PropertyFilter[];
  matcher: TextMatcher;
  caseSensitive: boolean;
  customMatching: boolean;
} {
  const options = opts ?? {};
  const source = query ?? '';
  const parsed = options.regex
    ? { text: source.trim(), filters: [] as PropertyFilter[] }
    : parsePropertyFilters(source);
  const rawQuery = parsed.text;
  const filters = [...parsed.filters, ...normalizePropertyFilters(options.properties)];
  const caseSensitive = Boolean(options.caseSensitive);
  const matcher = buildMatcher(rawQuery, options);
  const customMatching = Boolean(options.regex || options.word || caseSensitive);
  return { rawQuery, filters, matcher, caseSensitive, customMatching };
}

export function searchPages(pages: Page[], query: string, opts?: SearchOptions): SearchHit[] {
  const options = opts ?? {};
  const { rawQuery, filters, matcher, caseSensitive, customMatching } = prepareQuery(query, options);
  const list = (pages ?? []).filter(
    (p) =>
      p &&
      (!options.tag || hasTag(p, options.tag)) &&
      matchesPropertyFilters(p, filters, caseSensitive),
  );
  if (!rawQuery) {
    const base: SearchHit[] = list.map((p) => ({ page: p, where: 'title', snippet: p.title }));
    return applyLimit(base, options.limit);
  }
  if (options.rank === 'bm25') {
    const ranked = searchBm25(list, rawQuery, {
      caseSensitive: options.caseSensitive,
      regex: options.regex,
      word: options.word,
      includeBlocks: options.includeBlocks,
    });
    const hits: SearchHit[] = ranked.map((hit) => {
      const res: SearchHit = {
        page: hit.page,
        where: hit.where,
        snippet: hit.snippet,
        score: hit.score,
      };
      if (hit.blockId !== undefined) res.blockId = hit.blockId;
      return res;
    });
    return applyLimit(hits, options.limit);
  }

  const hits: SearchHit[] = [];
  for (const page of list) {
    const title = page.title ?? '';
    if (matcher.test(title)) {
      hits.push({ page, where: 'title', snippet: title });
      continue;
    }
    let found = false;
    for (const b of page.blocks ?? []) {
      const text = b.text ?? '';
      if (!text || !matcher.test(text)) continue;
      found = true;
      let snippet = text.slice(0, 120);
      if (customMatching) {
        const loc = matcher.find(text);
        if (loc) snippet = makeMatchSnippet(text, loc.start, loc.end);
      }
      const hit: SearchHit = { page, where: 'text', snippet, blockId: b.id };
      hits.push(hit);
      if (!options.includeBlocks) break;
    }
    if (!found) {
      const tags = pageAllTags(page);
      const matched = tags.filter((t) => matcher.test(t));
      if (matched.length > 0) {
        hits.push({ page, where: 'tag', snippet: matched.join(', ') });
      }
    }
  }
  // Стабильная сортировка: совпадения в заголовке выше остальных.
  hits.sort((a, b) => Number(b.where === 'title') - Number(a.where === 'title'));
  return applyLimit(hits, options.limit);
}

export interface BlockSearchHit {
  page: Page;
  blockId: string;
  blockIndex: number;
  snippet: string;
}

/**
 * Поиск по блокам всех страниц: возвращает blockId, индекс блока и фрагмент
 * (для перехода к блоку). Поддерживает те же опции, что и searchPages.
 */
export function searchBlocks(pages: Page[], query: string, opts?: SearchOptions): BlockSearchHit[] {
  const options = opts ?? {};
  const { rawQuery, filters, matcher, caseSensitive, customMatching } = prepareQuery(query, options);
  if (!rawQuery) return [];
  const out: BlockSearchHit[] = [];
  for (const page of pages ?? []) {
    if (!page) continue;
    if (options.tag && !hasTag(page, options.tag)) continue;
    if (!matchesPropertyFilters(page, filters, caseSensitive)) continue;
    (page.blocks ?? []).forEach((b, blockIndex) => {
      const text = b.text ?? '';
      if (!text || !matcher.test(text)) return;
      let snippet: string;
      if (customMatching) {
        const loc = matcher.find(text);
        snippet = loc ? makeMatchSnippet(text, loc.start, loc.end) : makeSnippet(text, rawQuery, 40, caseSensitive);
      } else {
        snippet = makeSnippet(text, rawQuery);
      }
      out.push({ page, blockId: b.id, blockIndex, snippet });
    });
  }
  return applyLimit(out, options.limit);
}

export interface Bm25PageHit extends SearchHit {
  score: number;
  matchedTerms: string[];
}

/**
 * Поиск с ранжированием BM25 (через bm25Search из heuristics.ts).
 * Фильтры по тегу и свойствам применяются до ранжирования; совпадения
 * возвращаются по убыванию оценки BM25. Поддерживает regex/word/регистр
 * для выбора фрагмента; веса BM25 считаются по токенам запроса.
 */
export function searchBm25(pages: Page[], query: string, opts?: SearchOptions): Bm25PageHit[] {
  const options = opts ?? {};
  const { rawQuery, filters, matcher, caseSensitive, customMatching } = prepareQuery(query, options);
  if (!rawQuery) return [];
  const list = (pages ?? []).filter(
    (p) =>
      p &&
      (!options.tag || hasTag(p, options.tag)) &&
      matchesPropertyFilters(p, filters, caseSensitive),
  );
  if (list.length === 0) return [];
  const ranked = bm25Search(rawQuery, list);
  const out: Bm25PageHit[] = ranked.map((hit) => {
    const page = hit.doc;
    const title = page.title ?? '';
    let where: SearchHit['where'] = 'text';
    let snippet = '';
    let blockId: string | undefined;
    if (title && matcher.test(title)) {
      where = 'title';
      snippet = title;
    } else {
      for (const b of page.blocks ?? []) {
        const text = b.text ?? '';
        if (!text || !matcher.test(text)) continue;
        let frag: string;
        if (customMatching) {
          const loc = matcher.find(text);
          frag = loc ? makeMatchSnippet(text, loc.start, loc.end) : text.slice(0, 120);
        } else {
          frag = makeSnippet(text, rawQuery);
        }
        snippet = frag;
        blockId = b.id;
        break;
      }
      if (!snippet) {
        const matchedTags = pageAllTags(page).filter((t) => matcher.test(t));
        if (matchedTags.length > 0) {
          where = 'tag';
          snippet = matchedTags.join(', ');
        } else {
          const firstText = (page.blocks ?? []).find((b) => (b.text ?? '').trim())?.text ?? '';
          if (firstText) {
            where = 'text';
            snippet = firstText.slice(0, 120);
          } else {
            where = 'title';
            snippet = title;
          }
        }
      }
    }
    const res: Bm25PageHit = {
      page,
      where,
      snippet,
      score: hit.score,
      matchedTerms: hit.matchedTerms,
    };
    if (blockId !== undefined) res.blockId = blockId;
    return res;
  });
  return applyLimit(out, options.limit);
}

export function allTags(pages: Page[]): string[] {
  const byKey = new Map<string, string>();
  for (const p of pages) {
    for (const t of pageAllTags(p)) {
      const k = t.toLowerCase();
      if (!byKey.has(k)) byKey.set(k, t);
    }
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'ru'));
}

export interface SearchMatch {
  where: 'title' | 'text' | 'tag';
  snippet: string;
  blockId?: string;
}

export interface SearchGroup {
  page: Page;
  matches: SearchMatch[];
}

export interface SearchGroupsResult {
  groups: SearchGroup[];
  total: number;
}

export function makeSnippet(
  text: string,
  query: string,
  radius = 40,
  caseSensitive = false,
): string {
  const limit = 2 * radius;
  if (!query) return text.slice(0, limit);
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const idx = haystack.indexOf(needle);
  if (idx === -1) return text.slice(0, limit);
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + query.length + radius);
  const prefix = idx - radius > 0 ? '…' : '';
  const suffix = idx + query.length + radius < text.length ? '…' : '';
  return prefix + text.slice(start, end) + suffix;
}

export function searchGroups(
  pages: Page[],
  query: string,
  opts?: SearchOptions,
): SearchGroupsResult {
  const options = opts ?? {};
  const { rawQuery, filters, matcher, caseSensitive, customMatching } = prepareQuery(query, options);
  const list = (pages ?? []).filter(
    (p) =>
      p &&
      (!options.tag || hasTag(p, options.tag)) &&
      matchesPropertyFilters(p, filters, caseSensitive),
  );
  if (!rawQuery) {
    const groups = list.map((p) => ({
      page: p,
      matches: [{ where: 'title' as const, snippet: p.title }],
    }));
    return applyLimitGroups({ groups, total: groups.length }, options.limit);
  }

  const groups: SearchGroup[] = [];
  let total = 0;
  for (const page of list) {
    const matches: SearchMatch[] = [];
    if (matcher.test(page.title ?? '')) {
      matches.push({ where: 'title', snippet: page.title });
    }
    const seenBlocks = new Set<string>();
    for (const b of page.blocks ?? []) {
      const text = b.text ?? '';
      if (!text || !matcher.test(text)) continue;
      if (seenBlocks.has(b.id)) continue;
      seenBlocks.add(b.id);
      let snippet: string;
      if (customMatching) {
        const loc = matcher.find(text);
        snippet = loc
          ? makeMatchSnippet(text, loc.start, loc.end)
          : makeSnippet(text, rawQuery, 40, caseSensitive);
      } else {
        snippet = makeSnippet(text, rawQuery);
      }
      matches.push({ where: 'text', snippet, blockId: b.id });
    }
    const matchedTags = pageAllTags(page).filter((t) => matcher.test(t));
    if (matchedTags.length > 0) {
      matches.push({ where: 'tag', snippet: matchedTags.join(', ') });
    }
    if (matches.length > 0) {
      groups.push({ page, matches });
      total += matches.length;
    }
  }
  groups.sort((a, b) => {
    const aTitle = a.matches.some((m) => m.where === 'title') ? 1 : 0;
    const bTitle = b.matches.some((m) => m.where === 'title') ? 1 : 0;
    return bTitle - aTitle;
  });
  return applyLimitGroups({ groups, total }, options.limit);
}

function applyLimitGroups(result: SearchGroupsResult, limit?: number): SearchGroupsResult {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return result;
  const max = Math.max(0, Math.floor(limit));
  if (result.groups.length <= max) return result;
  const groups = result.groups.slice(0, max);
  const total = groups.reduce((acc, g) => acc + g.matches.length, 0);
  return { groups, total };
}
