import { tr } from './i18n';
import type { Page } from './types';
import {
  parsePropertyFilters,
  searchBlocks,
  searchGroups,
  type BlockSearchHit,
  type PropertyFilter,
  type SearchOptions,
} from './search';
import {
  applyGlobalReplace,
  getGlobalReplaceError,
  parseReplaceQuery,
  previewGlobalReplace,
  type GlobalReplaceOptions,
  type GlobalReplaceResult,
  type GlobalReplaceScope,
  type ReplacePreview,
} from './globalReplace';

/**
 * Чистые функции UI-логики поиска и глобальной замены:
 * сборка опций из переключателей, валидация regex, подсветка совпадений
 * в сниппете, группировка результатов по страницам/блокам, сборка запроса
 * замены и текстового отчёта. Без DOM и без побочных эффектов.
 */

/** Область показа результатов: всё, только страницы (заголовок/тег) или только блоки. */
export type SearchScopeFilter = 'all' | 'pages' | 'blocks';

export interface SearchUiState {
  /** Учитывать регистр. */
  caseSensitive: boolean;
  /** Слово целиком. */
  word: boolean;
  /** Запрос — регулярное выражение. */
  regex: boolean;
  /** Что показывать: всё, только страницы или только блоки. */
  only: SearchScopeFilter;
  /** Строка фильтра свойств: `ключ=значение ключ!=значение` через пробел. */
  properties: string;
}

export const DEFAULT_SEARCH_UI_STATE: SearchUiState = {
  caseSensitive: false,
  word: false,
  regex: false,
  only: 'all',
  properties: '',
};

export interface RegexValidation {
  ok: boolean;
  /** Текст ошибки или null, если шаблон корректен (или пуст). */
  error: string | null;
}

/** Экранирует спецсимволы регулярного выражения. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Обёртка «слово целиком» (Unicode-буквы/цифры), как в ядре поиска. */
function wrapWholeWord(source: string, word?: boolean): string {
  return word ? `(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])` : source;
}

/**
 * Проверяет корректность регулярного выражения для UI.
 * Ядро поиска при ошибке молча откатывается к подстроке — UI должен
 * честно показать ошибку, чтобы пользователь понимал, что видит.
 */
export function validateRegexPattern(
  pattern: string,
  opts: { caseSensitive?: boolean } = {},
): RegexValidation {
  const src = pattern ?? '';
  if (!src) return { ok: true, error: null };
  const flags = opts.caseSensitive ? 'u' : 'iu';
  try {
    // eslint-disable-next-line no-new
    new RegExp(src, flags);
    return { ok: true, error: null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: tr("Некорректное регулярное выражение: {0}", msg) };
  }
}

const PROP_FILTER_INPUT_RE = /(?:^|\s)([^\s=!]+)(!?=)("([^"]*)"|'([^']*)'|([^\s]+))(?=\s|$)/g;

/**
 * Разбирает строку фильтра свойств из UI: `ключ=значение`, `ключ!=значение`,
 * значения в кавычках, токены через пробел. Префикс `prop:` допускается.
 */
export function parsePropertyFilterInput(input: string): PropertyFilter[] {
  const src = input ?? '';
  const out: PropertyFilter[] = [];
  PROP_FILTER_INPUT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PROP_FILTER_INPUT_RE.exec(src)) !== null) {
    const key = String(m[1] ?? '').replace(/^prop:/i, '').trim();
    if (!key) continue;
    const value = m[4] ?? m[5] ?? m[6] ?? '';
    out.push({ key, value: String(value), negate: m[2] === '!=' });
  }
  return out;
}

export interface SearchBuildResult {
  /** Опции для searchPages/searchGroups/searchBlocks. */
  options: SearchOptions;
  /** Разобранные фильтры свойств. */
  filters: PropertyFilter[];
  /** Ошибка regex (если включён regex и шаблон некорректен). */
  regexError: string | null;
  /** Очищенный запрос без `prop:`-токенов — для подсветки. */
  query: string;
}

