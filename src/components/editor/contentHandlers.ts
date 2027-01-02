import type { JSX } from 'preact';
import type { Block, Page } from '../../core/types';
import { commentAtOffset } from '../../core/comments';
import { COMMENTABLE, textOffsetIn } from './editorDom';

export interface SelectionInline {
  blockId: string; quote: string; x: number; y: number; start: number; end: number;
}

export interface CommentComposerState {
  blockId: string; quote: string; x: number; y: number; text: string;
}

export interface ContentClickDeps {
  blocks: Block[];
  comments: NonNullable<Page['comments']>;
  blocksRef: { current: HTMLDivElement | null };
  previewRef: { current: HTMLDivElement | null };
  onWikiClick?: (title: string) => void; onTagClick?: (tag: string) => void;
  onSelectComment?: (id: string | null) => void;
}

/** Клик по wiki-ссылке, инлайн-тегу или по подсвеченной цитате комментария. */
export function handleContentClick(
  deps: ContentClickDeps,
  e: JSX.TargetedMouseEvent<HTMLDivElement>,
  isPreview: boolean,
) {
  const { blocks, comments, blocksRef, previewRef, onWikiClick, onTagClick, onSelectComment } =
    deps;
  const target = e.target as HTMLElement | null;
  const a = target?.closest?.('a[data-wiki]') as HTMLAnchorElement | null;
  if (a) {
    e.preventDefault();
    const title = a.getAttribute('data-wiki') ?? '';
    if (title) onWikiClick?.(title);
    return;
  }
  const tg = target?.closest?.('[data-tag]') as HTMLElement | null;
  if (tg) {
    e.preventDefault();
    const tag = tg.getAttribute('data-tag') ?? '';
    if (tag) onTagClick?.(tag);
    return;
  }
  const s = window.getSelection();
  if (s && !s.isCollapsed && !isPreview) return;
  if (!comments.some((c) => !c.resolved)) return;
  const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
  let range: Range | null = null;
  if (typeof doc.caretRangeFromPoint === 'function') range = doc.caretRangeFromPoint(e.clientX, e.clientY);
  else if (s && s.rangeCount) range = s.getRangeAt(0);
  if (!range) return;
  const node = range.startContainer;
  const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  const root = isPreview ? previewRef.current : blocksRef.current;
  if (!el || !root || !root.contains(el)) return;
  const blockEl = isPreview
    ? el.closest('[data-block-id]')
    : el.closest('.block__text[data-block-id]');
  if (!blockEl || !root.contains(blockEl)) return;
  const blockId = blockEl.getAttribute('data-block-id') ?? '';
  const block = blocks.find((b) => b.id === blockId);
  if (!block) return;
  const offset = textOffsetIn(blockEl as HTMLElement, range.startContainer, range.startOffset);
  const found = commentAtOffset(comments, blockId, offset, block.text ?? '');
  if (found) onSelectComment?.(found.id);
}

export interface CaptureSelectionDeps {
  blocks: Block[]; blocksRef: { current: HTMLDivElement | null };
  setSel: (sel: SelectionInline | null) => void;
  setLinkOpen: (open: boolean) => void; setLinkUrl: (url: string) => void;
}

export function captureSelection(deps: CaptureSelectionDeps) {
  const s = window.getSelection();
  if (!s || s.rangeCount === 0 || s.isCollapsed) {
    deps.setSel(null);
    return;
  }
  const range = s.getRangeAt(0);
  const quote = s.toString().replace(/\s+/g, ' ').trim();
  if (!quote) {
    deps.setSel(null);
    return;
  }
  const startNode = range.startContainer;
  const endNode = range.endContainer;
  const startEl = startNode.nodeType === 1 ? (startNode as HTMLElement) : startNode.parentElement;
  const endEl = endNode.nodeType === 1 ? (endNode as HTMLElement) : endNode.parentElement;
  const blockEl = startEl?.closest('.block__text[data-block-id]') as HTMLElement | null;
  const blockEnd = endEl?.closest('.block__text[data-block-id]') as HTMLElement | null;
  const root = deps.blocksRef.current;
  if (!blockEl || blockEl !== blockEnd || !root?.contains(blockEl)) {
    deps.setSel(null);
    return;
  }
  const blockId = blockEl.getAttribute('data-block-id') ?? '';
  const block = deps.blocks.find((b) => b.id === blockId);
  if (!block || !COMMENTABLE.includes(block.type)) {
    deps.setSel(null);
    return;
  }
  const rect = range.getBoundingClientRect();
  const width = window.innerWidth || 900;
  const x = Math.min(Math.max(rect.left + rect.width / 2, 240), width - 240);
  const y = Math.max(rect.top - 8, 56);
  const start = textOffsetIn(blockEl, range.startContainer, range.startOffset);
  const end = textOffsetIn(blockEl, range.endContainer, range.endOffset);
  deps.setLinkOpen(false);
  deps.setLinkUrl('');
  deps.setSel({ blockId, quote: quote.slice(0, 400), x, y, start, end });
}

export interface TextPatchResult {
  blockId: string; text: string; caret: number;
}

/** Markdown-ссылка [inner](url); возвращает новую строку блока и позицию курсора. */
export function buildLinkPatch(
  block: Block,
  sel: SelectionInline,
  linkUrl: string,
): TextPatchResult | null {
  if (!sel) return null;
  const raw = linkUrl.trim();
  if (!raw) return null;
  const url = /^(https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`;
  const text = block.text ?? '';
  const start = Math.max(0, Math.min(sel.start, text.length));
  const end = Math.max(start, Math.min(sel.end, text.length));
  const inner = text.slice(start, end) || raw;
  const ins = `[${inner}](${url})`;
  const nextText = text.slice(0, start) + ins + text.slice(end);
  return { blockId: block.id, text: nextText, caret: start + ins.length };
}

/** Оборачивает выделенный фрагмент markdown-разметкой (инлайн-форматирование). */
export function buildWrapPatch(
  block: Block,
  sel: SelectionInline,
  open: string,
  close: string,
): TextPatchResult | null {
  if (!sel) return null;
  const text = block.text ?? '';
  const start = Math.max(0, Math.min(sel.start, text.length));
  const end = Math.max(start, Math.min(sel.end, text.length));
  const inner = text.slice(start, end);
  if (!inner) return null;
  const nextText = text.slice(0, start) + open + inner + close + text.slice(end);
  return { blockId: block.id, text: nextText, caret: start + open.length + inner.length + close.length };
}


