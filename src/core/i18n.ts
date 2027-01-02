/**
 * Интернационализация интерфейса: локали ru/en, словари, подстановка
 * параметров, склонения и форматирование дат, чисел и относительного времени.
 * Чистый модуль без DOM, сети и Electron: все функции безопасны на мусорных
 * входных данных и никогда не бросают исключений.
 */

import { AUTO_EN } from './i18nAuto';

export type Locale = 'ru' | 'en';

/** Поддерживаемые локали в порядке приоритета. */
export const SUPPORTED_LOCALES: readonly Locale[] = Object.freeze(['ru', 'en'] as const);

/** Локаль по умолчанию и запасной вариант для неизвестных значений. */
export const DEFAULT_LOCALE: Locale = 'ru';

/**
 * Нормализует произвольное значение в поддерживаемую локаль.
 * Понимает «ru», «RU», «ru-RU», «ru_RU», «en-US», «EN_gb» и т.п.
 * Неизвестные и мусорные значения дают локаль по умолчанию — ru.
 */
export function normalizeLocale(value: unknown): Locale {
  if (typeof value !== 'string') return DEFAULT_LOCALE;
  const trimmed = value.trim().toLowerCase().replace(/_/g, '-');
  if (!trimmed) return DEFAULT_LOCALE;
  const primary = trimmed.split('-')[0];
  if (primary === 'en') return 'en';
  if (primary === 'ru') return 'ru';
  return DEFAULT_LOCALE;
}

