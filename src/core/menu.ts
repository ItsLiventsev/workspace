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
    title: 'Файл',
    children: [
      { id: 'file.new', title: 'Новая страница', command: 'new-page', keywords: 'создать страницу' },
      {
        id: 'file.search',
        title: 'Поиск по заметкам',
        keys: 'Ctrl+P',
        command: 'search',
        keywords: 'найти поиск страницы',
      },
      { id: 'file.settings', title: 'Настройки', command: 'settings', keywords: 'параметры' },
      {
        id: 'file.webclip',
        title: 'Веб-клипер…',
        command: 'web-clip',
        keywords: 'веб клипер импорт статья html clip из интернета',
      },
      {
        id: 'file.publish',
        title: 'Опубликовать сайт…',
        command: 'publish-site',
        keywords: 'публикация сайт статический html zip экспорт',
      },
      {
        id: 'file.git',
        title: 'Git-экспорт…',
        command: 'git-export',
        keywords: 'git markdown репозиторий экспорт синхронизация',
      },
    ],
  },
  {
    id: 'view',
    title: 'Вид',
    children: [
      {
        id: 'view.sidebar',
        title: 'Показать/скрыть левую панель',
        keys: 'Ctrl+Shift+B',
        command: 'toggle-sidebar',
        keywords: 'сайдбар навигация меню',
      },
      {
        id: 'view.dock',
        title: 'Показать/скрыть правую панель',
        keys: 'Ctrl+Shift+D',
        command: 'toggle-dock',
        keywords: 'док панель',
      },
      {
        id: 'view.tabs',
        title: 'Показать/скрыть вкладки',
        keys: 'Ctrl+Shift+T',
        command: 'toggle-tabs',
        keywords: 'вкладки табы tabs полоса панель',
      },
      {
        id: 'view.focus',
        title: 'Режим фокуса',
        keys: 'Ctrl+Shift+F',
        command: 'toggle-focus',
        keywords: 'фокус zen дзен концентрация скрыть панели',
      },
      {
        id: 'view.graph',
        title: 'Граф связей',
        keys: 'Ctrl+Shift+G',
        command: 'open-graph',
        keywords: 'граф связей знаний graph узлы связи',
      },
      {
        id: 'view.split',
        title: 'Разделить экран',
        command: 'toggle-split',
        keywords: 'split разделение две панели рядом side-by-side',
      },
      {
        id: 'view.nav',
        title: 'История переходов',
        children: [
          {
            id: 'view.nav.back',
            title: 'Назад',
            keys: 'Alt+←',
            command: 'nav-back',
            keywords: 'история назад переход',
          },
          {
            id: 'view.nav.forward',
            title: 'Вперёд',
            keys: 'Alt+→',
            command: 'nav-forward',
            keywords: 'история вперёд переход',
          },
        ],
      },
      {
        id: 'view.width',
        title: 'Ширина панелей',
        children: [
          {
            id: 'view.width.sidebar-inc',
            title: 'Увеличить ширину панели',
            command: 'sidebar-width-increase',
            keywords: 'ширина сайдбар левая панель resizable',
          },
          {
            id: 'view.width.sidebar-dec',
            title: 'Уменьшить ширину панели',
            command: 'sidebar-width-decrease',
            keywords: 'ширина сайдбар левая панель resizable',
          },
          {
            id: 'view.width.sidebar-reset',
            title: 'Сбросить ширину панели',
            command: 'sidebar-width-reset',
            keywords: 'ширина сайдбар левая панель сброс resizable',
          },
          {
            id: 'view.width.dock-inc',
            title: 'Увеличить ширину правой панели',
            command: 'dock-width-increase',
            keywords: 'ширина док правая панель resizable',
          },
          {
            id: 'view.width.dock-dec',
            title: 'Уменьшить ширину правой панели',
            command: 'dock-width-decrease',
            keywords: 'ширина док правая панель resizable',
          },
          {
            id: 'view.width.dock-reset',
            title: 'Сбросить ширину правой панели',
            command: 'dock-width-reset',
            keywords: 'ширина док правая панель сброс resizable',
          },
        ],
      },
      {
        id: 'view.panel',
        title: 'Правая панель',
        children: [
          { id: 'view.panel.comments', title: 'Комментарии', command: 'dock-comments' },
          { id: 'view.panel.outline', title: 'Оглавление', command: 'dock-outline' },
          { id: 'view.panel.links', title: 'Связи и теги', command: 'dock-links' },
          { id: 'view.panel.props', title: 'Свойства страницы', command: 'dock-props' },
          { id: 'view.panel.ai', title: 'ИИ-помощник', command: 'dock-ai' },
        ],
      },
      {
        id: 'view.theme',
        title: 'Тема',
        children: [
          { id: 'view.theme.light', title: 'Светлая', command: 'theme-light' },
          { id: 'view.theme.dark', title: 'Тёмная', command: 'theme-dark' },
          { id: 'view.theme.system', title: 'Системная', command: 'theme-system' },
        ],
      },
    ],
  },
  {
    id: 'sync',
    title: 'Синхронизация',
    children: [
      {
        id: 'sync.now',
        title: 'Синхронизировать сейчас (WebDAV)',
        command: 'sync-now',
        keywords: 'облако webdav',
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
    group: l.path[0] ?? 'Действия',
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
