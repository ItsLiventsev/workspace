import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Block, BlockType, Page } from '../core/types';
import { createBlock, matchMarkdownShortcut } from '../core/blocks';
import { createSketch } from '../core/sketch';
import { SketchCanvas } from './SketchCanvas';
import { codeFileExtension, downloadCodeBlock, downloadPageMd, printPage } from '../core/export';
import {
  SUPPORTED_LANGUAGES,
  detectLanguage,
  normalizeLang,
} from '../core/highlight';
import { highlightCodeInWorker } from '../core/highlightWorker';
import { parseMarkdown, serializeBlock } from '../core/md';
import { escapeHtml, renderInline, renderPageHtml } from '../core/render';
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
import { createDatabase, parseDatabase, serializeDatabase } from '../core/db';
import { parseBaseEmbed } from '../core/db2';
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
import { renderMathBlock } from '../core/math';
import {
  buildPageVars,
  parseLogLines,
  parseMetricSpec,
  renderLineChartSvg,
  renderSparklineSvg,
  substituteVars,
} from '../core/live';
import {
  addColumn as addColumnCol,
  createColumnsModel,
  parseColumns,
  removeColumn as removeColumnCol,
  serializeColumns,
  setColumnText,
} from '../core/columns';
import { tagColorClass } from '../core/tagColor';
import { canonicalTag, collectTagIndex, suggestTags } from '../core/tagSync';
import { PageIconView } from './PageIcon';
import { PageIconPicker } from './PageIconPicker';
import { BlockColorPicker } from './BlockColorPicker';
import { blockColorStyle, withBlockColors } from '../core/blockColors';
import { renderSnippet, type Snippet } from '../core/snippets';
import { SnippetsDialog } from './SnippetsDialog';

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

export type MenuType =
  | BlockType
  | 'action:date'
  | 'action:time'
  | 'action:datetime'
  | 'callout-warning'
  | 'callout-tip'
  | 'columns-2'
  | 'columns-3'
  | 'columns-4'
  | `plugin:${string}`
  | `snippet:${string}`;

export interface MenuItem {
  id: string;
  type: MenuType;
  label: string;
  group: string;
  icon: string;
  shortcut?: string;
  keywords?: string;
  description: string;
  previewTitle?: string;
  /** Пункт плагина: id плагина и (опционально) запрошенный тип блока. */
  pluginId?: string;
  pluginBlockType?: string;
  /** Пункт сниппета: id сниппета. */
  snippetId?: string;
}

