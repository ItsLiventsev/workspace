import { tr } from './i18n';
/**
 * Модель меню приложения: разделы → подпункты → команды.
 * Из неё строится палитра команд Ctrl+K (с путями «Вид → Тема» и клавишами),
 * поэтому команды и их расположение описаны в одном месте.
 */
export interface MenuNode {
  id: string;
  title: string;
  /** Клавиши быстрого вызова (как показывать в палитре). */
  keys?: string;
  /** Дополнительные слова для поиска в палитре. */
  keywords?: string;
  /** id исполняемой команды (лист меню). */
  command?: string;
  children?: MenuNode[];
}

/** Команда-лист: путь по разделам (без собственного названия), название, клавиши. */
export interface MenuLeaf {
  command: string;
  title: string;
  path: string[];
  keys?: string;
  keywords?: string;
}

/** Запись для палитры команд: группа, путь строкой и клавиши. */
export interface PaletteMenuEntry {
  id: string;
  command: string;
  title: string;
  group: string;
  /** Полный путь вида «Вид → Правая панель» (без названия самой команды). */
  path: string;
  keys?: string;
  keywords?: string;
}

export const MENU_MODEL: MenuNode[] = [
  {
    id: 'file',
    title: tr("Файл"),
    children: [
      { id: 'file.new', title: tr("Новая страница"), command: 'new-page', keywords: tr("создать страницу") },
      {
        id: 'file.search',
        title: tr("Поиск по заметкам"),
        keys: 'Ctrl+P',
        command: 'search',
        keywords: tr("найти поиск страницы"),
      },
      { id: 'file.settings', title: tr("Настройки"), command: 'settings', keywords: tr("параметры") },
      {
        id: 'file.webclip',
        title: tr("Веб-клипер…"),
        command: 'web-clip',
        keywords: tr("веб клипер импорт статья html clip из интернета"),
      },
      {
        id: 'file.publish',
        title: tr("Опубликовать сайт…"),
        command: 'publish-site',
        keywords: tr("публикация сайт статический html zip экспорт"),
      },
      {
        id: 'file.git',
        title: tr("Git-экспорт…"),
        command: 'git-export',
        keywords: tr("git markdown репозиторий экспорт синхронизация"),
      },
      {
        id: 'file.plugin-generator',
        title: tr("Генератор плагинов…"),
        command: 'plugin-generator',
        keywords: tr("плагин генератор создать plugin generator"),
      },
    ],
  },
  {
    id: 'view',
    title: tr("Вид"),
    children: [
      {
        id: 'view.sidebar',
        title: tr("Показать/скрыть левую панель"),
        keys: 'Ctrl+Shift+B',
        command: 'toggle-sidebar',
        keywords: tr("сайдбар навигация меню"),
      },
      {
        id: 'view.dock',
        title: tr("Показать/скрыть правую панель"),
        keys: 'Ctrl+Shift+D',
        command: 'toggle-dock',
        keywords: tr("док панель"),
      },
      {
        id: 'view.tabs',
        title: tr("Показать/скрыть вкладки"),
        keys: 'Ctrl+Shift+T',
        command: 'toggle-tabs',
        keywords: tr("вкладки табы tabs полоса панель"),
      },
      {
        id: 'view.focus',
        title: tr("Режим фокуса"),
        keys: 'Ctrl+Shift+F',
        command: 'toggle-focus',
        keywords: tr("фокус zen дзен концентрация скрыть панели"),
      },
      {
        id: 'view.graph',
        title: tr("Граф связей"),
        keys: 'Ctrl+Shift+G',
        command: 'open-graph',
        keywords: tr("граф связей знаний graph узлы связи"),
      },
      {
        id: 'view.split',
        title: tr("Разделить экран"),
        command: 'toggle-split',
        keywords: tr("split разделение две панели рядом side-by-side"),
      },
      {
        id: 'view.nav',
        title: tr("История переходов"),
        children: [
          {
            id: 'view.nav.back',
            title: tr("Назад"),
            keys: 'Alt+←',
            command: 'nav-back',
            keywords: tr("история назад переход"),
          },
          {
            id: 'view.nav.forward',
            title: tr("Вперёд"),
            keys: 'Alt+→',
            command: 'nav-forward',
            keywords: tr("история вперёд переход"),
          },
        ],
      },
      {
        id: 'view.width',
        title: tr("Ширина панелей"),
        children: [
          {
            id: 'view.width.sidebar-inc',
            title: tr("Увеличить ширину панели"),
            command: 'sidebar-width-increase',
            keywords: tr("ширина сайдбар левая панель resizable"),
          },
          {
            id: 'view.width.sidebar-dec',
            title: tr("Уменьшить ширину панели"),
            command: 'sidebar-width-decrease',
            keywords: tr("ширина сайдбар левая панель resizable"),
          },
          {
            id: 'view.width.sidebar-reset',
            title: tr("Сбросить ширину панели"),
            command: 'sidebar-width-reset',
            keywords: tr("ширина сайдбар левая панель сброс resizable"),
          },
          {
            id: 'view.width.dock-inc',
            title: tr("Увеличить ширину правой панели"),
            command: 'dock-width-increase',
            keywords: tr("ширина док правая панель resizable"),
          },
          {
            id: 'view.width.dock-dec',
            title: tr("Уменьшить ширину правой панели"),
            command: 'dock-width-decrease',
            keywords: tr("ширина док правая панель resizable"),
          },
          {
            id: 'view.width.dock-reset',
            title: tr("Сбросить ширину правой панели"),
            command: 'dock-width-reset',
            keywords: tr("ширина док правая панель сброс resizable"),
          },
        ],
      },
      {
        id: 'view.panel',
        title: tr("Правая панель"),
        children: [
          { id: 'view.panel.comments', title: tr("Комментарии"), command: 'dock-comments' },
          { id: 'view.panel.outline', title: tr("Оглавление"), command: 'dock-outline' },
          { id: 'view.panel.links', title: tr("Связи и теги"), command: 'dock-links' },
          { id: 'view.panel.props', title: tr("Свойства страницы"), command: 'dock-props' },
          { id: 'view.panel.ai', title: tr("ИИ-помощник"), command: 'dock-ai' },
        ],
      },
      {
        id: 'view.theme',
        title: tr("Тема"),
        children: [
          { id: 'view.theme.light', title: tr("Светлая"), command: 'theme-light' },
          { id: 'view.theme.dark', title: tr("Тёмная"), command: 'theme-dark' },
          { id: 'view.theme.system', title: tr("Системная"), command: 'theme-system' },
        ],
      },
    ],
  },
  {
    id: 'sync',
    title: tr("Синхронизация"),
    children: [
      {
        id: 'sync.now',
        title: tr("Синхронизировать сейчас (WebDAV)"),
        command: 'sync-now',
        keywords: tr("облако webdav"),
      },
    ],
  },
];

