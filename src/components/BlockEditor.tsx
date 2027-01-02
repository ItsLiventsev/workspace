import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Block, BlockType, Page } from '../core/types';
import { createBlock, matchMarkdownShortcut } from '../core/blocks';
import { downloadPageMd, printPage } from '../core/export';
import { serializeBlock } from '../core/md';
import { renderPageHtml } from '../core/render';
import {
  FALLBACK_VIEWPORT_HEIGHT,
  VIRTUAL_THRESHOLD,
  computeBlockWindow,
} from '../core/blockVirtual';
import { WYSIWYG_STORAGE_KEY } from '../core/wysiwyg';
import { keyOf } from '../core/pages';
import { findInPage, replaceInPage, getFindError, type FindOptions } from '../core/findreplace';
import {
  EMPTY_SELECTION,
  collapseSelected,
  copySelected,
  cutSelected,
  deleteSelected,
  expandSelected,
  moveSelected,
  normalizeSelection,
  pasteBlocks,
  selectAll as selectAllBlocks,
  selectRange,
  selectSingle,
  turnInto,
  type BlockOpResult,
  type SelectionState,
} from '../core/blockselection';
import {
  blockExcerpt,
  type ResolvedBlockRef,
} from '../core/blockRefs';
import { BlockRefPicker, type BlockRefPickerMode } from './BlockRefPicker';
import { collectRelatedTables } from '../core/dbLinks';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';
import { addComment, openComments } from '../core/comments';
import { buildPageVars } from '../core/live';
import { tagColorClass } from '../core/tagColor';
import { canonicalTag, collectTagIndex, suggestTags } from '../core/tagSync';
import { PageIconView } from './PageIcon';
import { PageIconPicker } from './PageIconPicker';
import { BlockColorPicker } from './BlockColorPicker';
import { withBlockColors } from '../core/blockColors';
import type { Snippet } from '../core/snippets';
import { SnippetsDialog } from './SnippetsDialog';
import {
  buildPluginMenuItems,
  type MenuItem,
  type MenuType,
} from './editor/editorMenu';
import {
  detectSuggest,
  findBlockElement,
  placeCaret,
  placeCaretAtOffset,
  quoteRangeInElement,
  type MenuState,
  type PendingFocus,
  type SuggestItem,
  type SuggestState,
} from './editor/editorDom';
import {
  CODE_NUMS_KEY,
  CODE_WRAP_KEY,
  copyCodeText,
  readBoolPref,
  writeBoolPref,
} from './editor/codeKeyEdit';
import { pickMenuForBlock } from './editor/pickMenu';
import { buildBlockMenuItems } from './editor/blockMenu';
import { BlockselBar, FindBar, ZoomBar } from './editor/EditorBars';
import { CommentComposer, SelectionToolbar } from './editor/SelectionUi';
import { handleBlockPaste, insertFileBlock, type BlockPasteDeps } from './editor/paste';
import { handleBlockKeyDown } from './editor/blockKeys';
import {
  BlockRow,
  computeHiddenIds,
  computeOrderedNumbers,
  type BlockRowContext,
} from './editor/BlockRow';
import {
  buildLinkPatch,
  buildWrapPatch,
  captureSelection,
  handleContentClick,
  type ContentClickDeps,
} from './editor/contentHandlers';
import {
  useBlockSelectionKeys,
  useCommentHighlights,
  useEditorEscape,
  useFindShortcut,
  useFocusedBlockTracking,
  usePageReset,
  usePendingFocusEffect,
  useResetFocusOnPreview,
  useScrollTargetEffect,
  useVirtualMeasure,
  useVirtualScrollListener,
  useZoomEscape,
} from './editor/useEditorEffects';
import {
  applySuggestPick,
  buildSuggestItems,
  handleInputText,
} from './editor/blockEditorInput';
import { EditorHeader } from './editor/EditorHeader';
import {
  collectVirtInclude,
  computeExtendedSelection,
  findDblClickInsertIndex,
  findDropAttachment,
  isBlockSelectionTrivial,
  isVirtualActive,
  moveBlockOnDrop,
  refMarkerFor,
  INLINE_REF_TYPES,
  virtualPadHeight,
  virtIncludeKey as joinVirtIncludeKey,
} from './editor/blockEditorHelpers';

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
  const virtualActive = isVirtualActive(blocks, preview, zoomedId);
  const virtInclude = collectVirtInclude(
    pending,
    menu,
    suggest,
    sel,
    composer,
    blockMenu,
    focusedBlockId,
    scrollTargetId,
  );
  const virtIncludeKey = joinVirtIncludeKey(virtInclude);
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

  useFindShortcut(setFindOpen);
  usePageReset({
    pageId: page.id,
    setMenu,
    setSuggest,
    setBlockMenu,
    setSel,
    setComposer,
    setIconPicker,
    setLinkOpen,
    setLinkUrl,
    setTagInput,
    setTagOpen,
    setTagActive,
    setBlockSel,
    setZoomId,
    setRefPicker,
    setFocusedBlockId,
    setScrollTargetId,
    measuredHeightsRef,
    setVirtScroll,
    setVirtMeasureVersion,
  });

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

  usePendingFocusEffect({
    pending,
    setPending,
    blocksRef,
    blocks,
    page,
    virtualActive,
    virtWindowStart: virtWindow.start,
    virtWindowEnd: virtWindow.end,
  });
  useVirtualScrollListener({
    virtualActive,
    blocksRef,
    setVirtScroll,
    pageId: page.id,
  });
  useVirtualMeasure({
    virtualActive,
    blocksRef,
    measuredHeightsRef,
    virtWindowStart: virtWindow.start,
    virtWindowEnd: virtWindow.end,
    blocks,
    setVirtMeasureVersion,
    pageId: page.id,
  });
  useFocusedBlockTracking({
    preview,
    blocksRef,
    pageId: page.id,
    setFocusedBlockId,
  });
  useResetFocusOnPreview(preview, setFocusedBlockId);
  useCommentHighlights({
    comments,
    pageBlocks: page.blocks,
    activeCommentId: activeCommentId ?? null,
    preview,
    blocksRef,
    previewRef,
  });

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
    if (isBlockSelectionTrivial(selectedBlocks)) {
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
    const marker = refMarkerFor(target, page, mode);
    setRefPicker(null);
    if (source && INLINE_REF_TYPES.has(source.type)) {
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
    const next = computeExtendedSelection(blocks, blockSelection, dir);
    if (next) setBlockSel(next);
  };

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

  const suggestItems = (s: SuggestState): SuggestItem[] => buildSuggestItems({ page, pages }, s);

  const pickSuggest = (block: Block, item: SuggestItem) =>
    applySuggestPick(block, item, { suggest, setSuggest, updateBlock, setPending });

  const handleInput = (block: Block, text: string, caret: number) =>
    handleInputText(block, text, caret, {
      blocks,
      menu,
      suggest,
      setMenu,
      setSuggest,
      setBlocks,
      updateBlock,
      setPending,
    });

  const pasteDeps: BlockPasteDeps = {
    blocks,
    setBlocks,
    updateBlock,
    setPending,
    setBlockSel,
    onStoreAsset,
    pastePlainRef,
  };

  const handlePaste = (
    block: Block,
    index: number,
    e: JSX.TargetedClipboardEvent<HTMLDivElement>,
  ) => handleBlockPaste(pasteDeps, block, index, e);

  const handleKeyDown = (
    block: Block,
    index: number,
    e: JSX.TargetedKeyboardEvent<HTMLDivElement>,
  ) =>
    handleBlockKeyDown(
      {
        blocks,
        blockSelection,
        suggest,
        menu,
        extraMenuItems,
        updateBlock,
        setBlocks,
        setPending,
        setBlockSel,
        setMenu,
        setSuggest,
        pastePlainRef,
        suggestItems,
        pickSuggest,
        pickMenu,
      },
      block,
      index,
      e,
    );

  useBlockSelectionKeys({
    blockSelection,
    blocks,
    clipBlocks,
    page,
    zoomedId,
    pastePlainRef,
    setBlockSel,
    extendBlockSelection,
    moveBlockSelection,
    copyBlockSelection,
    cutBlockSelection,
    pasteBlockClipboard,
    requestBlockDelete,
  });
  useEditorEscape({
    linkOpen,
    composer,
    findOpen,
    colorPicker,
    blockMenu,
    refPicker,
    sel,
    menu,
    suggest,
    tagOpen,
    blockSelection,
    setLinkOpen,
    setComposer,
    setFindOpen,
    setColorPicker,
    setBlockMenu,
    setRefPicker,
    setSel,
    setMenu,
    setSuggest,
    setTagOpen,
    setBlockSel,
  });
  useZoomEscape({
    zoomedId,
    menu,
    suggest,
    blockMenu,
    refPicker,
    blockSelection,
    setZoomId,
  });

  const dropOn = (targetId: string, e: JSX.TargetedDragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    const attFile = findDropAttachment(files);
    if (attFile) {
      e.preventDefault();
      setDragId(null);
      const idx = blocks.findIndex((b) => b.id === targetId);
      if (idx >= 0) insertFileBlock(pasteDeps, attFile, idx);
      return;
    }
    e.preventDefault();
    const sourceId = dragId;
    setDragId(null);
    const next = moveBlockOnDrop(blocks, sourceId, targetId);
    if (next) setBlocks(next);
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
  useScrollTargetEffect({
    scrollTargetId,
    setScrollTargetId,
    virtWindowStart: virtWindow.start,
    virtWindowEnd: virtWindow.end,
  });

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

  const contentClickDeps: ContentClickDeps = {
    blocks,
    comments,
    blocksRef,
    previewRef,
    onWikiClick,
    onTagClick,
    onSelectComment,
  };

  /** Клик по wiki-ссылке, инлайн-тегу или по подсвеченной цитате комментария. */
  const onContentClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>, isPreview: boolean) =>
    handleContentClick(contentClickDeps, e, isPreview);

  const onCaptureSelection = () =>
    captureSelection({ blocks, blocksRef, setSel, setLinkOpen, setLinkUrl });

  /** Оборачивает выделенный фрагмент markdown-разметкой (инлайн-форматирование). */
  const wrapSelection = (open: string, close: string) => {
    if (!sel) return;
    const block = blocks.find((b) => b.id === sel.blockId);
    if (!block) return;
    const patch = buildWrapPatch(block, sel, open, close);
    if (!patch) return;
    setSel(null);
    setLinkOpen(false);
    setLinkUrl('');
    updateBlock(block.id, { text: patch.text });
    setPending({ id: block.id, at: 'end', offset: patch.caret });
  };

  const applyLink = () => {
    if (!sel) return;
    const block = blocks.find((b) => b.id === sel.blockId);
    if (!block) return;
    const patch = buildLinkPatch(block, sel, linkUrl);
    if (!patch) return;
    setSel(null);
    setLinkOpen(false);
    setLinkUrl('');
    updateBlock(block.id, { text: patch.text });
    setPending({ id: block.id, at: 'end', offset: patch.caret });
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

  const numbers = computeOrderedNumbers(blocks);

  // Сворачиваемые разделы: скрываем блоки под свёрнутым заголовком до следующего заголовка.
  const hiddenIds = computeHiddenIds(blocks, collapsed);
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

  const rowCtx: BlockRowContext = {
    page,
    pages,
    baseFiles,
    refPages,
    relatedTables,
    pageVars,
    blocks,
    blockSelection,
    collapsed,
    wysiwyg,
    focusedBlockId,
    dragId,
    preview,
    menu,
    suggest,
    extraMenuItems,
    numbers,
    codeWrap,
    codeNumbers,
    onOpenPage,
    onTagClick,
    onToast,
    updateBlock,
    setBlockSel,
    setBlockMenu,
    setDragId,
    setMenu,
    dropOn,
    handleInput,
    handleKeyDown,
    handlePaste,
    pickMenu,
    pickSuggest,
    suggestItems,
    handleRefClick,
    toggleFold,
    toggleCodeWrap,
    toggleCodeNumbers,
  };

  return (
    <div class="editor">
      <EditorHeader
        page={page}
        preview={preview}
        wysiwyg={wysiwyg}
        onBack={onBack}
        onChange={onChange}
        setPreview={setPreview}
        setWysiwyg={setWysiwyg}
        onExportZip={onExportZip}
        openSnippets={() => openSnippets()}
        onHistory={onHistory}
        onToggleDock={onToggleDock}
        dockOpen={dockOpen}
        openCount={openCount}
        breadcrumbs={breadcrumbs}
        onOpenPage={onOpenPage}
        iconBtnRef={iconBtnRef}
        openIconPicker={openIconPicker}
        iconPicker={iconPicker}
        setIconPicker={setIconPicker}
      />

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
          onClick={(e) => onContentClick(e, true)}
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
          onClick={(e) => onContentClick(e, false)}
          onMouseUp={onCaptureSelection}
          onKeyUp={(e) => {
            if (e.shiftKey || e.key === 'Shift') onCaptureSelection();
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
            return <BlockRow key={block.id} block={block} index={index} ctx={rowCtx} />;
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
