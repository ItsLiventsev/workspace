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
import { newId } from '../core/ids';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { Icon } from './Icon';

export interface BlockEditorProps {
  page: Page;
  onChange: (next: Page) => void;
  onBack: () => void;
  onNewPage: () => void;
  onHistory: () => void;
  onExportZip: () => void;
  /** Страницы, ссылающиеся на текущую через [[…]] (обратные ссылки). */
  backlinks?: Page[];
  onOpenPage?: (p: Page) => void;
  /** Переход по wiki-ссылке [[…]] из режима просмотра. */
  onWikiClick?: (title: string) => void;
  /** Открыть панель ИИ-помощника. */
  onAi?: () => void;
  /** Открыть панель ИИ с текстом выбранного блока. */
  onAiBlock?: (text: string) => void;
  /** Предки страницы от корня до родителя (хлебные крошки). */
  breadcrumbs?: Page[];
}

const MENU_ITEMS: { type: BlockType; label: string }[] = [
  { type: 'h1', label: 'Заголовок 1' },
  { type: 'h2', label: 'Заголовок 2' },
  { type: 'h3', label: 'Заголовок 3' },
  { type: 'p', label: 'Текст' },
  { type: 'bullets', label: 'Список' },
  { type: 'ordered', label: 'Нумерованный список' },
  { type: 'todo', label: 'Задача' },
  { type: 'quote', label: 'Цитата' },
  { type: 'code', label: 'Код' },
  { type: 'callout', label: 'Заметка (callout)' },
  { type: 'table', label: 'Таблица' },
  { type: 'db', label: 'База данных' },
  { type: 'mermaid', label: 'Диаграмма (Mermaid)' },
  { type: 'divider', label: 'Разделитель' },
  { type: 'image', label: 'Изображение' },
  { type: 'canvas', label: 'Канвас' },
  { type: 'pdf', label: 'PDF' },
];

const THIN_BLOCKS: BlockType[] = ['divider', 'image', 'canvas', 'pdf'];

const TABLE_DEFAULT = ['| Заголовок | Заголовок |', '| --- | --- |', '|  |  |'].join('\n');

type MenuState = { blockId: string; query: string; active: number } | null;
type PendingFocus = { id: string; at: 'start' | 'end' } | null;

function placeCaret(el: HTMLElement, atEnd: boolean): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(range);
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

interface EditableProps {
  block: Block;
  placeholder?: string;
  onInput: (text: string) => void;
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
        onInput(text);
      }}
      onKeyDown={(e) => onKeyDown(e)}
      onPaste={(e) => onPaste?.(e)}
    />
  );
}

interface SlashMenuProps {
  items: { type: BlockType; label: string }[];
  active: number;
  onPick: (type: BlockType) => void;
}

