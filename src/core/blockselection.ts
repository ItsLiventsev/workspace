import { createBlock, mergeBlocks, splitBlock } from './blocks';
import { newId } from './ids';
import type { Block, BlockType } from './types';

/** Состояние мультивыбора: id в порядке страницы + якорь для Shift-диапазона. */
export interface SelectionState {
  ids: string[];
  anchor: string | null;
}

export const EMPTY_SELECTION: SelectionState = { ids: [], anchor: null };

/** Позиция курсора после операции над блоками. */
export interface CaretPos {
  blockId: string;
  offset: number;
}

/** Результат операции над массивом блоков (иммутабельно). */
export interface BlockOpResult {
  blocks: Block[];
  selection: SelectionState;
  caret?: CaretPos;
}

/** Результат вырезания: новые блоки, вырезанные блоки и выделение. */
export interface CutResult extends BlockOpResult {
  copied: Block[];
}

/** Результат умной клавиши: handled=false — обработать стандартно. */
export interface SmartKeyResult extends BlockOpResult {
  handled: boolean;
}

const LIST_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(['bullets', 'ordered', 'todo']);

/** Блоки без редактируемого текста: Enter вставляет после них новый абзац. */
const ATOMIC_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  'divider',
  'image',
  'canvas',
  'pdf',
  'table',
  'db',
  'mermaid',
  'children',
  'tags',
  'pagebreak',
  'audio',
  'video',
  'link',
  'toggle',
  'math',
  'metric',
  'columns',
]);

const HEADING_LEVEL: Partial<Record<BlockType, number>> = { h1: 1, h2: 2, h3: 3 };

function orderIds(blocks: Block[], ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  return blocks.filter((b) => wanted.has(b.id)).map((b) => b.id);
}

function extractIds(target: SelectionState | Iterable<string>): string[] {
  if (
    typeof target === 'object' &&
    target !== null &&
    'ids' in target &&
    Array.isArray((target as SelectionState).ids)
  ) {
    return (target as SelectionState).ids;
  }
  return Array.from(target as Iterable<string>);
}

// ————————————————————————————————————————————————————————————————
// Выделение
// ————————————————————————————————————————————————————————————————

/** Приводит выделение к актуальным блокам: убирает пропавшие id, сортирует по странице. */
export function normalizeSelection(blocks: Block[], sel: SelectionState): SelectionState {
  const ids = orderIds(blocks, sel.ids);
  const anchor =
    sel.anchor && blocks.some((b) => b.id === sel.anchor) ? sel.anchor : null;
  return { ids, anchor };
}

export function isSelected(sel: SelectionState, id: string): boolean {
  return sel.ids.includes(id);
}

export function selectedIndices(blocks: Block[], sel: SelectionState): number[] {
  const wanted = new Set(sel.ids);
  const out: number[] = [];
  blocks.forEach((b, i) => {
    if (wanted.has(b.id)) out.push(i);
  });
  return out;
}

export function selectedBlocks(blocks: Block[], sel: SelectionState): Block[] {
  const wanted = new Set(sel.ids);
  return blocks.filter((b) => wanted.has(b.id));
}

export function clearSelection(): SelectionState {
  return EMPTY_SELECTION;
}

/** Одиночный выбор блока (клик). */
export function selectSingle(blocks: Block[], id: string): SelectionState {
  if (!blocks.some((b) => b.id === id)) return EMPTY_SELECTION;
  return { ids: [id], anchor: id };
}

/** Диапазон от якоря до target включительно (Shift+клик / Shift+стрелки). */
export function selectRange(
  blocks: Block[],
  anchorId: string,
  targetId: string,
): SelectionState {
  const a = blocks.findIndex((b) => b.id === anchorId);
  const t = blocks.findIndex((b) => b.id === targetId);
  if (t === -1) return a === -1 ? EMPTY_SELECTION : { ids: [anchorId], anchor: anchorId };
  if (a === -1) return { ids: [targetId], anchor: targetId };
  const from = Math.min(a, t);
  const to = Math.max(a, t);
  return { ids: blocks.slice(from, to + 1).map((b) => b.id), anchor: anchorId };
}

