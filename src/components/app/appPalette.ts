import type { Page } from '../../core/types';
import { keyOf } from '../../core/pages';
import type { PaletteCommand } from '../CommandPalette';
import type { ToolsTab } from '../ToolsDialog';
import type { AppSettings } from '../../core/settings';
import type { TabsState } from '../../core/tabs';
import type { PluginRegistry } from '../../core/plugins';
import type { PluginLoader } from '../../core/pluginLoader';
import { tr } from '../../core/i18n';
import { buildMenuActions, buildPaletteCommands } from './palette';

export interface AppPaletteDeps {
  registryRef: { current: PluginRegistry | null };
  plugin2LoaderRef: { current: PluginLoader | null };
  openNew: (templateId?: string) => void;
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
  exportStandaloneSite: () => void;
  setToolsInitialTab: (tab: ToolsTab | undefined) => void;
  setToolsOpen: (open: boolean) => void;
}

/** Команды палитры Ctrl+K: плагины 1.0/2.0 + модель меню и шаблоны. */
export function createAppPalette(deps: AppPaletteDeps) {
  const pluginCommands: PaletteCommand[] = deps.registryRef.current
    ? deps.registryRef.current.commands().map((c) => ({
        id: `plugin:${c.id}`,
        title: c.title,
        hint: c.hint,
        group: tr("Плагины"),
        run: c.run,
      }))
    : [];

  const plugin2Commands: PaletteCommand[] = (deps.plugin2LoaderRef.current?.commands() ?? []).map(
    (c) => ({
      id: `plugin2:${c.pluginId}:${c.id}`,
      title: c.title,
      hint: c.hint,
      group: tr("Плагины"),
      run: c.run,
    }),
  );

  // Палитра Ctrl+K строится из модели меню (core/menu.ts): у каждой команды есть
  // путь по разделам («Вид → Тема») и клавиши быстрого вызова.
  const menuActions = buildMenuActions({
    openNew: deps.openNew,
    openSearch: deps.openSearch,
    setSettingsOpen: deps.setSettingsOpen,
    setSidebarOpen: deps.setSidebarOpen,
    setDockOpen: deps.setDockOpen,
    toggleTabsVisible: deps.toggleTabsVisible,
    setZenMode: deps.setZenMode,
    setGraphOpen: deps.setGraphOpen,
    tabsStateRef: deps.tabsStateRef,
    applyTabs: deps.applyTabs,
    notify: deps.notify,
    goHistory: deps.goHistory,
    nudgeSidebarWidth: deps.nudgeSidebarWidth,
    resetSidebarWidth: deps.resetSidebarWidth,
    nudgeDockWidth: deps.nudgeDockWidth,
    resetDockWidth: deps.resetDockWidth,
    openDock: deps.openDock,
    applyTheme: deps.applyTheme,
    setWebClipOpen: deps.setWebClipOpen,
    setPublishOpen: deps.setPublishOpen,
    setGitExportOpen: deps.setGitExportOpen,
    setPluginGeneratorOpen: deps.setPluginGeneratorOpen,
    runSync: deps.runSync,
    settings: deps.settings,
  });

  const cloudEnabled = deps.settings.syncMode === 'webdav' && !!deps.settings.webdavUrl.trim();

  const paletteCommands = buildPaletteCommands({
    menuActions,
    openNew: deps.openNew,
    exportStandaloneSite: deps.exportStandaloneSite,
    setToolsInitialTab: deps.setToolsInitialTab,
    setToolsOpen: deps.setToolsOpen,
    pluginCommands,
    plugin2Commands,
    cloudEnabled,
  });

  return { paletteCommands, cloudEnabled };
}

/** Цепочка предков страницы от корня до родителя (хлебные крошки). */
export function computeBreadcrumbs(pages: Page[], parent: string | undefined): Page[] {
  if (!parent) return [];
  const byKey = new Map(pages.map((p) => [keyOf(p), p]));
  const chain: Page[] = [];
  let cur: string | undefined = parent;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const parentPage = byKey.get(cur);
    if (!parentPage) break;
    chain.unshift(parentPage);
    cur = parentPage.parent;
  }
  return chain;
}

/** Вторая (разделённая) панель: страница по splitKey активного состояния вкладок. */
export function findSplitPage(
  view: 'start' | 'editor',
  pages: Page[],
  splitKey: string | null,
): Page | null {
  if (view !== 'editor' || !splitKey) return null;
  return pages.find((p) => keyOf(p) === splitKey || p.id === splitKey) ?? null;
}
