import type { Block, BlockType, Page } from './types';

export interface FindOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Запрос — регулярное выражение JavaScript (флаги задаются опциями, не в шаблоне). */
  regex?: boolean;
}

export interface FindMatch {
  blockId: string;
  blockIndex: number;
  start: number;   // смещение в block.text (включая регистр исходного текста)
  end: number;     // start + длина совпадения
  snippet: string; // текст вокруг совпадения (до 30 символов с каждой стороны, с '…' если обрезано)
  /** Группы захвата (только у regex-совпадений с группами; undefined для неучаствовавших). */
  groups?: (string | undefined)[];
}

/** Совпадение внутри строки (для подсветки и предпросмотра замены). */
export interface TextMatch {
  start: number;
  end: number;
  text: string;
  groups?: (string | undefined)[];
  namedGroups?: Record<string, string | undefined>;
}

/** Типы блоков, текст которых не является содержимым заметки и не ищется. */
const SKIPPED_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  'canvas',
  'image',
  'pdf',
  'divider',
  'db',
]);

/** Сколько символов текста показывать до и после совпадения в сниппете. */
const SNIPPET_RADIUS = 30;

/** Блок участвует в поиске, только если у него есть текст и тип не служебный. */
function isSearchable(block: Block): boolean {
  return !SKIPPED_TYPES.has(block.type) && typeof block.text === 'string' && block.text.length > 0;
}

/** Экранирует спецсимволы регулярного выражения в строке запроса. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type CompiledQuery = { ok: true; regex: RegExp } | { ok: false; error: string };

/** Собирает исходник и флаги регулярного выражения с учётом опций поиска. */
function buildSource(query: string, opts?: FindOptions): string {
  let source = opts?.regex ? query : escapeRegExp(query);
  if (opts?.wholeWord) {
    // Границы слова по Unicode-буквам/цифрам (как в прежней проверке wholeWord).
    source = `(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`;
  }
  return source;
}