/** Переключает блок в выделении (Ctrl/Cmd+клик). */
export function toggleSelect(
  blocks: Block[],
  sel: SelectionState,
  id: string,
): SelectionState {
  if (!blocks.some((b) => b.id === id)) return normalizeSelection(blocks, sel);
  const cur = new Set(sel.ids);
  if (cur.has(id)) {
    cur.delete(id);
    return {
      ids: orderIds(blocks, cur),
      anchor: sel.anchor === id ? null : sel.anchor,
    };
  }
  cur.add(id);
  return { ids: orderIds(blocks, cur), anchor: sel.anchor ?? id };
}

/** Выделяет все блоки страницы. */
export function selectAll(blocks: Block[]): SelectionState {
  if (!blocks.length) return EMPTY_SELECTION;
  return { ids: blocks.map((b) => b.id), anchor: blocks[0].id };
}

// ————————————————————————————————————————————————————————————————
// Копирование, вырезание, вставка, удаление
// ————————————————————————————————————————————————————————————————

/** Копирует выбранные блоки (поверхностные копии, порядок страницы). */
export function copySelected(blocks: Block[], sel: SelectionState): Block[] {
  const wanted = new Set(sel.ids);
  return blocks.filter((b) => wanted.has(b.id)).map((b) => ({ ...b }));
}

/** Удаляет выбранные блоки; если удалено всё — оставляет один пустой абзац. */
export function deleteSelected(blocks: Block[], sel: SelectionState): BlockOpResult {
  const wanted = new Set(sel.ids);
  if (!wanted.size) return { blocks, selection: normalizeSelection(blocks, sel) };
  const firstIdx = blocks.findIndex((b) => wanted.has(b.id));
  const remaining = blocks.filter((b) => !wanted.has(b.id));
  if (remaining.length === 0) {
    const blank = createBlock('p');
    return {
      blocks: [blank],
      selection: EMPTY_SELECTION,
      caret: { blockId: blank.id, offset: 0 },
    };
  }
  const idx = Math.max(0, Math.min(firstIdx, remaining.length - 1));
  const target = remaining[idx];
  return {
    blocks: remaining,
    selection: EMPTY_SELECTION,
    caret: { blockId: target.id, offset: 0 },
  };
}

/** Вырезает выбранные блоки: возвращает и копию, и новый массив блоков. */
export function cutSelected(blocks: Block[], sel: SelectionState): CutResult {
  const copied = copySelected(blocks, sel);
  if (!copied.length) {
    return { blocks, selection: normalizeSelection(blocks, sel), copied: [] };
  }
  const res = deleteSelected(blocks, sel);
  return { ...res, copied };
}

export interface PasteOptions {
  /** Вставить после блока с этим id (например, после последнего выделенного). */
  afterId?: string | null;
  /** Явный индекс вставки (0…blocks.length); приоритетнее afterId. */
  index?: number;
  /** Выдать вставленным блокам новые id (по умолчанию true). */
  regenerateIds?: boolean;
  /** Выделить вставленные блоки (по умолчанию true). */
  select?: boolean;
}

/** Вставляет блоки в массив (по умолчанию в конец) с новыми id и выделением вставленных. */
export function pasteBlocks(
  blocks: Block[],
  incoming: Block[],
  opts?: PasteOptions,
): BlockOpResult {
  if (!incoming.length) {
    return { blocks, selection: normalizeSelection(blocks, EMPTY_SELECTION) };
  }
  let at: number;
  if (opts?.index !== undefined && Number.isFinite(opts.index)) {
    at = Math.max(0, Math.min(blocks.length, Math.trunc(opts.index)));
  } else if (opts?.afterId) {
    const idx = blocks.findIndex((b) => b.id === opts.afterId);
    at = idx === -1 ? blocks.length : idx + 1;
  } else {
    at = blocks.length;
  }
  const regenerate = opts?.regenerateIds !== false;
  const pasted = incoming.map((b) => ({ ...b, id: regenerate ? newId() : b.id }));
  const next = [...blocks.slice(0, at), ...pasted, ...blocks.slice(at)];
  const selection: SelectionState =
    opts?.select === false
      ? EMPTY_SELECTION
      : { ids: pasted.map((b) => b.id), anchor: pasted[0].id };
  const last = pasted[pasted.length - 1];
  return {
    blocks: next,
    selection,
    caret: { blockId: last.id, offset: (last.text ?? '').length },
  };
}

// ————————————————————————————————————————————————————————————————
// Перемещение, преобразование типа
// ————————————————————————————————————————————————————————————————

