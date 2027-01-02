import { tr } from '../../core/i18n';
import type { PaletteCommand } from '../CommandPalette';
import type { ToolsTab } from '../ToolsDialog';
import { paletteEntries } from '../../core/menu';
import { TEMPLATES, applyTemplatePlaceholders } from '../../core/templates';
import { QUICK_CAPTURE_COMMAND, QUICK_CAPTURE_HINT } from '../../core/quickCapture';
import { RESIZE_STEP } from '../../core/layout';
import { clearSplit, toggleSplit, type TabsState } from '../../core/tabs';
import type { AppSettings } from '../../core/settings';

export interface MenuActionDeps {
  openNew: () => void;
  openSearch: () => void;
  setSettingsOpen: (open: boolean) => void;
  setSidebarOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  setDockOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  toggleTabsVisible: () => void;
  setZenMode: (updater: boolean | ((v: boolean) => boolean)) => void;
  setGraphOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  tabsStateRef: { current: TabsState };
  applyTabs: (next: TabsState) => void;
  notify: (text: string, kind?: 'info' | 'success' | 'error') => void;
  goHistory: (dir: 'back' | 'forward') => void;
  nudgeSidebarWidth: (delta: number) => void;
  resetSidebarWidth: () => void;
  nudgeDockWidth: (delta: number) => void;
  resetDockWidth: () => void;
  openDock: (tab?: 'comments' | 'outline' | 'links' | 'props' | 'ai') => void;
  applyTheme: (mode: 'light' | 'dark' | 'system') => void;
  setWebClipOpen: (open: boolean) => void;
  setPublishOpen: (open: boolean) => void;
  setGitExportOpen: (open: boolean) => void;
  setPluginGeneratorOpen?: (open: boolean) => void;
  runSync: (s: AppSettings) => Promise<string>;
  settings: AppSettings;
}

export function buildMenuActions(deps: MenuActionDeps): Record<string, () => void> {
  return {
    'new-page': () => deps.openNew(),
    search: () => deps.openSearch(),
    settings: () => deps.setSettingsOpen(true),
    'toggle-sidebar': () => deps.setSidebarOpen((v) => !v),
    'toggle-dock': () => deps.setDockOpen((v) => !v),
    'toggle-tabs': () => deps.toggleTabsVisible(),
    'toggle-focus': () => deps.setZenMode((v) => !v),
    'open-graph': () => deps.setGraphOpen(true),
    'toggle-split': () => {
      const s = deps.tabsStateRef.current;
      if (s.splitKey) {
        deps.applyTabs(clearSplit(s));
        return;
      }
      const other = s.tabs.find((t) => t.key !== s.active);
      if (other) deps.applyTabs(toggleSplit(s, other.key));
      else deps.notify(tr("Откройте ещё одну вкладку, чтобы разделить экран"));
    },
    'nav-back': () => deps.goHistory('back'),
    'nav-forward': () => deps.goHistory('forward'),
    'sidebar-width-increase': () => deps.nudgeSidebarWidth(RESIZE_STEP),
    'sidebar-width-decrease': () => deps.nudgeSidebarWidth(-RESIZE_STEP),
    'sidebar-width-reset': deps.resetSidebarWidth,
    'dock-width-increase': () => deps.nudgeDockWidth(RESIZE_STEP),
    'dock-width-decrease': () => deps.nudgeDockWidth(-RESIZE_STEP),
    'dock-width-reset': deps.resetDockWidth,
    'dock-comments': () => deps.openDock('comments'),
    'dock-outline': () => deps.openDock('outline'),
    'dock-links': () => deps.openDock('links'),
    'dock-props': () => deps.openDock('props'),
    'dock-ai': () => deps.openDock('ai'),
    'theme-light': () => deps.applyTheme('light'),
    'theme-dark': () => deps.applyTheme('dark'),
    'theme-system': () => deps.applyTheme('system'),
    'web-clip': () => deps.setWebClipOpen(true),
    'publish-site': () => deps.setPublishOpen(true),
    'git-export': () => deps.setGitExportOpen(true),
    'plugin-generator': () => deps.setPluginGeneratorOpen?.(true),
    'sync-now': () => {
      void deps.runSync(deps.settings).then((msg) =>
        deps.notify(msg, msg.startsWith(tr("Ошибка")) ? 'error' : 'success'),
      );
    },
  };
}

export interface PaletteCommandDeps {
  menuActions: Record<string, () => void>;
  openNew: (templateId?: string) => void;
  exportStandaloneSite: () => void;
  setToolsInitialTab: (tab: ToolsTab | undefined) => void;
  setToolsOpen: (open: boolean) => void;
  pluginCommands: PaletteCommand[];
  plugin2Commands: PaletteCommand[];
  aiPluginCommands?: PaletteCommand[];
  cloudEnabled: boolean;
}

export function buildPaletteCommands(deps: PaletteCommandDeps): PaletteCommand[] {
  const { menuActions, openNew, cloudEnabled } = deps;
  return [
    ...paletteEntries()
      .filter((e) => !!menuActions[e.command])
      .filter((e) => e.command !== 'sync-now' || cloudEnabled)
      .map(
        (e): PaletteCommand => ({
          id: e.id,
          title: e.title,
          group: e.group,
          keywords: e.keywords,
          path: e.path,
          keys: e.keys,
          run: menuActions[e.command],
        }),
      ),
    ...TEMPLATES.map(
      (t): PaletteCommand => ({
        id: `tpl-${t.id}`,
        title: tr("Шаблон: {0}", applyTemplatePlaceholders(t.title, { now: new Date() })),
        hint: t.hint,
        group: tr("Шаблоны"),
        keywords: tr("новый, создать, {0}", t.tags.join(' ')),
        run: () => openNew(t.id),
      }),
    ),
    {
      id: 'export-site',
      title: tr("Скачать HTML-сайт"),
      hint: tr("Все страницы одним автономным HTML-файлом"),
      group: tr("Файл"),
      keywords: tr("экспорт скачать html сайт публикация"),
      run: deps.exportStandaloneSite,
    },
    {
      id: QUICK_CAPTURE_COMMAND.id,
      title: QUICK_CAPTURE_COMMAND.title,
      hint: QUICK_CAPTURE_HINT,
      group: tr("Файл"),
      path: tr("Файл"),
      keywords: 'quick capture',
      run: () => {
        deps.setToolsInitialTab('capture');
        deps.setToolsOpen(true);
      },
    },
    {
      id: 'tools',
      title: tr("Инструменты…"),
      hint: tr("Корзина, быстрый захват, импорт/экспорт, напоминания, шифрование, презентация"),
      group: tr("Файл"),
      path: tr("Файл"),
      keywords:
        tr("инструменты корзина восстановить удалённые импорт экспорт напоминания шифрование презентация быстрый захват"),
      run: () => {
        deps.setToolsInitialTab(undefined);
        deps.setToolsOpen(true);
      },
    },
    ...deps.pluginCommands,
    ...deps.plugin2Commands,
    ...(deps.aiPluginCommands ?? []),
  ];
}
