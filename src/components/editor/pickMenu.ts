import { tr } from '../../core/i18n';
import type { Block, BlockType, Page } from '../../core/types';
import { createBlock } from '../../core/blocks';
import { createSketch } from '../../core/sketch';
import { createColumnsModel, serializeColumns } from '../../core/columns';
import { createDatabase, serializeDatabase } from '../../core/db2ui';
import { renderSnippet, type Snippet } from '../../core/snippets';
import {
  KNOWN_BLOCK_TYPES,
  TABLE_DEFAULT,
  THIN_BLOCKS,
  type MenuItem,
  type MenuType,
} from './editorMenu';
import type { PendingFocus } from './editorDom';

export interface PickMenuDeps {
  blocks: Block[];
  page: Page;
  activeSnippets: Snippet[];
  setMenu: (next: null) => void;
  setBlocks: (next: Block[]) => void;
  setPending: (next: PendingFocus) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  onToast?: (text: string, kind?: 'info' | 'success' | 'error') => void;
}

export function pickMenuForBlock(deps: PickMenuDeps, block: Block, item: MenuItem): void {
  const { blocks, page, activeSnippets, setMenu, setBlocks, setPending, updateBlock, onToast } = deps;
  setMenu(null);
  const idx = blocks.findIndex((b) => b.id === block.id);
  let type: MenuType = item.type;

  // Пункт сниппета: заменить блок на развёрнутые блоки сниппета.
  if (typeof type === 'string' && type.startsWith('snippet:')) {
    const sn = activeSnippets.find((s) => `snippet:${s.id}` === type);
    if (!sn) return;
    const rendered = renderSnippet(sn, { now: new Date(), title: page.title, vars: {} });
    if (rendered.length === 0) return;
    const next = [...blocks.slice(0, Math.max(0, idx)), ...rendered, ...blocks.slice(Math.max(0, idx) + 1)];
    setBlocks(next);
    const last = rendered[rendered.length - 1];
    setPending({ id: last.id, at: 'end' });
    onToast?.(tr("Сниппет «{0}» вставлен", sn.name), 'success');
    return;
  }

  // Пункт плагина: создать блок запрошенного типа либо абзац-заглушку.
  if (typeof type === 'string' && type.startsWith('plugin:')) {
    const requested = (item.pluginBlockType ?? '').trim();
    if (requested && KNOWN_BLOCK_TYPES.has(requested)) {
      type = requested as MenuType;
    } else {
      updateBlock(block.id, { type: 'p', text: '', caption: undefined, src: undefined });
      const who = item.pluginId ? tr(" плагина {0}", item.pluginId) : '';
      onToast?.(
        requested
          ? tr("Тип блока «{0}»{1} пока не поддерживается — вставлен абзац", requested, who)
          : tr("Пункт плагина{0}: «{1}» — вставлен абзац", who, item.label),
        'info',
      );
      setPending({ id: block.id, at: 'end' });
      return;
    }
  }

  if (type === 'action:date' || type === 'action:time' || type === 'action:datetime') {
    const now = new Date();
    const date = now.toLocaleDateString('ru-RU');
    const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const value =
      type === 'action:date' ? date : type === 'action:time' ? time : `${date} ${time}`;
    updateBlock(block.id, { type: 'p', text: value });
    setPending({ id: block.id, at: 'end' });
    return;
  }

  if (type === 'columns-2' || type === 'columns-3' || type === 'columns-4' || type === 'columns') {
    const n = type === 'columns-2' ? 2 : type === 'columns-3' ? 3 : type === 'columns-4' ? 4 : 2;
    updateBlock(block.id, {
      type: 'columns',
      text: serializeColumns(createColumnsModel(n)),
      caption: undefined,
    });
    return;
  }

  const calloutVariant: string | undefined =
    type === 'callout-warning'
      ? 'warning'
      : type === 'callout-tip'
        ? 'tip'
        : type === 'callout'
          ? 'note'
          : undefined;
  const realType: BlockType =
    type === 'callout-warning' || type === 'callout-tip' ? 'callout' : (type as BlockType);

  if (realType === 'table') {
    updateBlock(block.id, { type: realType, text: TABLE_DEFAULT, caption: undefined });
    return;
  }
  if (realType === 'db') {
    updateBlock(block.id, {
      type: realType,
      text: serializeDatabase(createDatabase()),
      caption: undefined,
    });
    return;
  }
  if (realType === 'mermaid') {
    updateBlock(block.id, {
      type: realType,
      text: tr("graph TD\n  A[Начало] --> B[Конец]"),
      caption: undefined,
    });
    return;
  }
  if (realType === 'math') {
    updateBlock(block.id, { type: realType, text: 'x^2 + y^2 = z^2', caption: undefined });
    return;
  }
  if (realType === 'metric') {
    updateBlock(block.id, {
      type: realType,
      text: tr("{\"title\":\"Загрузка\",\"value\":42,\"unit\":\"%\",\"history\":[12,18,15,24,31,28,42]}"),
      caption: undefined,
    });
    return;
  }
  if (realType === 'toggle') {
    updateBlock(block.id, { type: realType, text: '', caption: tr("Подробнее") });
    return;
  }
  if (realType === 'children' || realType === 'pagebreak' || realType === 'tags') {
    updateBlock(block.id, { type: realType, text: '', caption: undefined });
    return;
  }
  if (realType === 'audio' || realType === 'video' || realType === 'link') {
    updateBlock(block.id, { type: realType, text: '', src: '', caption: undefined });
    return;
  }
  if (THIN_BLOCKS.includes(realType)) {
    const after = createBlock('p');
    const converted: Block = {
      ...block,
      type: realType,
      text: '',
      caption: undefined,
      ...(realType === 'canvas' ? { sketch: block.sketch ?? createSketch() } : {}),
    };
    setBlocks([
      ...blocks.slice(0, idx),
      converted,
      after,
      ...blocks.slice(idx + 1),
    ]);
    setPending({ id: after.id, at: 'start' });
    return;
  }
  updateBlock(block.id, { type: realType, text: '', caption: calloutVariant });
  setPending({ id: block.id, at: 'end' });
}