const MENU_ITEMS: MenuItem[] = [
  { id: 'h1', type: 'h1', group: tr("Заголовки"), label: tr("Большой заголовок"), icon: 'H₁', shortcut: tr("# + пробел"), keywords: tr("h1 заголовок heading"), description: tr("Создать большой заголовок секции"), previewTitle: tr("Большой заголовок") },
  { id: 'h2', type: 'h2', group: tr("Заголовки"), label: tr("Средний заголовок"), icon: 'H₂', shortcut: tr("## + пробел"), keywords: tr("h2 заголовок heading"), description: tr("Создать средний заголовок секции"), previewTitle: tr("Средний заголовок") },
  { id: 'h3', type: 'h3', group: tr("Заголовки"), label: tr("Малый заголовок"), icon: 'H₃', shortcut: tr("### + пробел"), keywords: tr("h3 заголовок heading"), description: tr("Создать малый заголовок секции"), previewTitle: tr("Малый заголовок") },
  { id: 'todo', type: 'todo', group: tr("Списки"), label: tr("Список задач"), icon: '☑', shortcut: tr("- [ ] + пробел"), keywords: tr("todo задача чек-лист checklist"), description: tr("Список задач с флажками") },
  { id: 'bullets', type: 'bullets', group: tr("Списки"), label: tr("Маркированный список"), icon: '•', shortcut: tr("- + пробел"), keywords: tr("bullets список маркированный"), description: tr("Создать маркированный список") },
  { id: 'ordered', type: 'ordered', group: tr("Списки"), label: tr("Нумерованный список"), icon: '1.', shortcut: tr("1. + пробел"), keywords: tr("ordered нумерованный список"), description: tr("Создать нумерованный список") },
  { id: 'tags', type: 'tags', group: tr("Основные"), label: tr("Теги"), icon: '🏷', keywords: tr("tags теги метки облако чипы"), description: tr("Кликабельные теги всех страниц со счётчиком — клик открывает страницы с этим тегом"), previewTitle: tr("Теги") },
  { id: 'p', type: 'p', group: tr("Основные"), label: tr("Текст"), icon: '¶', keywords: tr("paragraph текст абзац"), description: tr("Обычный абзац текста") },
  { id: 'quote', type: 'quote', group: tr("Основные"), label: tr("Цитата"), icon: '❝', shortcut: tr("> + пробел"), keywords: tr("quote цитата"), description: tr("Оформить текст как цитату") },
  { id: 'callout', type: 'callout', group: tr("Основные"), label: tr("Заметка"), icon: '💡', keywords: tr("callout заметка note"), description: tr("Заметка с иконкой-подсказкой"), previewTitle: tr("Заметка") },
  { id: 'callout-warning', type: 'callout-warning', group: tr("Основные"), label: tr("Предупреждение"), icon: '⚠️', keywords: tr("warning предупреждение осторожно"), description: tr("Выделить важное предупреждение"), previewTitle: tr("Предупреждение") },
  { id: 'callout-tip', type: 'callout-tip', group: tr("Основные"), label: tr("Совет"), icon: '⭐', keywords: tr("tip совет подсказка"), description: tr("Совет или рекомендация"), previewTitle: tr("Совет") },
  { id: 'divider', type: 'divider', group: tr("Основные"), label: tr("Разделитель"), icon: '—', shortcut: '---', keywords: tr("divider разделитель линия hr"), description: tr("Горизонтальная линия-разделитель") },
  { id: 'pagebreak', type: 'pagebreak', group: tr("Основные"), label: tr("Разрыв страницы"), icon: '✂', keywords: tr("pagebreak разрыв страницы печать"), description: tr("Начать новую страницу при печати и в PDF") },
  { id: 'code', type: 'code', group: tr("Основные"), label: tr("Блок кода"), icon: '</>', shortcut: '```', keywords: tr("code код"), description: tr("Вставить форматированный блок кода"), previewTitle: tr("console.log(\"Привет\")") },
  { id: 'math', type: 'math', group: tr("Основные"), label: tr("Блок формул (LaTeX)"), icon: '∑', keywords: tr("math формула latex formula"), description: tr("Блочная формула LaTeX: дроби, степени, корни, греческие буквы"), previewTitle: 'x² + y² = z²' },
  { id: 'image', type: 'image', group: tr("Медиа"), label: tr("Изображение"), icon: '🖼', shortcut: 'Ctrl+V', keywords: tr("image картинка изображение фото"), description: tr("Вставить изображение из буфера или перетащить файл") },
  { id: 'audio', type: 'audio', group: tr("Медиа"), label: tr("Аудио"), icon: '🎵', keywords: tr("audio аудио звук"), description: tr("Аудиоплеер по ссылке (mp3/ogg/…)"), previewTitle: tr("Аудио") },
  { id: 'video', type: 'video', group: tr("Медиа"), label: tr("Видео"), icon: '🎬', keywords: tr("video видео"), description: tr("Видеоплеер по ссылке (mp4/webm/…)"), previewTitle: tr("Видео") },
  { id: 'link', type: 'link', group: tr("Медиа"), label: tr("Ссылка"), icon: '🔗', keywords: tr("link ссылка url"), description: tr("Карточка внешней ссылки"), previewTitle: 'https://example.com' },
  { id: 'pdf', type: 'pdf', group: tr("Медиа"), label: 'PDF', icon: '📄', keywords: tr("pdf документ"), description: tr("Вставить PDF из буфера или перетащить файл") },
  { id: 'toggle', type: 'toggle', group: tr("Структура"), label: tr("Сворачиваемый блок"), icon: '▾', keywords: tr("toggle details сворачиваемый спойлер"), description: tr("Блок с заголовком и скрываемым содержимым"), previewTitle: tr("Подробнее…") },
  { id: 'children', type: 'children', group: tr("Структура"), label: tr("Вложенные документы"), icon: '🗂', keywords: tr("children вложенные документы подстраницы дочерние"), description: tr("Показать список всех дочерних страниц этой страницы"), previewTitle: tr("Вложенные документы") },
  { id: 'columns-2', type: 'columns-2', group: tr("Структура"), label: tr("2 колонки"), icon: '▥', keywords: tr("columns колонки две 2"), description: tr("Разделить блок на две колонки") },
  { id: 'columns-3', type: 'columns-3', group: tr("Структура"), label: tr("3 колонки"), icon: '▥', keywords: tr("columns колонки три 3"), description: tr("Разделить блок на три колонки") },
  { id: 'columns-4', type: 'columns-4', group: tr("Структура"), label: tr("4 колонки"), icon: '▥', keywords: tr("columns колонки четыре 4"), description: tr("Разделить блок на четыре колонки") },
  { id: 'table', type: 'table', group: tr("Структура"), label: tr("Таблица"), icon: '▦', keywords: tr("table таблица"), description: tr("Вставить таблицу с настройками и фильтрами") },
  { id: 'mermaid', type: 'mermaid', group: tr("Расширения"), label: tr("Диаграмма Mermaid"), icon: '📊', keywords: tr("mermaid диаграмма схема"), description: tr("Блок-схема из текста (graph/flowchart)") },
  { id: 'metric', type: 'metric', group: tr("Расширения"), label: tr("Живой показатель"), icon: '📈', keywords: tr("metric метрика показатель график live"), description: tr("Живой блок: значение, единица и inline SVG-график (JSON с history/series)") },
  { id: 'canvas', type: 'canvas', group: tr("Расширения"), label: tr("Канвас"), icon: '🎨', keywords: tr("canvas канвас холст рисование доска"), description: tr("Холст для рисования со слоями") },
  { id: 'db', type: 'db', group: tr("Расширения"), label: tr("База данных"), icon: '🗃', keywords: tr("database база данных db"), description: tr("Таблица-база с представлениями и записями") },
  { id: 'date', type: 'action:date', group: tr("Вставка"), label: tr("Текущая дата"), icon: '📅', keywords: tr("date дата"), description: tr("Вставить сегодняшнюю дату") },
  { id: 'time', type: 'action:time', group: tr("Вставка"), label: tr("Текущее время"), icon: '🕒', keywords: tr("time время"), description: tr("Вставить текущее время") },
  { id: 'datetime', type: 'action:datetime', group: tr("Вставка"), label: tr("Текущая дата и время"), icon: '📅', keywords: tr("datetime дата время"), description: tr("Вставить дату и время") },
];

function filterMenu(query: string, extra: MenuItem[] = []): MenuItem[] {
  const all = extra.length ? [...MENU_ITEMS, ...extra] : MENU_ITEMS;
  const q = query.trim().toLowerCase();
  if (!q) return all;
  return all.filter((it) =>
    `${it.label} ${it.group} ${it.keywords ?? ''}`.toLowerCase().includes(q),
  );
}

const THIN_BLOCKS: BlockType[] = ['divider', 'image', 'canvas', 'pdf'];
const CUSTOM_BLOCKS: BlockType[] = ['children', 'tags', 'pagebreak', 'audio', 'video', 'link', 'toggle', 'math', 'metric', 'columns'];

/** Все типы блоков, которые редактор умеет создавать (для пунктов плагинов). */
const KNOWN_BLOCK_TYPES: ReadonlySet<string> = new Set<string>([
  'p',
  'h1',
  'h2',
  'h3',
  'bullets',
  'ordered',
  'todo',
  'quote',
  'code',
  'callout',
  'divider',
  'image',
  'canvas',
  'pdf',
  'table',
  'db',
  'mermaid',
  'children',
  'tags',
  'pagebreak',
  'audio',
  'video',
  'link',
  'toggle',
  'math',
  'metric',
  'columns',
]);

const TABLE_DEFAULT = [tr("| Заголовок | Заголовок |"), '| --- | --- |', '|  |  |'].join('\n');

type MenuState = { blockId: string; query: string; active: number } | null;
type PendingFocus = { id: string; at: 'start' | 'end'; offset?: number } | null;

type SuggestKind = 'page' | 'tag' | 'wiki';
interface SuggestState {
  blockId: string;
  kind: SuggestKind;
  query: string;
  start: number;
  end: number;
  active: number;
}
interface SuggestItem {
  label: string;
  hint?: string;
  value: string;
}