const RU = {
  // Общие команды
  'common.ok': 'ОК',
  'common.cancel': 'Отмена',
  'common.save': 'Сохранить',
  'common.saving': 'Сохранение…',
  'common.saved': 'Сохранено',
  'common.delete': 'Удалить',
  'common.remove': 'Убрать',
  'common.rename': 'Переименовать',
  'common.edit': 'Редактировать',
  'common.close': 'Закрыть',
  'common.open': 'Открыть',
  'common.copy': 'Копировать',
  'common.cut': 'Вырезать',
  'common.paste': 'Вставить',
  'common.undo': 'Отменить',
  'common.redo': 'Повторить',
  'common.apply': 'Применить',
  'common.reset': 'Сбросить',
  'common.refresh': 'Обновить',
  'common.retry': 'Попробовать снова',
  'common.back': 'Назад',
  'common.next': 'Далее',
  'common.search': 'Поиск',
  'common.clear': 'Очистить',
  'common.confirm': 'Подтвердить',
  'common.done': 'Готово',
  'common.loading': 'Загрузка…',
  'common.yes': 'Да',
  'common.no': 'Нет',
  'common.all': 'Все',
  'common.more': 'Ещё',
  'common.quickActions': 'Быстрые действия',
  'status.selectedOfTotal': 'Выбрано {selected} из {total}',

  // Меню
  'menu.file': 'Файл',
  'menu.edit': 'Правка',
  'menu.view': 'Вид',
  'menu.format': 'Формат',
  'menu.insert': 'Вставка',
  'menu.help': 'Справка',
  'menu.file.new': 'Новая страница',
  'menu.file.search': 'Поиск по заметкам',
  'menu.file.save': 'Сохранить страницу',
  'menu.file.import': 'Импорт',
  'menu.file.export': 'Экспорт',
  'menu.file.settings': 'Настройки',
  'menu.view.sidebar': 'Показать или скрыть левую панель',
  'menu.view.dock': 'Показать или скрыть правую панель',
  'menu.view.tabs': 'Показать или скрыть вкладки',
  'menu.view.theme': 'Тема',
  'menu.view.zoomIn': 'Увеличить масштаб',
  'menu.view.zoomOut': 'Уменьшить масштаб',
  'menu.view.resetZoom': 'Сбросить масштаб',
  'menu.help.shortcuts': 'Горячие клавиши',
  'menu.help.about': 'О программе',

  // Поиск и замена
  'search.placeholder': 'Найти в заметках…',
  'search.noResults': 'Ничего не найдено',
  'search.resultsCount': 'Найдено: {count}',
  'search.matchCase': 'Учитывать регистр',
  'search.wholeWord': 'Слово целиком',
  'search.regexp': 'Регулярное выражение',
  'search.replace': 'Заменить',
  'search.replaceAll': 'Заменить все',
  'search.replaceWith': 'Заменить на',
  'search.clear': 'Очистить поиск',
  'search.matches': 'Совпадений: {count}',

  // Вкладки
  'tabs.list': 'Вкладки',
  'tabs.untitled': 'Без названия',
  'tabs.new': 'Новая вкладка',
  'tabs.close': 'Закрыть вкладку',
  'tabs.closeOthers': 'Закрыть другие',
  'tabs.closeAll': 'Закрыть все',
  'tabs.next': 'Следующая вкладка',
  'tabs.prev': 'Предыдущая вкладка',
  'tabs.pin': 'Закрепить вкладку',
  'tabs.unpin': 'Открепить вкладку',

  // Сохранение
  'save.unsaved': 'Есть несохранённые изменения',
  'save.savedAt': 'Сохранено: {time}',
  'save.failed': 'Не удалось сохранить',
  'save.conflict': 'Файл изменён в другом месте',
  'save.overwrite': 'Перезаписать',
  'save.discard': 'Не сохранять',

  // Настройки
  'settings.title': 'Настройки',
  'settings.general': 'Основные',
  'settings.appearance': 'Внешний вид',
  'settings.theme': 'Тема',
  'settings.theme.light': 'Светлая',
  'settings.theme.dark': 'Тёмная',
  'settings.theme.system': 'Как в системе',
  'settings.language': 'Язык',
  'settings.language.ru': 'Русский',
  'settings.language.en': 'Английский',
  'settings.fontSize': 'Размер шрифта',
  'settings.font': 'Шрифт',
  'settings.density': 'Плотность',
  'settings.density.compact': 'Компактная',
  'settings.density.normal': 'Обычная',
  'settings.density.comfortable': 'Просторная',
  'settings.accent': 'Акцентный цвет',
  'settings.accessibility': 'Доступность',
  'settings.reduceMotion': 'Уменьшить движение',
  'settings.reset': 'Сбросить настройки',

  // Ошибки
  'error.generic': 'Что-то пошло не так',
  'error.network': 'Нет соединения с сетью',
  'error.notFound': 'Не найдено',
  'error.permission': 'Недостаточно прав',
  'error.invalidInput': 'Некорректные данные',
  'error.timeout': 'Превышено время ожидания',
  'error.storageFull': 'Недостаточно места в хранилище',
  'error.fileTooLarge': 'Файл слишком большой',
  'error.unsupportedFormat': 'Неподдерживаемый формат',
  'error.unknown': 'Неизвестная ошибка',
  'error.offline': 'Устройство не в сети',

  // Сайдбар
  'sidebar.nav': 'Навигация',
  'sidebar.collapsePanel': 'Свернуть панель',
  'sidebar.collapsePanelHint': 'Свернуть панель (Ctrl+Shift+B)',
  'sidebar.newBoard': 'Новая доска',
  'sidebar.newBoardHint': 'Новая доска — страница с канвасом на всю страницу',
  'sidebar.newBoardEmptyHint': 'Новая доска — пустой холст на всю страницу',
  'sidebar.board': 'Доска',
  'sidebar.pinned': 'Закреплённые',
  'sidebar.pages': 'Страницы',
  'sidebar.sort': 'Сортировка',
  'sidebar.sort.title': 'По названию',
  'sidebar.sort.edited': 'По изменению',
  'sidebar.sort.created': 'По созданию',
  'sidebar.view.toggle': 'Переключить вид',
  'sidebar.view.treeToList': 'Вид: дерево — переключить на список',
  'sidebar.view.listToTree': 'Вид: список — переключить на дерево',
  'sidebar.expandNode': 'Развернуть',
  'sidebar.collapseNode': 'Свернуть',
  'sidebar.empty': 'Страниц пока нет. Создайте первую или начните с шаблона.',
  'sidebar.filterEmpty': 'Ничего не найдено по выбранным фильтрам',
  'sidebar.filterReset': 'Сбросить фильтры',
  'sidebar.otherPagesEmpty': 'Других страниц нет',
  'sidebar.tags': 'Теги',
  'sidebar.tagsLabel': 'Теги страниц',
  'sidebar.filterHint': 'Фильтры активны — используйте «Сбросить» в разделе «Страницы».',
  'sidebar.tagHint': 'Показать все страницы с тегом #{tag} ({count})',

  // Панель «Сегодня»
  'today.title': 'Сегодня',
  'today.summaryLabel': 'Сводка задач',
  'today.overdue': 'Просрочено',
  'today.done': 'Выполнено',
  'today.doneToday': 'Выполнено сегодня',
  'today.notDone': 'Не выполнено',
  'today.checkTask': 'Выполнить: {text}',
  'today.uncheckTask': 'Снять отметку: {text}',
  'today.priority.high': 'высокий',
  'today.priority.med': 'средний',
  'today.priority.low': 'низкий',
  'today.templates': 'Шаблоны:',
  'today.empty':
    'Пока нет страниц и задач. Создайте первую страницу или шаблон — сводка появится здесь.',
  'today.tasksToday': 'Задачи на сегодня',
  'today.tasksEmpty':
    'На сегодня задач нет. Добавьте дату @{date} к задаче — она появится здесь.',
  'today.datePlaceholder': 'ГГГГ-ММ-ДД',
  'today.recent': 'Недавние',
  'today.noPages': 'Пока нет страниц.',
  'today.favorites': 'Избранное',
  'today.tags': 'Теги',
  'today.tagHint': 'Страницы с тегом «{tag}»',
  'today.totals':
    'Всего задач: {total} · открыто {open} · выполнено {done} · с датой {withDue} · без даты {withoutDue}',
} as const;

