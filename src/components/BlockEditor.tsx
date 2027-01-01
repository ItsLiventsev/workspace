import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Block, BlockType, Page } from '../core/types';
import { createBlock, matchMarkdownShortcut, splitBlock, mergeBlocks } from '../core/blocks';
import { createSketch } from '../core/sketch';
import { SketchCanvas } from './SketchCanvas';
import { downloadPageMd, printPage } from '../core/export';
import { parseMarkdown } from '../core/md';
import { renderPageHtml } from '../core/render';
import { keyOf } from '../core/pages';
import { findInPage, replaceInPage } from '../core/findreplace';
import { createDatabase, parseDatabase, serializeDatabase } from '../core/db';
import { DatabaseBlock } from './DatabaseBlock';
import { MermaidBlock } from './MermaidBlock';
import { TableBlock } from './TableBlock';
import { newId } from '../core/ids';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { Icon } from './Icon';
import { addComment, commentAtOffset, openComments } from '../core/comments';
import { EMBED_FULL_RE, findPageByTitle, pageAllTags } from '../core/wiki';
import { renderMathBlock } from '../core/math';
import { parseLogLines, parseMetricSpec, renderLineChartSvg, renderSparklineSvg } from '../core/live';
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

export interface BlockEditorProps {
  page: Page;
  /** Все страницы — для @-упоминаний и встраивания ![[Страница]]. */
  pages?: Page[];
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
  | 'columns-4';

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
}

