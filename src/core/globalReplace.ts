import { tr } from './i18n';
import type { Block, BlockType, Page } from './types';
import { diffLines, type DiffLine } from './diff';

/**
 * Глобальный поиск и замена по всем страницам vault (без мутации входа).
 * Использует только чистые функции; предпросмотр строит построчный diff
 * через diffLines из ./diff.
 */

/** Область замены: тексты блоков, свойства страниц или всё вместе. */
export type GlobalReplaceScope = 'all' | 'text' | 'properties';

export interface GlobalReplaceOptions {
  /** Учитывать регистр (по умолчанию false). */
  caseSensitive?: boolean;
  /** Совпадение должно быть словом целиком (Unicode-буквы/цифры). */
  wholeWord?: boolean;
  /** Запрос — регулярное выражение JavaScript. */
  regex?: boolean;
  /** Где искать: всё, только текст блоков или только свойства страниц. */
  scope?: GlobalReplaceScope;
  /**
   * Для regex-режима: считать шаблон замены экранированным (см. escapeReplacement).
   * По умолчанию false — группы $1, $&, $$ раскрываются как в String.replace.
   * В обычном (не regex) режиме замена всегда вставляется буквально.
   */
  escapeReplacement?: boolean;
}

/** Типы блоков, текст которых не является содержимым заметки. */
const SKIPPED_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  'canvas',
  'image',
  'pdf',
  'divider',
  'db',
]);

/** Экранирует спецсимволы регулярного выражения. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Экранирует шаблон замены: каждый `$` удваивается (`$$`), чтобы при
 * раскрытии групп (regex-режим) строка вставилась буквально.
 */
export function escapeReplacement(text: string): string {
  return (text ?? '').replace(/\$/g, '$$$$');
}

export interface ParsedReplaceQuery {
  /** Текст запроса без ограничителей и флагов. */
  query: string;
  /** Итоговые опции (базовые, перекрытые флагами из записи `/…/flags`). */
  options: GlobalReplaceOptions;
}

/**
 * Разбирает запрос замены.
 *
 * Поддерживается компактная запись `/шаблон/flags`, где флаги:
 * `c` — учитывать регистр, `w` — слово целиком, `r` — регулярное выражение.
 * Иначе строка считается обычным текстом запроса; переданные `base`-опции
 * сохраняются (для `/…/` флаги дополняют их).
 */
export function parseReplaceQuery(
  input: string,
  base: GlobalReplaceOptions = {},
): ParsedReplaceQuery {
  const src = input ?? '';
  const m = /^\/([\s\S]+)\/([a-z]*)$/.exec(src);
  if (!m) return { query: src, options: { ...base } };
  const flags = m[2] ?? '';
  const options: GlobalReplaceOptions = { ...base };
  for (const ch of flags) {
    if (ch === 'c') options.caseSensitive = true;
    else if (ch === 'w') options.wholeWord = true;
    else if (ch === 'r') options.regex = true;
  }
  return { query: m[1], options };
}

type CompiledReplace =
  | { ok: true; regex: RegExp }
  | { ok: false; error: string };