/** Ключи словаря; английский словарь обязан содержать их все. */
export type TranslationKey = keyof typeof RU;

const EN: Record<TranslationKey, string> = {
  // Common commands
  'common.ok': 'OK',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.saving': 'Saving…',
  'common.saved': 'Saved',
  'common.delete': 'Delete',
  'common.remove': 'Remove',
  'common.rename': 'Rename',
  'common.edit': 'Edit',
  'common.close': 'Close',
  'common.open': 'Open',
  'common.copy': 'Copy',
  'common.cut': 'Cut',
  'common.paste': 'Paste',
  'common.undo': 'Undo',
  'common.redo': 'Redo',
  'common.apply': 'Apply',
  'common.reset': 'Reset',
  'common.refresh': 'Refresh',
  'common.retry': 'Try again',
  'common.back': 'Back',
  'common.next': 'Next',
  'common.search': 'Search',
  'common.clear': 'Clear',
  'common.confirm': 'Confirm',
  'common.done': 'Done',
  'common.loading': 'Loading…',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.all': 'All',
  'common.more': 'More',
  'common.quickActions': 'Quick actions',
  'status.selectedOfTotal': '{selected} of {total} selected',

  // Menu
  'menu.file': 'File',
  'menu.edit': 'Edit',
  'menu.view': 'View',
  'menu.format': 'Format',
  'menu.insert': 'Insert',
  'menu.help': 'Help',
  'menu.file.new': 'New page',
  'menu.file.search': 'Search notes',
  'menu.file.save': 'Save page',
  'menu.file.import': 'Import',
  'menu.file.export': 'Export',
  'menu.file.settings': 'Settings',
  'menu.view.sidebar': 'Toggle left sidebar',
  'menu.view.dock': 'Toggle right panel',
  'menu.view.tabs': 'Toggle tabs',
  'menu.view.theme': 'Theme',
  'menu.view.zoomIn': 'Zoom in',
  'menu.view.zoomOut': 'Zoom out',
  'menu.view.resetZoom': 'Reset zoom',
  'menu.help.shortcuts': 'Keyboard shortcuts',
  'menu.help.about': 'About',

  // Search and replace
  'search.placeholder': 'Search notes…',
  'search.noResults': 'No results',
  'search.resultsCount': 'Found: {count}',
  'search.matchCase': 'Match case',
  'search.wholeWord': 'Whole word',
  'search.regexp': 'Regular expression',
  'search.replace': 'Replace',
  'search.replaceAll': 'Replace all',
  'search.replaceWith': 'Replace with',
  'search.clear': 'Clear search',
  'search.matches': 'Matches: {count}',

  // Tabs
  'tabs.list': 'Tabs',
  'tabs.untitled': 'Untitled',
  'tabs.new': 'New tab',
  'tabs.close': 'Close tab',
  'tabs.closeOthers': 'Close others',
  'tabs.closeAll': 'Close all',
  'tabs.next': 'Next tab',
  'tabs.prev': 'Previous tab',
  'tabs.pin': 'Pin tab',
  'tabs.unpin': 'Unpin tab',

  // Saving
  'save.unsaved': 'Unsaved changes',
  'save.savedAt': 'Saved: {time}',
  'save.failed': 'Failed to save',
  'save.conflict': 'File changed elsewhere',
  'save.overwrite': 'Overwrite',
  'save.discard': 'Discard',

  // Settings
  'settings.title': 'Settings',
  'settings.general': 'General',
  'settings.appearance': 'Appearance',
  'settings.theme': 'Theme',
  'settings.theme.light': 'Light',
  'settings.theme.dark': 'Dark',
  'settings.theme.system': 'System',
  'settings.language': 'Language',
  'settings.language.ru': 'Russian',
  'settings.language.en': 'English',
  'settings.fontSize': 'Font size',
  'settings.font': 'Font',
  'settings.density': 'Density',
  'settings.density.compact': 'Compact',
  'settings.density.normal': 'Normal',
  'settings.density.comfortable': 'Comfortable',
  'settings.accent': 'Accent color',
  'settings.accessibility': 'Accessibility',
  'settings.reduceMotion': 'Reduce motion',
  'settings.reset': 'Reset settings',

  // Errors
  'error.generic': 'Something went wrong',
  'error.network': 'No network connection',
  'error.notFound': 'Not found',
  'error.permission': 'Permission denied',
  'error.invalidInput': 'Invalid input',
  'error.timeout': 'Request timed out',
  'error.storageFull': 'Storage is full',
  'error.fileTooLarge': 'File is too large',
  'error.unsupportedFormat': 'Unsupported format',
  'error.unknown': 'Unknown error',
  'error.offline': 'Device is offline',

  // Sidebar
  'sidebar.nav': 'Navigation',
  'sidebar.collapsePanel': 'Collapse sidebar',
  'sidebar.collapsePanelHint': 'Collapse sidebar (Ctrl+Shift+B)',
  'sidebar.newBoard': 'New board',
  'sidebar.newBoardHint': 'New board — a page with a full-page canvas',
  'sidebar.newBoardEmptyHint': 'New board — a blank full-page canvas',
  'sidebar.board': 'Board',
  'sidebar.pinned': 'Pinned',
  'sidebar.pages': 'Pages',
  'sidebar.sort': 'Sort',
  'sidebar.sort.title': 'By title',
  'sidebar.sort.edited': 'By edited',
  'sidebar.sort.created': 'By created',
  'sidebar.view.toggle': 'Switch view',
  'sidebar.view.treeToList': 'View: tree — switch to list',
  'sidebar.view.listToTree': 'View: list — switch to tree',
  'sidebar.expandNode': 'Expand',
  'sidebar.collapseNode': 'Collapse',
  'sidebar.empty': 'No pages yet. Create one or start from a template.',
  'sidebar.filterEmpty': 'Nothing matches the selected filters',
  'sidebar.filterReset': 'Reset filters',
  'sidebar.otherPagesEmpty': 'No other pages',
  'sidebar.tags': 'Tags',
  'sidebar.tagsLabel': 'Page tags',
  'sidebar.filterHint': 'Filters are active — use “Reset” in the Pages section.',
  'sidebar.tagHint': 'Show all pages tagged #{tag} ({count})',

  // Today panel
  'today.title': 'Today',
  'today.summaryLabel': 'Task summary',
  'today.overdue': 'Overdue',
  'today.done': 'Done',
  'today.doneToday': 'Done today',
  'today.notDone': 'Not done',
  'today.checkTask': 'Mark as done: {text}',
  'today.uncheckTask': 'Mark as not done: {text}',
  'today.priority.high': 'high',
  'today.priority.med': 'medium',
  'today.priority.low': 'low',
  'today.templates': 'Templates:',
  'today.empty':
    'No pages or tasks yet. Create your first page or template and the summary will appear here.',
  'today.tasksToday': 'Tasks for today',
  'today.tasksEmpty':
    'No tasks for today. Add a due date @{date} to a task — it will appear here.',
  'today.datePlaceholder': 'YYYY-MM-DD',
  'today.recent': 'Recent',
  'today.noPages': 'No pages yet.',
  'today.favorites': 'Favorites',
  'today.tags': 'Tags',
  'today.tagHint': 'Pages tagged “{tag}”',
  'today.totals':
    'Total tasks: {total} · open {open} · done {done} · with due date {withDue} · without due date {withoutDue}',
};