const MENU_ITEMS: MenuItem[] = [
  { id: 'h1', type: 'h1', group: 'Заголовки', label: 'Большой заголовок', icon: 'H₁', shortcut: '# + пробел', keywords: 'h1 заголовок heading', description: 'Создать большой заголовок секции', previewTitle: 'Большой заголовок' },
  { id: 'h2', type: 'h2', group: 'Заголовки', label: 'Средний заголовок', icon: 'H₂', shortcut: '## + пробел', keywords: 'h2 заголовок heading', description: 'Создать средний заголовок секции', previewTitle: 'Средний заголовок' },
  { id: 'h3', type: 'h3', group: 'Заголовки', label: 'Малый заголовок', icon: 'H₃', shortcut: '### + пробел', keywords: 'h3 заголовок heading', description: 'Создать малый заголовок секции', previewTitle: 'Малый заголовок' },
  { id: 'todo', type: 'todo', group: 'Списки', label: 'Список задач', icon: '☑', shortcut: '- [ ] + пробел', keywords: 'todo задача чек-лист checklist', description: 'Список задач с флажками' },
  { id: 'bullets', type: 'bullets', group: 'Списки', label: 'Маркированный список', icon: '•', shortcut: '- + пробел', keywords: 'bullets список маркированный', description: 'Создать маркированный список' },
  { id: 'ordered', type: 'ordered', group: 'Списки', label: 'Нумерованный список', icon: '1.', shortcut: '1. + пробел', keywords: 'ordered нумерованный список', description: 'Создать нумерованный список' },
  { id: 'p', type: 'p', group: 'Основные', label: 'Текст', icon: '¶', keywords: 'paragraph текст абзац', description: 'Обычный абзац текста' },
  { id: 'quote', type: 'quote', group: 'Основные', label: 'Цитата', icon: '❝', shortcut: '> + пробел', keywords: 'quote цитата', description: 'Оформить текст как цитату' },
  { id: 'callout', type: 'callout', group: 'Основные', label: 'Заметка', icon: '💡', keywords: 'callout заметка note', description: 'Заметка с иконкой-подсказкой', previewTitle: 'Заметка' },
  { id: 'callout-warning', type: 'callout-warning', group: 'Основные', label: 'Предупреждение', icon: '⚠️', keywords: 'warning предупреждение осторожно', description: 'Выделить важное предупреждение', previewTitle: 'Предупреждение' },
  { id: 'callout-tip', type: 'callout-tip', group: 'Основные', label: 'Совет', icon: '⭐', keywords: 'tip совет подсказка', description: 'Совет или рекомендация', previewTitle: 'Совет' },
  { id: 'divider', type: 'divider', group: 'Основные', label: 'Разделитель', icon: '—', shortcut: '---', keywords: 'divider разделитель линия hr', description: 'Горизонтальная линия-разделитель' },
  { id: 'pagebreak', type: 'pagebreak', group: 'Основные', label: 'Разрыв страницы', icon: '✂', keywords: 'pagebreak разрыв страницы печать', description: 'Начать новую страницу при печати и в PDF' },
  { id: 'code', type: 'code', group: 'Основные', label: 'Блок кода', icon: '</>', shortcut: '```', keywords: 'code код', description: 'Вставить форматированный блок кода', previewTitle: 'console.log("Привет")' },
  { id: 'math', type: 'math', group: 'Основные', label: 'Блок формул (LaTeX)', icon: '∑', keywords: 'math формула latex formula', description: 'Блочная формула LaTeX: дроби, степени, корни, греческие буквы', previewTitle: 'x² + y² = z²' },
  { id: 'image', type: 'image', group: 'Медиа', label: 'Изображение', icon: '🖼', shortcut: 'Ctrl+V', keywords: 'image картинка изображение фото', description: 'Вставить изображение из буфера или перетащить файл' },
  { id: 'audio', type: 'audio', group: 'Медиа', label: 'Аудио', icon: '🎵', keywords: 'audio аудио звук', description: 'Аудиоплеер по ссылке (mp3/ogg/…)', previewTitle: 'Аудио' },
  { id: 'video', type: 'video', group: 'Медиа', label: 'Видео', icon: '🎬', keywords: 'video видео', description: 'Видеоплеер по ссылке (mp4/webm/…)', previewTitle: 'Видео' },
  { id: 'link', type: 'link', group: 'Медиа', label: 'Ссылка', icon: '🔗', keywords: 'link ссылка url', description: 'Карточка внешней ссылки', previewTitle: 'https://example.com' },
  { id: 'pdf', type: 'pdf', group: 'Медиа', label: 'PDF', icon: '📄', keywords: 'pdf документ', description: 'Вставить PDF из буфера или перетащить файл' },
  { id: 'toggle', type: 'toggle', group: 'Структура', label: 'Сворачиваемый блок', icon: '▾', keywords: 'toggle details сворачиваемый спойлер', description: 'Блок с заголовком и скрываемым содержимым', previewTitle: 'Подробнее…' },
  { id: 'children', type: 'children', group: 'Структура', label: 'Вложенные документы', icon: '🗂', keywords: 'children вложенные документы подстраницы дочерние', description: 'Показать список всех дочерних страниц этой страницы', previewTitle: 'Вложенные документы' },
  { id: 'tags', type: 'tags', group: 'Структура', label: 'Теги', icon: '🏷', keywords: 'tags теги метки облако чипы', description: 'Кликабельные теги всех страниц со счётчиком — клик открывает страницы с этим тегом', previewTitle: 'Теги' },
  { id: 'columns-2', type: 'columns-2', group: 'Структура', label: '2 колонки', icon: '▥', keywords: 'columns колонки две 2', description: 'Разделить блок на две колонки' },
  { id: 'columns-3', type: 'columns-3', group: 'Структура', label: '3 колонки', icon: '▥', keywords: 'columns колонки три 3', description: 'Разделить блок на три колонки' },
  { id: 'columns-4', type: 'columns-4', group: 'Структура', label: '4 колонки', icon: '▥', keywords: 'columns колонки четыре 4', description: 'Разделить блок на четыре колонки' },
  { id: 'table', type: 'table', group: 'Структура', label: 'Таблица', icon: '▦', keywords: 'table таблица', description: 'Вставить таблицу с настройками и фильтрами' },
  { id: 'mermaid', type: 'mermaid', group: 'Расширения', label: 'Диаграмма Mermaid', icon: '📊', keywords: 'mermaid диаграмма схема', description: 'Блок-схема из текста (graph/flowchart)' },
  { id: 'metric', type: 'metric', group: 'Расширения', label: 'Живой показатель', icon: '📈', keywords: 'metric метрика показатель график live', description: 'Живой блок: значение, единица и inline SVG-график (JSON с history/series)' },
  { id: 'canvas', type: 'canvas', group: 'Расширения', label: 'Канвас', icon: '🎨', keywords: 'canvas канвас холст рисование доска', description: 'Холст для рисования со слоями' },
  { id: 'db', type: 'db', group: 'Расширения', label: 'База данных', icon: '🗃', keywords: 'database база данных db', description: 'Таблица-база с представлениями и записями' },
  { id: 'date', type: 'action:date', group: 'Вставка', label: 'Текущая дата', icon: '📅', keywords: 'date дата', description: 'Вставить сегодняшнюю дату' },
  { id: 'time', type: 'action:time', group: 'Вставка', label: 'Текущее время', icon: '🕒', keywords: 'time время', description: 'Вставить текущее время' },
  { id: 'datetime', type: 'action:datetime', group: 'Вставка', label: 'Текущая дата и время', icon: '📅', keywords: 'datetime дата время', description: 'Вставить дату и время' },
];

