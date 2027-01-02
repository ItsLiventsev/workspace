import type { JSX } from 'preact';
import { tr } from '../../core/i18n';
import type { Block, BlockType, Page } from '../../core/types';
import { createSketch } from '../../core/sketch';
import { renderPageHtml } from '../../core/render';
import { shouldRenderRich } from '../../core/wysiwyg';
import { keyOf } from '../../core/pages';
import {
  EMPTY_SELECTION, selectRange, selectSingle, toggleSelect, type SelectionState,
} from '../../core/blockselection';
import {
  blockExcerpt, buildTransclusionTree, parseBlockRefs, resolveBlockRef,
  transclusionText, type ResolvedBlockRef,
} from '../../core/blockRefs';
import {
  createDatabase, parseBaseEmbed, parseDatabase, serializeDatabase,
} from '../../core/db2ui';
import { renderBaseEmbedHtml } from '../../core/baseEmbed';
import { collectRelatedTables } from '../../core/dbLinks';
import type { DatabaseBlockProps } from '../DatabaseBlock';
import type { MermaidBlockProps } from '../MermaidBlock';
import type { TableBlockProps } from '../TableBlock';
import { lazyWhen } from '../Lazy';
import { Icon } from '../Icon';
import { EMBED_FULL_RE, findPageByTitle } from '../../core/wiki';
import { buildPageVars } from '../../core/live';
import { blockColorStyle } from '../../core/blockColors';
import { CUSTOM_BLOCKS, THIN_BLOCKS, type MenuItem } from './editorMenu';
import type { MenuState, SuggestItem, SuggestState } from './editorDom';
import { CodeBlock } from './CodeBlock';
import { EditableBlock } from './EditableBlock';
import { SlashMenu } from './SlashMenu';
import {
  ChildrenBlock, ColumnsBlock, MathBlock, MediaBlock, MetricBlock, TagsBlock, ToggleBlock,
} from './blockViews';
import type { SketchCanvasProps } from '../SketchCanvas';

const DatabaseBlock = lazyWhen<DatabaseBlockProps>(
  () => import('../DatabaseBlock'),
  'DatabaseBlock',
);
const MermaidBlock = lazyWhen<MermaidBlockProps>(
  () => import('../MermaidBlock'),
  'MermaidBlock',
);
const TableBlock = lazyWhen<TableBlockProps>(
  () => import('../TableBlock'),
  'TableBlock',
);
const SketchCanvas = lazyWhen<SketchCanvasProps>(
  () => import('../SketchCanvas'),
  'SketchCanvas',
);

export function headingLevel(t: BlockType): number {
  return t === 'h1' ? 1 : t === 'h2' ? 2 : t === 'h3' ? 3 : 0;
}