const SUGGEST_PAGE_RE = /(^|[\s(])@([\p{L}\p{N}_ .-]{0,40})$/u;
const SUGGEST_TAG_RE = /(^|[\s(])#([\p{L}\p{N}_-]{0,30})$/u;
const SUGGEST_WIKI_RE = /(^|[\s(])\[\[([^\[\]\n]{0,60})$/u;

function detectSuggest(
  text: string,
  caret: number,
): { kind: SuggestKind; query: string; start: number; end: number } | null {
  const before = text.slice(0, caret);
  let m = SUGGEST_WIKI_RE.exec(before);
  if (m) return { kind: 'wiki', query: m[2], start: m.index + m[1].length, end: caret };
  m = SUGGEST_PAGE_RE.exec(before);
  if (m) return { kind: 'page', query: m[2], start: m.index + m[1].length, end: caret };
  m = SUGGEST_TAG_RE.exec(before);
  if (m) return { kind: 'tag', query: m[2], start: m.index + m[1].length, end: caret };
  return null;
}

function placeCaret(el: HTMLElement, atEnd: boolean): void {
  if (el instanceof HTMLTextAreaElement) {
    const pos = atEnd ? el.value.length : 0;
    el.setSelectionRange(pos, pos);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(range);
}

function placeCaretAtOffset(el: HTMLElement, offset: number): void {
  if (el instanceof HTMLTextAreaElement) {
    const pos = Math.max(0, Math.min(Math.round(offset), el.value.length));
    el.setSelectionRange(pos, pos);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let acc = 0;
  let last: Text | null = null;
  while ((node = walker.nextNode())) {
    const t = node as Text;
    const len = t.data.length;
    if (offset <= acc + len) {
      const range = document.createRange();
      range.setStart(t, Math.max(0, offset - acc));
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    acc += len;
    last = t;
  }
  if (last) {
    const range = document.createRange();
    range.setStart(last, last.data.length);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    placeCaret(el, true);
  }
}

function caretOffset(el: HTMLElement): number {
  if (el instanceof HTMLTextAreaElement) {
    return el.selectionEnd ?? el.value.length;
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return (el.textContent ?? '').length;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.endContainer)) return (el.textContent ?? '').length;
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.endContainer, range.endOffset);
  return pre.toString().length;
}

/** Начало и конец выделения в символах текста contenteditable (по его текстовым узлам). */
function selectionOffsets(el: HTMLElement): { start: number; end: number } {
  if (el instanceof HTMLTextAreaElement) {
    const len = el.value.length;
    const start = el.selectionStart ?? len;
    const end = el.selectionEnd ?? start;
    return { start: Math.min(start, len), end: Math.min(Math.max(end, start), len) };
  }
  const len = (el.textContent ?? '').length;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return { start: len, end: len };
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
    return { start: len, end: len };
  }
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  pre.setEnd(range.endContainer, range.endOffset);
  const end = pre.toString().length;
  return { start: Math.max(0, Math.min(start, len)), end: Math.max(0, Math.min(end, len)) };
}

/** Копирование текста в буфер с резервным путём для офлайн-окружений без Clipboard API. */
async function copyCodeText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* переходим к резервному способу */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Блок кода: настройки отображения и клавиши редактирования
// ---------------------------------------------------------------------------

/** Сколько строк показывать в свёрнутом длинном блоке кода. */
const CODE_COLLAPSE_LINES = 20;
const CODE_INDENT = '  ';
const CODE_WRAP_KEY = 'itsnotes.code.wrap';
const CODE_NUMS_KEY = 'itsnotes.code.numbers';

/** Автопары: открывающий символ → закрывающий. */
const CODE_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
};

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* localStorage недоступен */
  }
  return fallback;
}

function writeBoolPref(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* игнорируем */
  }
}

type CodeKeyResult =
  | { kind: 'edit'; text: string; caret: number }
  | { kind: 'move'; caret: number }
  | { kind: 'none' }
  | null;

interface CodeKeyInput {
  key: string;
  text: string;
  start: number;
  end: number;
  shift: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  composing?: boolean;
}

/**
 * Чистая логика клавиш в блоке кода: Tab/Shift+Tab (2 пробела), Enter с сохранением
 * отступа и продолжением `//`, автопары `() [] {} "" '' `` ` `` и пропуск закрывающей.
 * `null` — клавишу обрабатывает браузер как обычно.
 */
function codeKeyEdit(input: CodeKeyInput): CodeKeyResult {
  const { key, text, shift, ctrl, meta, alt, composing } = input;
  if (ctrl || meta || alt || composing) return null;
  const start = Math.max(0, Math.min(input.start, text.length));
  const end = Math.max(start, Math.min(input.end, text.length));

  if (key === 'Tab') {
    if (shift) {
      // Убираем до двух пробелов в начале каждой затронутой строки.
      const lineStart = text.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = text.indexOf('\n', end);
      if (lineEnd < 0) lineEnd = text.length;
      const chunk = text.slice(lineStart, lineEnd);
      let removed = 0;
      let firstRemoved = 0;
      const outdented = chunk
        .split('\n')
        .map((ln, i) => {
          const m = /^ {1,2}/.exec(ln);
          const n = m ? m[0].length : 0;
          if (i === 0) firstRemoved = n;
          removed += n;
          return ln.slice(n);
        })
        .join('\n');
      if (!removed) return { kind: 'none' };
      return {
        kind: 'edit',
        text: text.slice(0, lineStart) + outdented + text.slice(lineEnd),
        caret: Math.max(lineStart, start - firstRemoved),
      };
    }
    return {
      kind: 'edit',
      text: text.slice(0, start) + CODE_INDENT + text.slice(end),
      caret: start + CODE_INDENT.length,
    };
  }

  if (key === 'Enter') {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineBefore = text.slice(lineStart, start);
    const lead = /^[ \t]*/.exec(lineBefore)?.[0] ?? '';
    let nextIndent = lead;
    // Продолжение строчного комментария //.
    if (/^[ \t]*\/\//.test(lineBefore)) {
      nextIndent = `${lead}// `;
    } else if (/[{\[(]\s*$/.test(lineBefore)) {
      nextIndent = lead + CODE_INDENT;
    }
    const ins = `\n${nextIndent}`;
    return {
      kind: 'edit',
      text: text.slice(0, start) + ins + text.slice(end),
      caret: start + ins.length,
    };
  }

  if (key === 'Backspace' && start === end && start > 0) {
    const prev = text[start - 1] ?? '';
    const next = text[start] ?? '';
    if (CODE_PAIRS[prev] && CODE_PAIRS[prev] === next) {
      return {
        kind: 'edit',
        text: text.slice(0, start - 1) + text.slice(start + 1),
        caret: start - 1,
      };
    }
    return null;
  }

  // Автопары и пропуск уже стоящей закрывающей скобки/кавычки.
  if (Object.prototype.hasOwnProperty.call(CODE_PAIRS, key)) {
    const close = CODE_PAIRS[key];
    const nextChar = text[end] ?? '';
    const prevChar = text[start - 1] ?? '';
    if (start === end && nextChar === close && key !== '(' && key !== '[' && key !== '{') {
      // Курсор перед уже закрытой кавычкой — перешагиваем её.
      return { kind: 'move', caret: start + 1 };
    }
    const pairAllowed = nextChar === '' || /[\s)\]},.;:]/.test(nextChar);
    if (start !== end) {
      const selected = text.slice(start, end);
      const ins = key + selected + close;
      return {
        kind: 'edit',
        text: text.slice(0, start) + ins + text.slice(end),
        caret: start + ins.length,
      };
    }
    const isQuote = key === '"' || key === "'" || key === '`';
    if (isQuote && /\w/.test(prevChar)) return null;
    if (!pairAllowed) return null;
    return {
      kind: 'edit',
      text: text.slice(0, start) + key + close + text.slice(end),
      caret: start + key.length,
    };
  }

  if (key === ')' || key === ']' || key === '}' || key === '"' || key === "'" || key === '`') {
    if (start === end && (text[start] ?? '') === key) {
      return { kind: 'move', caret: start + 1 };
    }
  }

  return null;
}

/** Текстовые блоки, к которым можно привязать комментарий. */
const COMMENTABLE: BlockType[] = ['p', 'h1', 'h2', 'h3', 'bullets', 'ordered', 'todo', 'quote', 'callout', 'code'];

/** Первый текстовый Range с цитатой внутри элемента (для подсветки комментариев). */
function quoteRangeInElement(root: HTMLElement, quote: string): Range | null {
  const q = (quote ?? '').trim();
  if (!q) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let full = '';
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    nodes.push(t);
    full += t.data;
  }
  let idx = full.indexOf(q);
  if (idx < 0) idx = full.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return null;
  const end = idx + q.length;
  let acc = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  for (const t of nodes) {
    const len = t.data.length;
    if (!startNode && idx < acc + len) {
      startNode = t;
      startOff = idx - acc;
    }
    if (!endNode && end <= acc + len) {
      endNode = t;
      endOff = end - acc;
      break;
    }
    acc += len;
  }
  if (!startNode || !endNode) return null;
  const r = document.createRange();
  r.setStart(startNode, startOff);
  r.setEnd(endNode, endOff);
  return r;
}