/** Сдвигает выделенные блоки на одну позицию вверх/вниз (группа сохраняет порядок). */
export function moveSelected(
  blocks: Block[],
  sel: SelectionState,
  dir: 'up' | 'down',
): BlockOpResult {
  const wanted = new Set(sel.ids);
  if (!wanted.size) return { blocks, selection: normalizeSelection(blocks, sel) };
  const next = blocks.slice();
  if (dir === 'up') {
    for (let i = 0; i < next.length; i++) {
      if (wanted.has(next[i].id) && i > 0 && !wanted.has(next[i - 1].id)) {
        [next[i - 1], next[i]] = [next[i], next[i - 1]];
      }
    }
  } else {
    for (let i = next.length - 1; i >= 0; i--) {
      if (wanted.has(next[i].id) && i < next.length - 1 && !wanted.has(next[i + 1].id)) {
        [next[i + 1], next[i]] = [next[i], next[i + 1]];
      }
    }
  }
  if (next.every((b, i) => b === blocks[i])) {
    return { blocks, selection: normalizeSelection(blocks, sel) };
  }
  return { blocks: next, selection: { ids: orderIds(next, wanted), anchor: sel.anchor } };
}

function convertBlockType(
  block: Block,
  type: BlockType,
  opts?: { checked?: boolean },
): Block {
  const next: Block = { ...block, type };
  if (type === 'todo') next.checked = opts?.checked ?? block.checked ?? false;
  else delete next.checked;
  if (type !== 'code') delete next.language;
  return next;
}

/** Преобразует тип всех выбранных блоков (p → h1, p ↔ todo и т. п.). */
export function turnInto(
  blocks: Block[],
  sel: SelectionState,
  type: BlockType,
  opts?: { checked?: boolean },
): BlockOpResult {
  const wanted = new Set(sel.ids);
  if (!wanted.size) return { blocks, selection: normalizeSelection(blocks, sel) };
  const next = blocks.map((b) => (wanted.has(b.id) ? convertBlockType(b, type, opts) : b));
  return { blocks: next, selection: normalizeSelection(next, sel) };
}

// ————————————————————————————————————————————————————————————————
// Свернуть / развернуть
// ————————————————————————————————————————————————————————————————

export function isCollapsed(collapsed: ReadonlySet<string>, id: string): boolean {
  return collapsed.has(id);
}

