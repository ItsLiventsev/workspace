import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Block, BlockType, Page } from '../core/types';
import { createBlock, matchMarkdownShortcut } from '../core/blocks';
import { createSketch } from '../core/sketch';
import { SketchCanvas } from './SketchCanvas';
import { downloadPageMd, printPage } from '../core/export';
import { parseMarkdown, serializeBlock } from '../core/md';
import { renderPageHtml } from '../core/render';
import {
  FALLBACK_VIEWPORT_HEIGHT,
  VIRTUAL_THRESHOLD,
  computeBlockWindow,
} from '../core/blockVirtual';
import {
  WYSIWYG_STORAGE_KEY,
  shouldRenderRich,
} from '../core/wysiwyg';
import { keyOf } from '../core/pages';
import { findInPage, replaceInPage, getFindError, type FindOptions } from '../core/findreplace';
import { smartPasteToBlocks } from '../core/smartpaste';
import {
  EMPTY_SELECTION,
  collapseSelected,
  copySelected,
  cutSelected,
  deleteSelected,
  expandSelected,
  handleBackspace,
  handleEnter,
  moveSelected,
  normalizeSelection,
  pasteBlocks,
  selectAll as selectAllBlocks,
  selectRange,
  selectSingle,
  toggleSelect,
  turnInto,
  type BlockOpResult,
  type SelectionState,
} from '../core/blockselection';
import {
  blockExcerpt,
  buildTransclusionTree,
  parseBlockRefs,
  resolveBlockRef,
  transclusionText,
  type ResolvedBlockRef,
} from '../core/blockRefs';
import { BlockRefPicker, type BlockRefPickerMode } from './BlockRefPicker';
import {
  createDatabase,
  parseBaseEmbed,
  parseDatabase,
  serializeDatabase,
} from '../core/db2ui';
import { renderBaseEmbedHtml } from '../core/baseEmbed';
import { collectRelatedTables } from '../core/dbLinks';
import { DatabaseBlock } from './DatabaseBlock';
import { MermaidBlock } from './MermaidBlock';
import { TableBlock } from './TableBlock';
import { newId } from '../core/ids';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';
import { addComment, commentAtOffset, openComments } from '../core/comments';
import { EMBED_FULL_RE, findPageByTitle, pageAllTags } from '../core/wiki';
import { buildPageVars } from '../core/live';
import { tagColorClass } from '../core/tagColor';
import { canonicalTag, collectTagIndex, suggestTags } from '../core/tagSync';
import { PageIconView } from './PageIcon';
import { PageIconPicker } from './PageIconPicker';
import { BlockColorPicker } from './BlockColorPicker';
import { blockColorStyle, withBlockColors } from '../core/blockColors';
import type { Snippet } from '../core/snippets';
import { SnippetsDialog } from './SnippetsDialog';
import {
  CUSTOM_BLOCKS,
  KNOWN_BLOCK_TYPES,
  THIN_BLOCKS,
  buildPluginMenuItems,
  filterMenu,
  type MenuItem,
  type MenuType,
} from './editor/editorMenu';
import {
  COMMENTABLE,
  caretOffset,
  detectSuggest,
  findBlockElement,
  placeCaret,
  placeCaretAtOffset,
  quoteRangeInElement,
  selectionOffsets,
  textOffsetIn,
  type MenuState,
  type PendingFocus,
  type SuggestItem,
  type SuggestState,
} from './editor/editorDom';
import {
  CODE_NUMS_KEY,
  CODE_WRAP_KEY,
  codeKeyEdit,
  copyCodeText,
  readBoolPref,
  writeBoolPref,
} from './editor/codeKeyEdit';
import { CodeBlock } from './editor/CodeBlock';
import { EditableBlock } from './editor/EditableBlock';
import { SlashMenu } from './editor/SlashMenu';
import {
  ChildrenBlock,
  ColumnsBlock,
  MathBlock,
  MediaBlock,
  MetricBlock,
  TagsBlock,
  ToggleBlock,
} from './editor/blockViews';
import { pickMenuForBlock } from './editor/pickMenu';
import { buildBlockMenuItems } from './editor/blockMenu';
import { BlockselBar, FindBar, ZoomBar } from './editor/EditorBars';
import { CommentComposer, SelectionToolbar } from './editor/SelectionUi';

export interface BlockEditorProps {
  page: Page;
  /** Все страницы — для @-упоминаний и встраивания ![[Страница]]. */
  pages?: Page[];
  /** Sidecar-файлы `.base` (имя/путь → JSON) для встраиваний `![[Имя.base#View]]`. */
  baseFiles?: Record<string, string>;
  onChange: (next: Page) => void;
  onBack: () => void;
  onHistory: () => void;
  onExportZip: () => void;
  /** Страницы, ссылающиеся на текущую через [[…]] (обратные ссылки). */
  backlinks?: Page[];
  onOpenPage?: (p: Page) => void;
  /** Переход по wiki-ссылке [[…]]. */
  onWikiClick?: (title: string) => void;
  /** Клик по инлайн-тегу #тег. */
  onTagClick?: (tag: string) => void;
  /** Открыть панель ИИ с текстом выбранного блока (в правом доке). */
  onAiBlock?: (text: string) => void;
  /** Показать/скрыть правую панель. */
  onToggleDock?: () => void;
  dockOpen?: boolean;
  /** Активный комментарий (подсветка + выбор в доке). */
  activeCommentId?: string | null;
  onSelectComment?: (id: string | null) => void;
  /** Предки страницы от корня до родителя (хлебные крошки). */
  breadcrumbs?: Page[];
  /** Показ тоста приложения (если передан); без него — локальный фидбек на кнопке. */
  onToast?: (text: string, kind?: 'info' | 'success' | 'error') => void;
  /** Сохранить вложение как ассет vault (`assets/<hash>.<ext>`); null — оставить data URL. */
  onStoreAsset?: (dataUrl: string) => Promise<string | null>;
  /**
   * Пункты `/`-меню из плагинов 2.0 (совместимо с `PluginLoader.slashItems()`):
   * показываются отдельной группой «Плагины». Если задан `blockType` и он известен
   * редактору — создаётся блок этого типа; иначе вставляется абзац-заглушка.
   */
  pluginSlashItems?: Array<{
    id: string;
    title: string;
    hint?: string;
    icon?: string;
    blockType?: string;
    pluginId: string;
  }>;
  /** Сниппеты для `/`-меню (core/snippets). Выбор пункта разворачивает блоки сниппета. */
  snippets?: Snippet[];
  /** Сохранение библиотеки сниппетов после создания/редактирования/удаления. */
  onSnippetsChange?: (next: Snippet[]) => void;
}

export type { MenuType, MenuItem } from './editor/editorMenu';