/** Компилирует запрос в глобальное регулярное выражение. */
export function compileGlobalReplace(
  query: string,
  opts: GlobalReplaceOptions = {},
): CompiledReplace {
  const q = query ?? '';
  if (!q) return { ok: false, error: tr("Пустой запрос") };
  const flags = opts.caseSensitive ? 'gu' : 'giu';
  let source = opts.regex ? q : escapeRegExp(q);
  if (opts.wholeWord) {
    source = `(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`;
  }
  try {
    return { ok: true, regex: new RegExp(source, flags) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Текст ошибки некорректного запроса (или null, если запрос корректен). */
export function getGlobalReplaceError(
  query: string,
  opts?: GlobalReplaceOptions,
): string | null {
  const compiled = compileGlobalReplace(query, opts);
  return compiled.ok ? null : compiled.error;
}

/**
 * Раскрывает шаблон замены как String.replace: $$, $&, $`, $', $1…$99 и $<name>.
 * Несуществующие группы остаются буквально.
 */
function expandReplacement(template: string, match: RegExpExecArray, text: string): string {
  return template.replace(
    /\$(\$|&|`|'|<([^>]*)>|\d{1,2})/g,
    (all, token: string, name?: string) => {
      if (token === '$') return '$';
      if (token === '&') return match[0];
      if (token === '`') return text.slice(0, match.index);
      if (token === "'") return text.slice(match.index + match[0].length);
      if (token.startsWith('<')) {
        const key = name ?? '';
        if (match.groups && Object.prototype.hasOwnProperty.call(match.groups, key)) {
          return match.groups[key] ?? '';
        }
        return '';
      }
      if (token.length === 2) {
        const two = Number(token);
        if (two >= 1 && two < match.length) return match[two] ?? '';
        const one = Number(token[0]);
        if (one >= 1 && one < match.length) return (match[one] ?? '') + token[1];
        return all;
      }
      const n = Number(token);
      if (n >= 1 && n < match.length) return match[n] ?? '';
      return all;
    },
  );
}

/** Подстановка для одного совпадения с учётом режима и экранирования. */
function replacementFor(
  match: RegExpExecArray,
  text: string,
  replacement: string,
  opts: GlobalReplaceOptions,
): string {
  // В обычном режиме замена всегда буквальная; в regex-режиме по умолчанию
  // раскрываются группы ($1, $&, $$), а escapeReplacement: true отключает их.
  if (!opts.regex || opts.escapeReplacement) return replacement;
  return expandReplacement(replacement, match, text);
}

interface StringReplaceResult {
  text: string;
  count: number;
  changed: boolean;
}

/** Заменяет все непустые совпадения в строке; исходная строка не меняется. */
function replaceAllInString(
  text: string,
  regex: RegExp,
  replacement: string,
  opts: GlobalReplaceOptions,
): StringReplaceResult {
  const re = new RegExp(regex.source, regex.flags);
  let out = '';
  let last = 0;
  let count = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (end === start) {
      // Пустые совпадения (^, $, \b и т. п.) пропускаем, сдвигая позицию.
      const code = text.codePointAt(start);
      const step = code !== undefined && code > 0xffff ? 2 : 1;
      re.lastIndex = start + (start < text.length ? step : 1);
      continue;
    }
    out += text.slice(last, start) + replacementFor(m, text, replacement, opts);
    last = end;
    count++;
  }
  if (count === 0) return { text, count: 0, changed: false };
  out += text.slice(last);
  if (out === text) return { text, count: 0, changed: false };
  return { text: out, count, changed: true };
}

/** Фрагмент изменения одного поля (блока или свойства) с построчным diff. */
export interface ReplaceFragment {
  kind: 'block' | 'property';
  blockId?: string;
  blockIndex?: number;
  propertyKey?: string;
  before: string;
  after: string;
  /** Построчный diff before → after (из ./diff). */
  diff: DiffLine[];
  /** Сколько вхождений заменено в этом фрагменте. */
  count: number;
}

export interface ReplacePreviewItem {
  page: Page;
  pageId: string;
  pageTitle: string;
  matches: number;
  fragments: ReplaceFragment[];
}

export interface ReplacePreview {
  items: ReplacePreviewItem[];
  totalMatches: number;
  affectedPages: number;
  error?: string;
}

interface ProcessedPage {
  page: Page;
  replaced: number;
  fragments: ReplaceFragment[];
}

interface ProcessResult {
  pages: Page[];
  replaced: number;
  affectedPages: number;
  items: ReplacePreviewItem[];
  error?: string;
}

/** Общий проход по страницам: строит новые страницы, фрагменты и статистику. */
function processPages(
  pages: Page[],
  query: string,
  replacement: string,
  opts: GlobalReplaceOptions,
): ProcessResult {
  const compiled = compileGlobalReplace(query, opts);
  if (!compiled.ok) {
    return { pages: pages ?? [], replaced: 0, affectedPages: 0, items: [], error: compiled.error };
  }
  const scope = opts.scope ?? 'all';
  const doText = scope !== 'properties';
  const doProps = scope !== 'text';
  const regex = compiled.regex;
  const list = Array.isArray(pages) ? pages : [];

  const newPages: Page[] = [];
  const items: ReplacePreviewItem[] = [];
  let totalReplaced = 0;
  let affectedPages = 0;

  for (const page of list) {
    if (!page) {
      newPages.push(page);
      continue;
    }
    const fragments: ReplaceFragment[] = [];
    let pageReplaced = 0;

    // 1. Тексты блоков.
    let blocks: Block[] = page.blocks ?? [];
    let blocksChanged = false;
    if (doText && Array.isArray(page.blocks)) {
      const mapped = page.blocks.map((block, blockIndex) => {
        if (!block || SKIPPED_TYPES.has(block.type)) return block;
        const before = typeof block.text === 'string' ? block.text : '';
        if (!before) return block;
        const res = replaceAllInString(before, regex, replacement, opts);
        if (!res.changed) return block;
        blocksChanged = true;
        pageReplaced += res.count;
        const frag: ReplaceFragment = {
          kind: 'block',
          blockId: block.id,
          blockIndex,
          before,
          after: res.text,
          diff: diffLines(before, res.text),
          count: res.count,
        };
        fragments.push(frag);
        return { ...block, text: res.text };
      });
      if (blocksChanged) blocks = mapped;
    }

    // 2. Свойства страницы.
    let properties = page.properties;
    let propsChanged = false;
    if (doProps && page.properties && typeof page.properties === 'object') {
      const nextProps: Record<string, string> = {};
      for (const [key, raw] of Object.entries(page.properties)) {
        const before = typeof raw === 'string' ? raw : String(raw ?? '');
        const res = replaceAllInString(before, regex, replacement, opts);
        if (!res.changed) {
          nextProps[key] = raw;
          continue;
        }
        propsChanged = true;
        pageReplaced += res.count;
        nextProps[key] = res.text;
        fragments.push({
          kind: 'property',
          propertyKey: key,
          before,
          after: res.text,
          diff: diffLines(before, res.text),
          count: res.count,
        });
      }
      if (propsChanged) properties = nextProps;
    }

    if (pageReplaced > 0) {
      affectedPages++;
      totalReplaced += pageReplaced;
      const nextPage: Page = {
        ...page,
        blocks: blocksChanged ? blocks : page.blocks,
        ...(propsChanged ? { properties } : {}),
      };
      newPages.push(nextPage);
      items.push({
        page: nextPage,
        pageId: page.id,
        pageTitle: page.title,
        matches: pageReplaced,
        fragments,
      });
    } else {
      // Страница без изменений сохраняет исходную ссылку.
      newPages.push(page);
    }
  }

  return {
    pages: newPages,
    replaced: totalReplaced,
    affectedPages,
    items,
  };
}

/**
 * Предпросмотр глобальной замены: совпадения по страницам, фрагменты
 * before/after и построчный diff (diffLines). Входные страницы не меняются.
 */
export function previewGlobalReplace(
  pages: Page[],
  query: string,
  replacement: string,
  opts: GlobalReplaceOptions = {},
): ReplacePreview {
  const processed = processPages(pages, query, replacement, opts);
  const preview: ReplacePreview = {
    items: processed.items,
    totalMatches: processed.replaced,
    affectedPages: processed.affectedPages,
  };
  if (processed.error !== undefined) preview.error = processed.error;
  return preview;
}

export interface GlobalReplaceResult {
  /** Новые страницы (изменённые — копии, остальные — исходные ссылки). */
  pages: Page[];
  /** Всего заменено вхождений. */
  replaced: number;
  /** Сколько страниц затронуто. */
  affectedPages: number;
  /** Текст ошибки парсинга запроса (если была). */
  error?: string;
}

/**
 * Применяет глобальную замену по всем страницам vault, не мутируя вход.
 * Возвращает новые страницы и статистику. При пустом/некорректном запросе —
 * исходные страницы, нулевая статистика и error.
 */
export function applyGlobalReplace(
  pages: Page[],
  query: string,
  replacement: string,
  opts: GlobalReplaceOptions = {},
): GlobalReplaceResult {
  const processed = processPages(pages, query, replacement, opts);
  const result: GlobalReplaceResult = {
    pages: processed.pages,
    replaced: processed.replaced,
    affectedPages: processed.affectedPages,
  };
  if (processed.error !== undefined) result.error = processed.error;
  return result;
}