export function computeOrderedNumbers(blocks: Block[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let orderedCounter = 0;
  for (const b of blocks) {
    if (b.type === 'ordered') {
      orderedCounter += 1;
      numbers.set(b.id, orderedCounter);
    } else {
      orderedCounter = 0;
    }
  }
  return numbers;
}

// Сворачиваемые разделы: скрываем блоки под свёрнутым заголовком до следующего заголовка.
export function computeHiddenIds(blocks: Block[], collapsed: Set<string>): Set<string> {
  const hiddenIds = new Set<string>();
  let hideLevel = 0;
  for (const b of blocks) {
    const lvl = headingLevel(b.type);
    if (hideLevel) {
      if (lvl && lvl <= hideLevel) hideLevel = 0;
      else {
        hiddenIds.add(b.id);
        continue;
      }
    }
    if (lvl && collapsed.has(b.id)) hideLevel = lvl;
  }
  return hiddenIds;
}

export interface BlockRowContext {
  page: Page; pages?: Page[]; baseFiles?: Record<string, string>; refPages: Page[];
  relatedTables: ReturnType<typeof collectRelatedTables>;
  pageVars: ReturnType<typeof buildPageVars>;
  blocks: Block[]; blockSelection: SelectionState; collapsed: Set<string>;
  wysiwyg: boolean; focusedBlockId: string | null; dragId: string | null; preview: boolean;
  menu: MenuState; suggest: SuggestState | null; extraMenuItems: MenuItem[];
  numbers: Map<string, number>; codeWrap: boolean; codeNumbers: boolean;
  onOpenPage?: (p: Page) => void; onTagClick?: (tag: string) => void;
  onToast?: (text: string, kind?: 'info' | 'success' | 'error') => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  setBlockSel: (updater: SelectionState | ((prev: SelectionState) => SelectionState)) => void;
  setBlockMenu: (value: { x: number; y: number; blockId: string } | null) => void;
  setDragId: (value: string | null) => void;
  setMenu: (value: MenuState | ((prev: MenuState) => MenuState)) => void;
  dropOn: (targetId: string, e: JSX.TargetedDragEvent<HTMLDivElement>) => void;
  handleInput: (block: Block, text: string, caret: number) => void;
  handleKeyDown: (block: Block, index: number, e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => void;
  handlePaste: (block: Block, index: number, e: JSX.TargetedClipboardEvent<HTMLDivElement>) => void;
  pickMenu: (block: Block, item: MenuItem) => void;
  pickSuggest: (block: Block, item: SuggestItem) => void;
  suggestItems: (s: SuggestState) => SuggestItem[];
  handleRefClick: (r: ResolvedBlockRef) => void;
  toggleFold: (id: string) => void;
  toggleCodeWrap: () => void; toggleCodeNumbers: () => void;
}

export function BlockRow({
  block,
  index,
  ctx,
}: {
  block: Block;
  index: number;
  ctx: BlockRowContext;
}) {
  const {
    page, pages, baseFiles, refPages, relatedTables, pageVars, blocks, blockSelection,
    collapsed, wysiwyg, focusedBlockId, dragId, preview, menu, suggest, extraMenuItems,
    numbers, codeWrap, codeNumbers, onOpenPage, onTagClick, onToast, updateBlock,
    setBlockSel, setBlockMenu, setDragId, setMenu, dropOn, handleInput, handleKeyDown,
    handlePaste, pickMenu, pickSuggest, suggestItems, handleRefClick, toggleFold,
    toggleCodeWrap, toggleCodeNumbers,
  } = ctx;
  const isThin = THIN_BLOCKS.includes(block.type);
  const selected = blockSelection.ids.includes(block.id);
  const isCollapsedHere = collapsed.has(block.id) && headingLevel(block.type) === 0;
  const colored = blockColorStyle(block);
  const rowClass = [
    'block',
    `block--${block.type}`,
    block.type === 'callout' && block.caption ? `block--callout-${block.caption}` : '',
    block.indent ? `block--indent-${block.indent}` : '',
    selected ? 'block--selected' : '',
    colored.background || colored.color ? 'block--colored' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const rowStyle: JSX.CSSProperties = {};
  if (block.indent) rowStyle.marginLeft = `${block.indent * 20}px`;
  if (colored.background) {
    rowStyle.background = colored.background;
    rowStyle.borderRadius = '10px';
  }
  if (colored.color) rowStyle.color = colored.color;
  if (selected) {
    rowStyle.background = 'color-mix(in srgb, var(--ws-accent, #4f6ef7) 12%, transparent)';
    rowStyle.boxShadow = 'inset 3px 0 0 var(--ws-accent, #4f6ef7)';
    rowStyle.borderRadius = '6px';
  }

  const embedMatch = pages ? EMBED_FULL_RE.exec((block.text ?? '').trim()) : null;
  const embedPage =
    embedMatch && block.type !== 'code' && block.type !== 'canvas'
      ? findPageByTitle(pages ?? [], embedMatch[1])
      : undefined;
  const baseEmbedRef =
    block.type !== 'code' && block.type !== 'canvas'
      ? parseBaseEmbed((block.text ?? '').trim())
      : null;
  const baseEmbedHtml = baseEmbedRef
    ? renderBaseEmbedHtml(baseEmbedRef, {
        pages: pages ?? [page],
        baseFiles,
        blockId: block.id,
      })
    : '';
  const resolvedRefs =
    block.type !== 'code' && block.type !== 'canvas'
      ? parseBlockRefs(block.text ?? '').map((r) => resolveBlockRef(r, refPages))
      : [];

  const richHere = shouldRenderRich(block, {
    enabled: wysiwyg,
    focusedId: focusedBlockId,
    activeId: dragId,
    preview,
  });

  return (
    <div
      class={richHere ? `${rowClass} block--rich` : rowClass}
      data-block-id={block.id}
      style={Object.keys(rowStyle).length ? rowStyle : undefined}
      onMouseDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const control = target.closest(
          'input, textarea, select, button, a, .table-block, .db, .sketch, .block__embed, .mention-menu, .slash-menu, .blocksel-bar',
        );
        const editable = target.closest('.block__text');
        const isHandle = !!target.closest('.block__handle');
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !control) {
          e.preventDefault();
          setBlockSel((prev) => toggleSelect(blocks, prev, block.id));
          return;
        }
        if (
          e.shiftKey &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !control &&
          blockSelection.anchor
        ) {
          e.preventDefault();
          setBlockSel((prev) => selectRange(blocks, prev.anchor ?? block.id, block.id));
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
          if (editable || control) {
            if (blockSelection.ids.length) setBlockSel(EMPTY_SELECTION);
          } else if (!isHandle) {
            setBlockSel(selectSingle(blocks, block.id));
          }
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => dropOn(block.id, e)}
      onContextMenu={(e) => {
        e.preventDefault();
        setBlockMenu({ x: e.clientX, y: e.clientY, blockId: block.id });
      }}
    >
      <span
        class="block__handle"
        draggable
        title={tr("Перетащить · клик — меню блока · Ctrl/Shift+клик — выделение")}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            e.stopPropagation();
            return;
          }
          setBlockSel(selectSingle(blocks, block.id));
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setBlockMenu({ x: r.left, y: r.bottom + 4, blockId: block.id });
        }}
        onDragStart={(e) => {
          setDragId(block.id);
          e.dataTransfer?.setData('text/plain', block.id);
        }}
      >
        ⋮⋮
      </span>

      {headingLevel(block.type) > 0 && (
        <button
          type="button"
          class="block__fold"
          title={collapsed.has(block.id) ? tr("Развернуть раздел") : tr("Свернуть раздел")}
          aria-label={collapsed.has(block.id) ? tr("Развернуть раздел") : tr("Свернуть раздел")}
          aria-expanded={!collapsed.has(block.id)}
          onClick={(e) => {
            e.stopPropagation();
            toggleFold(block.id);
          }}
        >
          {collapsed.has(block.id) ? '▸' : '▾'}
        </button>
      )}

      {block.type === 'todo' && (
        <input
          type="checkbox"
          class="block__check"
          checked={!!block.checked}
          onChange={(e) => updateBlock(block.id, { checked: e.currentTarget.checked })}
        />
      )}
      {block.type === 'bullets' && <span class="block__marker">•</span>}
      {block.type === 'ordered' && <span class="block__marker">{numbers.get(block.id)}.</span>}

      {isCollapsedHere && (
        <div
          class="block__hint"
          style={{ cursor: 'pointer', flex: '1 1 auto' }}
          title={tr("Нажмите, чтобы развернуть блок")}
          onClick={(e) => {
            e.stopPropagation();
            toggleFold(block.id);
          }}
        >
          ▸{' '}
          {((block.text || block.caption || block.src || '').replace(/\s+/g, ' ').trim() ||
            tr("Блок «{0}»", block.type)).slice(0, 90)}{' '}
          {tr("— свёрнуто")} </div>
      )}

      {!isCollapsedHere && (
        <>
          {block.type === 'divider' && <hr class="block__hr" />}

          {block.type === 'canvas' && (
            <SketchCanvas
              sketch={block.sketch ?? createSketch()}
              onChange={(next) => updateBlock(block.id, { sketch: next })}
            />
          )}

          {block.type === 'children' && (
            <ChildrenBlock page={page} pages={pages} onOpenPage={onOpenPage} />
          )}

          {block.type === 'tags' && (
            <TagsBlock page={page} pages={pages} onTagClick={onTagClick} />
          )}

          {(block.type === 'audio' || block.type === 'video' || block.type === 'link') && (
            <MediaBlock block={block} onPatch={(patch) => updateBlock(block.id, patch)} />
          )}

          {block.type === 'toggle' && (
            <ToggleBlock block={block} onPatch={(patch) => updateBlock(block.id, patch)} />
          )}

          {block.type === 'math' && (
            <MathBlock block={block} onPatch={(patch) => updateBlock(block.id, patch)} />
          )}

          {block.type === 'metric' && (
            <MetricBlock
              block={block}
              vars={pageVars}
              onPatch={(patch) => updateBlock(block.id, patch)}
            />
          )}

          {block.type === 'pagebreak' && (
            <div class="block__pagebreak" aria-label={tr("Разрыв страницы")}>
              <span>{tr("Разрыв страницы")}</span>
            </div>
          )}

          {block.type === 'columns' && (
            <ColumnsBlock block={block} onPatch={(patch) => updateBlock(block.id, patch)} />
          )}

          {block.type === 'pdf' &&
          block.src &&
          /^(data:application\/pdf|blob:|https?:\/\/)/i.test(block.src) ? (
            <iframe class="block__pdf" src={block.src} title={block.caption || 'PDF'} />
          ) : block.type === 'image' &&
            block.src &&
            /^(data:image\/|https?:\/\/|blob:)/i.test(block.src) ? (
            <figure class="block__image">
              <img src={block.src} alt={block.caption ?? ''} />
              {block.caption ? <figcaption>{block.caption}</figcaption> : null}
            </figure>
          ) : (
            isThin &&
            block.type !== 'divider' &&
            block.type !== 'canvas' && (
              <div class="block__placeholder">
                {block.type === 'image' &&
                  tr("Изображение — вставьте из буфера (Ctrl+V) или перетащите файл")}
                {block.type === 'pdf' &&
                  tr("PDF — вставьте файл (Ctrl+V) или перетащите сюда")}
              </div>
            )
          )}

          {block.type === 'callout' && (
            <span class="block__callout-icon">
              {block.caption === 'warning' ? '⚠️' : block.caption === 'tip' ? '⭐' : '💡'}
            </span>
          )}

          {block.type === 'db' ? (
            <DatabaseBlock
              db={parseDatabase(block.text) ?? createDatabase()}
              related={relatedTables}
              onChange={(next) => updateBlock(block.id, { text: serializeDatabase(next) })}
            />
          ) : block.type === 'mermaid' ? (
            <MermaidBlock
              text={block.text}
              onChange={(t) => updateBlock(block.id, { text: t })}
            />
          ) : block.type === 'table' ? (
            <TableBlock
              text={block.text ?? ''}
              onChange={(t) => updateBlock(block.id, { text: t })}
            />
          ) : block.type === 'code' ? (
            <CodeBlock
              block={block}
              wrap={codeWrap}
              numbers={codeNumbers}
              onToggleWrap={toggleCodeWrap}
              onToggleNumbers={toggleCodeNumbers}
              onPatch={(patch) => updateBlock(block.id, patch)}
              onToast={onToast}
              onInput={(text, caret) => handleInput(block, text, caret)}
              onKeyDown={(e) => handleKeyDown(block, index, e)}
              onPaste={(e) => handlePaste(block, index, e)}
            />
          ) : (
            !isThin &&
            !CUSTOM_BLOCKS.includes(block.type) && (
              <EditableBlock
                block={block}
                rich={richHere}
                placeholder={
                  block.type === 'p'
                    ? tr("Текст…  / — блоки, @ — страница, # — тег, [[ — ссылка")
                    : undefined
                }
                onInput={(text, caret) => handleInput(block, text, caret)}
                onKeyDown={(e) => handleKeyDown(block, index, e)}
                onPaste={(e) => handlePaste(block, index, e)}
              />
            )
          )}

          {embedPage && (
            <div class="block__embed" data-embed={embedPage.title}>
              <div class="block__embed-head">
                <Icon name="link" size={13} />
                <span>{tr("Встроено:")} {embedPage.title || tr("Без названия")}</span>
              </div>
              <div
                class="block__embed-body"
                dangerouslySetInnerHTML={{
                  __html: renderPageHtml(embedPage, {
                    pages,
                    baseFiles,
                    depth: 1,
                    stack: [
                      (page.title ?? '').trim().toLowerCase(),
                      (embedPage.title ?? '').trim().toLowerCase(),
                    ],
                  }),
                }}
              />
            </div>
          )}

          {baseEmbedRef && (
            <div
              class="block__embed block__embed--base"
              data-base={baseEmbedRef.name}
              dangerouslySetInnerHTML={{ __html: baseEmbedHtml }}
            />
          )}

          {resolvedRefs.length > 0 && (
            <div class="block__refs" aria-label={tr("Ссылки на блоки")}>
              {resolvedRefs.map((r, i) => {
                const ref = r.ref;
                if (ref.embed) {
                  const tree = buildTransclusionTree(ref.id, refPages, {
                    ancestors: [block.id],
                  });
                  return (
                    <div
                      key={`${ref.id}-${i}`}
                      class="block__transclusion"
                      data-block-ref={ref.id}
                    >
                      <div class="block__transclusion-head">
                        <Icon name="link" size={13} />
                        <span class="block__transclusion-title">
                          {tr("Трансклюзия:")}{' '}
                          {r.resolved && r.page
                            ? r.page.title || tr("Без названия")
                            : tr("блок не найден: {0}", ref.id)}
                        </span>
                        {r.resolved && (
                          <button
                            type="button"
                            class="block__ref-open"
                            title={tr("Перейти к блоку")}
                            onClick={() => handleRefClick(r)}
                          >
                            {tr("Перейти")} </button>
                        )}
                      </div>
                      <pre class="block__transclusion-text">{transclusionText(tree)}</pre>
                    </div>
                  );
                }
                const label =
                  ref.alias ||
                  (r.resolved && r.block
                    ? blockExcerpt(r.block, 60)
                    : tr("блок не найден: {0}", ref.id));
                const crossPage =
                  r.resolved && r.page && keyOf(r.page) !== keyOf(page)
                    ? r.page.title || tr("Без названия")
                    : '';
                return (
                  <button
                    type="button"
                    key={`${ref.id}-${i}`}
                    class={r.resolved ? 'block__ref' : 'block__ref is-missing'}
                    title={
                      r.resolved && r.page
                        ? `${r.page.title || tr("Без названия")} — ${blockExcerpt(r.block, 120)}`
                        : tr("Блок не найден: {0}", ref.id)
                    }
                    onClick={() => handleRefClick(r)}
                  >
                    <Icon name="link" size={12} />
                    <span class="block__ref-label">{label}</span>
                    {crossPage && <span class="block__ref-page">{crossPage}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {menu && menu.blockId === block.id && (
        <SlashMenu
          query={menu.query}
          active={menu.active}
          extraItems={extraMenuItems}
          onHover={(i) =>
            setMenu((m) => (m && m.blockId === block.id ? { ...m, active: i } : m))
          }
          onPick={(item) => pickMenu(block, item)}
        />
      )}

      {suggest && suggest.blockId === block.id && (
        <div class="mention-menu" role="listbox">
          {suggestItems(suggest).length === 0 && (
            <div class="mention-menu__empty">{tr("Ничего не найдено")}</div>
          )}
          {suggestItems(suggest).map((it, i) => (
            <button
              type="button"
              key={`${it.value}-${i}`}
              role="option"
              aria-selected={i === suggest.active}
              class={i === suggest.active ? 'mention-menu__item is-active' : 'mention-menu__item'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickSuggest(block, it)}
            >
              <span class="mention-menu__label">{it.label}</span>
              {it.hint && <span class="mention-menu__hint">{it.hint}</span>}
            </button>
          ))}
          <div class="mention-menu__foot">
            {tr("↑↓ выбрать · Enter вставить · Esc закрыть")} </div>
        </div>
      )}
    </div>
  );
}