export function BlockEditor({
  page,
  pages,
  baseFiles,
  onChange,
  onBack,
  onHistory,
  onExportZip,
  onOpenPage,
  onWikiClick,
  onTagClick,
  onAiBlock,
  onToggleDock,
  dockOpen,
  activeCommentId,
  onSelectComment,
  breadcrumbs,
  onToast,
  onStoreAsset,
  pluginSlashItems,
  snippets,
  onSnippetsChange,
}: BlockEditorProps) {
  const [menu, setMenu] = useState<MenuState>(null);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [snippetsSeed, setSnippetsSeed] = useState<Block[] | undefined>(undefined);
  const [localSnippets, setLocalSnippets] = useState<Snippet[] | null>(null);
  const activeSnippets = onSnippetsChange ? (snippets ?? []) : (localSnippets ?? snippets ?? []);
  const updateSnippets = (next: Snippet[]) => {
    if (onSnippetsChange) onSnippetsChange(next);
    else setLocalSnippets(next);
  };
  const openSnippets = (seed?: Block[]) => {
    setSnippetsSeed(seed);
    setSnippetsOpen(true);
  };
  const [suggest, setSuggest] = useState<SuggestState | null>(null);
  const [pending, setPending] = useState<PendingFocus>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  /** WYSIWYG-light: форматированный вид нефокусных текстовых блоков (localStorage). */
  const [wysiwyg, setWysiwyg] = useState(() => readBoolPref(WYSIWYG_STORAGE_KEY, true));
  /** Блок, который сейчас редактируется (в фокусе) — rich-вид для него выключается. */
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  /** Виртуализация: позиция скролла и высота окна просмотра (обновляются слушателем). */
  const [virtScroll, setVirtScroll] = useState({ scrollTop: 0, viewportHeight: 0 });
  /** Виртуализация: счётчик обновлений измеренных высот блоков. */
  const [virtMeasureVersion, setVirtMeasureVersion] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [findCase, setFindCase] = useState(false);
  const [findRegex, setFindRegex] = useState(false);
  const [findWhole, setFindWhole] = useState(false);
  const [findIndex, setFindIndex] = useState(0);
  const [blockSel, setBlockSel] = useState<SelectionState>(EMPTY_SELECTION);
  const [clipBlocks, setClipBlocks] = useState<Block[]>([]);
  /** Подтверждение удаления выбранных блоков через общий ConfirmDialog. */
  const [pendingBlockDelete, setPendingBlockDelete] = useState<{
    ids: string[];
    count: number;
  } | null>(null);
  /** Zoom блока: показываем только выбранный блок (P1-04). */
  const [zoomId, setZoomId] = useState<string | null>(null);
  /** Выбор блока для вставки ((id)) / !((id)). */
  const [refPicker, setRefPicker] = useState<{
    blockId: string;
    mode: BlockRefPickerMode;
  } | null>(null);
  const [blockMenu, setBlockMenu] = useState<{ x: number; y: number; blockId: string } | null>(
    null,
  );
  const [sel, setSel] = useState<{
    blockId: string;
    quote: string;
    x: number;
    y: number;
    start: number;
    end: number;
  } | null>(null);
  const [composer, setComposer] = useState<{
    blockId: string;
    quote: string;
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const [iconPicker, setIconPicker] = useState<{ x: number; y: number } | null>(null);
  const [colorPicker, setColorPicker] = useState<{ x: number; y: number; ids: string[] } | null>(
    null,
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [tagOpen, setTagOpen] = useState(false);
  const [tagActive, setTagActive] = useState(0);
  // Настройки отображения блоков кода (общие для всех блоков, запоминаются в localStorage).
  const [codeWrap, setCodeWrap] = useState(() => readBoolPref(CODE_WRAP_KEY, false));
  const [codeNumbers, setCodeNumbers] = useState(() => readBoolPref(CODE_NUMS_KEY, true));

  const toggleCodeWrap = () =>
    setCodeWrap((v) => {
      writeBoolPref(CODE_WRAP_KEY, !v);
      return !v;
    });
  const toggleCodeNumbers = () =>
    setCodeNumbers((v) => {
      writeBoolPref(CODE_NUMS_KEY, !v);
      return !v;
    });

  const blocksRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const iconBtnRef = useRef<HTMLButtonElement | null>(null);
  /** Виртуализация: измеренные высоты блоков (id → px). */
  const measuredHeightsRef = useRef<Map<string, number>>(new Map());
  /** Виртуализация: блок, к которому нужно прокрутиться (например, по ссылке ((id))). */
  const [scrollTargetId, setScrollTargetId] = useState<string | null>(null);
  // Ctrl+Shift+V: запоминаем намерение «вставить как текст» до события paste.
  const pastePlainRef = useRef(false);

  const blocks = page.blocks;
  const pageVars = buildPageVars(page);
  const relatedTables = collectRelatedTables(pages ?? [page]);
  const comments = page.comments ?? [];
  const openCount = openComments(page).length;
  // Актуальное состояние мультивыбора (без устаревших id после удаления/перестановки блоков).
  const blockSelection = normalizeSelection(blocks, blockSel);
  // Страницы для резолва ссылок на блоки и трансклюзий.
  const refPages = pages && pages.length > 0 ? pages : [page];
  const zoomedId = zoomId && blocks.some((b) => b.id === zoomId) ? zoomId : null;
  const zoomBlock = zoomedId ? blocks.find((b) => b.id === zoomedId) ?? null : null;
  // Виртуализация блоков: только в обычном редактировании длинной страницы.
  const virtualActive =
    blocks.length >= VIRTUAL_THRESHOLD && !preview && !zoomedId;
  const virtInclude = [
    pending?.id,
    menu?.blockId,
    suggest?.blockId,
    sel?.blockId,
    composer?.blockId,
    blockMenu?.blockId,
    focusedBlockId,
    scrollTargetId,
  ].filter((x): x is string => typeof x === 'string' && x.length > 0);
  const virtIncludeKey = virtInclude.join('|');
  const virtWindow = useMemo(
    () =>
      virtualActive
        ? computeBlockWindow(blocks, virtScroll.scrollTop, virtScroll.viewportHeight || FALLBACK_VIEWPORT_HEIGHT, {
            measured: measuredHeightsRef.current,
            include: virtInclude,
          })
        : { start: 0, end: blocks.length, topPad: 0, bottomPad: 0, totalHeight: 0 },
    // virtMeasureVersion пересчитывает окно после обмера блоков.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      blocks,
      virtualActive,
      virtScroll.scrollTop,
      virtScroll.viewportHeight,
      virtMeasureVersion,
      virtIncludeKey,
    ],
  );
  // Синхронизация тегов: все существующие теги (свойства + инлайн #теги) по всем страницам.
  const tagIndex = collectTagIndex([
    page,
    ...(pages ?? []).filter((p) => keyOf(p) !== keyOf(page)),
  ]);
  const tagSuggestions = suggestTags(tagIndex, tagInput, page.tags, 8);

  const findOptions: FindOptions = {
    caseSensitive: findCase,
    regex: findRegex,
    wholeWord: findWhole,
  };
  const findError = findOpen && findQuery ? getFindError(findQuery, findOptions) : null;
  const matches =
    findOpen && findQuery && !findError ? findInPage(page, findQuery, findOptions) : [];
  const activeMatch = matches.length ? Math.min(findIndex, matches.length - 1) : -1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Сброс всплывающих элементов при смене страницы.
  useEffect(() => {
    setMenu(null);
    setSuggest(null);
    setBlockMenu(null);
    setSel(null);
    setComposer(null);
    setIconPicker(null);
    setLinkOpen(false);
    setLinkUrl('');
    setTagInput('');
    setTagOpen(false);
    setTagActive(0);
    setBlockSel(EMPTY_SELECTION);
    setZoomId(null);
    setRefPicker(null);
    setFocusedBlockId(null);
    setScrollTargetId(null);
    measuredHeightsRef.current.clear();
    setVirtScroll({ scrollTop: 0, viewportHeight: 0 });
    setVirtMeasureVersion((v) => v + 1);
  }, [page.id]);

  const doReplaceOne = () => {
    if (findError || !matches.length || activeMatch < 0) return;
    const m = matches[activeMatch];
    const res = replaceInPage(page, findQuery, replaceWith, {
      ...findOptions,
      all: false,
      blockId: m.blockId,
      start: m.start,
    });
    if (res.replaced > 0) onChange(res.page);
  };

  const doReplaceAll = () => {
    if (findError || !matches.length) return;
    const res = replaceInPage(page, findQuery, replaceWith, { ...findOptions, all: true });
    if (res.replaced > 0) onChange(res.page);
    setFindIndex(0);
  };

  useEffect(() => {
    if (!pending) return;
    const el =
      findBlockElement(
        blocksRef.current ?? document,
        pending.id,
        true,
      ) ??
      document.querySelector<HTMLElement>(`.block__text[data-block-id="${pending.id}"]`) ??
      document.querySelector<HTMLElement>(`[data-block-id="${pending.id}"]`);
    if (el) {
      el.focus();
      if (typeof pending.offset === 'number') placeCaretAtOffset(el, pending.offset);
      else placeCaret(el, pending.at === 'end');
      setPending(null);
      return;
    }
    // Виртуализация: блок ещё вне окна рендера — окно расширено через include,
    // дождёмся следующего рендера и не теряем намерение сфокусироваться.
    if (virtualActive && blocks.some((b) => b.id === pending.id)) return;
    setPending(null);
  }, [pending, page, virtualActive, virtWindow.start, virtWindow.end]);

  // Виртуализация: слушаем прокрутку ближайшего скролл-контейнера и resize.
  useEffect(() => {
    if (!virtualActive) return;
    const root = blocksRef.current;
    if (!root) return;
    let scroller: HTMLElement | null = root.closest<HTMLElement>('.workspace__main');
    if (!scroller) {
      let cur: HTMLElement | null = root.parentElement;
      while (cur && cur !== document.body) {
        const oy = window.getComputedStyle(cur).overflowY;
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
          scroller = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    const target: HTMLElement | Window = scroller ?? window;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = scroller;
      if (el && !el.isConnected) return;
      if (el) {
        const rootRect = root.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const offset = rootRect.top - elRect.top + el.scrollTop;
        const top = Math.max(0, el.scrollTop - offset);
        const vh = el.clientHeight || window.innerHeight || FALLBACK_VIEWPORT_HEIGHT;
        setVirtScroll((prev) =>
          Math.abs(prev.scrollTop - top) < 0.5 && prev.viewportHeight === vh
            ? prev
            : { scrollTop: top, viewportHeight: vh },
        );
      } else {
        const rootRect = root.getBoundingClientRect();
        const top = Math.max(0, -rootRect.top);
        const vh = window.innerHeight || FALLBACK_VIEWPORT_HEIGHT;
        setVirtScroll((prev) =>
          Math.abs(prev.scrollTop - top) < 0.5 && prev.viewportHeight === vh
            ? prev
            : { scrollTop: top, viewportHeight: vh },
        );
      }
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    target.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro) {
      if (scroller) ro.observe(scroller);
      ro.observe(root);
    }
    return () => {
      target.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [virtualActive, page.id]);

  // Виртуализация: запоминаем фактические высоты отрисованных блоков.
  useEffect(() => {
    if (!virtualActive) return;
    const root = blocksRef.current;
    if (!root) return;
    const map = measuredHeightsRef.current;
    let changed = false;
    const els = root.querySelectorAll<HTMLElement>('.block[data-block-id]');
    els.forEach((el) => {
      const id = el.getAttribute('data-block-id');
      if (!id) return;
      const h = el.getBoundingClientRect().height;
      if (!(h > 0)) return;
      const prev = map.get(id);
      if (prev === undefined || Math.abs(prev - h) > 1) {
        map.set(id, h);
        changed = true;
      }
    });
    if (changed) setVirtMeasureVersion((v) => v + 1);
  }, [virtualActive, virtWindow.start, virtWindow.end, blocks, page.id]);

  // WYSIWYG: отслеживаем, какой текстовый блок сейчас в фокусе.
  useEffect(() => {
    if (preview) return;
    const root = blocksRef.current;
    if (!root) return;
    const blockIdOf = (node: EventTarget | null): string | null => {
      const el = node as HTMLElement | null;
      const editable = el?.closest?.('.block__text[data-block-id]') as HTMLElement | null;
      return editable ? editable.getAttribute('data-block-id') : null;
    };
    const onFocusIn = (e: FocusEvent) => {
      setFocusedBlockId(blockIdOf(e.target));
    };
    const onFocusOut = (e: FocusEvent) => {
      const cur = blockIdOf(e.target);
      if (!cur) return;
      const next = blockIdOf(e.relatedTarget);
      setFocusedBlockId((prev) => (prev === cur ? next : prev));
    };
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    return () => {
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
    };
  }, [preview, page.id]);

  // WYSIWYG: при смене страницы/предпросмотра сбрасываем фокус.
  useEffect(() => {
    if (preview) setFocusedBlockId(null);
  }, [preview]);

  // Подсветка цитат комментариев (CSS Custom Highlight API) — в редакторе и просмотре.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const registry = (
        CSS as unknown as {
          highlights?: { set: (name: string, h: unknown) => void; delete: (name: string) => void };
        }
      ).highlights;
      const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown })
        .Highlight;
      if (!registry || typeof HighlightCtor !== 'function') return;
      const root = preview ? previewRef.current : blocksRef.current;
      const regular = new HighlightCtor();
      const active = new HighlightCtor();
      if (root) {
        for (const c of comments) {
          if (c.resolved) continue;
          const blockEl = findBlockElement(root, c.blockId, !preview);
          if (!blockEl) continue;
          const r = quoteRangeInElement(blockEl, c.quote);
          if (!r) continue;
          const target = (c.id === activeCommentId ? active : regular) as unknown as {
            add: (r: Range) => void;
          };
          target.add(r);
        }
      }
      const sz = (h: unknown) => {
        const o = h as { size?: number; length?: number };
        return o.size ?? o.length ?? 0;
      };
      if (sz(regular) > 0) registry.set('its-comment', regular);
      else registry.delete('its-comment');
      if (sz(active) > 0) registry.set('its-comment-active', active);
      else registry.delete('its-comment-active');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [comments, page.blocks, activeCommentId, preview]);

  useEffect(
    () => () => {
      const registry = (
        CSS as unknown as {
          highlights?: { delete: (name: string) => void };
        }
      ).highlights;
      registry?.delete('its-comment');
      registry?.delete('its-comment-active');
    },
    [],
  );

  const setBlocks = (next: Block[]) => onChange({ ...page, blocks: next });

  const updateBlock = (id: string, patch: Partial<Block>) =>
    setBlocks(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  // ——— Мультивыбор блоков и групповые операции (ядро core/blockselection) ———

  /** Применяет результат операции ядра: блоки, выделение и позиция курсора. */
  const applyBlockOp = (res: BlockOpResult, caretAtStart = false) => {
    setBlocks(res.blocks);
    setBlockSel(res.selection);
    if (res.caret) {
      setPending({
        id: res.caret.blockId,
        at: caretAtStart ? 'start' : 'end',
        offset: res.caret.offset,
      });
    }
  };

  const writeBlocksToClipboard = (list: Block[]) => {
    const md = list.map((b) => serializeBlock(b)).join('\n\n');
    if (md) void copyCodeText(md);
  };

  const copyBlockSelection = (): Block[] => {
    const copied = copySelected(blocks, blockSelection);
    if (!copied.length) return [];
    setClipBlocks(copied);
    writeBlocksToClipboard(copied);
    onToast?.(copied.length > 1 ? tr("Скопировано блоков: {0}", copied.length) : tr("Блок скопирован"), 'success');
    return copied;
  };

  const cutBlockSelection = () => {
    const res = cutSelected(blocks, blockSelection);
    if (!res.copied.length) return;
    setClipBlocks(res.copied);
    writeBlocksToClipboard(res.copied);
    onToast?.(res.copied.length > 1 ? tr("Вырезано блоков: {0}", res.copied.length) : tr("Блок вырезан"), 'success');
    applyBlockOp(res, true);
  };

  const pasteBlockClipboard = (): boolean => {
    if (!clipBlocks.length) return false;
    const lastSelected = blockSelection.ids.length
      ? blockSelection.ids[blockSelection.ids.length - 1]
      : null;
    const res = pasteBlocks(blocks, clipBlocks, { afterId: lastSelected, select: true });
    setBlocks(res.blocks);
    setBlockSel(res.selection);
    if (res.caret) {
      setPending({ id: res.caret.blockId, at: 'end', offset: res.caret.offset });
    }
    return true;
  };

  const deleteBlockSelection = () => {
    const res = deleteSelected(blocks, blockSelection);
    applyBlockOp(res, true);
  };

  /**
   * Запрашивает подтверждение удаления блоков (необратимо без регистрации
   * отмены на уровне юнита). Если выбора нет или выбран пустой абзац —
   * поведение как раньше без диалога.
   */
  const requestBlockDelete = (ids: string[]) => {
    if (ids.length === 0) return;
    const unique = Array.from(new Set(ids));
    const selectedBlocks = blocks.filter((b) => unique.includes(b.id));
    const trivial =
      selectedBlocks.length === 1 &&
      selectedBlocks[0].type === 'p' &&
      (selectedBlocks[0].text ?? '').trim() === '';
    if (trivial) {
      deleteBlockSelection();
      return;
    }
    setPendingBlockDelete({ ids: unique, count: selectedBlocks.length });
  };

  const confirmPendingBlockDelete = () => {
    const pending = pendingBlockDelete;
    setPendingBlockDelete(null);
    if (!pending) return;
    const sel: SelectionState = { ids: pending.ids, anchor: pending.ids[0] ?? null };
    setBlockSel(sel);
    const res = deleteSelected(blocks, sel);
    applyBlockOp(res, true);
  };

  /** Окрашивает выбранные блоки: фон и/или цвет текста (пустые значения сбрасывают). */
  const applyBlockColor = (ids: string[], bg: string | undefined, color: string | undefined) => {
    const wanted = new Set(ids);
    setBlocks(blocks.map((b) => (wanted.has(b.id) ? withBlockColors(b, bg, color) : b)));
  };

  /** Копирование одного блока в буфер (тип и все поля сохраняются). */
  const copySingleBlock = (block: Block) => {
    const copied: Block[] = [{ ...block }];
    setClipBlocks(copied);
    writeBlocksToClipboard(copied);
    onToast?.(tr("Блок скопирован"), 'success');
  };

  /** Вырезание одного блока в буфер. */
  const cutSingleBlock = (block: Block) => {
    const copied: Block[] = [{ ...block }];
    setClipBlocks(copied);
    writeBlocksToClipboard(copied);
    const rest = blocks.filter((x) => x.id !== block.id);
    setBlocks(rest.length ? rest : [createBlock('p')]);
    setBlockSel(EMPTY_SELECTION);
    onToast?.(tr("Блок вырезан"), 'success');
  };

  /** Вставка буфера сразу после указанного блока. */
  const pasteBlocksAfter = (block: Block) => {
    if (!clipBlocks.length) return;
    const res = pasteBlocks(blocks, clipBlocks, { afterId: block.id, select: true });
    setBlocks(res.blocks);
    setBlockSel(res.selection);
    if (res.caret) {
      setPending({ id: res.caret.blockId, at: 'end', offset: res.caret.offset });
    }
  };

  /** Вставляет ссылку ((id)) или трансклюзию !((id)) в блок/после него. */
  const insertBlockRef = (target: { page: Page; block: Block }, mode: BlockRefPickerMode) => {
    const picker = refPicker;
    if (!picker) return;
    const source = blocks.find((b) => b.id === picker.blockId);
    const samePage = keyOf(target.page) === keyOf(page);
    const refId = samePage ? target.block.id : `${keyOf(target.page)}#${target.block.id}`;
    const marker = `${mode === 'transclusion' ? '!' : ''}((${refId}))`;
    setRefPicker(null);
    const inlineTypes: ReadonlySet<BlockType> = new Set<BlockType>([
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
    if (source && inlineTypes.has(source.type)) {
      const cur = source.text ?? '';
      const nextText = cur ? `${cur} ${marker}` : marker;
      updateBlock(source.id, { text: nextText });
      setPending({ id: source.id, at: 'end', offset: nextText.length });
    } else {
      const fresh = createBlock('p', marker);
      const idx = source ? blocks.findIndex((b) => b.id === source.id) : blocks.length - 1;
      const at = idx < 0 ? blocks.length : idx + 1;
      setBlocks([...blocks.slice(0, at), fresh, ...blocks.slice(at)]);
      setPending({ id: fresh.id, at: 'end', offset: marker.length });
    }
    onToast?.(
      mode === 'transclusion' ? tr("Трансклюзия вставлена") : tr("Ссылка на блок вставлена"),
      'success',
    );
  };

  const moveBlockSelection = (dir: 'up' | 'down') => {
    const res = moveSelected(blocks, blockSelection, dir);
    if (res.blocks === blocks) return;
    setBlocks(res.blocks);
    setBlockSel(res.selection);
  };

  const turnBlockSelection = (type: BlockType) => {
    const res = turnInto(blocks, blockSelection, type);
    setBlocks(res.blocks);
    setBlockSel(res.selection);
  };

  const collapseBlockSelection = () => setCollapsed((prev) => collapseSelected(prev, blockSelection));
  const expandBlockSelection = () => setCollapsed((prev) => expandSelected(prev, blockSelection));

  /** Shift+↑/↓ в режиме выделения: расширяет/сужает диапазон от якоря. */
  const extendBlockSelection = (dir: 1 | -1) => {
    if (!blocks.length) return;
    const anchorId = blockSelection.anchor ?? blockSelection.ids[0] ?? null;
    if (!anchorId) return;
    const anchorIdx = blocks.findIndex((b) => b.id === anchorId);
    if (anchorIdx < 0) return;
    const ids = blockSelection.ids;
    let farId = anchorId;
    if (ids.length > 1) {
      if (ids[0] === anchorId) farId = ids[ids.length - 1];
      else if (ids[ids.length - 1] === anchorId) farId = ids[0];
      else farId = dir > 0 ? ids[ids.length - 1] : ids[0];
    }
    const farIdx = blocks.findIndex((b) => b.id === farId);
    const nextIdx = Math.max(0, Math.min(blocks.length - 1, (farIdx < 0 ? anchorIdx : farIdx) + dir));
    setBlockSel(selectRange(blocks, anchorId, blocks[nextIdx].id));
  };

  const isSlash = (text: string, block: Block) =>
    block.type !== 'code' && text.startsWith('/') && !text.includes('\n');

  // Пункты `/`-меню из плагинов 2.0 (group «Плагины»); необязательный проп.
  const pluginMenuItems: MenuItem[] = buildPluginMenuItems(pluginSlashItems);

  // Сниппеты в `/`-меню: выбор разворачивает блоки сниппета вместо текущего блока.
  const snippetMenuItems: MenuItem[] = activeSnippets.map((sn) => ({
    id: `snippet:${sn.id}`,
    type: `snippet:${sn.id}` as MenuType,
    label: sn.name,
    group: tr("Сниппеты"),
    icon: '📋',
    keywords: tr("{0} {1} {2} {3} сниппет snippet", sn.name, sn.hint ?? '', sn.category, (sn.tags ?? []).join(' ')).toLowerCase(),
    description: sn.hint || sn.category || tr("Вставить сниппет"),
    previewTitle: sn.name,
    snippetId: sn.id,
  }));
  const extraMenuItems = [...snippetMenuItems, ...pluginMenuItems];

  const pickMenu = (block: Block, item: MenuItem) =>
    pickMenuForBlock(
      {
        blocks,
        page,
        activeSnippets,
        setMenu,
        setBlocks,
        setPending,
        updateBlock,
        onToast,
      },
      block,
      item,
    );

  const suggestItems = (s: SuggestState): SuggestItem[] => {
    const q = s.query.trim().toLowerCase();
    if (s.kind === 'tag') {
      const list = [page, ...(pages ?? []).filter((p) => keyOf(p) !== keyOf(page))];
      return suggestTags(collectTagIndex(list), s.query, [], 8).map((t) => ({
        label: `#${t.tag}`,
        ...(t.count > 1 ? { hint: tr("{0} стр.", t.count) } : {}),
        value: t.tag,
      }));
    }
    const list = (pages ?? []).filter((p) =>
      (p.title || tr("Без названия")).toLowerCase().includes(q),
    );
    const items: SuggestItem[] = list
      .slice(0, 8)
      .map((p) => ({ label: p.title || tr("Без названия"), hint: tr("страница"), value: p.title || tr("Без названия") }));
    const query = s.query.trim();
    if (query && !list.some((p) => (p.title ?? '').trim().toLowerCase() === query.toLowerCase())) {
      items.push({ label: tr("Создать «{0}»", query), hint: tr("новая страница"), value: query });
    }
    return items;
  };

  const pickSuggest = (block: Block, item: SuggestItem) => {
    const s = suggest;
    if (!s) return;
    const text = block.text ?? '';
    const insertion =
      s.kind === 'tag'
        ? `#${item.value.replace(/\s+/g, '-')} `
        : `[[${item.value}]]${s.kind === 'page' ? ' ' : ''}`;
    const nextText = text.slice(0, s.start) + insertion + text.slice(s.end);
    setSuggest(null);
    updateBlock(block.id, { text: nextText });
    setPending({ id: block.id, at: 'end', offset: s.start + insertion.length });
  };

  const handleInput = (block: Block, text: string, caret: number) => {
    if (isSlash(text, block)) {
      setMenu({ blockId: block.id, query: text.slice(1).toLowerCase(), active: 0 });
      setSuggest(null);
      updateBlock(block.id, { text });
      return;
    }
    if (menu && menu.blockId === block.id) setMenu(null);

    // @ — упоминание страницы, # — тег, [[ — wiki-ссылка.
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
  };

  /** Вставляет изображение или PDF из файла; вложение выносится в assets/ при возможности. */
  const insertFileBlock = (file: File, afterIndex: number) => {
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
        setBlocks([...blocks.slice(0, afterIndex + 1), blk, ...blocks.slice(afterIndex + 1)]);
      };
      if (onStoreAsset) {
        void onStoreAsset(src)
          .then((ref) => finish(ref))
          .catch(() => finish(null));
      } else {
        finish(null);
      }
    };
    reader.readAsDataURL(file);
  };

  /** Вставка обычного текста в текущую позицию contenteditable (Ctrl+Shift+V и блок кода). */
  const pastePlainAtSelection = (block: Block, el: HTMLElement, text: string) => {
    const current = block.text ?? '';
    const { start, end } = selectionOffsets(el);
    const from = Math.min(start, current.length);
    const to = Math.min(Math.max(end, from), current.length);
    const pasted = text.replace(/\r\n?/g, '\n');
    updateBlock(block.id, { text: current.slice(0, from) + pasted + current.slice(to) });
    setPending({ id: block.id, at: 'end', offset: from + pasted.length });
  };

  const handlePaste = (
    block: Block,
    index: number,
    e: JSX.TargetedClipboardEvent<HTMLDivElement>,
  ) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    const attFile = files.find(
      (f) =>
        f.type.startsWith('image/') ||
        f.type === 'application/pdf' ||
        /\.pdf$/i.test(f.name || ''),
    );
    if (attFile) {
      e.preventDefault();
      insertFileBlock(attFile, index);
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
      pastePlainAtSelection(block, e.currentTarget, plain);
      return;
    }
    // Ctrl+Shift+V — «вставить как текст»: без разбора HTML/таблиц/markdown.
    const pasteShift = (e as unknown as { shiftKey?: boolean }).shiftKey === true;
    const asPlain = pasteShift || pastePlainRef.current;
    pastePlainRef.current = false;
    if (asPlain) {
      if (!plain) return;
      e.preventDefault();
      pastePlainAtSelection(block, e.currentTarget, plain);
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
      setPending({ id: last.id, at: 'end' });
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
      pastePlainAtSelection(block, e.currentTarget, first.text);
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
    setBlockSel(EMPTY_SELECTION);
    if (res.caret) {
      setPending({ id: res.caret.blockId, at: 'end', offset: res.caret.offset });
    }
  };

  const handleKeyDown = (
    block: Block,
    index: number,
    e: JSX.TargetedKeyboardEvent<HTMLDivElement>,
  ) => {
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
  };

  // Клавиатура в режиме мультивыбора блоков (работает и когда фокус вне contenteditable).
  useEffect(() => {
    if (!blockSelection.ids.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest && target.closest('input, textarea, select')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape' && !mod) {
        e.preventDefault();
        setBlockSel(EMPTY_SELECTION);
        return;
      }
      if (e.shiftKey && !mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        extendBlockSelection(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        moveBlockSelection(e.key === 'ArrowUp' ? 'up' : 'down');
        return;
      }
      if (mod && key === 'a' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setBlockSel(zoomedId ? selectSingle(blocks, zoomedId) : selectAllBlocks(blocks));
        return;
      }
      if (mod && key === 'v' && e.shiftKey) {
        pastePlainRef.current = true;
        window.setTimeout(() => {
          pastePlainRef.current = false;
        }, 800);
        return;
      }

      const textSel = window.getSelection();
      const inEditable = !!target?.closest?.('.block__text');
      const hasTextSelection =
        !!textSel && !textSel.isCollapsed && textSel.toString().length > 0 && inEditable;

      if (mod && key === 'c' && !e.shiftKey) {
        if (hasTextSelection) return;
        e.preventDefault();
        copyBlockSelection();
        return;
      }
      if (mod && key === 'x' && !e.shiftKey) {
        if (hasTextSelection) return;
        e.preventDefault();
        cutBlockSelection();
        return;
      }
      if (mod && key === 'v' && !e.shiftKey) {
        if (!clipBlocks.length) return;
        e.preventDefault();
        pasteBlockClipboard();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !mod && !e.altKey) {
        if (hasTextSelection) return;
        e.preventDefault();
        requestBlockDelete(blockSelection.ids);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blockSelection, blocks, clipBlocks, page, zoomedId]);

  // Esc закрывает верхний открытый слой редактора (попапы, меню, выделение, поиск).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (linkOpen) {
        e.preventDefault();
        setLinkOpen(false);
        return;
      }
      if (composer) {
        e.preventDefault();
        setComposer(null);
        return;
      }
      if (findOpen) {
        e.preventDefault();
        setFindOpen(false);
        return;
      }
      if (colorPicker) {
        e.preventDefault();
        setColorPicker(null);
        return;
      }
      if (blockMenu) {
        e.preventDefault();
        setBlockMenu(null);
        return;
      }
      if (refPicker) {
        e.preventDefault();
        setRefPicker(null);
        return;
      }
      if (sel) {
        e.preventDefault();
        setSel(null);
        return;
      }
      if (menu) {
        e.preventDefault();
        setMenu(null);
        return;
      }
      if (suggest) {
        e.preventDefault();
        setSuggest(null);
        return;
      }
      if (tagOpen) {
        e.preventDefault();
        setTagOpen(false);
        return;
      }
      if (blockSelection.ids.length > 0) {
        e.preventDefault();
        setBlockSel(EMPTY_SELECTION);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [linkOpen, composer, findOpen, colorPicker, blockMenu, refPicker, sel, menu, suggest, tagOpen, blockSelection]);

  // Выход из zoom блока по Escape (если не открыт попап и не идёт выделение блоков).
  useEffect(() => {
    if (!zoomedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (menu || suggest || blockMenu || refPicker || blockSelection.ids.length > 0) return;
      setZoomId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomedId, menu, suggest, blockMenu, refPicker, blockSelection.ids.length]);

  const dropOn = (targetId: string, e: JSX.TargetedDragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    const attFile = files.find(
      (f) =>
        f.type.startsWith('image/') ||
        f.type === 'application/pdf' ||
        /\.pdf$/i.test(f.name || ''),
    );
    if (attFile) {
      e.preventDefault();
      setDragId(null);
      const idx = blocks.findIndex((b) => b.id === targetId);
      if (idx >= 0) insertFileBlock(attFile, idx);
      return;
    }
    e.preventDefault();
    const sourceId = dragId;
    setDragId(null);
    if (!sourceId || sourceId === targetId) return;
    const from = blocks.findIndex((b) => b.id === sourceId);
    const to = blocks.findIndex((b) => b.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...blocks];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setBlocks(next);
  };

  const scrollToBlock = (id: string) => {
    const el = document.querySelector<HTMLElement>(
      `.blocks [data-block-id="${id}"], .preview [data-block-id="${id}"]`,
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    // Виртуализация: блок ещё не отрисован — расширяем окно и доскроллим после рендера.
    if (virtualActive && blocks.some((b) => b.id === id)) setScrollTargetId(id);
  };

  // Виртуализация: доскролл к блоку, который был вне окна рендера.
  useEffect(() => {
    if (!scrollTargetId) return;
    const el = document.querySelector<HTMLElement>(
      `.blocks [data-block-id="${scrollTargetId}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: 'auto', block: 'center' });
    const timer = window.setTimeout(() => setScrollTargetId(null), 120);
    return () => window.clearTimeout(timer);
  }, [scrollTargetId, virtWindow.start, virtWindow.end]);

  /** Клик по ссылке ((id)) в блоке: переход к блоку на странице или открытие страницы. */
  const handleRefClick = (r: ResolvedBlockRef) => {
    if (!r.resolved || !r.block || !r.page) {
      onToast?.(tr("Блок не найден: {0}", r.ref.id), 'info');
      return;
    }
    if (keyOf(r.page) === keyOf(page)) {
      if (zoomedId && zoomedId !== r.block.id) setZoomId(r.block.id);
      setBlockSel(selectSingle(blocks, r.block.id));
      scrollToBlock(r.block.id);
    } else {
      onOpenPage?.(r.page);
    }
  };

  /** Клик по wiki-ссылке, инлайн-тегу или по подсвеченной цитате комментария. */
  const handleContentClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>, isPreview: boolean) => {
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
  };

  const captureSelection = () => {
    const s = window.getSelection();
    if (!s || s.rangeCount === 0 || s.isCollapsed) {
      setSel(null);
      return;
    }
    const range = s.getRangeAt(0);
    const quote = s.toString().replace(/\s+/g, ' ').trim();
    if (!quote) {
      setSel(null);
      return;
    }
    const startNode = range.startContainer;
    const endNode = range.endContainer;
    const startEl = startNode.nodeType === 1 ? (startNode as HTMLElement) : startNode.parentElement;
    const endEl = endNode.nodeType === 1 ? (endNode as HTMLElement) : endNode.parentElement;
    const blockEl = startEl?.closest('.block__text[data-block-id]') as HTMLElement | null;
    const blockEnd = endEl?.closest('.block__text[data-block-id]') as HTMLElement | null;
    const root = blocksRef.current;
    if (!blockEl || blockEl !== blockEnd || !root?.contains(blockEl)) {
      setSel(null);
      return;
    }
    const blockId = blockEl.getAttribute('data-block-id') ?? '';
    const block = blocks.find((b) => b.id === blockId);
    if (!block || !COMMENTABLE.includes(block.type)) {
      setSel(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    const width = window.innerWidth || 900;
    const x = Math.min(Math.max(rect.left + rect.width / 2, 240), width - 240);
    const y = Math.max(rect.top - 8, 56);
    const start = textOffsetIn(blockEl, range.startContainer, range.startOffset);
    const end = textOffsetIn(blockEl, range.endContainer, range.endOffset);
    setLinkOpen(false);
    setLinkUrl('');
    setSel({ blockId, quote: quote.slice(0, 400), x, y, start, end });
  };

  /** Оборачивает выделенный фрагмент markdown-разметкой (инлайн-форматирование). */
  const wrapSelection = (open: string, close: string) => {
    if (!sel) return;
    const block = blocks.find((b) => b.id === sel.blockId);
    if (!block) return;
    const text = block.text ?? '';
    const start = Math.max(0, Math.min(sel.start, text.length));
    const end = Math.max(start, Math.min(sel.end, text.length));
    const inner = text.slice(start, end);
    if (!inner) return;
    const nextText = text.slice(0, start) + open + inner + close + text.slice(end);
    setSel(null);
    setLinkOpen(false);
    setLinkUrl('');
    updateBlock(block.id, { text: nextText });
    setPending({
      id: block.id,
      at: 'end',
      offset: start + open.length + inner.length + close.length,
    });
  };

  const applyLink = () => {
    if (!sel) return;
    const raw = linkUrl.trim();
    if (!raw) return;
    const url = /^(https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`;
    const block = blocks.find((b) => b.id === sel.blockId);
    if (!block) return;
    const text = block.text ?? '';
    const start = Math.max(0, Math.min(sel.start, text.length));
    const end = Math.max(start, Math.min(sel.end, text.length));
    const inner = text.slice(start, end) || raw;
    const ins = `[${inner}](${url})`;
    const nextText = text.slice(0, start) + ins + text.slice(end);
    setSel(null);
    setLinkOpen(false);
    setLinkUrl('');
    updateBlock(block.id, { text: nextText });
    setPending({ id: block.id, at: 'end', offset: start + ins.length });
  };

  /** Добавляет тег с канонизацией написания (синхронизация с уже существующими тегами). */
  const addTag = (value: string) => {
    const t = canonicalTag(value, tagIndex);
    if (!t) return;
    if (!page.tags.some((x) => x.toLowerCase() === t.toLowerCase())) {
      onChange({ ...page, tags: [...page.tags, t] });
    }
    setTagInput('');
    setTagOpen(false);
    setTagActive(0);
  };

  const submitComment = () => {
    if (!composer) return;
    const text = composer.text.trim();
    if (!text) return;
    const next = addComment(page, {
      blockId: composer.blockId,
      quote: composer.quote,
      text,
    });
    const added = next.comments?.[next.comments.length - 1];
    onChange(next);
    setComposer(null);
    setSel(null);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      /* ignore */
    }
    if (added) onSelectComment?.(added.id);
  };

  const openIconPicker = () => {
    const r = iconBtnRef.current?.getBoundingClientRect();
    setIconPicker({ x: r ? r.left : 40, y: r ? r.bottom + 6 : 80 });
  };

  const previewHtml = preview ? renderPageHtml(page, { pages, baseFiles }) : '';

  const blockMenuItems = (): CtxItem[] =>
    buildBlockMenuItems({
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
    });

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

  // Сворачиваемые разделы: скрываем блоки под свёрнутым заголовком до следующего заголовка.
  const headingLevel = (t: BlockType): number => (t === 'h1' ? 1 : t === 'h2' ? 2 : t === 'h3' ? 3 : 0);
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
  const toggleFold = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Двойной клик по пустому месту страницы — новый блок в этой точке (в рамках общей сетки).
  const onBlocksDblClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement | null;
    if (
      zoomedId ||
      !t ||
      t.closest(
        '.block__text, input, textarea, button, a, .sketch, .table-block, .db, .mention-menu, .slash-menu, .block__embed, .block__refs, .block__transclusion',
      )
    ) {
      return;
    }
    const container = blocksRef.current;
    if (!container) return;
    e.preventDefault();
    let idx = blocks.length;
    const rows = container.querySelectorAll<HTMLElement>('.block');
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.bottom) {
        const rowId = rows[i].getAttribute('data-block-id');
        const real = rowId ? blocks.findIndex((b) => b.id === rowId) : -1;
        idx = real >= 0 ? real : virtualActive ? virtWindow.start + i : i;
        break;
      }
    }
    const nb = createBlock('p');
    setBlocks([...blocks.slice(0, idx), nb, ...blocks.slice(idx)]);
    setPending({ id: nb.id, at: 'start' });
  };

  return (
    <div class="editor">
      <div class="editor__bar">
        <button
          type="button"
          class="editor__icon"
          onClick={onBack}
          title={tr("К старту")}
          aria-label={tr("К старту")}
        >
          <Icon name="arrow-left" />
        </button>
        <button
          type="button"
          class={page.pinned ? 'editor__icon is-active' : 'editor__icon'}
          title={page.pinned ? tr("Убрать из избранного") : tr("В избранное")}
          aria-label={page.pinned ? tr("Убрать из избранного") : tr("В избранное")}
          aria-pressed={!!page.pinned}
          onClick={() => onChange({ ...page, pinned: !page.pinned })}
        >
          <Icon name="star" />
        </button>
        <span class="editor__spacer" />
        <button
          type="button"
          class={preview ? 'editor__icon is-active' : 'editor__icon'}
          title={preview ? tr("Редактировать") : tr("Просмотр (рендер markdown)")}
          aria-label={preview ? tr("Редактировать") : tr("Просмотр")}
          aria-pressed={preview}
          onClick={() => setPreview((v) => !v)}
        >
          <Icon name={preview ? 'pencil' : 'eye'} />
        </button>
        <button
          type="button"
          class={wysiwyg ? 'editor__icon editor__icon--wysiwyg is-active' : 'editor__icon editor__icon--wysiwyg'}
          title={
            wysiwyg
              ? tr("WYSIWYG: выключить форматированный вид")
              : tr("WYSIWYG: показывать форматирование без markdown-разметки")
          }
          aria-label={tr("WYSIWYG (форматированный вид)")}
          aria-pressed={wysiwyg}
          onClick={() => {
            setWysiwyg((v) => {
              const next = !v;
              writeBoolPref(WYSIWYG_STORAGE_KEY, next);
              return next;
            });
          }}
        >
          <span class="editor__wysiwyg-label" aria-hidden="true">
            Aa
          </span>
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Скачать страницу в Markdown")}
          aria-label={tr("Скачать страницу в Markdown")}
          onClick={() => downloadPageMd(page)}
        >
          <Icon name="download" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Печать / PDF")}
          aria-label={tr("Печать или PDF")}
          onClick={() => printPage(page)}
        >
          <Icon name="printer" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Скачать весь vault в ZIP")}
          aria-label={tr("Скачать весь vault в ZIP")}
          onClick={onExportZip}
        >
          <Icon name="archive" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Сниппеты: создать/редактировать библиотеку")}
          aria-label={tr("Сниппеты")}
          onClick={() => openSnippets()}
        >
          <Icon name="list" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("История версий")}
          aria-label={tr("История версий")}
          onClick={onHistory}
        >
          <Icon name="history" />
        </button>
        {onToggleDock && (
          <button
            type="button"
            class={dockOpen ? 'editor__icon is-active' : 'editor__icon'}
            title={tr("Правая панель: комментарии, оглавление, связи, ИИ (Ctrl+Shift+D)")}
            aria-label={tr("Правая панель")}
            aria-pressed={!!dockOpen}
            onClick={onToggleDock}
          >
            <Icon name="panel-right" />
            {openCount > 0 && <span class="editor__badge">{openCount}</span>}
          </button>
        )}
      </div>

      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav class="crumbs" aria-label={tr("Путь страницы")}>
          {breadcrumbs.flatMap((p) => [
            <button
              type="button"
              key={`c-${keyOf(p)}`}
              class="crumbs__item"
              onClick={() => onOpenPage?.(p)}
            >
              {p.icon ? <PageIconView icon={p.icon} color={p.iconColor} size={14} /> : null}
              {p.title || tr("Без названия")}
            </button>,
            <span key={`s-${keyOf(p)}`} class="crumbs__sep" aria-hidden="true">
              →
            </span>,
          ])}
          <span class="crumbs__current">{page.title || tr("Без названия")}</span>
        </nav>
      )}

      <div class="title-row">
        <button
          type="button"
          ref={iconBtnRef}
          class={page.icon ? 'title-icon is-set' : 'title-icon'}
          title={tr("Иконка и цвет страницы")}
          aria-label={tr("Иконка страницы")}
          onClick={openIconPicker}
        >
          {page.icon ? (
            <PageIconView icon={page.icon} color={page.iconColor} size={22} />
          ) : (
            <Icon name="plus" size={16} />
          )}
        </button>
        <input
          class="editor__title"
          value={page.title}
          placeholder={tr("Без названия")}
          onInput={(e) => onChange({ ...page, title: e.currentTarget.value })}
        />
      </div>

      {iconPicker && (
        <PageIconPicker
          x={iconPicker.x}
          y={iconPicker.y}
          icon={page.icon}
          color={page.iconColor}
          onClose={() => setIconPicker(null)}
          onPick={(icon, color) => {
            const patch: Partial<Page> = { icon };
            if (color !== undefined) patch.iconColor = color;
            onChange({ ...page, ...patch });
          }}
        />
      )}

      <div class="tags">
        {page.tags.map((t) => (
          <span class={`tag ${tagColorClass(t)}`} key={t}>
            #{t}
            <button
              type="button"
              class="tag__del"
              title={tr("Убрать тег")}
              aria-label={tr("Убрать тег {0}", t)}
              onClick={() =>
                onChange({ ...page, tags: page.tags.filter((x) => x !== t) })
              }
            >
              ×
            </button>
          </span>
        ))}
        <span class="tags__wrap">
          <input
            class="tags__input"
            placeholder={tr("+ тег")}
            aria-label={tr("Добавить тег")}
            role="combobox"
            aria-expanded={tagOpen && tagSuggestions.length > 0}
            aria-autocomplete="list"
            autoComplete="off"
            value={tagInput}
            onFocus={() => setTagOpen(true)}
            onBlur={() => setTagOpen(false)}
            onInput={(e) => {
              setTagInput(e.currentTarget.value);
              setTagActive(0);
              setTagOpen(true);
            }}
            onKeyDown={(e) => {
              const open = tagOpen && tagSuggestions.length > 0;
              if (e.key === 'ArrowDown' && open) {
                e.preventDefault();
                setTagActive((i) => (i + 1) % tagSuggestions.length);
                return;
              }
              if (e.key === 'ArrowUp' && open) {
                e.preventDefault();
                setTagActive((i) => (i - 1 + tagSuggestions.length) % tagSuggestions.length);
                return;
              }
              if (e.key === 'Escape') {
                setTagOpen(false);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                const picked = open
                  ? tagSuggestions[Math.min(tagActive, tagSuggestions.length - 1)]
                  : null;
                if (!tagInput.trim() && !picked) return;
                e.preventDefault();
                addTag(picked ? picked.tag : tagInput);
              }
            }}
          />
          {tagOpen && tagSuggestions.length > 0 && (
            <span class="tags__suggest" role="listbox" aria-label={tr("Существующие теги")}>
              {tagSuggestions.map((s, i) => (
                <button
                  type="button"
                  key={s.tag}
                  role="option"
                  aria-selected={i === tagActive}
                  class={i === tagActive ? 'tags__suggest-item is-active' : 'tags__suggest-item'}
                  title={tr("Выбрать существующий тег")}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setTagActive(i)}
                  onClick={() => addTag(s.tag)}
                >
                  <span class="tags__suggest-name">#{s.tag}</span>
                  <span class="tags__suggest-count" title={tr("Страниц с этим тегом")}>
                    {s.count}
                  </span>
                </button>
              ))}
            </span>
          )}
        </span>
      </div>

      {findOpen && (
        <FindBar
          findQuery={findQuery}
          onFindQuery={(value) => {
            setFindQuery(value);
            setFindIndex(0);
          }}
          onFindKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setFindOpen(false);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              setFindIndex((i) => (matches.length ? (i + 1) % matches.length : 0));
            }
          }}
          replaceWith={replaceWith}
          onReplaceWith={setReplaceWith}
          findCase={findCase}
          onFindCase={(value) => {
            setFindCase(value);
            setFindIndex(0);
          }}
          findRegex={findRegex}
          onFindRegex={(value) => {
            setFindRegex(value);
            setFindIndex(0);
          }}
          findWhole={findWhole}
          onFindWhole={(value) => {
            setFindWhole(value);
            setFindIndex(0);
          }}
          findError={findError}
          matchCount={matches.length}
          activeMatch={activeMatch}
          onNext={() => setFindIndex((i) => (matches.length ? (i + 1) % matches.length : 0))}
          onReplaceOne={doReplaceOne}
          onReplaceAll={doReplaceAll}
          onClose={() => setFindOpen(false)}
        />
      )}

      {!preview && blockSelection.ids.length > 0 && (
        <BlockselBar
          count={blockSelection.ids.length}
          canPaste={clipBlocks.length > 0}
          onCopy={() => copyBlockSelection()}
          onCut={cutBlockSelection}
          onPaste={() => pasteBlockClipboard()}
          onDelete={() => requestBlockDelete(blockSelection.ids)}
          onPickColor={(r) =>
            setColorPicker({ x: r.left, y: r.bottom + 4, ids: [...blockSelection.ids] })
          }
          onMoveUp={() => moveBlockSelection('up')}
          onMoveDown={() => moveBlockSelection('down')}
          onTurn={turnBlockSelection}
          onCollapse={collapseBlockSelection}
          onExpand={expandBlockSelection}
          onSaveSnippet={() =>
            openSnippets(blocks.filter((x) => blockSelection.ids.includes(x.id)))
          }
          onClear={() => setBlockSel(EMPTY_SELECTION)}
        />
      )}

      {!preview && zoomedId && zoomBlock && (
        <ZoomBar
          pageTitle={page.title || tr("Без названия")}
          excerptShort={blockExcerpt(zoomBlock, 60)}
          excerptLong={blockExcerpt(zoomBlock, 160)}
          onExit={() => setZoomId(null)}
        />
      )}

      {preview ? (
        <div
          ref={previewRef}
          class="preview"
          onClick={(e) => handleContentClick(e, true)}
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      ) : (
        <div
          ref={blocksRef}
          class={
            virtualActive
              ? `blocks blocks--virtual${wysiwyg ? ' blocks--wysiwyg' : ''}`
              : wysiwyg
                ? 'blocks blocks--wysiwyg'
                : 'blocks'
          }
          onDblClick={onBlocksDblClick}
          onClick={(e) => handleContentClick(e, false)}
          onMouseUp={captureSelection}
          onKeyUp={(e) => {
            if (e.shiftKey || e.key === 'Shift') captureSelection();
          }}
        >
          {virtualActive && virtWindow.topPad > 0 && (
            <div
              class="blocks__spacer blocks__spacer--top"
              aria-hidden="true"
              style={{ height: `${Math.max(0, Math.round(virtWindow.topPad))}px` }}
            />
          )}
          {blocks.slice(virtWindow.start, virtWindow.end).map((block, relIndex) => {
            const index = virtualActive ? virtWindow.start + relIndex : relIndex;
            if (zoomedId && block.id !== zoomedId) return null;
            if (hiddenIds.has(block.id) && block.id !== zoomedId) return null;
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
                key={block.id}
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
                    setBlockSel((prev) =>
                      selectRange(blocks, prev.anchor ?? block.id, block.id),
                    );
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
          })}
          {virtualActive && virtWindow.bottomPad > 0 && (
            <div
              class="blocks__spacer blocks__spacer--bottom"
              aria-hidden="true"
              style={{ height: `${Math.max(0, Math.round(virtWindow.bottomPad))}px` }}
            />
          )}
        </div>
      )}

      {sel && !composer && (
        <SelectionToolbar
          sel={sel}
          linkOpen={linkOpen}
          linkUrl={linkUrl}
          onWrap={wrapSelection}
          onToggleLink={() => setLinkOpen((v) => !v)}
          onComment={() => {
            setComposer({ blockId: sel.blockId, quote: sel.quote, x: sel.x, y: sel.y, text: '' });
            setSel(null);
          }}
          onAi={
            onAiBlock
              ? () => {
                  const q = sel.quote;
                  setSel(null);
                  onAiBlock(q);
                }
              : undefined
          }
          onLinkUrl={setLinkUrl}
          onApplyLink={applyLink}
          onLinkKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyLink();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setLinkOpen(false);
            }
          }}
        />
      )}

      {composer && (
        <CommentComposer
          composer={composer}
          onChangeText={(text) => setComposer({ ...composer, text })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setComposer(null);
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              submitComment();
            }
          }}
          onSubmit={submitComment}
          onCancel={() => setComposer(null)}
        />
      )}

      {colorPicker && (() => {
        const first = blocks.find((b) => b.id === colorPicker.ids[0]);
        return (
          <BlockColorPicker
            x={colorPicker.x}
            y={colorPicker.y}
            bg={first?.bg}
            color={first?.color}
            count={colorPicker.ids.length}
            onPick={(bg, color) => applyBlockColor(colorPicker.ids, bg, color)}
            onClose={() => setColorPicker(null)}
          />
        );
      })()}

      {blockMenu && (
        <ContextMenu
          x={blockMenu.x}
          y={blockMenu.y}
          items={blockMenuItems()}
          onClose={() => setBlockMenu(null)}
        />
      )}

      {refPicker && (
        <BlockRefPicker
          pages={refPages}
          currentPage={page}
          mode={refPicker.mode}
          onPick={(target) => insertBlockRef(target, refPicker.mode)}
          onClose={() => setRefPicker(null)}
        />
      )}

      <SnippetsDialog
        open={snippetsOpen}
        snippets={activeSnippets}
        sourceBlocks={snippetsSeed}
        onClose={() => setSnippetsOpen(false)}
        onChange={updateSnippets}
        onToast={onToast}
      />

      <ConfirmDialog
        open={pendingBlockDelete !== null}
        title={tr("Удалить блоки")}
        message={tr(
          "Будет удалено блоков: {0}. Действие нельзя отменить средствами редактора. Продолжить?",
          pendingBlockDelete?.count ?? 0,
        )}
        confirmLabel={tr("Удалить")}
        onConfirm={confirmPendingBlockDelete}
        onCancel={() => setPendingBlockDelete(null)}
      />
    </div>
  );
}