/** Словари переводов, доступные только для чтения. */
export const DICTIONARIES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = Object.freeze({
  ru: Object.freeze(RU),
  en: Object.freeze(EN),
});

/** Список ключей словаря для локали (неизвестная локаль даёт ru). */
export function dictionaryKeys(locale?: unknown): string[] {
  return Object.keys(DICTIONARIES[normalizeLocale(locale)]);
}

// ——— Псевдолокаль для отладки длины строк и вёрстки ———

/**
 * Имя псевдолокали для отладки интерфейса. Намеренно не входит в тип Locale:
 * псевдолокаль не словарь, а преобразование готовых строк.
 */
export const PSEUDO_LOCALE = 'x-pseudo' as const;

/** Узнаёт псевдолокаль: «x-pseudo», «x-pseudo-en», «X_PSEUDO» и т.п. */
export function isPseudoLocale(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase().replace(/_/g, '-');
  return trimmed === PSEUDO_LOCALE || trimmed.startsWith(PSEUDO_LOCALE + '-');
}

const PSEUDO_LATIN_LOWER = 'abcdefghijklmnopqrstuvwxyz';
const PSEUDO_LATIN_LOWER_MAP = 'áƀçðéƒĝĥíĵķļɱñóþǫŕšţúṽŵẋýž';
const PSEUDO_LATIN_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PSEUDO_LATIN_UPPER_MAP = 'ÁƁÇÐÉƑĜĤÍĴĶĻṀÑÓÞǪŔŠŢÚṼŴẊÝŽ';
const CYRILLIC_CHAR = /[\u0400-\u04FF]/;

