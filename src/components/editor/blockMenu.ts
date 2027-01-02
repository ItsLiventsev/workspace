import { tr } from '../../core/i18n';
import type { Block, BlockType } from '../../core/types';
import { newId } from '../../core/ids';
import { EMPTY_SELECTION, selectSingle, type SelectionState } from '../../core/blockselection';
import type { CtxItem } from '../ContextMenu';

export interface BlockMenuDeps {
  blockMenu: { x: number; y: number; blockId: string } | null;
  blocks: Block[];
  blockSelection: SelectionState;
  clipBlocks: Block[];
  onAiBlock?: (text: string) => void;
  setBlockMenu: (next: null) => void;
  setColorPicker: (next: { x: number; y: number; ids: string[] } | null) => void;
  setBlockSel: (next: SelectionState) => void;
  setBlocks: (next: Block[]) => void;
  setRefPicker: (next: { blockId: string; mode: 'link' | 'transclusion' } | null) => void;
  setZoomId: (next: string | null) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  copyBlockSelection: () => unknown;
  cutBlockSelection: () => void;
  pasteBlockClipboard: () => unknown;
  requestBlockDelete: (ids: string[]) => void;
  moveBlockSelection: (dir: 'up' | 'down') => void;
  collapseBlockSelection: () => void;
  expandBlockSelection: () => void;
  openSnippets: (seed?: Block[]) => void;
  copySingleBlock: (block: Block) => void;
  cutSingleBlock: (block: Block) => void;
  pasteBlocksAfter: (block: Block) => void;
}