function compileQuery(query: string, opts?: FindOptions): CompiledQuery | null {
  if (!query) return null;
  const flags = opts?.caseSensitive ? 'gu' : 'giu';
  try {
    return { ok: true, regex: new RegExp(buildSource(query, opts), flags) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Текст ошибки некорректного регулярного выражения (например, для подсказки в UI).
 * Для пустого запроса и корректного шаблона — null.
 */
export function getFindError(query: string, opts?: FindOptions): string | null {
  const compiled = compileQuery(query, opts);
  return compiled && !compiled.ok ? compiled.error : null;
}

interface ExecMatch {
  start: number;
  end: number;
  text: string;
  match: RegExpExecArray;
}

/** Все непустые неперекрывающиеся совпадения слева направо (ошибки regex → []). */
function execAll(text: string, query: string, opts?: FindOptions): ExecMatch[] {
  const compiled = compileQuery(query, opts);
  if (!compiled || !compiled.ok) return [];
  const re = compiled.regex;
  const out: ExecMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (end === start) {
      // Пустые совпадения (^, $, \b, (?:) и т. п.) пропускаем, сдвигая позицию.
      const code = text.codePointAt(start);
      const step = code !== undefined && code > 0xffff ? 2 : 1;
      re.lastIndex = start + (start < text.length ? step : 1);
      continue;
    }
    out.push({ start, end, text: m[0], match: m });
  }
  return out;
}

/**
 * Все совпадения query в строке text с диапазонами [start, end), текстом и группами.
 * Для пустого запроса или некорректного regex — пустой список.
 */
export function findInText(text: string, query: string, opts?: FindOptions): TextMatch[] {
  if (!text || !query) return [];
  return execAll(text, query, opts).map(({ start, end, text: matched, match }) => {
    const res: TextMatch = { start, end, text: matched };
    if (match.length > 1) res.groups = match.slice(1);
    if (match.groups) res.namedGroups = { ...match.groups };
    return res;
  });
}

/**
 * Раскрывает шаблон замены как String.replace: $$, $&, $`, $', $1…$99 и $<name>.
 * Несуществующие группы остаются буквально (как в JS).
 */
function expandReplacement(template: string, match: RegExpExecArray, text: string): string {
  return template.replace(/\$(\$|&|`|'|<([^>]*)>|\d{1,2})/g, (all, token: string, name?: string) => {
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
  });
}

/** Сниппет: до 30 символов с каждой стороны от совпадения, переводы строк заменены пробелом. */
function makeSnippet(text: string, start: number, end: number): string {
  const from = Math.max(0, start - SNIPPET_RADIUS);
  const to = Math.min(text.length, end + SNIPPET_RADIUS);
  const prefix = from > 0 ? '…' : '';
  const suffix = to < text.length ? '…' : '';
  const body = text.slice(from, to).replace(/\r?\n/g, ' ');
  return prefix + body + suffix;
}

/**
 * Ищет все вхождения query в текстах блоков страницы.
 * Порядок: блоки в порядке страницы, внутри блока — по возрастанию start.
 * Пустой запрос — пустой список; запрос из одних пробелов допустим.
 * При opts.regex некорректный шаблон даёт пустой список (см. getFindError).
 */
export function findInPage(page: Page, query: string, opts?: FindOptions): FindMatch[] {
  if (!query) return [];
  const compiled = compileQuery(query, opts);
  if (!compiled || !compiled.ok) return [];
  const matches: FindMatch[] = [];
  page.blocks.forEach((block, blockIndex) => {
    if (!isSearchable(block)) return;
    for (const r of execAll(block.text, query, opts)) {
      const fm: FindMatch = {
        blockId: block.id,
        blockIndex,
        start: r.start,
        end: r.end,
        snippet: makeSnippet(block.text, r.start, r.end),
      };
      if (r.match.length > 1) fm.groups = r.match.slice(1);
      matches.push(fm);
    }
  });
  return matches;
}

export interface ReplaceOptions extends FindOptions {
  /** true — заменить все вхождения на всех искомых блоках; иначе одно. */
  all?: boolean;
  /** Для all=false: заменить конкретное вхождение в этом блоке, начиная с позиции start. */
  blockId?: string;
  start?: number;
}

export interface ReplaceResult {
  page: Page;       // новая страница (иммутабельно), исходная не изменяется
  replaced: number; // сколько вхождений заменено (0 если нечего)
}

/** Текст замены для одного совпадения: regex раскрывает группы, обычный поиск — буквально. */
function replacementFor(
  replacement: string,
  exec: ExecMatch,
  text: string,
  opts?: ReplaceOptions,
): string {
  return opts?.regex ? expandReplacement(replacement, exec.match, text) : replacement;
}

/** Заменяет все вхождения во всех искомых блоках; неизменённые блоки сохраняют ссылки. */
function replaceAllInPage(
  page: Page,
  query: string,
  replacement: string,
  opts?: ReplaceOptions,
): ReplaceResult {
  let replaced = 0;
  let changed = false;
  const blocks = page.blocks.map((block) => {
    if (!isSearchable(block)) return block;
    const execs = execAll(block.text, query, opts);
    if (execs.length === 0) return block;
    let text = '';
    let pos = 0;
    for (const e of execs) {
      text += block.text.slice(pos, e.start) + replacementFor(replacement, e, block.text, opts);
      pos = e.end;
    }
    text += block.text.slice(pos);
    replaced += execs.length;
    changed = true;
    return { ...block, text };
  });
  if (!changed) return { page, replaced: 0 };
  return { page: { ...page, blocks }, replaced };
}

/** Заменяет одно вхождение: в указанном блоке (blockId, при необходимости с start) или первое на странице. */
function replaceSingleInPage(
  page: Page,
  query: string,
  replacement: string,
  opts?: ReplaceOptions,
): ReplaceResult {
  let blockIndex: number;
  let block: Block;

  if (opts?.blockId !== undefined) {
    blockIndex = page.blocks.findIndex((b) => b.id === opts.blockId);
    if (blockIndex === -1) return { page, replaced: 0 };
    block = page.blocks[blockIndex];
    if (!isSearchable(block)) return { page, replaced: 0 };
  } else {
    const first = findInPage(page, query, opts)[0];
    if (!first) return { page, replaced: 0 };
    blockIndex = first.blockIndex;
    block = page.blocks[blockIndex];
  }

  const execs = execAll(block.text, query, opts);
  const exec = opts?.start !== undefined ? execs.find((e) => e.start === opts.start) : execs[0];
  if (!exec) return { page, replaced: 0 };

  const insert = replacementFor(replacement, exec, block.text, opts);
  const newBlock: Block = {
    ...block,
    text: block.text.slice(0, exec.start) + insert + block.text.slice(exec.end),
  };
  const blocks = page.blocks.slice();
  blocks[blockIndex] = newBlock;
  return { page: { ...page, blocks }, replaced: 1 };
}

/**
 * Заменяет вхождения query на replacement в блоках страницы, не мутируя исходную страницу.
 * Пустой запрос, некорректный regex или отсутствие совпадений — replaced: 0 и исходная страница.
 * При opts.regex в replacement поддерживаются группы ($1, $2, $<name>, $&, $$).
 */
export function replaceInPage(
  page: Page,
  query: string,
  replacement: string,
  opts?: ReplaceOptions,
): ReplaceResult {
  if (!query) return { page, replaced: 0 };
  const compiled = compileQuery(query, opts);
  if (!compiled || !compiled.ok) return { page, replaced: 0 };
  if (opts?.all) return replaceAllInPage(page, query, replacement, opts);
  return replaceSingleInPage(page, query, replacement, opts);
}