function pseudoChar(ch: string): string {
  const lower = PSEUDO_LATIN_LOWER.indexOf(ch);
  if (lower >= 0) return PSEUDO_LATIN_LOWER_MAP[lower] ?? ch;
  const upper = PSEUDO_LATIN_UPPER.indexOf(ch);
  if (upper >= 0) return PSEUDO_LATIN_UPPER_MAP[upper] ?? ch;
  if (CYRILLIC_CHAR.test(ch)) return ch + '\u0307';
  return ch;
}

export interface PseudoLocalizeOptions {
  /** Обрамлять непустую строку маркерами ⟦…⟧ (по умолчанию true). */
  markers?: boolean;
  /**
   * Расширение длины для проверки переполнения: 0 — без расширения,
   * 0.4 — примерно +40% букв, 1 — каждая буква повторяется дважды.
   */
  expand?: number;
}

/**
 * Превращает строку в псевдолокаль: латинские буквы получают диакритику,
 * кириллица — точку сверху, плейсхолдеры {name} остаются нетронутыми,
 * необязательные маркеры ⟦…⟧ и расширение помогают заметить обрезку текста.
 * Неизвестные типы дают '', функция не бросает исключений.
 */
export function pseudoLocalize(value: unknown, options?: PseudoLocalizeOptions | null): string {
  if (typeof value !== 'string' || value.length === 0) return '';
  const raw = options && typeof options === 'object' && !Array.isArray(options) ? options : undefined;
  const markers = raw?.markers !== false;
  const rawExpand = typeof raw?.expand === 'number' && Number.isFinite(raw.expand) ? raw.expand : 0;
  const expand = Math.min(2, Math.max(0, rawExpand));

  let out = '';
  let carry = 0;
  const append = (chunk: string) => {
    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i] ?? '';
      if (!ch) continue;
      const mapped = pseudoChar(ch);
      out += mapped;
      if (expand > 0 && ch.toLowerCase() !== ch.toUpperCase()) {
        carry += expand;
        while (carry >= 1) {
          out += mapped;
          carry -= 1;
        }
      }
    }
  };

  const token = /\{[A-Za-z0-9_]+\}/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(value)) !== null) {
    append(value.slice(last, match.index));
    out += match[0];
    last = match.index + match[0].length;
  }
  append(value.slice(last));

  if (!out) return '';
  if (!markers || out.trim().length === 0) return out;
  return `⟦${out}⟧`;
}

