import type { BlockType } from '../../core/types';

type MenuState = { blockId: string; query: string; active: number } | null;
type PendingFocus = { id: string; at: 'start' | 'end'; offset?: number } | null;

export type SuggestKind = 'page' | 'tag' | 'wiki';
export interface SuggestState {
  blockId: string;
  kind: SuggestKind;
  query: string;
  start: number;
  end: number;
  active: number;
}
export interface SuggestItem {
  label: string;
  hint?: string;
  value: string;
}
export type { MenuState, PendingFocus };

const SUGGEST_PAGE_RE = /(^|[\s(])@([\p{L}\p{N}_ .-]{0,40})$/u;
const SUGGEST_TAG_RE = /(^|[\s(])#([\p{L}\p{N}_-]{0,30})$/u;
const SUGGEST_WIKI_RE = /(^|[\s(])\[\[([^\[\]\n]{0,60})$/u;

export function detectSuggest(
  text: string,
  caret: number,
): { kind: SuggestKind; query: string; start: number; end: number } | null {
  const before = text.slice(0, caret);
  let m = SUGGEST_WIKI_RE.exec(before);
  if (m) return { kind: 'wiki', query: m[2], start: m.index + m[1].length, end: caret };
  m = SUGGEST_PAGE_RE.exec(before);
  if (m) return { kind: 'page', query: m[2], start: m.index + m[1].length, end: caret };
  m = SUGGEST_TAG_RE.exec(before);
  if (m) return { kind: 'tag', query: m[2], start: m.index + m[1].length, end: caret };
  return null;
}

export function placeCaret(el: HTMLElement, atEnd: boolean): void {
  if (el instanceof HTMLTextAreaElement) {
    const pos = atEnd ? el.value.length : 0;
    el.setSelectionRange(pos, pos);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function placeCaretAtOffset(el: HTMLElement, offset: number): void {
  if (el instanceof HTMLTextAreaElement) {
    const pos = Math.max(0, Math.min(Math.round(offset), el.value.length));
    el.setSelectionRange(pos, pos);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let acc = 0;
  let last: Text | null = null;
  while ((node = walker.nextNode())) {
    const t = node as Text;
    const len = t.data.length;
    if (offset <= acc + len) {
      const range = document.createRange();
      range.setStart(t, Math.max(0, offset - acc));
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    acc += len;
    last = t;
  }
  if (last) {
    const range = document.createRange();
    range.setStart(last, last.data.length);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    placeCaret(el, true);
  }
}

export function caretOffset(el: HTMLElement): number {
  if (el instanceof HTMLTextAreaElement) {
    return el.selectionEnd ?? el.value.length;
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return (el.textContent ?? '').length;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.endContainer)) return (el.textContent ?? '').length;
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.endContainer, range.endOffset);
  return pre.toString().length;
}

/** Начало и конец выделения в символах текста contenteditable (по его текстовым узлам). */
export function selectionOffsets(el: HTMLElement): { start: number; end: number } {
  if (el instanceof HTMLTextAreaElement) {
    const len = el.value.length;
    const start = el.selectionStart ?? len;
    const end = el.selectionEnd ?? start;
    return { start: Math.min(start, len), end: Math.min(Math.max(end, start), len) };
  }
  const len = (el.textContent ?? '').length;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return { start: len, end: len };
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
    return { start: len, end: len };
  }
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  pre.setEnd(range.endContainer, range.endOffset);
  const end = pre.toString().length;
  return { start: Math.max(0, Math.min(start, len)), end: Math.max(0, Math.min(end, len)) };
}

/** Текстовые блоки, к которым можно привязать комментарий. */
export const COMMENTABLE: BlockType[] = ['p', 'h1', 'h2', 'h3', 'bullets', 'ordered', 'todo', 'quote', 'callout', 'code'];

/** Первый текстовый Range с цитатой внутри элемента (для подсветки комментариев). */
export function quoteRangeInElement(root: HTMLElement, quote: string): Range | null {
  const q = (quote ?? '').trim();
  if (!q) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let full = '';
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    nodes.push(t);
    full += t.data;
  }
  let idx = full.indexOf(q);
  if (idx < 0) idx = full.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return null;
  const end = idx + q.length;
  let acc = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  for (const t of nodes) {
    const len = t.data.length;
    if (!startNode && idx < acc + len) {
      startNode = t;
      startOff = idx - acc;
    }
    if (!endNode && end <= acc + len) {
      endNode = t;
      endOff = end - acc;
      break;
    }
    acc += len;
  }
  if (!startNode || !endNode) return null;
  const r = document.createRange();
  r.setStart(startNode, startOff);
  r.setEnd(endNode, endOff);
  return r;
}

/** Смещение в тексте элемента по точке (узлу и смещению) внутри contenteditable. */
export function textOffsetIn(root: HTMLElement, node: Node, offset: number): number {
  try {
    // Range корректно считает и текстовые узлы, и границы на элементе (тройной клик, selectNodeContents).
    const r = document.createRange();
    r.selectNodeContents(root);
    r.setEnd(node, offset);
    return r.toString().length;
  } catch {
    return 0;
  }
}

export function findBlockElement(root: ParentNode, blockId: string, editableOnly: boolean): HTMLElement | null {
  const sel = editableOnly ? '.block__text[data-block-id]' : '[data-block-id]';
  const list = root.querySelectorAll<HTMLElement>(sel);
  for (const el of list) if (el.getAttribute('data-block-id') === blockId) return el;
  return null;
}