export function buildBlockMenuItems(deps: BlockMenuDeps): CtxItem[] {
  const {
    blockMenu,
    blocks,
    blockSelection,
    clipBlocks,
    onAiBlock,
    setBlockMenu,
    setColorPicker,
    setBlockSel,
    setBlocks,
    setRefPicker,
    setZoomId,
    updateBlock,
    copyBlockSelection,
    cutBlockSelection,
    pasteBlockClipboard,
    requestBlockDelete,
    moveBlockSelection,
    collapseBlockSelection,
    expandBlockSelection,
    openSnippets,
    copySingleBlock,
    cutSingleBlock,
    pasteBlocksAfter,
  } = deps;
  if (!blockMenu) return [];
  const idx = blocks.findIndex((b) => b.id === blockMenu.blockId);
  if (idx < 0) return [];
  const b = blocks[idx];
  const close = () => setBlockMenu(null);
  const menuPos = { x: blockMenu.x, y: blockMenu.y };

  // Правая кнопка на блоке из мультивыбора — групповые операции над выбранными.
  if (blockSelection.ids.length > 1 && blockSelection.ids.includes(b.id)) {
    const count = blockSelection.ids.length;
    return [
      {
        label: tr("Копировать выбранные ({0})", count),
        onClick: () => {
          copyBlockSelection();
          close();
        },
      },
      {
        label: tr("Вырезать выбранные ({0})", count),
        onClick: () => {
          cutBlockSelection();
          close();
        },
      },
      {
        label: tr("Вставить после выбранных"),
        disabled: !clipBlocks.length,
        onClick: () => {
          pasteBlockClipboard();
          close();
        },
      },
      {
        label: tr("Удалить выбранные ({0})", count),
        danger: true,
        onClick: () => {
          requestBlockDelete(blockSelection.ids);
          close();
        },
      },
      {
        label: tr("Цвет фона и текста…"),
        onClick: () => {
          setColorPicker({ x: menuPos.x, y: menuPos.y, ids: [...blockSelection.ids] });
          close();
        },
      },
      {
        label: tr("Переместить выбранные вверх"),
        onClick: () => {
          moveBlockSelection('up');
          close();
        },
      },
      {
        label: tr("Переместить выбранные вниз"),
        onClick: () => {
          moveBlockSelection('down');
          close();
        },
      },
      {
        label: tr("Свернуть выбранные"),
        onClick: () => {
          collapseBlockSelection();
          close();
        },
      },
      {
        label: tr("Развернуть выбранные"),
        onClick: () => {
          expandBlockSelection();
          close();
        },
      },
      {
        label: tr("Сохранить выбранные как сниппет ({0})", count),
        onClick: () => {
          const selected = blocks.filter((x) => blockSelection.ids.includes(x.id));
          openSnippets(selected);
          close();
        },
      },
      {
        label: tr("Снять выделение"),
        onClick: () => {
          setBlockSel(EMPTY_SELECTION);
          close();
        },
      },
    ];
  }

  const items: CtxItem[] = [
    {
      label: tr("Копировать блок"),
      onClick: () => {
        copySingleBlock(b);
        close();
      },
    },
    {
      label: tr("Вырезать блок"),
      onClick: () => {
        cutSingleBlock(b);
        close();
      },
    },
    {
      label: tr("Вставить после блока"),
      disabled: !clipBlocks.length,
      onClick: () => {
        pasteBlocksAfter(b);
        close();
      },
    },
    {
      label: tr("Сохранить как сниппет…"),
      onClick: () => {
        openSnippets([b]);
        close();
      },
    },
    {
      label: tr("Дублировать блок"),
      onClick: () => {
        const copy: Block = {
          ...b,
          id: newId(),
          ...(b.type === 'canvas' ? { sketchFile: undefined } : {}),
        };
        setBlocks([...blocks.slice(0, idx + 1), copy, ...blocks.slice(idx + 1)]);
        close();
      },
    },
    {
      label: tr("Удалить блок"),
      danger: true,
      onClick: () => {
        requestBlockDelete([b.id]);
        close();
      },
    },
    {
      label: tr("Цвет фона и текста…"),
      onClick: () => {
        setColorPicker({ x: menuPos.x, y: menuPos.y, ids: [b.id] });
        close();
      },
    },
    {
      label: tr("Переместить вверх"),
      disabled: idx === 0,
      onClick: () => {
        if (idx === 0) return;
        const next = [...blocks];
        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
        setBlocks(next);
        close();
      },
    },
    {
      label: tr("Переместить вниз"),
      disabled: idx === blocks.length - 1,
      onClick: () => {
        if (idx >= blocks.length - 1) return;
        const next = [...blocks];
        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
        setBlocks(next);
        close();
      },
    },
    {
      label: tr("Вставить ссылку на блок…"),
      onClick: () => {
        setRefPicker({ blockId: b.id, mode: 'link' });
        close();
      },
    },
    {
      label: tr("Вставить трансклюзию блока…"),
      onClick: () => {
        setRefPicker({ blockId: b.id, mode: 'transclusion' });
        close();
      },
    },
    {
      label: tr("Сфокусироваться на блоке"),
      onClick: () => {
        setBlockSel(selectSingle(blocks, b.id));
        setZoomId(b.id);
        close();
      },
    },
  ];
  if (onAiBlock) {
    items.unshift({
      label: tr("ИИ: обработать блок"),
      disabled: !(b.text ?? '').trim(),
      onClick: () => {
        onAiBlock(b.text ?? '');
        close();
      },
    });
  }
  const converts: { type: BlockType; label: string }[] = [
    { type: 'p', label: tr("Текст") },
    { type: 'h1', label: tr("Заголовок 1") },
    { type: 'h2', label: tr("Заголовок 2") },
    { type: 'h3', label: tr("Заголовок 3") },
    { type: 'bullets', label: tr("Список") },
    { type: 'todo', label: tr("Задача") },
    { type: 'quote', label: tr("Цитата") },
    { type: 'callout', label: tr("Заметка (callout)") },
    { type: 'code', label: tr("Код") },
  ];
  const convertible =
    b.type !== 'canvas' &&
    b.type !== 'image' &&
    b.type !== 'pdf' &&
    b.type !== 'db' &&
    b.type !== 'table' &&
    b.type !== 'divider' &&
    b.type !== 'mermaid';
  if (convertible) {
    for (const c of converts) {
      if (c.type === b.type) continue;
      items.push({
        label: `→ ${c.label}`,
        onClick: () => {
          updateBlock(b.id, { type: c.type });
          close();
        },
      });
    }
  }
  return items;
}
