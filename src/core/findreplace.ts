import type { Block, BlockType, Page } from './types';

export interface FindOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface FindMatch {
  blockId: string;
  blockIndex: number;
  start: number;   // смещение в block.text (включая регистр исходного текста)
  end: number;     // start + длина совпадения
  snippet: string; // текст вокруг совпадения (до 30 символов с каждой стороны, с '…' если обрезано)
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

/** Буква или цифра любого алфавита — граница слова для wholeWord. */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Блок участвует в поиске, только если у него есть текст и тип не служебный. */
function isSearchable(block: Block): boolean {
  return !SKIPPED_TYPES.has(block.type) && typeof block.text === 'string' && block.text.length > 0;
}

/** Экранирует спецсимволы регулярного выражения в строке запроса. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && WORD_CHAR.test(ch);
}

interface Range {
  start: number;
  end: number;
}

/**
 * Все неперекрывающиеся вхождения query в text слева направо.
 * Для пустого запроса возвращает пустой список.
 */
function findRanges(text: string, query: string, opts?: FindOptions): Range[] {
  if (!query) return [];
  const flags = opts?.caseSensitive ? 'gu' : 'giu';
  const re = new RegExp(escapeRegExp(query), flags);
  const out: Range[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (opts?.wholeWord && (isWordChar(text[start - 1]) || isWordChar(text[end]))) {
      // Сдвигаемся на символ вперёд, чтобы не пропустить следующее вхождение.
      re.lastIndex = start + 1;
      continue;
    }
    out.push({ start, end });
  }
  return out;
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
 */
export function findInPage(page: Page, query: string, opts?: FindOptions): FindMatch[] {
  if (!query) return [];
  const matches: FindMatch[] = [];
  page.blocks.forEach((block, blockIndex) => {
    if (!isSearchable(block)) return;
    for (const r of findRanges(block.text, query, opts)) {
      matches.push({
        blockId: block.id,
        blockIndex,
        start: r.start,
        end: r.end,
        snippet: makeSnippet(block.text, r.start, r.end),
      });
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

/** Вставляет replacement буквально (без интерпретации $1, $& и т. п.). */
function replaceRange(text: string, start: number, end: number, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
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
    const ranges = findRanges(block.text, query, opts);
    if (ranges.length === 0) return block;
    let text = '';
    let pos = 0;
    for (const r of ranges) {
      text += block.text.slice(pos, r.start) + replacement;
      pos = r.end;
    }
    text += block.text.slice(pos);
    replaced += ranges.length;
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

  const ranges = findRanges(block.text, query, opts);
  const range =
    opts?.start !== undefined ? ranges.find((r) => r.start === opts.start) : ranges[0];
  if (!range) return { page, replaced: 0 };

  const newBlock: Block = {
    ...block,
    text: replaceRange(block.text, range.start, range.end, replacement),
  };
  const blocks = page.blocks.slice();
  blocks[blockIndex] = newBlock;
  return { page: { ...page, blocks }, replaced: 1 };
}

/**
 * Заменяет вхождения query на replacement в блоках страницы, не мутируя исходную страницу.
 * Пустой запрос или отсутствие совпадений — replaced: 0 и исходная страница.
 */
export function replaceInPage(
  page: Page,
  query: string,
  replacement: string,
  opts?: ReplaceOptions,
): ReplaceResult {
  if (!query) return { page, replaced: 0 };
  if (opts?.all) return replaceAllInPage(page, query, replacement, opts);
  return replaceSingleInPage(page, query, replacement, opts);
}