/** Псевдолокализованная копия словаря локали (для отладки вёрстки). */
export function pseudoDictionary(locale?: unknown): Record<string, string> {
  const dict = DICTIONARIES[normalizeLocale(locale)];
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(dict)) {
    result[key] = pseudoLocalize(value);
  }
  return result;
}

export type TranslationVars = Record<string, string | number | boolean | bigint | null | undefined>;

function lookup(locale: Locale, key: string): string | undefined {
  const dict = DICTIONARIES[locale];
  if (!Object.prototype.hasOwnProperty.call(dict, key)) return undefined;
  const value = dict[key];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Переводит ключ для локали и подставляет переменные вида {name}.
 * Неизвестная локаль нормализуется, при отсутствии перевода возвращается сам ключ.
 * Отсутствующая или пустая переменная оставляет {name} как есть; подстановка
 * одноразовая (значение переменной повторно не разбирается), экранирование не делается.
 */
export function t(locale: unknown, key: string, vars?: TranslationVars | null): string {
  if (typeof key !== 'string') return '';
  if (key.length === 0) return '';
  const loc = normalizeLocale(locale);
  const template = lookup(loc, key) ?? lookup(DEFAULT_LOCALE, key);
  if (template === undefined) return key;
  if (!vars || typeof vars !== 'object') return template;

  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) return whole;
    const value = (vars as Record<string, unknown>)[name];
    if (value === null || value === undefined) return whole;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'bigint'
    ) {
      return String(value);
    }
    return whole;
  });
}

/** Формы множественного числа: русские one/few/many и английские one/other. */
export interface PluralForms {
  one?: string;
  few?: string;
  many?: string;
  other?: string;
}

type PluralCategory = 'one' | 'few' | 'many' | 'other';

function pluralCategory(locale: Locale, n: number): PluralCategory {
  const abs = Math.abs(n);
  if (locale === 'en') return abs === 1 ? 'one' : 'other';
  // Русский: дробные числа используют форму «few» («1,5 файла»).
  if (!Number.isInteger(abs)) return 'few';
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return 'one';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
  return 'many';
}

/**
 * Выбирает форму множественного числа для числа n.
 * Отрицательные числа используют модуль, NaN и бесконечность считаются нулём.
 * Недостающая форма заменяется резервной (other → many → few → one), пустые — пустой строкой.
 */
export function plural(locale: unknown, n: number, forms: PluralForms | null | undefined): string {
  if (!forms || typeof forms !== 'object') return '';
  const value = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  const loc = normalizeLocale(locale);
  const category = pluralCategory(loc, value);
  const order: Array<keyof PluralForms> = Array.from(
    new Set<keyof PluralForms>([category, 'few', 'many', 'one', 'other']),
  );
  for (const name of order) {
    const candidate = (forms as Record<string, unknown>)[name];
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  return '';
}

export type DateInput = Date | number | string;
export type DateStyleName = 'short' | 'medium' | 'long' | 'full';

export interface FormatDateOptions {
  /** Стиль даты; 'none' — только время (по умолчанию short). */
  dateStyle?: DateStyleName | 'none';
  /** Стиль времени; без него время не выводится. */
  timeStyle?: DateStyleName;
  /** Часовой пояс IANA; по умолчанию локальный пояс среды. */
  timeZone?: string;
}

function toValidDate(value: unknown): Date | null {
  let date: Date;
  if (value instanceof Date) date = new Date(value.getTime());
  else if (typeof value === 'number') date = new Date(value);
  else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    date = new Date(trimmed);
  } else return null;
  return Number.isFinite(date.getTime()) ? date : null;
}

