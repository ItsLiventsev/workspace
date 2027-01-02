import { tr } from '../../core/i18n';
import type { Block, Page } from '../../core/types';
import { keyOf } from '../../core/pages';
import {
  collectTagIndex,
  suggestTags,
} from '../../core/tagSync';
import {
  detectSuggest,
  type MenuState,
  type PendingFocus,
  type SuggestItem,
  type SuggestState,
} from './editorDom';
import { matchMarkdownShortcut } from '../../core/blocks';
import { createBlock } from '../../core/blocks';

export interface SuggestListDeps {
  page: Page;
  pages?: Page[];
}

export function buildSuggestItems({ page, pages }: SuggestListDeps, s: SuggestState): SuggestItem[] {
  const q = s.query.trim().toLowerCase();
  if (s.kind === 'tag') {
    const list = [page, ...(pages ?? []).filter((p) => keyOf(p) !== keyOf(page))];
    return suggestTags(collectTagIndex(list), s.query, [], 8).map((t) => ({
      label: `#${t.tag}`,
      ...(t.count > 1 ? { hint: tr("{0} стр.", t.count) } : {}),
      value: t.tag,
    }));
  }
  const list = (pages ?? []).filter(
    (p) => (p.title || tr("Без названия")).toLowerCase().includes(q),
  );
  const items: SuggestItem[] = list
    .slice(0, 8)
    .map((p) => ({
      label: p.title || tr("Без названия"),
      hint: tr("страница"),
      value: p.title || tr("Без названия"),
    }));
  const query = s.query.trim();
  if (query && !list.some((p) => (p.title ?? '').trim().toLowerCase() === query.toLowerCase())) {
    items.push({ label: tr("Создать «{0}»", query), hint: tr("новая страница"), value: query });
  }
  return items;
}

export interface SuggestPickDeps {
  suggest: SuggestState | null;
  setSuggest: (value: SuggestState | null) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  setPending: (pending: PendingFocus) => void;
}

export function applySuggestPick(block: Block, item: SuggestItem, deps: SuggestPickDeps): void {
  const s = deps.suggest;
  if (!s) return;
  const text = block.text ?? '';
  const insertion =
    s.kind === 'tag'
      ? `#${item.value.replace(/\s+/g, '-')} `
      : `[[${item.value}]]${s.kind === 'page' ? ' ' : ''}`;
  const nextText = text.slice(0, s.start) + insertion + text.slice(s.end);
  deps.setSuggest(null);
  deps.updateBlock(block.id, { text: nextText });
  deps.setPending({ id: block.id, at: 'end', offset: s.start + insertion.length });
}

export interface InputDeps {
  blocks: Block[];
  menu: MenuState;
  suggest: SuggestState | null;
  setMenu: (value: MenuState | ((prev: MenuState) => MenuState)) => void;
  setSuggest: (value: SuggestState | null | ((prev: SuggestState | null) => SuggestState | null)) => void;
  setBlocks: (next: Block[]) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  setPending: (pending: PendingFocus) => void;
}

export function isSlashText(text: string, block: Block): boolean {
  return block.type !== 'code' && text.startsWith('/') && !text.includes('\n');
}

export function handleInputText(
  block: Block,
  text: string,
  caret: number,
  deps: InputDeps,
): void {
  const { blocks, menu, suggest, setMenu, setSuggest, setBlocks, updateBlock, setPending } = deps;
  if (isSlashText(text, block)) {
    setMenu({ blockId: block.id, query: text.slice(1).toLowerCase(), active: 0 });
    setSuggest(null);
    updateBlock(block.id, { text });
    return;
  }
  if (menu && menu.blockId === block.id) setMenu(null);

  if (block.type !== 'code') {
    const s = detectSuggest(text, caret);
    if (s) {
      setSuggest({ blockId: block.id, ...s, active: 0 });
    } else if (suggest && suggest.blockId === block.id) {
      setSuggest(null);
    }
  } else if (suggest && suggest.blockId === block.id) {
    setSuggest(null);
  }

  if (block.type === 'p') {
    const sc = matchMarkdownShortcut(text);
    if (sc) {
      if (sc.type === 'divider') {
        const idx = blocks.findIndex((b) => b.id === block.id);
        const after = createBlock('p');
        setBlocks([
          ...blocks.slice(0, idx),
          { ...block, type: 'divider', text: '' },
          after,
          ...blocks.slice(idx + 1),
        ]);
        setPending({ id: after.id, at: 'start' });
        return;
      }
      setSuggest(null);
      updateBlock(block.id, { type: sc.type, text: sc.text });
      return;
    }
  }

  updateBlock(block.id, { text });
}