/** Разворачивает дерево меню в плоский список команд с путями и клавишами. */
export function flattenMenu(nodes: MenuNode[], trail: string[] = []): MenuLeaf[] {
  const out: MenuLeaf[] = [];
  for (const n of nodes ?? []) {
    if (n.command) {
      out.push({
        command: n.command,
        title: n.title,
        path: [...trail],
        ...(n.keys ? { keys: n.keys } : {}),
        ...(n.keywords ? { keywords: n.keywords } : {}),
      });
    }
    if (n.children && n.children.length) {
      out.push(...flattenMenu(n.children, [...trail, n.title]));
    }
  }
  return out;
}

/** Команды для палитры Ctrl+K: группа — верхний раздел, путь — строка «А → Б». */
export function paletteEntries(nodes: MenuNode[] = MENU_MODEL): PaletteMenuEntry[] {
  return flattenMenu(nodes).map((l) => ({
    id: `menu-${l.command}`,
    command: l.command,
    title: l.title,
    group: l.path[0] ?? tr("Действия"),
    path: l.path.join(' → '),
    ...(l.keys ? { keys: l.keys } : {}),
    ...(l.keywords ? { keywords: l.keywords } : {}),
  }));
}

/** Поиск по командам палитры: название, путь, клавиши, ключевые слова и группа. */
export function filterPaletteEntries(entries: PaletteMenuEntry[], query: string): PaletteMenuEntry[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return [...entries];
  return entries.filter((e) =>
    [e.title, e.path, e.keys ?? '', e.keywords ?? '', e.group].join('\n').toLowerCase().includes(q),
  );
}
