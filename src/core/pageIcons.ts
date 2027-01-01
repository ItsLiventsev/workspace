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
  { name: 'file', label: 'Заметка' },
  { name: 'star', label: 'Звезда' },
  { name: 'pencil', label: 'Карандаш' },
  { name: 'comment', label: 'Комментарий' },
  { name: 'link', label: 'Ссылка' },
  { name: 'cloud', label: 'Облако' },
  { name: 'sparkles', label: 'Искры' },
  { name: 'palette', label: 'Палитра' },
  { name: 'puzzle', label: 'Пазл' },
  { name: 'archive', label: 'Архив' },
  { name: 'history', label: 'История' },
  { name: 'search', label: 'Поиск' },
  { name: 'sun', label: 'Солнце' },
  { name: 'moon', label: 'Луна' },
  { name: 'help', label: 'Справка' },
  { name: 'list', label: 'Список' },
  { name: 'tree', label: 'Структура' },
  { name: 'eye', label: 'Просмотр' },
  { name: 'printer', label: 'Печать' },
  { name: 'download', label: 'Загрузка' },
  { name: 'sliders', label: 'Настройки' },
  { name: 'panel', label: 'Панель' },
  { name: 'plus', label: 'Плюс' },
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
