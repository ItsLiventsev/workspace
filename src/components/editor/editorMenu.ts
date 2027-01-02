import { tr } from '../../core/i18n';
import type { BlockType } from '../../core/types';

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

export const MENU_ITEMS: MenuItem[] = [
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

export function filterMenu(query: string, extra: MenuItem[] = []): MenuItem[] {
  const all = extra.length ? [...MENU_ITEMS, ...extra] : MENU_ITEMS;
  const q = query.trim().toLowerCase();
  if (!q) return all;
  return all.filter((it) =>
    `${it.label} ${it.group} ${it.keywords ?? ''}`.toLowerCase().includes(q),
  );
}

export const THIN_BLOCKS: BlockType[] = ['divider', 'image', 'canvas', 'pdf'];
export const CUSTOM_BLOCKS: BlockType[] = ['children', 'tags', 'pagebreak', 'audio', 'video', 'link', 'toggle', 'math', 'metric', 'columns'];

/** Все типы блоков, которые редактор умеет создавать (для пунктов плагинов). */
export const KNOWN_BLOCK_TYPES: ReadonlySet<string> = new Set<string>([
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

export const TABLE_DEFAULT = [tr("| Заголовок | Заголовок |"), '| --- | --- |', '|  |  |'].join('\n');

export interface PluginSlashItemLike {
  id: string;
  title: string;
  hint?: string;
  icon?: string;
  blockType?: string;
  pluginId: string;
}

/** Пункты `/`-меню из плагинов 2.0 (group «Плагины»). */
export function buildPluginMenuItems(items?: PluginSlashItemLike[]): MenuItem[] {
  return (items ?? []).map((it) => ({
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
}