function SlashMenu({ items, active, onPick }: SlashMenuProps) {
  return (
    <div class="slash-menu" role="menu">
      {items.length === 0 && <div class="slash-menu__empty">Ничего не найдено</div>}
      {items.map((item, i) => (
        <button
          type="button"
          key={item.type}
          class={i === active ? 'slash-menu__item is-active' : 'slash-menu__item'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(item.type)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function BlockEditor({
  page,
  onChange,
  onBack,
  onNewPage,
  onHistory,
  onExportZip,
  backlinks,
  onOpenPage,
  onWikiClick,
  onAi,
  onAiBlock,
  breadcrumbs,
}: BlockEditorProps) {
  const [menu, setMenu] = useState<MenuState>(null);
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

  const blocks = page.blocks;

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
    const el = document.querySelector<HTMLElement>(`[data-block-id="${pending.id}"]`);
    if (el) {
      el.focus();
      placeCaret(el, pending.at === 'end');
    }
    setPending(null);
  }, [pending, page]);

  const setBlocks = (next: Block[]) => onChange({ ...page, blocks: next });

  const updateBlock = (id: string, patch: Partial<Block>) =>
    setBlocks(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const filterMenu = (query: string) => {
    const q = query.trim().toLowerCase();
    return q ? MENU_ITEMS.filter((it) => it.label.toLowerCase().includes(q)) : MENU_ITEMS;
  };

  const isSlash = (text: string, block: Block) =>
    block.type !== 'code' && text.startsWith('/') && !/\s/.test(text);

  const pickMenu = (block: Block, type: BlockType) => {
    setMenu(null);
    const idx = blocks.findIndex((b) => b.id === block.id);
    if (type === 'table') {
      updateBlock(block.id, { type, text: TABLE_DEFAULT });
      return;
    }
    if (type === 'db') {
      updateBlock(block.id, { type, text: serializeDatabase(createDatabase()) });
      return;
    }
    if (type === 'mermaid') {
      updateBlock(block.id, { type, text: 'graph TD\n  A[Начало] --> B[Конец]' });
      return;
    }
    if (THIN_BLOCKS.includes(type)) {
      const after = createBlock('p');
      const converted: Block = {
        ...block,
        type,
        text: '',
        ...(type === 'canvas' ? { sketch: block.sketch ?? createSketch() } : {}),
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
    updateBlock(block.id, { type, text: '' });
    setPending({ id: block.id, at: 'end' });
  };

  const handleInput = (block: Block, text: string) => {
    if (isSlash(text, block)) {
      setMenu({ blockId: block.id, query: text.slice(1).toLowerCase(), active: 0 });
      updateBlock(block.id, { text });
      return;
    }
    if (menu && menu.blockId === block.id) setMenu(null);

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

  const headings = blocks.filter(
    (b) => (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') && (b.text ?? '').trim() !== '',
  );
  const previewHtml = preview ? renderPageHtml(page) : '';

  const scrollToBlock = (id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-block-id="${id}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handlePreviewClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const a = target?.closest?.('a[data-wiki]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    const title = a.getAttribute('data-wiki') ?? '';
    if (title) onWikiClick?.(title);
  };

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
        <button
          type="button"
          class="editor__icon"
          onClick={onNewPage}
          title="Новая страница"
          aria-label="Новая страница"
        >
          <Icon name="plus" />
        </button>
        <span class="editor__spacer" />
        {onAi && (
          <button
            type="button"
            class="editor__icon"
            title="ИИ-помощник: сводка, улучшение текста…"
            aria-label="ИИ-помощник"
            onClick={onAi}
          >
            <Icon name="sparkles" />
          </button>
        )}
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
              {p.title || 'Без названия'}
            </button>,
            <span key={`s-${keyOf(p)}`} class="crumbs__sep" aria-hidden="true">
              →
            </span>,
          ])}
          <span class="crumbs__current">{page.title || 'Без названия'}</span>
        </nav>
      )}

      <input
        class="editor__title"
        value={page.title}
        placeholder="Без названия"
        onInput={(e) => onChange({ ...page, title: e.currentTarget.value })}
      />

      <div class="tags">
        {page.tags.map((t) => (
          <span class="tag" key={t}>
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
        <input
          class="tags__input"
          placeholder="+ тег"
          aria-label="Добавить тег"
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const v = e.currentTarget.value.trim().replace(/^#/, '');
            if (v && !page.tags.includes(v)) {
              onChange({ ...page, tags: [...page.tags, v] });
            }
            e.currentTarget.value = '';
          }}
        />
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

      {headings.length >= 2 && (
        <details class="toc" open>
          <summary class="toc__summary">
            Оглавление <span class="toc__count">{headings.length}</span>
          </summary>
          <ol class="toc__list">
            {headings.map((b) => (
              <li key={b.id} class={`toc__item toc__item--${b.type}`}>
                <button type="button" class="toc__link" onClick={() => scrollToBlock(b.id)}>
                  {b.text}
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}

      {backlinks && backlinks.length > 0 && (
        <div class="backlinks">
          <span class="backlinks__label">Упоминается в:</span>
          {backlinks.map((p) => (
            <button
              type="button"
              key={keyOf(p)}
              class="backlinks__link"
              onClick={() => onOpenPage?.(p)}
            >
              {p.title || 'Без названия'}
            </button>
          ))}
        </div>
      )}

      {preview ? (
        <div
          class="preview"
          onClick={handlePreviewClick}
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      ) : (
      <div class="blocks">
        {blocks.map((block, index) => {
          const isThin = THIN_BLOCKS.includes(block.type);
          const rowClass = [
            'block',
            `block--${block.type}`,
            block.indent ? `block--indent-${block.indent}` : '',
          ]
            .filter(Boolean)
            .join(' ');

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
                title="Перетащить"
                onDragStart={(e) => {
                  setDragId(block.id);
                  e.dataTransfer?.setData('text/plain', block.id);
                }}
              >
                ⋮⋮
              </span>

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

              {block.type === 'callout' && <span class="block__callout-icon">💡</span>}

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
                <textarea
                  class="block__table"
                  spellcheck={false}
                  rows={Math.max(3, (block.text ?? '').split('\n').length)}
                  value={block.text ?? ''}
                  placeholder={'| a | b |\n| --- | --- |\n|  |  |'}
                  onInput={(e) => updateBlock(block.id, { text: e.currentTarget.value })}
                />
              ) : (
                !isThin && (
                  <EditableBlock
                    block={block}
                    placeholder={block.type === 'p' ? 'Текст…  / — меню блоков' : undefined}
                    onInput={(text) => handleInput(block, text)}
                    onKeyDown={(e) => handleKeyDown(block, index, e)}
                    onPaste={(e) => handlePaste(block, index, e)}
                  />
                )
              )}

              {menu && menu.blockId === block.id && (
                <SlashMenu
                  items={filterMenu(menu.query)}
                  active={menu.active}
                  onPick={(type) => pickMenu(block, type)}
                />
              )}
            </div>
          );
        })}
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
