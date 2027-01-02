import { tr } from './i18n';
import type { IconName } from '../components/Icon';

/** Цвета иконок страниц. */
export const PAGE_ICON_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#64748b',
];

/** Базовый набор эмодзи для иконок страниц. */
export const PAGE_EMOJIS = [
  '📝', '📄', '📒', '📚', '🗂️', '📌', '📎', '🔖', '🧭', '🗺️',
  '🚀', '🎯', '💡', '⚡', '🔥', '⭐', '✨', '🏆', '🎉', '🧩',
  '🛠️', '⚙️', '🔧', '🧪', '🔬', '📊', '📈', '📉', '💰', '🛒',
  '📅', '⏰', '✅', '☑️', '📞', '✉️', '💬', '👥', '🧑‍💻', '🏠',
  '🌱', '🌍', '☀️', '🌙', '☁️', '🍀', '❤️', '🎵', '🎨', '📷',
  '🔒', '🔑', '🔔', '🧠', '💭', '📖', '✏️', '🗃️', '🧾', '📦',
];

/** Базовый набор встроенных SVG-иконок (имена из Icon.tsx). */
export const PAGE_GLYPHS: { name: IconName; label: string }[] = [
  { name: 'file', label: tr("Заметка") },
  { name: 'star', label: tr("Звезда") },
  { name: 'pencil', label: tr("Карандаш") },
  { name: 'comment', label: tr("Комментарий") },
  { name: 'link', label: tr("Ссылка") },
  { name: 'cloud', label: tr("Облако") },
  { name: 'sparkles', label: tr("Искры") },
  { name: 'palette', label: tr("Палитра") },
  { name: 'puzzle', label: tr("Пазл") },
  { name: 'archive', label: tr("Архив") },
  { name: 'history', label: tr("История") },
  { name: 'search', label: tr("Поиск") },
  { name: 'sun', label: tr("Солнце") },
  { name: 'moon', label: tr("Луна") },
  { name: 'help', label: tr("Справка") },
  { name: 'list', label: tr("Список") },
  { name: 'tree', label: tr("Структура") },
  { name: 'eye', label: tr("Просмотр") },
  { name: 'printer', label: tr("Печать") },
  { name: 'download', label: tr("Загрузка") },
  { name: 'sliders', label: tr("Настройки") },
  { name: 'panel', label: tr("Панель") },
  { name: 'plus', label: tr("Плюс") },
];

export type ParsedPageIcon =
  | { type: 'none' }
  | { type: 'emoji'; emoji: string }
  | { type: 'glyph'; name: IconName };

/** Значение поля icon: пусто, эмодзи или встроенная иконка `ico:<имя>`. */
export function parsePageIcon(icon?: string): ParsedPageIcon {
  const v = (icon ?? '').trim();
  if (!v) return { type: 'none' };
  if (v.startsWith('ico:')) {
    const name = v.slice(4) as IconName;
    return { type: 'glyph', name };
  }
  return { type: 'emoji', emoji: v };
}

export function makeGlyphIcon(name: IconName): string {
  return `ico:${name}`;
}

export function isPageGlyphIcon(icon?: string): boolean {
  return (icon ?? '').trim().startsWith('ico:');
}