/** Смещение в тексте элемента по точке (узлу и смещению) внутри contenteditable. */
function textOffsetIn(root: HTMLElement, node: Node, offset: number): number {
  try {
    // Range корректно считает и текстовые узлы, и границы на элементе (тройной клик, selectNodeContents).
    const r = document.createRange();
    r.selectNodeContents(root);
    r.setEnd(node, offset);
    return r.toString().length;
  } catch {
    return 0;
  }
}

function findBlockElement(root: ParentNode, blockId: string, editableOnly: boolean): HTMLElement | null {
  const sel = editableOnly ? '.block__text[data-block-id]' : '[data-block-id]';
  const list = root.querySelectorAll<HTMLElement>(sel);
  for (const el of list) if (el.getAttribute('data-block-id') === blockId) return el;
  return null;
}

interface EditableProps {
  block: Block;
  placeholder?: string;
  className?: string;
  /** WYSIWYG-light: показывать отформатированный rich-слой поверх (блок не в фокусе). */
  rich?: boolean;
  onInput: (text: string, caret: number) => void;
  onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => void;
  onPaste?: (e: JSX.TargetedClipboardEvent<HTMLDivElement>) => void;
}

function EditableBlock({
  block,
  placeholder,
  className,
  rich,
  onInput,
  onKeyDown,
  onPaste,
}: EditableProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = (el.innerText ?? '').replace(/\n$/, '');
    const wanted = block.text ?? '';
    if (current !== wanted) el.textContent = wanted;
  }, [block.text]);

  const richHtml = rich ? renderInline(block.text ?? '') : '';

  return (
    <div class={rich ? 'block__text-wrap block__text-wrap--rich' : 'block__text-wrap'}>
      <div
        ref={ref}
        class={className ? `block__text ${className}` : 'block__text'}
        contentEditable
        spellcheck={false}
        data-block-id={block.id}
        data-placeholder={placeholder ?? ''}
        onInput={(e) => {
          const el = e.currentTarget as HTMLDivElement;
          const text = (el.innerText ?? '').replace(/\n$/, '');
          onInput(text, caretOffset(el));
        }}
        onKeyDown={(e) => onKeyDown(e)}
        onPaste={(e) => onPaste?.(e)}
      />
      {rich && (
        <div
          class="block__rich"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: richHtml }}
        />
      )}
    </div>
  );
}

interface SlashMenuProps {
  query: string;
  active: number;
  extraItems?: MenuItem[];
  onHover: (i: number) => void;
  onPick: (item: MenuItem) => void;
}

function SlashMenu({ query, active, extraItems, onHover, onPick }: SlashMenuProps) {
  const items = filterMenu(query, extraItems);
  const current = items.length ? items[Math.min(active, items.length - 1)] : null;
  let lastGroup = '';
  return (
    <div class="slash-panel" role="menu">
      <div class="slash-menu">
        <div class="slash-menu__search">{query ? `/${query}` : tr("/ Введите для поиска")}</div>
        {items.length === 0 && <div class="slash-menu__empty">{tr("Ничего не найдено")}</div>}
        {items.map((item, i) => {
          const showGroup = item.group !== lastGroup;
          if (showGroup) lastGroup = item.group;
          return (
            <div key={item.id}>
              {showGroup && <div class="slash-menu__group">{item.group}</div>}
              <button
                type="button"
                class={i === active ? 'slash-menu__item is-active' : 'slash-menu__item'}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => onHover(i)}
                onClick={() => onPick(item)}
              >
                <span class="slash-menu__icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span class="slash-menu__label">{item.label}</span>
                {item.shortcut && <span class="slash-menu__hint">{item.shortcut}</span>}
              </button>
            </div>
          );
        })}
      </div>
      {current && (
        <div class="slash-preview" aria-hidden="true">
          <div class="slash-preview__sample">
            <span class="slash-preview__title">{current.previewTitle ?? current.label}</span>
            <span class="slash-preview__bar" />
          </div>
          <div class="slash-preview__desc">{current.description}</div>
        </div>
      )}
    </div>
  );
}