function filterMenu(query: string): MenuItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return MENU_ITEMS;
  return MENU_ITEMS.filter((it) =>
    `${it.label} ${it.group} ${it.keywords ?? ''}`.toLowerCase().includes(q),
  );
}

const THIN_BLOCKS: BlockType[] = ['divider', 'image', 'canvas', 'pdf'];
const CUSTOM_BLOCKS: BlockType[] = ['children', 'tags', 'pagebreak', 'audio', 'video', 'link', 'toggle', 'math', 'metric', 'columns'];

const TABLE_DEFAULT = ['| Заголовок | Заголовок |', '| --- | --- |', '|  |  |'].join('\n');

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
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(range);
}

function placeCaretAtOffset(el: HTMLElement, offset: number): void {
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
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return (el.textContent ?? '').length;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.endContainer)) return (el.textContent ?? '').length;
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.endContainer, range.endOffset);
  return pre.toString().length;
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
  onInput: (text: string, caret: number) => void;
  onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => void;
  onPaste?: (e: JSX.TargetedClipboardEvent<HTMLDivElement>) => void;
}

function EditableBlock({ block, placeholder, onInput, onKeyDown, onPaste }: EditableProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = (el.innerText ?? '').replace(/\n$/, '');
    const wanted = block.text ?? '';
    if (current !== wanted) el.textContent = wanted;
  }, [block.text]);

  return (
    <div
      ref={ref}
      class="block__text"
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
  );
}

interface SlashMenuProps {
  query: string;
  active: number;
  onHover: (i: number) => void;
  onPick: (type: MenuType) => void;
}