function isDateStyleName(value: string | undefined): value is DateStyleName {
  return value === 'short' || value === 'medium' || value === 'long' || value === 'full';
}

/**
 * Форматирует переданную дату через Intl.DateTimeFormat.
 * Дата всегда передаётся явно; при невалидной дате или опциях возвращается ''.
 * Неизвестный часовой пояс игнорируется (форматируется в локальном поясе).
 */
export function formatDate(locale: unknown, date: DateInput, options?: FormatDateOptions | null): string {
  const parsed = toValidDate(date);
  if (!parsed) return '';
  const loc = normalizeLocale(locale);
  const raw: Record<string, unknown> =
    options && typeof options === 'object' && !Array.isArray(options)
      ? (options as Record<string, unknown>)
      : {};

  const dateStyle = typeof raw.dateStyle === 'string' ? raw.dateStyle : undefined;
  const timeStyle = typeof raw.timeStyle === 'string' ? raw.timeStyle : undefined;
  // Явно переданный неизвестный стиль — ошибка ввода, а не повод молча подставить другой.
  if (dateStyle !== undefined && dateStyle !== 'none' && !isDateStyleName(dateStyle)) return '';
  if (timeStyle !== undefined && !isDateStyleName(timeStyle)) return '';
  const intlOptions: Intl.DateTimeFormatOptions = {};

  if (dateStyle === 'none') {
    intlOptions.timeStyle = isDateStyleName(timeStyle) ? timeStyle : 'short';
  } else {
    intlOptions.dateStyle = isDateStyleName(dateStyle) ? dateStyle : 'medium';
    if (isDateStyleName(timeStyle)) intlOptions.timeStyle = timeStyle;
  }

  const timeZone = typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '';
  if (timeZone) intlOptions.timeZone = timeZone;

  try {
    return new Intl.DateTimeFormat(loc, intlOptions).format(parsed);
  } catch {
    delete intlOptions.timeZone;
    try {
      return new Intl.DateTimeFormat(loc, intlOptions).format(parsed);
    } catch {
      return '';
    }
  }
}

export type FormatNumberOptions = Intl.NumberFormatOptions;

/**
 * Форматирует число через Intl.NumberFormat.
 * NaN и бесконечность дают '', невалидные опции (например, валюта) откатываются
 * к обычному числовому формату.
 */
export function formatNumber(locale: unknown, value: number, options?: FormatNumberOptions | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const loc = normalizeLocale(locale);
  const safeValue = Object.is(value, -0) ? 0 : value;
  const raw: FormatNumberOptions | undefined =
    options && typeof options === 'object' && !Array.isArray(options) ? options : undefined;
  try {
    return new Intl.NumberFormat(loc, raw).format(safeValue);
  } catch {
    try {
      return new Intl.NumberFormat(loc).format(safeValue);
    } catch {
      return '';
    }
  }
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

/**
 * Форматирует относительное время («5 минут назад», «вчера», «через 2 часа»)
 * через Intl.RelativeTimeFormat. Момент отсчёта `now` передаётся явно;
 * без него берётся текущее время. Невалидные даты дают ''.
 */
export function formatRelativeTime(locale: unknown, date: DateInput, now?: DateInput | null): string {
  const target = toValidDate(date);
  if (!target) return '';
  const base = now === undefined || now === null ? new Date() : toValidDate(now);
  if (!base) return '';

  const loc = normalizeLocale(locale);
  const diff = target.getTime() - base.getTime();
  if (!Number.isFinite(diff)) return '';

  const abs = Math.abs(diff);
  let value: number;
  let unit: Intl.RelativeTimeFormatUnit;

  if (abs < MINUTE_MS) {
    value = Math.round(diff / SECOND_MS);
    unit = 'second';
    if (Math.abs(value) >= 60) {
      value = Math.round(diff / MINUTE_MS);
      unit = 'minute';
    }
  } else if (abs < HOUR_MS) {
    value = Math.round(diff / MINUTE_MS);
    unit = 'minute';
    if (Math.abs(value) >= 60) {
      value = Math.round(diff / HOUR_MS);
      unit = 'hour';
    }
  } else if (abs < DAY_MS) {
    value = Math.round(diff / HOUR_MS);
    unit = 'hour';
    if (Math.abs(value) >= 24) {
      value = Math.round(diff / DAY_MS);
      unit = 'day';
    }
  } else if (abs < 30 * DAY_MS) {
    value = Math.round(diff / DAY_MS);
    unit = 'day';
    if (Math.abs(value) >= 30) {
      value = Math.round(diff / MONTH_MS);
      unit = 'month';
    }
  } else if (abs < YEAR_MS) {
    value = Math.round(diff / MONTH_MS);
    unit = 'month';
    if (Math.abs(value) >= 12) {
      value = Math.round(diff / YEAR_MS);
      unit = 'year';
    }
  } else {
    value = Math.round(diff / YEAR_MS);
    unit = 'year';
  }

  if (Object.is(value, -0)) value = 0;

  try {
    return new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }).format(value, unit);
  } catch {
    return formatDate(loc, target, { dateStyle: 'medium' });
  }
}