/** Блок «Вложенные документы»: список дочерних страниц текущей страницы. */
function ChildrenBlock({
  page,
  pages,
  onOpenPage,
}: {
  page: Page;
  pages?: Page[];
  onOpenPage?: (p: Page) => void;
}) {
  const key = keyOf(page);
  const kids = (pages ?? []).filter((p) => p.parent === key);
  return (
    <div class="block__children">
      <div class="block__children-head">
        <Icon name="tree" size={14} />
        <span>{tr("Вложенные документы")}</span>
        <span class="block__children-count">{kids.length}</span>
      </div>
      {kids.length === 0 ? (
        <div class="block__hint">
          {tr("Вложенных страниц нет — создайте подстраницу через меню страницы в сайдбаре (правая кнопка → «Новая подстраница»).")} </div>
      ) : (
        <ul class="block__children-list">
          {kids.map((k) => (
            <li key={keyOf(k)}>
              <button
                type="button"
                class="block__child-link"
                onClick={() => onOpenPage?.(k)}
              >
                {k.icon ? (
                  <PageIconView icon={k.icon} color={k.iconColor} size={15} />
                ) : (
                  <Icon name="file" size={14} />
                )}
                <span>{k.title || tr("Без названия")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Блоки «Аудио», «Видео», «Ссылка»: URL + плеер/карточка. */
function MediaBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const src = (block.src ?? '').trim();
  const url = /^https?:\/\//i.test(src) ? src : '';
  const kind = block.type;
  return (
    <div class={`block__media block__media--${kind}`}>
      <input
        class="block__media-url"
        type="url"
        placeholder={
          kind === 'audio'
            ? tr("Ссылка на аудио (https://…mp3)")
            : kind === 'video'
              ? tr("Ссылка на видео (https://…mp4)")
              : tr("Ссылка (https://…)")
        }
        aria-label={tr("Ссылка")}
        value={block.src ?? ''}
        onInput={(e) => onPatch({ src: e.currentTarget.value })}
      />
      {src && kind === 'audio' && url && <audio class="block__audio" controls src={url} />}
      {src && kind === 'video' && url && <video class="block__video" controls src={url} />}
      {src && kind === 'link' && (
        <a
          class="block__link-card"
          href={/^(https?:\/\/|mailto:)/i.test(src) ? src : `https://${src}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="link" size={14} />
          <span>{src}</span>
        </a>
      )}
      {src && (kind === 'audio' || kind === 'video') && !url && (
        <div class="block__hint">{tr("Укажите ссылку http(s):// для воспроизведения.")}</div>
      )}
    </div>
  );
}

/** Сворачиваемый блок (details): заголовок + содержимое. */
function ToggleBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div class="block__toggle">
      <div class="block__toggle-head">
        <button
          type="button"
          class="block__toggle-btn"
          aria-expanded={open}
          title={open ? tr("Свернуть") : tr("Развернуть")}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '▾' : '▸'}
        </button>
        <input
          class="block__toggle-summary"
          value={block.caption ?? ''}
          placeholder={tr("Заголовок сворачиваемого блока")}
          aria-label={tr("Заголовок сворачиваемого блока")}
          onInput={(e) => onPatch({ caption: e.currentTarget.value })}
        />
      </div>
      {open && (
        <textarea
          class="block__toggle-body"
          rows={Math.max(2, (block.text ?? '').split('\n').length)}
          value={block.text ?? ''}
          placeholder={tr("Содержимое…")}
          aria-label={tr("Содержимое сворачиваемого блока")}
          onInput={(e) => onPatch({ text: e.currentTarget.value })}
        />
      )}
    </div>
  );
}

/** Блок «Колонки» (2–4): текстовые колонки в общей сетке. */
function ColumnsBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const model = parseColumns(block.text ?? '');
  const commit = (next: typeof model) => onPatch({ text: serializeColumns(next) });
  return (
    <div class="block__columns">
      <div class="block__columns-bar">
        <span class="block__columns-count">{tr("Колонки:")} {model.cells.length}</span>
        <button
          type="button"
          class="block__columns-btn"
          disabled={model.cells.length >= 4}
          onClick={() => commit(addColumnCol(model))}
        >
          {tr("+ колонка")} </button>
        <button
          type="button"
          class="block__columns-btn"
          disabled={model.cells.length <= 2}
          onClick={() => commit(removeColumnCol(model))}
        >
          {tr("− колонка")} </button>
      </div>
      <div
        class="block__columns-grid"
        style={{ gridTemplateColumns: `repeat(${model.cells.length}, minmax(0, 1fr))` }}
      >
        {model.cells.map((c, i) => (
          <textarea
            key={i}
            class="block__columns-cell"
            rows={Math.max(3, c.split('\n').length)}
            value={c}
            placeholder={tr("Колонка {0}…", i + 1)}
            aria-label={tr("Колонка {0}", i + 1)}
            onInput={(e) => commit(setColumnText(model, i, e.currentTarget.value))}
          />
        ))}
      </div>
    </div>
  );
}

/** Блок формул LaTeX с живым предпросмотром. */
function MathBlock({
  block,
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const html = renderMathBlock(block.text ?? '');
  return (
    <div class="block__math">
      <textarea
        class="block__math-input"
        rows={Math.max(1, (block.text ?? '').split('\n').length)}
        spellcheck={false}
        value={block.text ?? ''}
        placeholder="LaTeX: \frac{a}{b}, x^2, \sqrt{x}"
        aria-label={tr("Формула LaTeX")}
        onInput={(e) => onPatch({ text: e.currentTarget.value })}
      />
      {html ? (
        <div class="block__math-preview" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div class="block__hint">{tr("Предпросмотр формулы появится здесь.")}</div>
      )}
    </div>
  );
}

/** Блок тегов: кликабельные чипы всех тегов страниц со счётчиком; клик открывает страницы с тегом. */
function TagsBlock({
  page,
  pages,
  onTagClick,
}: {
  page: Page;
  pages?: Page[];
  onTagClick?: (tag: string) => void;
}) {
  const list = pages ?? [];
  const hasSelf = list.some((p) => p.id === page.id || keyOf(p) === keyOf(page));
  const src = hasSelf ? list : [page, ...list];
  const tags = collectTagIndex(src);
  return (
    <div class="block__tags">
      <div class="block__tags-head">
        <span aria-hidden="true">🏷</span>
        <span>{tr("Теги")}</span>
        <span class="block__tags-count">{tags.length}</span>
      </div>
      {tags.length === 0 ? (
        <div class="block__hint">
          {tr("Тегов пока нет — добавьте тег к любой странице (поле под заголовком или #тег в тексте), и он появится здесь.")} </div>
      ) : (
        <div class="block__tags-list" role="group" aria-label={tr("Теги страниц")}>
          {tags.map((t) => (
            <button
              type="button"
              key={t.tag}
              class={`block__tag ${tagColorClass(t.tag)}`}
              title={tr("Показать страницы с тегом #{0} ({1})", t.tag, t.count)}
              onClick={() => onTagClick?.(t.tag)}
            >
              <span class="block__tag-name">#{t.tag}</span>
              <span class="block__tag-count">{t.count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Живой блок-показатель: JSON со значением/историей и inline SVG-график. */
function MetricBlock({
  block,
  vars,
  onPatch,
}: {
  block: Block;
  vars: Record<string, string>;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const text = block.text ?? '';
  const rendered = substituteVars(text, vars);
  const spec = parseMetricSpec(rendered);
  let chart = '';
  let title = '';
  let valueText = '';
  if (spec) {
    title = spec.title || tr("Показатель");
    valueText = `${spec.value}${spec.unit ? ' ' + spec.unit : ''}`;
    chart =
      spec.series.length >= 2
        ? renderLineChartSvg(spec.series, { unit: spec.unit })
        : spec.history.length >= 2
          ? renderSparklineSvg(spec.history)
          : '';
  } else {
    const series = parseLogLines(rendered);
    if (series.length >= 2) {
      chart = renderLineChartSvg(series);
      title = tr("Лог");
    }
  }
  return (
    <div class="block__metric">
      <textarea
        class="block__metric-input"
        rows={Math.min(6, Math.max(2, text.split('\n').length))}
        spellcheck={false}
        value={text}
        placeholder={tr("{\"title\":\"Загрузка\",\"value\":42,\"unit\":\"%\",\"history\":[1,2,3]}")}
        aria-label={tr("Живой показатель (JSON)")}
        onInput={(e) => onPatch({ text: e.currentTarget.value })}
      />
      {chart ? (
        <div class="block__metric-preview">
          <div class="block__metric-head">
            <span class="block__metric-title">{title}</span>
            {valueText && <span class="block__metric-value">{valueText}</span>}
          </div>
          <div class="block__metric-chart" dangerouslySetInnerHTML={{ __html: chart }} />
        </div>
      ) : (
        <div class="block__hint">
          {tr("JSON вида")} {'{"title":"…","value":42,"unit":"%","history":[1,2,3]}'} {tr("или строки лога «t v» — появится график.")} </div>
      )}
    </div>
  );
}

interface CodeBlockProps {
  block: Block;
  wrap: boolean;
  numbers: boolean;
  onToggleWrap: () => void;
  onToggleNumbers: () => void;
  onPatch: (patch: Partial<Block>) => void;
  onToast?: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onInput: (text: string, caret: number) => void;
  onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => void;
  onPaste: (e: JSX.TargetedClipboardEvent<HTMLDivElement>) => void;
}

/**
 * Блок кода v2: панель (язык, «Авто», копировать, перенос строк, номера строк,
 * свернуть, скачать .ext), подсвеченный предпросмотр длинного свёрнутого кода
 * и contenteditable-редактор с удобным вводом (см. codeKeyEdit).
 */
function CodeBlock({
  block,
  wrap,
  numbers,
  onToggleWrap,
  onToggleNumbers,
  onPatch,
  onToast,
  onInput,
  onKeyDown,
  onPaste,
}: CodeBlockProps) {
  const text = block.text ?? '';
  const lang = normalizeLang(block.language);
  const lines = text.split('\n');
  const lineCount = lines.length;
  const isLong = lineCount > CODE_COLLAPSE_LINES;
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const focusAfterExpand = useRef(false);
  const [highlighted, setHighlighted] = useState('');

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!expanded || !focusAfterExpand.current) return;
    focusAfterExpand.current = false;
    const el = rootRef.current?.querySelector<HTMLElement>('.block__text[data-block-id]');
    if (el) {
      el.focus();
      placeCaret(el, true);
    }
  }, [expanded]);

  const collapsed = isLong && !expanded;

  useEffect(() => {
    if (!collapsed) {
      setHighlighted('');
      return undefined;
    }
    let alive = true;
    const snippet = lines.slice(0, CODE_COLLAPSE_LINES).join('\n');
    setHighlighted('');
    highlightCodeInWorker(snippet, lang)
      .then((html) => {
        if (alive) setHighlighted(html);
      })
      .catch(() => {
        if (alive) setHighlighted(escapeHtml(snippet));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed, lang, text]);

  const doCopy = async () => {
    const ok = await copyCodeText(text);
    if (!ok) {
      onToast?.(tr("Не удалось скопировать"), 'error');
      return;
    }
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1600);
    onToast?.(tr("Скопировано"), 'success');
  };

  const pickLang = (value: string) => {
    const next = normalizeLang(value);
    onPatch({ language: next || undefined });
  };

  const guessLang = () => {
    const detected = detectLanguage(text);
    if (detected) onPatch({ language: detected });
    else onToast?.(tr("Язык не определён"), 'info');
  };

  const extraLang =
    lang && !(SUPPORTED_LANGUAGES as readonly string[]).includes(lang) ? lang : '';
  const ext = codeFileExtension(lang);

  return (
    <div
      ref={rootRef}
      class={[
        'code-block',
        `code-block--${lang || 'plain'}`,
        wrap ? 'code-block--wrap' : '',
        numbers && !wrap ? 'code-block--nums' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div class="code-block__bar" role="toolbar" aria-label={tr("Панель блока кода")}>
        <select
          class="code-block__lang"
          aria-label={tr("Язык блока кода")}
          title={tr("Язык блока кода (сохраняется в .md)")}
          value={lang}
          onChange={(e) => pickLang(e.currentTarget.value)}
        >
          <option value="">{tr("Без языка")}</option>
          {SUPPORTED_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
          {extraLang && <option value={extraLang}>{extraLang}</option>}
        </select>
        <button
          type="button"
          class="code-block__btn"
          title={tr("Определить язык по содержимому")}
          onClick={guessLang}
        >
          {tr("Авто")} </button>
        <span class="code-block__spacer" />
        <button
          type="button"
          class={copied ? 'code-block__btn is-active' : 'code-block__btn'}
          title={tr("Скопировать чистый код")}
          onClick={() => void doCopy()}
        >
          {copied ? tr("Скопировано ✓") : tr("Копировать")}
        </button>
        <button
          type="button"
          class={wrap ? 'code-block__btn is-active' : 'code-block__btn'}
          title={tr("Перенос длинных строк")}
          aria-pressed={wrap}
          onClick={onToggleWrap}
        >
          {tr("Перенос")} </button>
        <button
          type="button"
          class={numbers ? 'code-block__btn is-active' : 'code-block__btn'}
          title={
            wrap
              ? tr("Номера строк (скрыты при переносе строк)")
              : tr("Номера строк")
          }
          aria-pressed={numbers}
          onClick={onToggleNumbers}
        >
          №
        </button>
        {isLong && expanded && (
          <button
            type="button"
            class="code-block__btn"
            title={tr("Свернуть длинный код")}
            onClick={() => setExpanded(false)}
          >
            {tr("Свернуть")} </button>
        )}
        <button
          type="button"
          class="code-block__btn"
          title={tr("Скачать код файлом .{0}", ext)}
          onClick={() => downloadCodeBlock(text, lang)}
        >
          {tr("Скачать .")}{ext}
        </button>
      </div>

      {collapsed ? (
        <div class="code-block__collapsed-wrap">
          <pre
            class={lang ? `md-code md-code--${lang} code-block__collapsed` : 'md-code code-block__collapsed'}
            title={tr("Нажмите, чтобы развернуть и редактировать")}
            onClick={() => {
              focusAfterExpand.current = true;
              setExpanded(true);
            }}
          >
            <code
              dangerouslySetInnerHTML={{
                __html:
                  highlighted ||
                  escapeHtml(lines.slice(0, CODE_COLLAPSE_LINES).join('\n')),
              }}
            />
          </pre>
          <button
            type="button"
            class="code-block__more"
            onClick={() => {
              focusAfterExpand.current = true;
              setExpanded(true);
            }}
          >
            {tr("Показать ещё · осталось")} {lineCount - CODE_COLLAPSE_LINES} {tr("строк")} </button>
        </div>
      ) : (
        <div class="code-block__body">
          {numbers && !wrap && (
            <div class="code-block__gutter" aria-hidden="true">
              {lines.map((_, i) => (
                <span key={i}>{i + 1}</span>
              ))}
            </div>
          )}
          <textarea
            class="block__text code-block__editor"
            data-block-id={block.id}
            value={text}
            rows={Math.max(1, lineCount)}
            wrap={wrap ? 'soft' : 'off'}
            spellcheck={false}
            autocomplete="off"
            autocapitalize="off"
            aria-label={tr("Редактор блока кода")}
            placeholder={tr("Код…  Tab — отступ, Enter — новая строка")}
            onInput={(e) => {
              const el = e.currentTarget;
              onInput(el.value, el.selectionStart ?? el.value.length);
            }}
            onKeyDown={(e) =>
              onKeyDown(e as unknown as JSX.TargetedKeyboardEvent<HTMLDivElement>)
            }
            onPaste={(e) =>
              onPaste(e as unknown as JSX.TargetedClipboardEvent<HTMLDivElement>)
            }
          />
        </div>
      )}
    </div>
  );
}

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
  const pluginMenuItems: MenuItem[] = (pluginSlashItems ?? []).map((it) => ({
    id: `plugin:${it.pluginId}:${it.id}`,
    type: `plugin:${it.pluginId}:${it.id}` as MenuType,
    label: it.title,
    group: tr("Плагины"),
    icon: it.icon || '🧩',
    keywords: tr("{0} {1} {2} плагин plugin", it.title, it.hint ?? '', it.pluginId).toLowerCase(),
    description: it.hint || tr("Пункт плагина «{0}»", it.pluginId),
    previewTitle: it.title,
    pluginId: it.pluginId,
    pluginBlockType: it.blockType,
  }));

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

  const pickMenu = (block: Block, item: MenuItem) => {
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
  };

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

  const blockMenuItems = (): CtxItem[] => {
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
  };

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
        <div class="findbar" role="search" aria-label={tr("Поиск и замена")}>
          <input
            class="findbar__input"
            placeholder={tr("Найти на странице…")}
            aria-label={tr("Найти")}
            value={findQuery}
            autoFocus
            onInput={(e) => {
              setFindQuery(e.currentTarget.value);
              setFindIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                setFindIndex((i) => (matches.length ? (i + 1) % matches.length : 0));
              }
            }}
          />
          <input
            class="findbar__input"
            placeholder={tr("Заменить на…")}
            aria-label={tr("Заменить на")}
            value={replaceWith}
            onInput={(e) => setReplaceWith(e.currentTarget.value)}
          />
          <label class="findbar__check">
            <input
              type="checkbox"
              checked={findCase}
              onChange={(e) => {
                setFindCase(e.currentTarget.checked);
                setFindIndex(0);
              }}
            />
            {tr("Учитывать регистр")} </label>
          <label class="findbar__check" title={tr("Регулярное выражение (JavaScript)")}>
            <input
              type="checkbox"
              checked={findRegex}
              onChange={(e) => {
                setFindRegex(e.currentTarget.checked);
                setFindIndex(0);
              }}
            />
            regex
          </label>
          <label class="findbar__check" title={tr("Только целые слова")}>
            <input
              type="checkbox"
              checked={findWhole}
              onChange={(e) => {
                setFindWhole(e.currentTarget.checked);
                setFindIndex(0);
              }}
            />
            {tr("Слово целиком")} </label>
          <span
            class="findbar__count"
            style={findError ? { color: 'var(--hn-danger, #c0392b)' } : undefined}
            title={findError ?? undefined}
          >
            {findError
              ? tr("Ошибка regex: {0}", findError)
              : !findQuery
                ? tr("Введите запрос")
                : matches.length
                  ? tr("{0} из {1}", activeMatch + 1, matches.length)
                  : tr("Нет совпадений")}
          </span>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Следующее совпадение (Enter)")}
            onClick={() => setFindIndex((i) => (matches.length ? (i + 1) % matches.length : 0))}
          >
            {tr("Далее")} </button>
          <button type="button" class="findbar__btn" disabled={!matches.length} onClick={doReplaceOne}>
            {tr("Заменить")} </button>
          <button type="button" class="findbar__btn" disabled={!matches.length} onClick={doReplaceAll}>
            {tr("Заменить все")} </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Закрыть (Esc)")}
            aria-label={tr("Закрыть поиск и замену")}
            onClick={() => setFindOpen(false)}
          >
            ×
          </button>
        </div>
      )}

      {!preview && blockSelection.ids.length > 0 && (
        <div class="findbar blocksel-bar" role="toolbar" aria-label={tr("Действия с выбранными блоками")}>
          <span class="findbar__count">{tr("Выбрано блоков:")} {blockSelection.ids.length}</span>
          <button type="button" class="findbar__btn" onClick={() => copyBlockSelection()}>
            {tr("Копировать")} </button>
          <button type="button" class="findbar__btn" onClick={cutBlockSelection}>
            {tr("Вырезать")} </button>
          <button
            type="button"
            class="findbar__btn"
            disabled={!clipBlocks.length}
            onClick={() => pasteBlockClipboard()}
          >
            {tr("Вставить")} </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Удалить выбранные блоки (Delete)")}
            onClick={() => requestBlockDelete(blockSelection.ids)}
          >
            {tr("Удалить")} </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Цвет фона и текста выбранных блоков")}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setColorPicker({ x: r.left, y: r.bottom + 4, ids: [...blockSelection.ids] });
            }}
          >
            {tr("Цвет")} </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Переместить выбранные вверх (Alt+↑)")}
            onClick={() => moveBlockSelection('up')}
          >
            ↑
          </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Переместить выбранные вниз (Alt+↓)")}
            onClick={() => moveBlockSelection('down')}
          >
            ↓
          </button>
          <select
            class="findbar__btn"
            aria-label={tr("Преобразовать выбранные блоки")}
            title={tr("Преобразовать тип выбранных блоков")}
            value=""
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v && KNOWN_BLOCK_TYPES.has(v)) turnBlockSelection(v as BlockType);
            }}
          >
            <option value="">{tr("Преобразовать…")}</option>
            <option value="p">{tr("Текст")}</option>
            <option value="h1">{tr("Заголовок 1")}</option>
            <option value="h2">{tr("Заголовок 2")}</option>
            <option value="h3">{tr("Заголовок 3")}</option>
            <option value="bullets">{tr("Список")}</option>
            <option value="ordered">{tr("Нумерованный список")}</option>
            <option value="todo">{tr("Задача")}</option>
            <option value="quote">{tr("Цитата")}</option>
            <option value="callout">{tr("Заметка (callout)")}</option>
            <option value="code">{tr("Код")}</option>
          </select>
          <button type="button" class="findbar__btn" onClick={collapseBlockSelection}>
            {tr("Свернуть")} </button>
          <button type="button" class="findbar__btn" onClick={expandBlockSelection}>
            {tr("Развернуть")} </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Сохранить выбранные блоки как сниппет")}
            onClick={() =>
              openSnippets(blocks.filter((x) => blockSelection.ids.includes(x.id)))
            }
          >
            {tr("В сниппет")} </button>
          <button
            type="button"
            class="findbar__btn"
            title={tr("Снять выделение (Esc)")}
            onClick={() => setBlockSel(EMPTY_SELECTION)}
          >
            {tr("Снять")} </button>
        </div>
      )}

      {!preview && zoomedId && zoomBlock && (
        <nav class="zoom-bar" aria-label={tr("Фокус на блоке")}>
          <button
            type="button"
            class="zoom-bar__back"
            title={tr("Выйти из фокуса (Esc)")}
            onClick={() => setZoomId(null)}
          >
            {tr("← Вся страница")} </button>
          <span class="zoom-bar__sep" aria-hidden="true">
            /
          </span>
          <button
            type="button"
            class="zoom-bar__crumb"
            title={tr("Показать всю страницу")}
            onClick={() => setZoomId(null)}
          >
            {page.title || tr("Без названия")}
          </button>
          <span class="zoom-bar__sep" aria-hidden="true">
            /
          </span>
          <span class="zoom-bar__current" title={blockExcerpt(zoomBlock, 160)}>
            {blockExcerpt(zoomBlock, 60)}
          </span>
        </nav>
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
        <div
          class="sel-toolbar"
          role="toolbar"
          aria-label={tr("Форматирование выделения")}
          style={{ left: `${sel.x}px`, top: `${sel.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--b"
            title={tr("Жирный (**…**)")}
            aria-label={tr("Жирный")}
            onClick={() => wrapSelection('**', '**')}
          >
            {tr("Ж")} </button>
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--i"
            title={tr("Курсив (*…*)")}
            aria-label={tr("Курсив")}
            onClick={() => wrapSelection('*', '*')}
          >
            {tr("К")} </button>
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--code"
            title={tr("Код (`…`)")}
            aria-label={tr("Код")}
            onClick={() => wrapSelection('`', '`')}
          >
            {'</>'}
          </button>
          <button
            type="button"
            class="sel-toolbar__btn"
            title={tr("Выделение (==…==)")}
            aria-label={tr("Выделение")}
            onClick={() => wrapSelection('==', '==')}
          >
            ◐
          </button>
          <button
            type="button"
            class="sel-toolbar__btn"
            title={tr("Зачёркнутый (~~…~~)")}
            aria-label={tr("Зачёркнутый")}
            onClick={() => wrapSelection('~~', '~~')}
          >
            ~
          </button>
          <button
            type="button"
            class={linkOpen ? 'sel-toolbar__btn is-active' : 'sel-toolbar__btn'}
            title={tr("Ссылка [текст](url)")}
            aria-label={tr("Ссылка")}
            onClick={() => setLinkOpen((v) => !v)}
          >
            🔗
          </button>
          <span class="sel-toolbar__sep" aria-hidden="true" />
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--wide"
            title={tr("Комментировать выделенное")}
            onClick={() => {
              setComposer({ blockId: sel.blockId, quote: sel.quote, x: sel.x, y: sel.y, text: '' });
              setSel(null);
            }}
          >
            <Icon name="comment" size={14} />
            <span>{tr("Комментарий")}</span>
          </button>
          {onAiBlock && (
            <button
              type="button"
              class="sel-toolbar__btn sel-toolbar__btn--wide"
              title={tr("ИИ по выделенному фрагменту")}
              onClick={() => {
                const q = sel.quote;
                setSel(null);
                onAiBlock(q);
              }}
            >
              <Icon name="sparkles" size={14} />
              <span>{tr("ИИ")}</span>
            </button>
          )}
          {linkOpen && (
            <div class="sel-toolbar__link" onMouseDown={(e) => e.stopPropagation()}>
              <input
                class="sel-toolbar__input"
                autoFocus
                placeholder="https://…"
                value={linkUrl}
                onInput={(e) => setLinkUrl(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyLink();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setLinkOpen(false);
                  }
                }}
              />
              <button type="button" class="btn btn--primary" onClick={applyLink}>
                {tr("ОК")} </button>
            </div>
          )}
        </div>
      )}

      {composer && (
        <div
          class="comment-pop"
          style={{ left: `${composer.x}px`, top: `${composer.y}px` }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div class="comment-pop__quote">{composer.quote}</div>
          <textarea
            class="comment-pop__input"
            autoFocus
            placeholder={tr("Комментарий…  (Ctrl+Enter — добавить)")}
            value={composer.text}
            onInput={(e) => setComposer({ ...composer, text: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setComposer(null);
              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                submitComment();
              }
            }}
          />
          <div class="comment-pop__actions">
            <button
              type="button"
              class="btn btn--primary"
              disabled={!composer.text.trim()}
              onClick={submitComment}
            >
              {tr("Добавить")} </button>
            <button type="button" class="btn" onClick={() => setComposer(null)}>
              {tr("Отмена")} </button>
          </div>
        </div>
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
