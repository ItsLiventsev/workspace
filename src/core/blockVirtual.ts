import type { Block, BlockType } from './types';

/** Порог числа блоков, после которого включается оконная виртуализация. */
export const VIRTUAL_THRESHOLD = 120;
/** Блоков сверху/снизу окна для плавной прокрутки. */
export const VIRTUAL_OVERSCAN = 4;
/** Запасная высота viewport, если реальную измерить не удалось. */
export const FALLBACK_VIEWPORT_HEIGHT = 600;
/** Ширина строки текста для оценки числа строк (символов). */
export const BLOCK_CHARS_PER_LINE = 80;

/** Базовая оценка высоты блока по типу (px, одна строка/компактный вид). */
export const BLOCK_HEIGHT_ESTIMATES: Record<BlockType, number> = {
  p: 32,
  h1: 48,
  h2: 40,
  h3: 36,
  bullets: 32,
  ordered: 32,
  todo: 32,
  quote: 36,
  callout: 40,
  code: 48,
  divider: 24,
  image: 180,
  canvas: 240,
  pdf: 240,
  table: 80,
  db: 120,
  mermaid: 180,
  children: 40,
  tags: 28,
  pagebreak: 24,
  audio: 56,
  video: 180,
  link: 40,
  toggle: 36,
  math: 48,
  metric: 96,
  columns: 80,
};

const FIXED_TYPES = new Set<BlockType>(['divider', 'pagebreak', 'image', 'canvas', 'pdf', 'video', 'audio', 'link']);

/** Число визуальных строк текста при заданной ширине в символах. */
export function countBlockLines(text: string | null | undefined, charsPerLine = BLOCK_CHARS_PER_LINE): number {
  const width = Number.isFinite(charsPerLine) && charsPerLine > 0 ? Math.floor(charsPerLine) : BLOCK_CHARS_PER_LINE;
  const raw = String(text ?? '');
  if (raw === '') return 1;
  let total = 0;
  for (const line of raw.split(/\r?\n/)) {
    total += Math.max(1, Math.ceil(line.length / width));
  }
  return Math.max(1, total);
}

/** Оценка высоты произвольного блока редактора. */
export function estimateBlockHeight(block: Block | null | undefined): number {
  if (!block || typeof block !== 'object') return 0;
  const type = (block.type ?? 'p') as BlockType;
  const base = BLOCK_HEIGHT_ESTIMATES[type] ?? 32;
  const text = String(block.text ?? '');
  const caption = String(block.caption ?? '');

  if (FIXED_TYPES.has(type)) {
    if (type === 'image' && caption.trim()) return base + 24;
    if (type === 'audio' && caption.trim()) return base + 20;
    return base;
  }
  if (type === 'code' || type === 'math') {
    const lines = countBlockLines(text, 72);
    return base + Math.max(0, lines - 1) * 18;
  }
  if (type === 'table') {
    const lines = countBlockLines(text, 100);
    return base + Math.max(0, lines - 1) * 28;
  }
  if (type === 'db' || type === 'columns') {
    const lines = countBlockLines(text, 90);
    return base + Math.max(0, lines - 1) * 24;
  }
  const lines = countBlockLines(text, BLOCK_CHARS_PER_LINE);
  const lineHeight = type === 'h1' ? 38 : type === 'h2' ? 32 : type === 'h3' ? 28 : 22;
  return base + Math.max(0, lines - 1) * lineHeight;
}

export interface MeasuredHeights {
  get?(id: string): number | undefined;
  [id: string]: unknown;
}

export interface BlockWindowOptions {
  overscan?: number;
  measured?: Map<string, number> | Record<string, number> | null;
  disabled?: boolean;
  /** Дополнительные id или индексы блоков, которые обязательно должны попасть в окно. */
  include?: Array<string | number>;
}

export interface BlockWindow {
  start: number;
  end: number;
  topPad: number;
  bottomPad: number;
  totalHeight: number;
}

function measuredValue(measured: BlockWindowOptions['measured'], id: string): number | undefined {
  if (!measured) return undefined;
  let raw: unknown;
  if (measured instanceof Map) raw = measured.get(id);
  else if (typeof (measured as Record<string, unknown>)[id] !== 'undefined') raw = (measured as Record<string, unknown>)[id];
  const n = typeof raw === 'number' ? raw : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Суммарная оценка высоты списка блоков с учётом измеренных высот. */
export function estimateBlocksTotalHeight(
  blocks: readonly Block[] | null | undefined,
  opts: { measured?: BlockWindowOptions['measured'] } = {},
): number {
  if (!Array.isArray(blocks) || blocks.length === 0) return 0;
  let total = 0;
  for (const b of blocks) {
    const m = b?.id ? measuredValue(opts.measured, b.id) : undefined;
    total += m ?? estimateBlockHeight(b);
  }
  return total;
}

/**
 * Оконная виртуализация произвольных блоков: какие блоки рендерить при данном
 * scrollTop и высоте viewport, плюс высоты верхнего/нижнего спейсеров.
 */
export function computeBlockWindow(
  blocks: readonly Block[] | null | undefined,
  scrollTop: number,
  viewportHeight: number,
  opts: BlockWindowOptions = {},
): BlockWindow {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { start: 0, end: 0, topPad: 0, bottomPad: 0, totalHeight: 0 };
  }
  const n = blocks.length;
  const heights: number[] = new Array(n);
  const offsets: number[] = new Array(n + 1);
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const b = blocks[i];
    const m = b?.id ? measuredValue(opts.measured, b.id) : undefined;
    const h = m ?? estimateBlockHeight(b);
    heights[i] = h;
    offsets[i] = total;
    total += h;
  }
  offsets[n] = total;

  const full = (): BlockWindow => ({ start: 0, end: n, topPad: 0, bottomPad: 0, totalHeight: total });
  if (opts.disabled || n < VIRTUAL_THRESHOLD) return full();
  const vh = typeof viewportHeight === 'number' && Number.isFinite(viewportHeight) ? viewportHeight : 0;
  if (vh <= 0) return full();

  const st = typeof scrollTop === 'number' && Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0;
  const rawOverscan = opts.overscan;
  const overscan =
    typeof rawOverscan === 'number' && Number.isFinite(rawOverscan) ? Math.max(0, Math.floor(rawOverscan)) : VIRTUAL_OVERSCAN;

  // Первый видимый блок: его нижняя граница строго ниже scrollTop.
  let first = 0;
  while (first < n - 1 && offsets[first + 1] <= st) first += 1;
  // Последний видимый блок: его верхняя граница строго выше низа viewport.
  let last = first;
  const bottom = st + vh;
  while (last < n - 1 && offsets[last + 1] < bottom) last += 1;

  let start = Math.max(0, first - overscan);
  let end = Math.min(n, last + 1 + overscan);

  if (Array.isArray(opts.include)) {
    for (const item of opts.include) {
      let idx = -1;
      if (typeof item === 'number' && Number.isFinite(item)) idx = Math.trunc(item);
      else if (typeof item === 'string') idx = blocks.findIndex((b) => b?.id === item);
      if (idx >= 0 && idx < n) {
        if (idx < start) start = idx;
        if (idx + 1 > end) end = idx + 1;
      }
    }
  }
  if (end <= start) end = Math.min(n, start + 1);
  const topPad = offsets[start];
  const bottomPad = total - offsets[end];
  return { start, end, topPad, bottomPad, totalHeight: total };
}
