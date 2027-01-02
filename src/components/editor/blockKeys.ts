import type { JSX } from 'preact';
import type { Block, BlockType } from '../../core/types';
import {
  EMPTY_SELECTION,
  handleBackspace,
  handleEnter,
  type SelectionState,
} from '../../core/blockselection';
import { filterMenu, type MenuItem } from './editorMenu';
import { codeKeyEdit } from './codeKeyEdit';
import {
  caretOffset,
  selectionOffsets,
  type MenuState,
  type PendingFocus,
  type SuggestItem,
  type SuggestState,
} from './editorDom';

export interface BlockKeyDeps {
  blocks: Block[]; blockSelection: SelectionState;
  suggest: SuggestState | null; menu: MenuState; extraMenuItems: MenuItem[];
  updateBlock: (id: string, patch: Partial<Block>) => void;
  setBlocks: (next: Block[]) => void;
  setPending: (pending: PendingFocus) => void;
  setBlockSel: (sel: SelectionState) => void;
  setMenu: (value: MenuState | ((prev: MenuState) => MenuState)) => void;
  setSuggest: (value: SuggestState | null | ((prev: SuggestState | null) => SuggestState | null)) => void;
  pastePlainRef: { current: boolean };
  suggestItems: (s: SuggestState) => SuggestItem[];
  pickSuggest: (block: Block, item: SuggestItem) => void;
  pickMenu: (block: Block, item: MenuItem) => void;
}

export function handleBlockKeyDown(
  deps: BlockKeyDeps,
  block: Block,
  index: number,
  e: JSX.TargetedKeyboardEvent<HTMLDivElement>,
) {
  const {
    blocks, blockSelection, suggest, menu, extraMenuItems, updateBlock,
    setBlocks, setPending, setBlockSel, setMenu, setSuggest, pastePlainRef,
    suggestItems, pickSuggest, pickMenu,
  } = deps;
  // Ctrl+Shift+V — «вставить как текст»: помечаем для ближайшего события paste.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
    pastePlainRef.current = true;
    window.setTimeout(() => {
      pastePlainRef.current = false;
    }, 800);
  }
  if (suggest && suggest.blockId === block.id) {
    const items = suggestItems(suggest);
    if (e.key === 'Escape') {
      e.preventDefault();
      setSuggest(null);
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
      e.preventDefault();
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      setSuggest({ ...suggest, active: (suggest.active + dir + items.length) % items.length });
      return;
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && items.length) {
      e.preventDefault();
      const choice = items[Math.min(suggest.active, items.length - 1)];
      if (choice) pickSuggest(block, choice);
      return;
    }
  }

  if (menu && menu.blockId === block.id) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setMenu(null);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const len = Math.max(1, filterMenu(menu.query, extraMenuItems).length);
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      setMenu({ ...menu, active: (menu.active + dir + len) % len });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const filtered = filterMenu(menu.query, extraMenuItems);
      const choice = filtered[menu.active] ?? filtered[0];
      if (choice) pickMenu(block, choice);
      return;
    }
  }

  // Блок кода: Tab/Shift+Tab, Enter с отступом, автопары, пропуск закрывающих.
  if (block.type === 'code') {
    const el = e.currentTarget;
    const { start, end } = selectionOffsets(el);
    const res = codeKeyEdit({
      key: e.key,
      text: block.text ?? '',
      start,
      end,
      shift: e.shiftKey,
      ctrl: e.ctrlKey,
      meta: e.metaKey,
      alt: e.altKey,
      composing: e.isComposing,
    });
    if (res) {
      e.preventDefault();
      if (res.kind === 'edit') {
        updateBlock(block.id, { text: res.text });
        setPending({ id: block.id, at: 'end', offset: res.caret });
      } else if (res.kind === 'move') {
        setPending({ id: block.id, at: 'end', offset: res.caret });
      }
      return;
    }
  }

  if (e.key === 'Enter' && !e.shiftKey && block.type !== 'code') {
    e.preventDefault();
    const offset = caretOffset(e.currentTarget);
    const res = handleEnter(blocks, block.id, offset);
    if (!res.handled) return;
    let nextBlocks = res.blocks;
    // Цитата/callout: правая часть после разделения становится обычным абзацем (как раньше).
    if ((block.type === 'quote' || block.type === 'callout') && res.caret && res.caret.blockId !== block.id) {
      const rightId = res.caret.blockId;
      nextBlocks = nextBlocks.map((b) =>
        b.id === rightId ? { ...b, type: 'p' as BlockType } : b,
      );
    }
    setBlocks(nextBlocks);
    setBlockSel(EMPTY_SELECTION);
    if (res.caret) setPending({ id: res.caret.blockId, at: 'start', offset: res.caret.offset });
    return;
  }

  if (e.key === 'Backspace') {
    // В режиме мультивыбора Backspace удаляет выбранные блоки (обрабатывается ниже, на window).
    if (blockSelection.ids.length > 0) return;
    const { start, end } = selectionOffsets(e.currentTarget);
    if (start === 0 && end === 0) {
      const res = handleBackspace(blocks, block.id, 0);
      if (res.handled) {
        e.preventDefault();
        setBlocks(res.blocks);
        setBlockSel(EMPTY_SELECTION);
        if (res.caret) setPending({ id: res.caret.blockId, at: 'end', offset: res.caret.offset });
        return;
      }
    }
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    const cur = block.indent ?? 0;
    const next = e.shiftKey ? Math.max(0, cur - 1) : Math.min(6, cur + 1);
    updateBlock(block.id, { indent: next });
  }
}
