import type { Block, BlockType, Page } from '../../core/types';
import { selectRange } from '../../core/blockselection';
import { readBoolPref, writeBoolPref } from './codeKeyEdit';
import { FALLBACK_VIEWPORT_HEIGHT, VIRTUAL_THRESHOLD } from '../../core/blockVirtual';
import type { MenuState, PendingFocus } from './editorDom';

/** Собирает id открытых всплывающих слоёв, которые нужно держать в окне виртуализации. */
export function collectVirtInclude(
  pending: PendingFocus,
  menu: MenuState,
  suggest: { blockId: string } | null,
  sel: { blockId: string } | null,
  composer: { blockId: string } | null,
  blockMenu: { blockId: string } | null,
  focusedBlockId: string | null,
  scrollTargetId: string | null,
): string[] {
  return [
    pending?.id,
    menu?.blockId,
    suggest?.blockId,
    sel?.blockId,
    composer?.blockId,
    blockMenu?.blockId,
    focusedBlockId,
    scrollTargetId,
  ].filter((x): x is string => typeof x === 'string' && x.length > 0);
}

export function virtIncludeKey(ids: string[]): string {
  return ids.join('|');
}

export function isVirtualActive(blocks: Block[], preview: boolean, zoomedId: string | null): boolean {
  return blocks.length >= VIRTUAL_THRESHOLD && !preview && !zoomedId;
}

export function virtualPadHeight(pad: number): string {
  return `${Math.max(0, Math.round(pad))}px`;
}

export function fallbackViewportHeight(): number {
  return FALLBACK_VIEWPORT_HEIGHT;
}

/** Расширяет/сужает диапазон выделения от якоря (Shift+↑/↓). */
export function computeExtendedSelection(
  blocks: Block[],
  blockSelection: { ids: string[]; anchor: string | null },
  dir: 1 | -1,
) {
  if (!blocks.length) return null;
  const anchorId = blockSelection.anchor ?? blockSelection.ids[0] ?? null;
  if (!anchorId) return null;
  const anchorIdx = blocks.findIndex((b) => b.id === anchorId);
  if (anchorIdx < 0) return null;
  const ids = blockSelection.ids;
  let farId = anchorId;
  if (ids.length > 1) {
    if (ids[0] === anchorId) farId = ids[ids.length - 1];
    else if (ids[ids.length - 1] === anchorId) farId = ids[0];
    else farId = dir > 0 ? ids[ids.length - 1] : ids[0];
  }
  const farIdx = blocks.findIndex((b) => b.id === farId);
  const nextIdx = Math.max(0, Math.min(blocks.length - 1, (farIdx < 0 ? anchorIdx : farIdx) + dir));
  return selectRange(blocks, anchorId, blocks[nextIdx].id);
}

/** Переносит блок при drop; возвращает новый массив или null, если перенос не нужен. */
export function moveBlockOnDrop(
  blocks: Block[],
  sourceId: string | null,
  targetId: string,
): Block[] | null {
  if (!sourceId || sourceId === targetId) return null;
  const from = blocks.findIndex((b) => b.id === sourceId);
  const to = blocks.findIndex((b) => b.id === targetId);
  if (from < 0 || to < 0) return null;
  const next = [...blocks];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function findDropAttachment(files: File[]): File | undefined {
  return files.find(
    (f) =>
      f.type.startsWith('image/') ||
      f.type === 'application/pdf' ||
      /\.pdf$/i.test(f.name || ''),
  );
}

export function findDblClickInsertIndex(
  container: HTMLElement,
  blocks: Block[],
  clientY: number,
  virtualActive: boolean,
  virtStart: number,
): number {
  let idx = blocks.length;
  const rows = container.querySelectorAll<HTMLElement>('.block');
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i].getBoundingClientRect();
    if (clientY < r.bottom) {
      const rowId = rows[i].getAttribute('data-block-id');
      const real = rowId ? blocks.findIndex((b) => b.id === rowId) : -1;
      idx = real >= 0 ? real : virtualActive ? virtStart + i : i;
      break;
    }
  }
  return idx;
}

export function isBlockSelectionTrivial(selected: Block[]): boolean {
  return (
    selected.length === 1 &&
    selected[0].type === 'p' &&
    (selected[0].text ?? '').trim() === ''
  );
}

export function readCodePref(key: string, fallback: boolean): boolean {
  return readBoolPref(key, fallback);
}

export function toggleBoolPref(key: string, current: boolean): boolean {
  const next = !current;
  writeBoolPref(key, next);
  return next;
}

export function refMarkerFor(
  target: { page: Page; block: Block },
  page: Page,
  mode: 'link' | 'transclusion',
): string {
  const samePage = (target.page.fileName ?? target.page.id) === (page.fileName ?? page.id);
  const refId = samePage
    ? target.block.id
    : `${target.page.fileName ?? target.page.id}#${target.block.id}`;
  return `${mode === 'transclusion' ? '!' : ''}((${refId}))`;
}

export const INLINE_REF_TYPES: ReadonlySet<BlockType> = new Set<BlockType>([
  'p',
  'h1',
  'h2',
  'h3',
  'bullets',
  'ordered',
  'todo',
  'quote',
  'callout',
  'toggle',
]);
