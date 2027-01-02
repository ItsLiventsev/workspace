/**
 * WYSIWYG-light для редактора: какие блочные типы можно показывать
 * отформатированными (rich-HTML через `renderInline`), пока блок не в фокусе.
 *
 * Выбор типов: `p`, `h1`, `h2`, `h3`, `bullets`, `ordered`, `todo`, `quote`, `callout`.
 * Именно они редактируются обычным contenteditable (`EditableBlock`) и содержат
 * инлайн-markdown (`**жирный**`, `*курсив*`, `` `код` ``, `~~…~~`, `==…==`, ссылки,
 * `[[wiki]]`, `#теги`, `$формулы$`). Блоки `code`, `table`, `db`, `mermaid`,
 * `canvas`, медиа и встроенные блоки имеют собственные редакторы/виджеты — их
 * подменять rich-слоем нельзя.
 */
import type { Block, BlockType } from './types';

/** Ключ localStorage для переключателя WYSIWYG. */
export const WYSIWYG_STORAGE_KEY = 'itsnotes.wysiwyg';

/** WYSIWYG включён по умолчанию: редактор сразу показывает готовый вид без разметки. */
export const DEFAULT_WYSIWYG = true;

/** Блочные типы, для которых допустим rich-вид. */
export const WYSIWYG_BLOCK_TYPES: readonly BlockType[] = [
  'p',
  'h1',
  'h2',
  'h3',
  'bullets',
  'ordered',
  'todo',
  'quote',
  'callout',
];

/** Поддерживается ли rich-вид для данного типа блока. */
export function isWysiwygBlockType(type: BlockType | string | null | undefined): boolean {
  return typeof type === 'string' && (WYSIWYG_BLOCK_TYPES as readonly string[]).includes(type);
}

/** Разбирает значение настройки из localStorage ('1' — включено). */
export function parseWysiwygPref(raw: string | null | undefined): boolean {
  return raw === '1';
}

/** Значение настройки для записи в localStorage. */
export function serializeWysiwygPref(enabled: boolean): '1' | '0' {
  return enabled ? '1' : '0';
}

export interface RichRenderOptions {
  /** Включён ли режим WYSIWYG. */
  enabled: boolean;
  /** id блока, который сейчас редактируется (в фокусе) — его показываем как markdown. */
  focusedId?: string | null;
  /** id «активного» блока (перетаскивание, открытое меню) — тоже без подмены. */
  activeId?: string | null;
  /** Режим предпросмотра — там свой рендер страницы. */
  preview?: boolean;
}

/**
 * Нужно ли для блока рисовать rich-слой вместо сырого markdown.
 * Rich-вид показывается только для подходящих типов с непустым текстом,
 * когда включён режим, не открыт предпросмотр и блок не в фокусе/активности.
 */
export function shouldRenderRich(
  block: Block | null | undefined,
  opts: RichRenderOptions,
): boolean {
  if (!block || !opts || !opts.enabled || opts.preview) return false;
  if (!isWysiwygBlockType(block.type)) return false;
  if (!block.id) return false;
  if (opts.focusedId && opts.focusedId === block.id) return false;
  if (opts.activeId && opts.activeId === block.id) return false;
  const text = block.text ?? '';
  if (!text.trim()) return false;
  return true;
}