// ——— Автоматический перевод строк компонентов (tr) ———

function detectRuntimeLocale(): unknown {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_LOCALE;
    const raw = localStorage.getItem('itsnotes.settings');
    if (!raw) return DEFAULT_LOCALE;
    const parsed = JSON.parse(raw) as { general?: { language?: unknown } } | null;
    const lang = parsed?.general?.language;
    if (lang === 'en' || lang === 'ru' || isPseudoLocale(lang)) return lang;
  } catch {
    /* повреждённые настройки — используем ru */
  }
  return DEFAULT_LOCALE;
}

let runtimeLocale: unknown = detectRuntimeLocale();

/** Задаёт активную локаль для строк, вынесенных через tr(). */
export function setRuntimeLocale(locale: unknown): void {
  runtimeLocale = locale;
}

/** Текущая активная локаль для tr() (для отладки и тестов). */
export function getRuntimeLocale(): unknown {
  return runtimeLocale;
}

/**
 * Переводит исходную русскую строку компонента по словарю AUTO_EN.
 * Для локали ru возвращает оригинал, для en — английский перевод (если есть),
 * для псевдолокали — псевдолокализованный перевод. Аргументы подставляются
 * в плейсхолдеры {0}, {1}… (одноразово, без повторного разбора).
 */
export function tr(source: string, ...args: unknown[]): string {
  if (typeof source !== 'string' || source.length === 0) return '';
  let template: string;
  if (isPseudoLocale(runtimeLocale)) {
    template = pseudoLocalize(AUTO_EN[source] ?? source);
  } else if (normalizeLocale(runtimeLocale) === 'en') {
    template = AUTO_EN[source] ?? source;
  } else {
    template = source;
  }
  if (args.length === 0) return template;
  return template.replace(/\{(\d+)\}/g, (whole, index: string) => {
    const value = args[Number(index)];
    return value === null || value === undefined ? whole : String(value);
  });
}

export interface I18n {
  readonly locale: Locale;
  readonly supportedLocales: readonly Locale[];
  readonly keys: readonly string[];
  t(key: string, vars?: TranslationVars | null): string;
  plural(n: number, forms: PluralForms): string;
  formatDate(date: DateInput, options?: FormatDateOptions | null): string;
  formatNumber(value: number, options?: FormatNumberOptions | null): string;
  formatRelativeTime(date: DateInput, now?: DateInput | null): string;
}

/**
 * Создаёт привязанный к локали набор функций перевода и форматирования.
 * Мусорная локаль нормализуется в ru; методы не бросают исключений.
 */
export function createI18n(inputLocale: unknown): I18n {
  const locale = normalizeLocale(inputLocale);
  const keys: readonly string[] = Object.freeze(dictionaryKeys(DEFAULT_LOCALE));
  return {
    locale,
    supportedLocales: SUPPORTED_LOCALES,
    keys,
    t: (key, vars) => t(locale, key, vars),
    plural: (n, forms) => plural(locale, n, forms),
    formatDate: (date, options) => formatDate(locale, date, options),
    formatNumber: (value, options) => formatNumber(locale, value, options),
    formatRelativeTime: (date, now) => formatRelativeTime(locale, date, now),
  };
}