/** Переключает свёрнутость одного блока. */
export function toggleCollapsed(collapsed: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(collapsed);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Сворачивает выбранные блоки. */
export function collapseSelected(
  collapsed: ReadonlySet<string>,
  target: SelectionState | Iterable<string>,
): Set<string> {
  const next = new Set(collapsed);
  for (const id of extractIds(target)) next.add(id);
  return next;
}

/** Разворачивает выбранные блоки. */
export function expandSelected(
  collapsed: ReadonlySet<string>,
  target: SelectionState | Iterable<string>,
): Set<string> {
  const next = new Set(collapsed);
  for (const id of extractIds(target)) next.delete(id);
  return next;
}

/**
 * id блоков, скрытых под свёрнутыми заголовками h1–h3 (до следующего заголовка
 * того же или более высокого уровня). Для блоков toggle скрытие — забота UI.
 */
export function hiddenByCollapsed(
  blocks: Block[],
  collapsed: ReadonlySet<string>,
): Set<string> {
  const hidden = new Set<string>();
  let hideLevel = 0;
  for (const b of blocks) {
    const level = HEADING_LEVEL[b.type] ?? 0;
    if (level > 0) {
      if (hideLevel > 0) {
        if (level <= hideLevel) hideLevel = 0;
        else hidden.add(b.id);
      }
      if (hideLevel === 0 && collapsed.has(b.id)) hideLevel = level;
      continue;
    }
    if (hideLevel > 0) hidden.add(b.id);
  }
  return hidden;
}

// ————————————————————————————————————————————————————————————————
// Склеить / разделить
// ————————————————————————————————————————————————————————————————

/** Склеивает блок с предыдущим; курсор — в конец текста предыдущего. */
export function mergeWithPrevious(blocks: Block[], id: string): BlockOpResult {
  const idx = blocks.findIndex((b) => b.id === id);
  if (idx === -1) return { blocks, selection: EMPTY_SELECTION };
  if (idx === 0) {
    return {
      blocks,
      selection: { ids: [id], anchor: id },
      caret: { blockId: id, offset: 0 },
    };
  }
  const prev = blocks[idx - 1];
  const cur = blocks[idx];
  const merged = mergeBlocks(prev, cur);
  const next = [...blocks.slice(0, idx - 1), merged, ...blocks.slice(idx + 1)];
  return {
    blocks: next,
    selection: { ids: [merged.id], anchor: merged.id },
    caret: { blockId: merged.id, offset: (prev.text ?? '').length },
  };
}

/** Разделяет блок по смещению (offset) на два; курсор — в начало правой части. */
export function splitAt(blocks: Block[], id: string, offset: number): BlockOpResult {
  const idx = blocks.findIndex((b) => b.id === id);
  if (idx === -1) return { blocks, selection: EMPTY_SELECTION };
  const block = blocks[idx];
  const text = block.text ?? '';
  const cut = Math.max(0, Math.min(offset, text.length));
  const { left, right: rawRight } = splitBlock(block, cut);
  const right: Block = {
    ...rawRight,
    ...(block.indent !== undefined ? { indent: block.indent } : {}),
    ...(block.type === 'callout' && block.caption !== undefined
      ? { caption: block.caption }
      : {}),
  };
  const next = [...blocks.slice(0, idx), left, right, ...blocks.slice(idx + 1)];
  return {
    blocks: next,
    selection: { ids: [right.id], anchor: right.id },
    caret: { blockId: right.id, offset: 0 },
  };
}

// ————————————————————————————————————————————————————————————————
// Умные Enter / Backspace
// ————————————————————————————————————————————————————————————————

/**
 * Enter в блоке:
 * - список/чек-лист: пустой пункт выходит из списка (или уменьшает отступ), иначе делится
 *   на два пункта того же типа (todo — неотмеченный);
 * - код: перенос строки с сохранением текущего отступа;
 * - заголовок: следующая часть становится обычным абзацем;
 * - атомарный блок (таблица, изображение, разделитель…): вставка пустого абзаца ниже;
 * - остальные: разделение блока.
 */
export function handleEnter(blocks: Block[], id: string, offset: number): SmartKeyResult {
  const idx = blocks.findIndex((b) => b.id === id);
  if (idx === -1) return { blocks, selection: EMPTY_SELECTION, handled: false };
  const block = blocks[idx];
  const text = block.text ?? '';
  const cut = Math.max(0, Math.min(offset, text.length));
  const single: SelectionState = { ids: [id], anchor: id };

  if (LIST_TYPES.has(block.type) && text.trim() === '') {
    const indent = block.indent ?? 0;
    if (indent > 0) {
      const next = blocks.slice();
      next[idx] = { ...block, indent: indent - 1 };
      return {
        blocks: next,
        selection: single,
        caret: { blockId: id, offset: 0 },
        handled: true,
      };
    }
    const next = blocks.slice();
    const converted: Block = { ...block, type: 'p', text: '' };
    delete converted.checked;
    delete converted.indent;
    next[idx] = converted;
    return {
      blocks: next,
      selection: single,
      caret: { blockId: id, offset: 0 },
      handled: true,
    };
  }

  if (block.type === 'code') {
    const before = text.slice(0, cut);
    const after = text.slice(cut);
    const lineStart = before.lastIndexOf('\n') + 1;
    const line = before.slice(lineStart);
    const indentMatch = /^[ \t]*/.exec(line);
    const insert = '\n' + (indentMatch ? indentMatch[0] : '');
    const next = blocks.slice();
    next[idx] = { ...block, text: before + insert + after };
    return {
      blocks: next,
      selection: single,
      caret: { blockId: id, offset: cut + insert.length },
      handled: true,
    };
  }

  if (ATOMIC_TYPES.has(block.type)) {
    const fresh = createBlock('p');
    const next = [...blocks.slice(0, idx + 1), fresh, ...blocks.slice(idx + 1)];
    return {
      blocks: next,
      selection: { ids: [fresh.id], anchor: fresh.id },
      caret: { blockId: fresh.id, offset: 0 },
      handled: true,
    };
  }

  const res = splitAt(blocks, id, cut);
  if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
    const rightId = res.caret?.blockId;
    const next = res.blocks.map((b) =>
      b.id === rightId ? { ...b, type: 'p' as BlockType } : b,
    );
    return { blocks: next, selection: res.selection, caret: res.caret, handled: true };
  }
  return { ...res, handled: true };
}

/** Текстовые блоки с инлайн-редактированием: куда можно поставить курсор. */
const INLINE_EDITABLE_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  'p',
  'h1',
  'h2',
  'h3',
  'bullets',
  'ordered',
  'todo',
  'quote',
  'callout',
]);