function SlashMenu({ query, active, onHover, onPick }: SlashMenuProps) {
  const items = filterMenu(query);
  const current = items.length ? items[Math.min(active, items.length - 1)] : null;
  let lastGroup = '';
  return (
    <div class="slash-panel" role="menu">
      <div class="slash-menu">
        <div class="slash-menu__search">{query ? `/${query}` : '/ Введите для поиска'}</div>
        {items.length === 0 && <div class="slash-menu__empty">Ничего не найдено</div>}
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
                onClick={() => onPick(item.type)}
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
        <span>Вложенные документы</span>
        <span class="block__children-count">{kids.length}</span>
      </div>
      {kids.length === 0 ? (
        <div class="block__hint">
          Вложенных страниц нет — создайте подстраницу через меню страницы в сайдбаре (правая
          кнопка → «Новая подстраница»).
        </div>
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
                <span>{k.title || 'Без названия'}</span>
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
            ? 'Ссылка на аудио (https://…mp3)'
            : kind === 'video'
              ? 'Ссылка на видео (https://…mp4)'
              : 'Ссылка (https://…)'
        }
        aria-label="Ссылка"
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
        <div class="block__hint">Укажите ссылку http(s):// для воспроизведения.</div>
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
          title={open ? 'Свернуть' : 'Развернуть'}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '▾' : '▸'}
        </button>
        <input
          class="block__toggle-summary"
          value={block.caption ?? ''}
          placeholder="Заголовок сворачиваемого блока"
          aria-label="Заголовок сворачиваемого блока"
          onInput={(e) => onPatch({ caption: e.currentTarget.value })}
        />
      </div>
      {open && (
        <textarea
          class="block__toggle-body"
          rows={Math.max(2, (block.text ?? '').split('\n').length)}
          value={block.text ?? ''}
          placeholder="Содержимое…"
          aria-label="Содержимое сворачиваемого блока"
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
        <span class="block__columns-count">Колонки: {model.cells.length}</span>
        <button
          type="button"
          class="block__columns-btn"
          disabled={model.cells.length >= 4}
          onClick={() => commit(addColumnCol(model))}
        >
          + колонка
        </button>
        <button
          type="button"
          class="block__columns-btn"
          disabled={model.cells.length <= 2}
          onClick={() => commit(removeColumnCol(model))}
        >
          − колонка
        </button>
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
            placeholder={`Колонка ${i + 1}…`}
            aria-label={`Колонка ${i + 1}`}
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
        aria-label="Формула LaTeX"
        onInput={(e) => onPatch({ text: e.currentTarget.value })}
      />
      {html ? (
        <div class="block__math-preview" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div class="block__hint">Предпросмотр формулы появится здесь.</div>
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
        <span>Теги</span>
        <span class="block__tags-count">{tags.length}</span>
      </div>
      {tags.length === 0 ? (
        <div class="block__hint">
          Тегов пока нет — добавьте тег к любой странице (поле под заголовком или #тег в тексте), и
          он появится здесь.
        </div>
      ) : (
        <div class="block__tags-list" role="group" aria-label="Теги страниц">
          {tags.map((t) => (
            <button
              type="button"
              key={t.tag}
              class={`block__tag ${tagColorClass(t.tag)}`}
              title={`Показать страницы с тегом #${t.tag} (${t.count})`}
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
  onPatch,
}: {
  block: Block;
  onPatch: (patch: Partial<Block>) => void;
}) {
  const text = block.text ?? '';
  const spec = parseMetricSpec(text);
  let chart = '';
  let title = '';
  let valueText = '';
  if (spec) {
    title = spec.title || 'Показатель';
    valueText = `${spec.value}${spec.unit ? ' ' + spec.unit : ''}`;
    chart =
      spec.series.length >= 2
        ? renderLineChartSvg(spec.series, { unit: spec.unit })
        : spec.history.length >= 2
          ? renderSparklineSvg(spec.history)
          : '';
  } else {
    const series = parseLogLines(text);
    if (series.length >= 2) {
      chart = renderLineChartSvg(series);
      title = 'Лог';
    }
  }
  return (
    <div class="block__metric">
      <textarea
        class="block__metric-input"
        rows={Math.min(6, Math.max(2, text.split('\n').length))}
        spellcheck={false}
        value={text}
        placeholder='{"title":"Загрузка","value":42,"unit":"%","history":[1,2,3]}'
        aria-label="Живой показатель (JSON)"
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
          JSON вида {'{"title":"…","value":42,"unit":"%","history":[1,2,3]}'} или строки лога
          «t v» — появится график.
        </div>
      )}
    </div>
  );
}

export function BlockEditor({
  page,
  pages,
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
}: BlockEditorProps) {
  const [menu, setMenu] = useState<MenuState>(null);
  const [suggest, setSuggest] = useState<SuggestState | null>(null);
  const [pending, setPending] = useState<PendingFocus>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [findCase, setFindCase] = useState(false);
  const [findIndex, setFindIndex] = useState(0);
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
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [tagOpen, setTagOpen] = useState(false);
  const [tagActive, setTagActive] = useState(0);

  const blocksRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const iconBtnRef = useRef<HTMLButtonElement | null>(null);

  const blocks = page.blocks;
  const comments = page.comments ?? [];
  const openCount = openComments(page).length;
  // Синхронизация тегов: все существующие теги (свойства + инлайн #теги) по всем страницам.
  const tagIndex = collectTagIndex([
    page,
    ...(pages ?? []).filter((p) => keyOf(p) !== keyOf(page)),
  ]);
  const tagSuggestions = suggestTags(tagIndex, tagInput, page.tags, 8);

  const matches = findOpen ? findInPage(page, findQuery, { caseSensitive: findCase }) : [];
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
  }, [page.id]);

  const doReplaceOne = () => {
    if (!matches.length || activeMatch < 0) return;
    const m = matches[activeMatch];
    const res = replaceInPage(page, findQuery, replaceWith, {
      caseSensitive: findCase,
      all: false,
      blockId: m.blockId,
      start: m.start,
    });
    if (res.replaced > 0) onChange(res.page);
  };

  const doReplaceAll = () => {
    if (!matches.length) return;
    const res = replaceInPage(page, findQuery, replaceWith, { caseSensitive: findCase, all: true });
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
      ) ?? document.querySelector<HTMLElement>(`[data-block-id="${pending.id}"]`);
    if (el) {
      el.focus();
      if (typeof pending.offset === 'number') placeCaretAtOffset(el, pending.offset);
      else placeCaret(el, pending.at === 'end');
    }
    setPending(null);
  }, [pending, page]);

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

  const isSlash = (text: string, block: Block) =>
    block.type !== 'code' && text.startsWith('/') && !text.includes('\n');

  const pickMenu = (block: Block, type: MenuType) => {
    setMenu(null);
    const idx = blocks.findIndex((b) => b.id === block.id);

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

    if (type === 'columns-2' || type === 'columns-3' || type === 'columns-4') {
      const n = type === 'columns-2' ? 2 : type === 'columns-3' ? 3 : 4;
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
        text: 'graph TD\n  A[Начало] --> B[Конец]',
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
        text: '{"title":"Загрузка","value":42,"unit":"%","history":[12,18,15,24,31,28,42]}',
        caption: undefined,
      });
      return;
    }
    if (realType === 'toggle') {
      updateBlock(block.id, { type: realType, text: '', caption: 'Подробнее' });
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
        ...(t.count > 1 ? { hint: `${t.count} стр.` } : {}),
        value: t.tag,
      }));
    }
    const list = (pages ?? []).filter((p) =>
      (p.title || 'Без названия').toLowerCase().includes(q),
    );
    const items: SuggestItem[] = list
      .slice(0, 8)
      .map((p) => ({ label: p.title || 'Без названия', hint: 'страница', value: p.title || 'Без названия' }));
    const query = s.query.trim();
    if (query && !list.some((p) => (p.title ?? '').trim().toLowerCase() === query.toLowerCase())) {
      items.push({ label: `Создать «${query}»`, hint: 'новая страница', value: query });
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

  /** Вставляет изображение или PDF из файла (data URL) блоком после указанного индекса. */
  const insertFileBlock = (file: File, afterIndex: number) => {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result ?? '');
      if (!src) return;
      const blk: Block = {
        ...createBlock(isPdf ? 'pdf' : 'image'),
        src,
        caption: file.name || '',
      };
      setBlocks([...blocks.slice(0, afterIndex + 1), blk, ...blocks.slice(afterIndex + 1)]);
    };
    reader.readAsDataURL(file);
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
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\n')) return; // одиночная строка — обычная вставка
    e.preventDefault();
    const parsed = parseMarkdown(text);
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
  };

  const handleKeyDown = (
    block: Block,
    index: number,
    e: JSX.TargetedKeyboardEvent<HTMLDivElement>,
  ) => {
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
        const len = Math.max(1, filterMenu(menu.query).length);
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        setMenu({ ...menu, active: (menu.active + dir + len) % len });
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const filtered = filterMenu(menu.query);
        const choice = filtered[menu.active] ?? filtered[0];
        if (choice) pickMenu(block, choice.type);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && block.type !== 'code') {
      e.preventDefault();
      const offset = caretOffset(e.currentTarget);
      const listTypes: BlockType[] = ['bullets', 'ordered', 'todo'];
      if (listTypes.includes(block.type) && (block.text ?? '').trim() === '') {
        updateBlock(block.id, { type: 'p' });
        return;
      }
      const { left, right } = splitBlock(block, offset);
      let rightBlock = right;
      if (['h1', 'h2', 'h3', 'quote', 'callout'].includes(block.type)) {
        rightBlock = { ...right, type: 'p' };
      }
      setBlocks([
        ...blocks.slice(0, index),
        left,
        rightBlock,
        ...blocks.slice(index + 1),
      ]);
      setPending({ id: rightBlock.id, at: 'start' });
      return;
    }

    if (e.key === 'Backspace') {
      const offset = caretOffset(e.currentTarget);
      if (offset === 0) {
        if (block.type !== 'p') {
          e.preventDefault();
          updateBlock(block.id, { type: 'p' });
          return;
        }
        if (index > 0) {
          e.preventDefault();
          const prev = blocks[index - 1];
          const merged = mergeBlocks(prev, block);
          setBlocks([...blocks.slice(0, index - 1), merged, ...blocks.slice(index + 1)]);
          setPending({ id: prev.id, at: 'end' });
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
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

  const previewHtml = preview ? renderPageHtml(page, { pages }) : '';

  const blockMenuItems = (): CtxItem[] => {
    if (!blockMenu) return [];
    const idx = blocks.findIndex((b) => b.id === blockMenu.blockId);
    if (idx < 0) return [];
    const b = blocks[idx];
    const close = () => setBlockMenu(null);
    const items: CtxItem[] = [
      {
        label: 'Дублировать блок',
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
        label: 'Удалить блок',
        danger: true,
        onClick: () => {
          const rest = blocks.filter((x) => x.id !== b.id);
          setBlocks(rest.length ? rest : [createBlock('p')]);
          close();
        },
      },
      {
        label: 'Переместить вверх',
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
        label: 'Переместить вниз',
        disabled: idx === blocks.length - 1,
        onClick: () => {
          if (idx >= blocks.length - 1) return;
          const next = [...blocks];
          [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
          setBlocks(next);
          close();
        },
      },
    ];
    if (onAiBlock) {
      items.unshift({
        label: 'ИИ: обработать блок',
        disabled: !(b.text ?? '').trim(),
        onClick: () => {
          onAiBlock(b.text ?? '');
          close();
        },
      });
    }
    const converts: { type: BlockType; label: string }[] = [
      { type: 'p', label: 'Текст' },
      { type: 'h1', label: 'Заголовок 1' },
      { type: 'h2', label: 'Заголовок 2' },
      { type: 'h3', label: 'Заголовок 3' },
      { type: 'bullets', label: 'Список' },
      { type: 'todo', label: 'Задача' },
      { type: 'quote', label: 'Цитата' },
      { type: 'callout', label: 'Заметка (callout)' },
      { type: 'code', label: 'Код' },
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
      !t ||
      t.closest(
        '.block__text, input, textarea, button, a, .sketch, .table-block, .db, .mention-menu, .slash-menu, .block__embed',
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
        idx = i;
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
          title="К старту"
          aria-label="К старту"
        >
          <Icon name="arrow-left" />
        </button>
        <button
          type="button"
          class={page.pinned ? 'editor__icon is-active' : 'editor__icon'}
          title={page.pinned ? 'Убрать из избранного' : 'В избранное'}
          aria-label={page.pinned ? 'Убрать из избранного' : 'В избранное'}
          aria-pressed={!!page.pinned}
          onClick={() => onChange({ ...page, pinned: !page.pinned })}
        >
          <Icon name="star" />
        </button>
        <span class="editor__spacer" />
        <button
          type="button"
          class={preview ? 'editor__icon is-active' : 'editor__icon'}
          title={preview ? 'Редактировать' : 'Просмотр (рендер markdown)'}
          aria-label={preview ? 'Редактировать' : 'Просмотр'}
          aria-pressed={preview}
          onClick={() => setPreview((v) => !v)}
        >
          <Icon name={preview ? 'pencil' : 'eye'} />
        </button>
        <button
          type="button"
          class="editor__icon"
          title="Скачать страницу в Markdown"
          aria-label="Скачать страницу в Markdown"
          onClick={() => downloadPageMd(page)}
        >
          <Icon name="download" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title="Печать / PDF"
          aria-label="Печать или PDF"
          onClick={() => printPage(page)}
        >
          <Icon name="printer" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title="Скачать весь vault в ZIP"
          aria-label="Скачать весь vault в ZIP"
          onClick={onExportZip}
        >
          <Icon name="archive" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title="История версий"
          aria-label="История версий"
          onClick={onHistory}
        >
          <Icon name="history" />
        </button>
        {onToggleDock && (
          <button
            type="button"
            class={dockOpen ? 'editor__icon is-active' : 'editor__icon'}
            title="Правая панель: комментарии, оглавление, связи, ИИ (Ctrl+Shift+D)"
            aria-label="Правая панель"
            aria-pressed={!!dockOpen}
            onClick={onToggleDock}
          >
            <Icon name="panel-right" />
            {openCount > 0 && <span class="editor__badge">{openCount}</span>}
          </button>
        )}
      </div>

      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav class="crumbs" aria-label="Путь страницы">
          {breadcrumbs.flatMap((p) => [
            <button
              type="button"
              key={`c-${keyOf(p)}`}
              class="crumbs__item"
              onClick={() => onOpenPage?.(p)}
            >
              {p.icon ? <PageIconView icon={p.icon} color={p.iconColor} size={14} /> : null}
              {p.title || 'Без названия'}
            </button>,
            <span key={`s-${keyOf(p)}`} class="crumbs__sep" aria-hidden="true">
              →
            </span>,
          ])}
          <span class="crumbs__current">{page.title || 'Без названия'}</span>
        </nav>
      )}

      <div class="title-row">
        <button
          type="button"
          ref={iconBtnRef}
          class={page.icon ? 'title-icon is-set' : 'title-icon'}
          title="Иконка и цвет страницы"
          aria-label="Иконка страницы"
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
          placeholder="Без названия"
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
              title="Убрать тег"
              aria-label={`Убрать тег ${t}`}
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
            placeholder="+ тег"
            aria-label="Добавить тег"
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
            <span class="tags__suggest" role="listbox" aria-label="Существующие теги">
              {tagSuggestions.map((s, i) => (
                <button
                  type="button"
                  key={s.tag}
                  role="option"
                  aria-selected={i === tagActive}
                  class={i === tagActive ? 'tags__suggest-item is-active' : 'tags__suggest-item'}
                  title="Выбрать существующий тег"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setTagActive(i)}
                  onClick={() => addTag(s.tag)}
                >
                  <span class="tags__suggest-name">#{s.tag}</span>
                  <span class="tags__suggest-count" title="Страниц с этим тегом">
                    {s.count}
                  </span>
                </button>
              ))}
            </span>
          )}
        </span>
      </div>

      {findOpen && (
        <div class="findbar" role="search" aria-label="Поиск и замена">
          <input
            class="findbar__input"
            placeholder="Найти на странице…"
            aria-label="Найти"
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
            placeholder="Заменить на…"
            aria-label="Заменить на"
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
            Учитывать регистр
          </label>
          <span class="findbar__count">
            {!findQuery
              ? 'Введите запрос'
              : matches.length
                ? `${activeMatch + 1} из ${matches.length}`
                : 'Нет совпадений'}
          </span>
          <button
            type="button"
            class="findbar__btn"
            title="Следующее совпадение (Enter)"
            onClick={() => setFindIndex((i) => (matches.length ? (i + 1) % matches.length : 0))}
          >
            Далее
          </button>
          <button type="button" class="findbar__btn" disabled={!matches.length} onClick={doReplaceOne}>
            Заменить
          </button>
          <button type="button" class="findbar__btn" disabled={!matches.length} onClick={doReplaceAll}>
            Заменить все
          </button>
          <button
            type="button"
            class="findbar__btn"
            title="Закрыть (Esc)"
            aria-label="Закрыть поиск и замену"
            onClick={() => setFindOpen(false)}
          >
            ×
          </button>
        </div>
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
          class="blocks"
          onDblClick={onBlocksDblClick}
          onClick={(e) => handleContentClick(e, false)}
          onMouseUp={captureSelection}
          onKeyUp={(e) => {
            if (e.shiftKey || e.key === 'Shift') captureSelection();
          }}
        >
          {blocks.map((block, index) => {
            if (hiddenIds.has(block.id)) return null;
            const isThin = THIN_BLOCKS.includes(block.type);
            const rowClass = [
              'block',
              `block--${block.type}`,
              block.type === 'callout' && block.caption ? `block--callout-${block.caption}` : '',
              block.indent ? `block--indent-${block.indent}` : '',
            ]
              .filter(Boolean)
              .join(' ');

            const embedMatch = pages ? EMBED_FULL_RE.exec((block.text ?? '').trim()) : null;
            const embedPage =
              embedMatch && block.type !== 'code' && block.type !== 'canvas'
                ? findPageByTitle(pages ?? [], embedMatch[1])
                : undefined;

            return (
              <div
                key={block.id}
                class={rowClass}
                style={block.indent ? { marginLeft: `${block.indent * 20}px` } : undefined}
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
                  title="Перетащить · клик — меню блока"
                  onClick={(e) => {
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
                    title={collapsed.has(block.id) ? 'Развернуть раздел' : 'Свернуть раздел'}
                    aria-label={collapsed.has(block.id) ? 'Развернуть раздел' : 'Свернуть раздел'}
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
                  <MetricBlock block={block} onPatch={(patch) => updateBlock(block.id, patch)} />
                )}

                {block.type === 'pagebreak' && (
                  <div class="block__pagebreak" aria-label="Разрыв страницы">
                    <span>Разрыв страницы</span>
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
                        'Изображение — вставьте из буфера (Ctrl+V) или перетащите файл'}
                      {block.type === 'pdf' &&
                        'PDF — вставьте файл (Ctrl+V) или перетащите сюда'}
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
                ) : (
                  !isThin &&
                  !CUSTOM_BLOCKS.includes(block.type) && (
                    <EditableBlock
                      block={block}
                      placeholder={
                        block.type === 'p'
                          ? 'Текст…  / — блоки, @ — страница, # — тег, [[ — ссылка'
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
                      <span>Встроено: {embedPage.title || 'Без названия'}</span>
                    </div>
                    <div
                      class="block__embed-body"
                      dangerouslySetInnerHTML={{
                        __html: renderPageHtml(embedPage, {
                          pages,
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

                {menu && menu.blockId === block.id && (
                  <SlashMenu
                    query={menu.query}
                    active={menu.active}
                    onHover={(i) =>
                      setMenu((m) => (m && m.blockId === block.id ? { ...m, active: i } : m))
                    }
                    onPick={(type) => pickMenu(block, type)}
                  />
                )}

                {suggest && suggest.blockId === block.id && (
                  <div class="mention-menu" role="listbox">
                    {suggestItems(suggest).length === 0 && (
                      <div class="mention-menu__empty">Ничего не найдено</div>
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
                      ↑↓ выбрать · Enter вставить · Esc закрыть
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {sel && !composer && (
        <div
          class="sel-toolbar"
          role="toolbar"
          aria-label="Форматирование выделения"
          style={{ left: `${sel.x}px`, top: `${sel.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--b"
            title="Жирный (**…**)"
            aria-label="Жирный"
            onClick={() => wrapSelection('**', '**')}
          >
            Ж
          </button>
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--i"
            title="Курсив (*…*)"
            aria-label="Курсив"
            onClick={() => wrapSelection('*', '*')}
          >
            К
          </button>
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--code"
            title="Код (`…`)"
            aria-label="Код"
            onClick={() => wrapSelection('`', '`')}
          >
            {'</>'}
          </button>
          <button
            type="button"
            class="sel-toolbar__btn"
            title="Выделение (==…==)"
            aria-label="Выделение"
            onClick={() => wrapSelection('==', '==')}
          >
            ◐
          </button>
          <button
            type="button"
            class="sel-toolbar__btn"
            title="Зачёркнутый (~~…~~)"
            aria-label="Зачёркнутый"
            onClick={() => wrapSelection('~~', '~~')}
          >
            ~
          </button>
          <button
            type="button"
            class={linkOpen ? 'sel-toolbar__btn is-active' : 'sel-toolbar__btn'}
            title="Ссылка [текст](url)"
            aria-label="Ссылка"
            onClick={() => setLinkOpen((v) => !v)}
          >
            🔗
          </button>
          <span class="sel-toolbar__sep" aria-hidden="true" />
          <button
            type="button"
            class="sel-toolbar__btn sel-toolbar__btn--wide"
            title="Комментировать выделенное"
            onClick={() => {
              setComposer({ blockId: sel.blockId, quote: sel.quote, x: sel.x, y: sel.y, text: '' });
              setSel(null);
            }}
          >
            <Icon name="comment" size={14} />
            <span>Комментарий</span>
          </button>
          {onAiBlock && (
            <button
              type="button"
              class="sel-toolbar__btn sel-toolbar__btn--wide"
              title="ИИ по выделенному фрагменту"
              onClick={() => {
                const q = sel.quote;
                setSel(null);
                onAiBlock(q);
              }}
            >
              <Icon name="sparkles" size={14} />
              <span>ИИ</span>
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
                ОК
              </button>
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
            placeholder="Комментарий…  (Ctrl+Enter — добавить)"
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
              Добавить
            </button>
            <button type="button" class="btn" onClick={() => setComposer(null)}>
              Отмена
            </button>
          </div>
        </div>
      )}

      {blockMenu && (
        <ContextMenu
          x={blockMenu.x}
          y={blockMenu.y}
          items={blockMenuItems()}
          onClose={() => setBlockMenu(null)}
        />
      )}
    </div>
  );
}
