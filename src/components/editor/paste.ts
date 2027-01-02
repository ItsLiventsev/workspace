import type { JSX } from 'preact';
import type { Block } from '../../core/types';
import { createBlock } from '../../core/blocks';
import { parseMarkdown } from '../../core/md';
import { smartPasteToBlocks } from '../../core/smartpaste';
import {
  EMPTY_SELECTION,
  pasteBlocks,
  type SelectionState,
} from '../../core/blockselection';
import { selectionOffsets, type PendingFocus } from './editorDom';

export interface BlockPasteDeps {
  blocks: Block[];
  setBlocks: (next: Block[]) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  setPending: (pending: PendingFocus) => void;
  setBlockSel: (sel: SelectionState) => void;
  onStoreAsset?: (dataUrl: string) => Promise<string | null>;
  pastePlainRef: { current: boolean };
}

/** Вставляет изображение или PDF из файла; вложение выносится в assets/ при возможности. */
export function insertFileBlock(deps: BlockPasteDeps, file: File, afterIndex: number) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  const isImage = file.type.startsWith('image/');
  if (!isPdf && !isImage) return;
  const reader = new FileReader();
  reader.onload = () => {
    const src = String(reader.result ?? '');
    if (!src) return;
    const finish = (srcAsset?: string | null) => {
      const blk: Block = {
        ...createBlock(isPdf ? 'pdf' : 'image'),
        src,
        caption: file.name || '',
        ...(srcAsset ? { srcAsset } : {}),
      };
      deps.setBlocks([
        ...deps.blocks.slice(0, afterIndex + 1),
        blk,
        ...deps.blocks.slice(afterIndex + 1),
      ]);
    };
    if (deps.onStoreAsset) {
      void deps
        .onStoreAsset(src)
        .then((ref) => finish(ref))
        .catch(() => finish(null));
    } else {
      finish(null);
    }
  };
  reader.readAsDataURL(file);
}

/** Вставка обычного текста в текущую позицию contenteditable (Ctrl+Shift+V и блок кода). */
function pastePlainAtSelection(
  deps: BlockPasteDeps,
  block: Block,
  el: HTMLElement,
  text: string,
) {
  const current = block.text ?? '';
  const { start, end } = selectionOffsets(el);
  const from = Math.min(start, current.length);
  const to = Math.min(Math.max(end, from), current.length);
  const pasted = text.replace(/\r\n?/g, '\n');
  deps.updateBlock(block.id, { text: current.slice(0, from) + pasted + current.slice(to) });
  deps.setPending({ id: block.id, at: 'end', offset: from + pasted.length });
}

export function handleBlockPaste(
  deps: BlockPasteDeps,
  block: Block,
  index: number,
  e: JSX.TargetedClipboardEvent<HTMLDivElement>,
) {
  const { blocks, setBlocks } = deps;
  const files = Array.from(e.clipboardData?.files ?? []);
  const attFile = files.find(
    (f) =>
      f.type.startsWith('image/') ||
      f.type === 'application/pdf' ||
      /\.pdf$/i.test(f.name || ''),
  );
  if (attFile) {
    e.preventDefault();
    insertFileBlock(deps, attFile, index);
    return;
  }
  const cd = e.clipboardData;
  const plain = cd?.getData('text/plain') ?? '';
  const html = cd?.getData('text/html') ?? '';
  if (block.type === 'code') {
    // В блок кода многострочный текст вставляем как код в текущую позицию,
    // не разбирая его на markdown-блоки.
    if (!plain) return;
    e.preventDefault();
    pastePlainAtSelection(deps, block, e.currentTarget, plain);
    return;
  }
  // Ctrl+Shift+V — «вставить как текст»: без разбора HTML/таблиц/markdown.
  const pasteShift = (e as unknown as { shiftKey?: boolean }).shiftKey === true;
  const asPlain = pasteShift || deps.pastePlainRef.current;
  deps.pastePlainRef.current = false;
  if (asPlain) {
    if (!plain) return;
    e.preventDefault();
    pastePlainAtSelection(deps, block, e.currentTarget, plain);
    return;
  }
  if (!plain && !html) return;

  type SmartResult = ReturnType<typeof smartPasteToBlocks>;
  const tryDetect = (text: string, mime: string): SmartResult | null => {
    if (!text) return null;
    const res = smartPasteToBlocks(text, { mime });
    return res.blocks.length && res.kind !== 'empty' ? res : null;
  };

  // 1) Явные форматы из text/plain (URL, JSON, TSV/CSV, data-картинка) — приоритетнее HTML.
  let smart: SmartResult | null = null;
  if (plain) {
    const p = tryDetect(plain, '');
    if (p && (p.kind === 'url' || p.kind === 'json' || p.kind === 'table' || p.kind === 'image')) {
      smart = p;
    }
  }
  // 2) Богатый HTML → Markdown.
  if (!smart && html) smart = tryDetect(html, 'text/html');
  // 3) Обычный текст (markdown или строки).
  if (!smart && plain) smart = tryDetect(plain, '');

  if (!smart) {
    // Прежнее поведение: одиночная строка — стандартная вставка, многострочный markdown — блоками.
    if (!plain.includes('\n')) return;
    e.preventDefault();
    const parsed = parseMarkdown(plain);
    if (!parsed.length) return;
    const keepCurrent = (block.text ?? '').trim() !== '';
    const next = [
      ...blocks.slice(0, index),
      ...(keepCurrent ? [block] : []),
      ...parsed,
      ...blocks.slice(index + 1),
    ];
    setBlocks(next);
    const last = parsed[parsed.length - 1];
    deps.setPending({ id: last.id, at: 'end' });
    return;
  }

  const first = smart.blocks[0];
  const blockLevelKind = ['url', 'json', 'table', 'image'].includes(smart.kind);

  // Одиночный простой абзац (HTML→Markdown-строка, markdown-строка) — вставляем инлайн в позицию курсора.
  if (
    !blockLevelKind &&
    smart.blocks.length === 1 &&
    first.type === 'p' &&
    !first.text.includes('\n')
  ) {
    if (smart.kind === 'text' && plain && !plain.includes('\n')) return; // как раньше: обычный текст
    if (smart.kind === 'html' && plain && first.text.trim() === plain.trim()) return; // простой текстовый HTML
    e.preventDefault();
    pastePlainAtSelection(deps, block, e.currentTarget, first.text);
    return;
  }

  // Блочная вставка через pasteBlocks: пустой абзац заменяется, иначе блоки вставляются после текущего.
  e.preventDefault();
  const currentEmpty = block.type === 'p' && (block.text ?? '').trim() === '';
  const base = currentEmpty
    ? [...blocks.slice(0, index), ...blocks.slice(index + 1)]
    : blocks;
  const insertIndex = currentEmpty ? index : index + 1;
  const res = pasteBlocks(base, smart.blocks, { index: insertIndex, select: false });
  setBlocks(res.blocks);
  deps.setBlockSel(EMPTY_SELECTION);
  if (res.caret) {
    deps.setPending({ id: res.caret.blockId, at: 'end', offset: res.caret.offset });
  }
}