/**
 * Удаляет блок по индексу и выбирает, куда перейдёт курсор:
 * конец ближайшего предыдущего текстового блока, иначе начало следующего,
 * иначе — пустой абзац на месте удалённого.
 */
function caretAfterRemoval(
  blocks: Block[],
  removedIdx: number,
): { blocks: Block[]; selection: SelectionState; caret: CaretPos } {
  const remaining = [...blocks.slice(0, removedIdx), ...blocks.slice(removedIdx + 1)];
  if (remaining.length === 0) {
    const blank = createBlock('p');
    return {
      blocks: [blank],
      selection: { ids: [blank.id], anchor: blank.id },
      caret: { blockId: blank.id, offset: 0 },
    };
  }
  for (let i = removedIdx - 1; i >= 0; i--) {
    if (INLINE_EDITABLE_TYPES.has(remaining[i].type)) {
      const target = remaining[i];
      return {
        blocks: remaining,
        selection: { ids: [target.id], anchor: target.id },
        caret: { blockId: target.id, offset: (target.text ?? '').length },
      };
    }
  }
  for (let i = removedIdx; i < remaining.length; i++) {
    if (INLINE_EDITABLE_TYPES.has(remaining[i].type)) {
      const target = remaining[i];
      return {
        blocks: remaining,
        selection: { ids: [target.id], anchor: target.id },
        caret: { blockId: target.id, offset: 0 },
      };
    }
  }
  const blank = createBlock('p');
  const next = [...remaining.slice(0, removedIdx), blank, ...remaining.slice(removedIdx)];
  return {
    blocks: next,
    selection: { ids: [blank.id], anchor: blank.id },
    caret: { blockId: blank.id, offset: 0 },
  };
}

/**
 * Backspace в блоке:
 * - не в начале (offset > 0) — handled: false (обычное удаление символа);
 * - блок с отступом — уменьшает отступ;
 * - список/чек-лист в начале — превращает в абзац;
 * - блок из меню (таблица, БД, изображение, канвас и т. п.) — удаляется целиком,
 *   курсор переходит в соседний текстовый блок;
 * - пустой блок любого типа — удаляется, курсор переходит в предыдущий блок;
 * - в начале текста после блока-виджета — удаляет этот виджет, курсор остаётся здесь;
 * - иначе склеивает с предыдущим (первый блок не склеивается).
 */
export function handleBackspace(
  blocks: Block[],
  id: string,
  offset: number,
): SmartKeyResult {
  const idx = blocks.findIndex((b) => b.id === id);
  if (idx === -1) return { blocks, selection: EMPTY_SELECTION, handled: false };
  const block = blocks[idx];
  const single: SelectionState = { ids: [id], anchor: id };

  if (offset > 0) {
    return { blocks, selection: single, handled: false };
  }

  if ((block.indent ?? 0) > 0) {
    const next = blocks.slice();
    next[idx] = { ...block, indent: (block.indent ?? 1) - 1 };
    return {
      blocks: next,
      selection: single,
      caret: { blockId: id, offset: 0 },
      handled: true,
    };
  }

  if (LIST_TYPES.has(block.type)) {
    const next = blocks.slice();
    const converted: Block = { ...block, type: 'p' };
    delete converted.checked;
    delete converted.indent;
    next[idx] = converted;
    return {
      blocks: next,
      selection: single,
      caret: { blockId: id, offset: 0 },
      handled: true,
    };
  }

  if (ATOMIC_TYPES.has(block.type)) {
    const res = caretAfterRemoval(blocks, idx);
    return { ...res, handled: true };
  }

  if ((block.text ?? '').trim() === '') {
    if (idx > 0) {
      const res = caretAfterRemoval(blocks, idx);
      return { ...res, handled: true };
    }
    return { blocks, selection: single, caret: { blockId: id, offset: 0 }, handled: true };
  }

  if (idx === 0) {
    return { blocks, selection: single, caret: { blockId: id, offset: 0 }, handled: true };
  }

  const prev = blocks[idx - 1];
  if (ATOMIC_TYPES.has(prev.type)) {
    const remaining = [...blocks.slice(0, idx - 1), ...blocks.slice(idx)];
    return {
      blocks: remaining,
      selection: single,
      caret: { blockId: id, offset: 0 },
      handled: true,
    };
  }

  const merged = mergeWithPrevious(blocks, id);
  return { ...merged, handled: true };
}