/** Собирает SearchOptions для ядра из переключателей UI. */
export function buildSearchOptions(
  query: string,
  state: Partial<SearchUiState> = {},
  extra: { tag?: string } = {},
): SearchBuildResult {
  const ui: SearchUiState = { ...DEFAULT_SEARCH_UI_STATE, ...state };
  const source = query ?? '';
  const filters = parsePropertyFilterInput(ui.properties);
  const options: SearchOptions = {};
  if (ui.caseSensitive) options.caseSensitive = true;
  if (ui.word) options.word = true;
  if (ui.regex) options.regex = true;
  const tag = (extra.tag ?? '').trim();
  if (tag) options.tag = tag;
  if (filters.length > 0) options.properties = filters;

  const regexError = ui.regex ? validateRegexPattern(source, { caseSensitive: ui.caseSensitive }).error : null;
  const cleanQuery = ui.regex ? source.trim() : parsePropertyFilters(source).text;
  return { options, filters, regexError, query: cleanQuery };
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/**
 * Разбивает текст сниппета на сегменты `{text, match}` для подсветки.
 * Поддерживает регистр, слово целиком и regex; при некорректном regex
 * откатывается к буквальному подстрочному поиску (как ядро).
 */
export function highlightSegments(
  text: string,
  query: string,
  opts: { caseSensitive?: boolean; regex?: boolean; word?: boolean } = {},
): HighlightSegment[] {
  const src = text ?? '';
  if (!src) return [];
  const q = (query ?? '').trim();
  if (!q) return [{ text: src, match: false }];
  const flags = opts.caseSensitive ? 'gu' : 'giu';
  let re: RegExp;
  try {
    const source = wrapWholeWord(opts.regex ? q : escapeRegExp(q), opts.word);
    re = new RegExp(source, flags);
  } catch {
    re = new RegExp(wrapWholeWord(escapeRegExp(q), opts.word), flags);
  }
  const out: HighlightSegment[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (end === start) {
      // Пустые совпадения (^, $, и т. п.) пропускаем, сдвигая позицию.
      const code = src.codePointAt(start);
      const step = code !== undefined && code > 0xffff ? 2 : 1;
      re.lastIndex = start + (start < src.length ? step : 1);
      continue;
    }
    if (start > last) out.push({ text: src.slice(last, start), match: false });
    out.push({ text: m[0], match: true });
    last = end;
  }
  if (last < src.length) out.push({ text: src.slice(last), match: false });
  if (out.length === 0) return [{ text: src, match: false }];
  return out;
}

export interface SearchResultItem {
  page: Page;
  where: 'title' | 'text' | 'tag';
  snippet: string;
  blockId?: string;
  segments: HighlightSegment[];
}

export interface SearchResultGroup {
  page: Page;
  items: SearchResultItem[];
  /** Количество совпадений на странице. */
  matches: number;
}

export interface SearchViewResult {
  groups: SearchResultGroup[];
  total: number;
  regexError: string | null;
  /** true — regex включён, но шаблон некорректен; ядро искало как подстроку. */
  usedSubstringFallback: boolean;
}

/** Группирует попадания по блокам в группы по страницам. */
export function groupBlockHits(
  hits: BlockSearchHit[],
  query: string,
  highlightOpts: { caseSensitive?: boolean; regex?: boolean; word?: boolean } = {},
): SearchResultGroup[] {
  const groups: SearchResultGroup[] = [];
  const byPage = new Map<string, SearchResultGroup>();
  for (const hit of hits ?? []) {
    if (!hit || !hit.page) continue;
    const key = hit.page.fileName ?? hit.page.id;
    let group = byPage.get(key);
    if (!group) {
      group = { page: hit.page, items: [], matches: 0 };
      byPage.set(key, group);
      groups.push(group);
    }
    group.items.push({
      page: hit.page,
      where: 'text',
      snippet: hit.snippet,
      blockId: hit.blockId,
      segments: highlightSegments(hit.snippet, query, highlightOpts),
    });
    group.matches++;
  }
  return groups;
}

/**
 * Выполняет поиск через ядро и возвращает готовую для рендера модель:
 * группы по страницам, сегменты подсветки, честную ошибку regex.
 * В области `blocks` используется searchBlocks (переход к blockId),
 * в `pages` — только совпадения заголовка/тегов, в `all` — всё.
 */
export function runSearchView(
  pages: Page[],
  query: string,
  state: Partial<SearchUiState> = {},
  extra: { tag?: string } = {},
): SearchViewResult {
  const ui: SearchUiState = { ...DEFAULT_SEARCH_UI_STATE, ...state };
  const built = buildSearchOptions(query, ui, extra);
  const raw = (query ?? '').trim();
  const cleanQuery = built.query;
  const highlightOpts = {
    caseSensitive: ui.caseSensitive,
    regex: ui.regex && !built.regexError,
    word: ui.word,
  };
  const usedSubstringFallback = Boolean(ui.regex && built.regexError && raw);

  if (!raw) {
    if (ui.only === 'blocks') {
      return { groups: [], total: 0, regexError: built.regexError, usedSubstringFallback };
    }
    const res = searchGroups(pages ?? [], '', built.options);
    const groups: SearchResultGroup[] = res.groups.map((g) => ({
      page: g.page,
      matches: g.matches.length,
      items: g.matches.map((m) => ({
        page: g.page,
        where: m.where,
        snippet: m.snippet ?? '',
        ...(m.blockId !== undefined ? { blockId: m.blockId } : {}),
        segments: highlightSegments(m.snippet ?? '', '', highlightOpts),
      })),
    }));
    return { groups, total: res.total, regexError: built.regexError, usedSubstringFallback };
  }

  if (ui.only === 'blocks') {
    const hits = searchBlocks(pages ?? [], query, built.options);
    const groups = groupBlockHits(hits, cleanQuery, highlightOpts);
    return { groups, total: hits.length, regexError: built.regexError, usedSubstringFallback };
  }

  const res = searchGroups(pages ?? [], query, built.options);
  const groups: SearchResultGroup[] = [];
  let total = 0;
  for (const g of res.groups) {
    const matches =
      ui.only === 'pages' ? g.matches.filter((m) => m.where !== 'text') : g.matches;
    if (matches.length === 0) continue;
    total += matches.length;
    groups.push({
      page: g.page,
      matches: matches.length,
      items: matches.map((m) => ({
        page: g.page,
        where: m.where,
        snippet: m.snippet ?? '',
        ...(m.blockId !== undefined ? { blockId: m.blockId } : {}),
        segments: highlightSegments(m.snippet ?? '', cleanQuery, highlightOpts),
      })),
    });
  }
  return { groups, total, regexError: built.regexError, usedSubstringFallback };
}

// ——— Глобальная замена ———

export interface ReplaceUiState {
  query: string;
  replacement: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  scope: GlobalReplaceScope;
}

export const DEFAULT_REPLACE_UI_STATE: ReplaceUiState = {
  query: '',
  replacement: '',
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  scope: 'all',
};

export interface ReplaceRequest {
  query: string;
  replacement: string;
  options: GlobalReplaceOptions;
  error: string | null;
}

/**
 * Собирает запрос глобальной замены из полей формы. Поддерживает компактную
 * запись `/шаблон/flags` (см. parseReplaceQuery) поверх переключателей.
 */
export function buildReplaceRequest(state: Partial<ReplaceUiState> = {}): ReplaceRequest {
  const ui: ReplaceUiState = { ...DEFAULT_REPLACE_UI_STATE, ...state };
  const base: GlobalReplaceOptions = {
    caseSensitive: ui.caseSensitive,
    wholeWord: ui.wholeWord,
    regex: ui.regex,
    scope: ui.scope,
  };
  const parsed = parseReplaceQuery(ui.query ?? '', base);
  const query = parsed.query ?? '';
  const replacement = ui.replacement ?? '';
  let error: string | null;
  if (!query.trim()) error = tr("Пустой запрос");
  else error = getGlobalReplaceError(query, parsed.options);
  return { query, replacement, options: parsed.options, error };
}

/** Предпросмотр замены из состояния формы; при ошибке возвращает пустой предпросмотр с error. */
export function buildReplacePreview(
  pages: Page[],
  state: Partial<ReplaceUiState> = {},
): ReplacePreview {
  const req = buildReplaceRequest(state);
  if (req.error) {
    return { items: [], totalMatches: 0, affectedPages: 0, error: req.error };
  }
  return previewGlobalReplace(pages ?? [], req.query, req.replacement, req.options);
}

/** Применение замены из состояния формы; при ошибке возвращает исходные страницы и error. */
export function runGlobalReplace(
  pages: Page[],
  state: Partial<ReplaceUiState> = {},
): GlobalReplaceResult {
  const req = buildReplaceRequest(state);
  if (req.error) {
    return { pages: pages ?? [], replaced: 0, affectedPages: 0, error: req.error };
  }
  return applyGlobalReplace(pages ?? [], req.query, req.replacement, req.options);
}

export interface ReplaceStats {
  replaced: number;
  affectedPages: number;
  error?: string;
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Текстовый отчёт о результате глобальной замены (для экрана статистики). */
export function formatReplaceReport(stats: ReplaceStats): string {
  if (!stats) return tr("Нет данных о замене");
  if (stats.error) return tr("Ошибка: {0}", stats.error);
  const replaced = Math.max(0, stats.replaced ?? 0);
  const pages = Math.max(0, stats.affectedPages ?? 0);
  if (replaced === 0) return tr("Совпадений не найдено — замен не выполнено");
  return tr("Заменено {0} {1} на {2} {3}", replaced, plural(replaced, 'совпадение', 'совпадения', 'совпадений'), pages, plural(
    pages,
    'странице',
    'страницах',
    'страницах',
  ));
}

/** Короткая сводка предпросмотра: сколько совпадений и на скольких страницах. */
export function formatPreviewSummary(preview: Pick<ReplacePreview, 'totalMatches' | 'affectedPages' | 'error'>): string {
  if (preview.error) return tr("Ошибка: {0}", preview.error);
  const total = Math.max(0, preview.totalMatches ?? 0);
  const pages = Math.max(0, preview.affectedPages ?? 0);
  if (total === 0) return tr("Совпадений не найдено");
  return tr("Найдено {0} {1} на {2} {3}", total, plural(total, 'совпадение', 'совпадения', 'совпадений'), pages, plural(
    pages,
    'странице',
    'страницах',
    'страницах',
  ));
}
