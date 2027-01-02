import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isThemeMode, resolveTheme, type ThemeMode } from './core/theme';
import { createPage } from './core/blocks';
import { createBoardPage } from './core/board';
import { newId } from './core/ids';
import { createHistory, pushHistory, redo, undo, type HistoryState } from './core/history';
import type { Page } from './core/types';
import { makeDemoPage, type Store } from './core/store';
import { createIdbLocalStore } from './core/idbLocalStore';
import { saveAssetDataUrl } from './core/assetStore';
import {
  FolderStore,
  desktopApi,
  normalizeVaultEvent,
  secretStoreApi,
  type VaultChangeEvent,
} from './core/fsstore';
import {
  SECRET_REFS,
  createMemorySecretStore,
  loadSecretsInto,
  saveSecretsToStore,
  type SecretStoreLike,
} from './core/secretStorage';
import { loadFrecency, loadRecent, pushRecent, recordVisit } from './core/recent';
import type { FrecencyEntry } from './core/ranking';
import { BlockEditor } from './components/BlockEditor';
import { BoardPage } from './components/BoardPage';
import { Sidebar } from './components/Sidebar';
import { ContextMenu, type CtxItem } from './components/ContextMenu';
import { PageIconPicker } from './components/PageIconPicker';
import { lazyNamedWhenOpen } from './components/Lazy';
import type { SearchDialogProps } from './components/SearchDialog';
import type { HistoryDialogProps } from './components/HistoryDialog';
import type { SettingsDialogProps } from './components/SettingsDialog';
import type { ToolsDialogProps, ToolsTab } from './components/ToolsDialog';

const SearchDialog = lazyNamedWhenOpen<SearchDialogProps>(
  () => import('./components/SearchDialog'),
  'SearchDialog',
);
const HistoryDialog = lazyNamedWhenOpen<HistoryDialogProps>(
  () => import('./components/HistoryDialog'),
  'HistoryDialog',
);
const SettingsDialog = lazyNamedWhenOpen<SettingsDialogProps>(
  () => import('./components/SettingsDialog'),
  'SettingsDialog',
);
import { Resizer } from './components/Resizer';
import { Dock, type DockTab } from './components/Dock';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { TabsBar } from './components/TabsBar';
import { GraphView } from './components/GraphView';
import { Icon } from './components/Icon';
import { HelpDialog } from './components/HelpDialog';
import { WhatsNewDialog } from './components/WhatsNewDialog';
import { Dialog, type DialogOptions } from './components/Dialog';
import { useModal } from './components/Modal';
import { startViewTransitionSafe } from './core/motion';
import { SyncConflictDialog } from './components/SyncConflictDialog';
import { LockScreen } from './components/LockScreen';
import { PrivacySettings } from './components/PrivacySettings';
import { Toasts } from './components/Toasts';
import { createToastStore, type ToastKind, type ToastStore } from './core/toasts';
import { maybeSnapshot, type Snapshot } from './core/snapshots';
import { parseMarkdown, parsePage, serializePage } from './core/md';
import { downloadPageMd, downloadText, downloadVaultZip } from './core/export';
import { exportStandaloneHtml } from './core/standalone';
import { baseFilesFromDump } from './core/baseEmbed';
import { setTodoChecked } from './core/today';
import { TodayPanel } from './components/TodayPanel';
import {
  DOCK_WIDTH_DEFAULT,
  DOCK_WIDTH_MAX,
  DOCK_WIDTH_MIN,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  loadSettings,
  saveSettings,
  type AppSettings,
  type LayoutSettings,
} from './core/settings';
import {
  applyLayoutCssVars,
  clampCollapsedWidth,
  clampDockWidth,
  clampSidebarWidth,
  isCompactSidebarWidth,
  RESIZE_STEP,
  stepWidth,
} from './core/layout';
import { compareVersions, loadAppVersion } from './core/updater';
import { syncWithWebDav, type SyncConflictAnswer, type SyncConflictInfo } from './core/sync';
import { canMoveTo, keyOf, type SortMode } from './core/pages';
import {
  EMPTY_SIDEBAR_FILTER,
  normalizeSidebarFilter,
  type SidebarFilterState,
} from './core/sidebarFilter';
import { renderPageHtml } from './core/render';
import {
  activateTab,
  canNavBack,
  canNavForward,
  clearSplit,
  closeTab,
  createNavHistory,
  getTab,
  loadTabsState,
  navBack,
  navForward,
  navPush,
  navigateTab,
  openTab,
  reconcileTabs,
  renameTabKey,
  reorderTabs,
  saveTabsState,
  tabIndex,
  togglePinTab,
  toggleSplit,
  updateTab,
  type NavHistoryState,
  type TabsState,
} from './core/tabs';
import { TEMPLATES, applyTemplatePlaceholders, createPageFromTemplate } from './core/templates';
import { backlinksOf, findPageByTitle } from './core/wiki';
import { findCommentPage, parseCommentHash, reanchorComments } from './core/comments';
import { paletteEntries } from './core/menu';
import { applyAppearance, defaultAppearance } from './core/appearance';
import {
  builtinPlugins,
  createPluginRegistry,
  type PluginInfo,
  type PluginRegistry,
} from './core/plugins';
import {
  createPluginLoader,
  readPluginFiles,
  type Plugin2Info,
  type PluginLoader,
} from './core/pluginLoader';
import {
  APP_LOCK_STORAGE_KEY,
  parseAppLockConfig,
  serializeAppLockConfig,
  normalizeAppLockConfig,
  createAppLockConfig,
  setPanicPin,
  initialAppLockState,
  createAppLockState,
  isLockConfigured,
  isUnlocked,
  recordActivity,
  applyAutoLock,
  lockOnBackground,
  encryptVaultBackup,
} from './core/appLock';
import { isWebAuthnAvailable, buildWebAuthnRequestOptions } from './core/privacy';
import {
  NATIVE_LIFECYCLE_EVENT,
  NATIVE_SHARE_EVENT,
  parseLifecycleEvent,
  parseNativeShare,
} from './core/platform';
import { loadSnippetLibrary, saveSnippetLibrary } from './core/snippets';
import { WebClipDialog } from './components/WebClipDialog';
import { PublishDialog } from './components/PublishDialog';
import { GitExportDialog } from './components/GitExportDialog';
const ToolsDialog = lazyNamedWhenOpen<ToolsDialogProps>(
  () => import('./components/ToolsDialog'),
  'ToolsDialog',
);
import type { TrashEntry } from './core/trash';
import type { Reminder } from './core/reminders';
import {
  getBrowserStorage,
  loadReminders,
  loadTrashEntries,
  saveReminders,
  saveTrashEntries,
  trashAfterDelete,
} from './core/toolsUi';
import { createI18n, setRuntimeLocale, tr } from './core/i18n';
import { prefersReducedMotion } from './core/a11y';
import { normalizeEvent, type FileChangeEvent } from './core/watcher';
import { QUICK_CAPTURE_COMMAND, QUICK_CAPTURE_HINT } from './core/quickCapture';

const THEME_KEY = 'itsnotes.theme';
const PLUGINS2_KEY = 'itsnotes.plugins2';
const NAV_KEY = 'itsnotes.navmode';
const SORT_KEY = 'itsnotes.sort';
const SIDEBAR_KEY = 'itsnotes.sidebar';
const DOCK_KEY = 'itsnotes.dock';
const DOCK_TAB_KEY = 'itsnotes.docktab';
const PLUGINS_KEY = 'itsnotes.plugins';
const TABS_VISIBLE_KEY = 'itsnotes.tabsvisible';

function loadTabsVisible(): boolean {
  try {
    return localStorage.getItem(TABS_VISIBLE_KEY) !== '0';
  } catch {
    return true;
  }
}

function loadPluginState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PLUGINS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

const MODES: ThemeMode[] = ['light', 'dark', 'system'];
const LABELS: Record<ThemeMode, string> = {
  light: tr("Светлая"),
  dark: tr("Тёмная"),
  system: tr("Системная"),
};

function loadTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (isThemeMode(raw)) return raw;
  } catch {
    /* localStorage может быть недоступен */
  }
  return 'system';
}

function loadNavMode(): 'tree' | 'library' {
  try {
    return localStorage.getItem(NAV_KEY) === 'library' ? 'library' : 'tree';
  } catch {
    return 'tree';
  }
}

function loadSort(): SortMode {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (v === 'edited' || v === 'created' || v === 'title') return v;
  } catch {
    /* ignore */
  }
  return 'title';
}

function loadSidebarOpen(): boolean {
  try {
    const v = localStorage.getItem(SIDEBAR_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch {
    /* ignore */
  }
  return typeof window === 'undefined' ? true : window.innerWidth > 760;
}

function loadDockOpen(): boolean {
  try {
    const v = localStorage.getItem(DOCK_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch {
    /* ignore */
  }
  return typeof window === 'undefined' ? false : window.innerWidth > 1150;
}

function loadDockTab(): DockTab {
  try {
    const v = localStorage.getItem(DOCK_TAB_KEY);
    if (v === 'comments' || v === 'outline' || v === 'links' || v === 'props' || v === 'ai') return v;
  } catch {
    /* ignore */
  }
  return 'comments';
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

interface DocState {
  page: Page;
  history: HistoryState<Page>;
}

export function App() {
  const [mode, setMode] = useState<ThemeMode>(loadTheme);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);
  const [view, setView] = useState<'start' | 'editor'>('start');
  const [pages, setPages] = useState<Page[]>([]);
  const [baseFiles, setBaseFiles] = useState<Record<string, string>>({});
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [frecency, setFrecency] = useState<Record<string, FrecencyEntry>>(loadFrecency);
  const [navMode, setNavMode] = useState<'tree' | 'library'>(loadNavMode);
  const [sortMode, setSortMode] = useState<SortMode>(loadSort);
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilterState>(EMPTY_SIDEBAR_FILTER);
  const resetSidebarFilter = () => setSidebarFilter(EMPTY_SIDEBAR_FILTER);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const i18n = useMemo(() => createI18n(settings.general.language), [settings.general.language]);
  setRuntimeLocale(settings.general.language);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(loadSidebarOpen);
  const [dockOpen, setDockOpen] = useState<boolean>(loadDockOpen);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    clampSidebarWidth(settings.layout.sidebarWidth),
  );
  const [dockWidth, setDockWidth] = useState<number>(() => clampDockWidth(settings.layout.dockWidth));
  const [sidebarCollapsedWidth, setSidebarCollapsedWidth] = useState<number>(() =>
    clampCollapsedWidth(settings.layout.sidebarCollapsedWidth),
  );
  const [dockTab, setDockTab] = useState<DockTab>(loadDockTab);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [searchTag, setSearchTag] = useState<string | undefined>(undefined);
  const [searchOpen, setSearchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiBlockText, setAiBlockText] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tabsState, setTabsState] = useState<TabsState>(loadTabsState);
  const [tabsVisible, setTabsVisible] = useState<boolean>(() => settings.general.showTabs !== false);
  const [zenMode, setZenMode] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [navHistory, setNavHistory] = useState<NavHistoryState>(() => createNavHistory());
  const [helpOpen, setHelpOpen] = useState(false);
  const [webClipOpen, setWebClipOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [gitExportOpen, setGitExportOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsInitialTab, setToolsInitialTab] = useState<ToolsTab | undefined>(undefined);
  const [trashEntries, setTrashEntries] = useState<TrashEntry[]>(() =>
    loadTrashEntries(getBrowserStorage()),
  );
  const [reminders, setReminders] = useState<Reminder[]>(() =>
    loadReminders(getBrowserStorage()),
  );
  const [watchLog, setWatchLog] = useState<FileChangeEvent[]>([]);
  const [whatsNew, setWhatsNew] = useState<{ version: string; notes?: string } | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [cloudState, setCloudState] = useState<'idle' | 'syncing' | 'ok' | 'error'>('idle');
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [lockConfig, setLockConfig] = useState(() => {
    try {
      return parseAppLockConfig(localStorage.getItem(APP_LOCK_STORAGE_KEY));
    } catch {
      return parseAppLockConfig(null);
    }
  });
  const [lockState, setLockState] = useState(() => initialAppLockState(lockConfig));
  const [snippetLibrary, setSnippetLibrary] = useState(() => loadSnippetLibrary());
  const [ctx, setCtx] = useState<{ x: number; y: number; page: Page } | null>(null);
  const [pageIconPicker, setPageIconPicker] = useState<{
    x: number;
    y: number;
    page: Page;
    section: 'emoji' | 'glyph';
  } | null>(null);
  const [moveTarget, setMoveTarget] = useState<Page | null>(null);
  const graphDialogRef = useRef<HTMLDivElement | null>(null);
  const moveDialogRef = useRef<HTMLDivElement | null>(null);
  // Inline-диалоги App (граф связей и «Переместить в…») получают общий
  // модальный паттерн: role="dialog"/aria-modal, Escape, focus-trap, scroll-lock и возврат фокуса.
  const graphModal = useModal<HTMLDivElement>({
    open: graphOpen,
    onClose: () => setGraphOpen(false),
    label: tr("Граф связей"),
    panelRef: graphDialogRef,
    focusDelay: 20,
  });
  const moveModal = useModal<HTMLDivElement>({
    open: moveTarget !== null,
    onClose: () => setMoveTarget(null),
    label: tr("Переместить страницу"),
    panelRef: moveDialogRef,
    focusDelay: 20,
  });
  const [doc, setDoc] = useState<DocState>(() => {
    const p = createPage();
    return { page: p, history: createHistory(p) };
  });

  const storeRef = useRef<Store | null>(null);
  if (!storeRef.current) storeRef.current = createIdbLocalStore();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const tabsVisibleRef = useRef(tabsVisible);
  tabsVisibleRef.current = tabsVisible;
  const applyTabsVisible = (on: boolean) => {
    setTabsVisible(on);
    const next: AppSettings = {
      ...settingsRef.current,
      general: { ...settingsRef.current.general, showTabs: on },
    };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  };
  const toggleTabsVisible = () => applyTabsVisible(!tabsVisibleRef.current);
  const appRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const tabsStateRef = useRef<TabsState>(tabsState);
  tabsStateRef.current = tabsState;
  const navHistoryRef = useRef<NavHistoryState>(navHistory);
  navHistoryRef.current = navHistory;
  const pagesRef = useRef<Page[]>(pages);
  pagesRef.current = pages;
  const zenRef = useRef(zenMode);
  zenRef.current = zenMode;
  const graphOpenRef = useRef(graphOpen);
  graphOpenRef.current = graphOpen;
  const dockOpenRef = useRef(dockOpen);
  dockOpenRef.current = dockOpen;
  const moveTargetRef = useRef(moveTarget);
  moveTargetRef.current = moveTarget;
  const ctrlClickRef = useRef(false);
  const restoredTabsRef = useRef(false);
  const tabActionsRef = useRef<{
    closeActive: () => void;
    nav: (dir: 'back' | 'forward') => void;
  }>({
    closeActive: () => {},
    nav: () => {},
  });
  const memorySecretStoreRef = useRef<SecretStoreLike | null>(null);
  if (!memorySecretStoreRef.current) memorySecretStoreRef.current = createMemorySecretStore();
  const getSecretStore = (): SecretStoreLike =>
    secretStoreApi() ?? (memorySecretStoreRef.current as SecretStoreLike);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const dockWidthRef = useRef(dockWidth);
  dockWidthRef.current = dockWidth;
  const sidebarCollapsedWidthRef = useRef(sidebarCollapsedWidth);
  sidebarCollapsedWidthRef.current = sidebarCollapsedWidth;

  const persistLayout = (patch: Partial<LayoutSettings>) => {
    const current = settingsRef.current;
    const next: AppSettings = {
      ...current,
      layout: {
        ...current.layout,
        sidebarWidth: sidebarWidthRef.current,
        dockWidth: dockWidthRef.current,
        sidebarCollapsedWidth: sidebarCollapsedWidthRef.current,
        ...patch,
      },
    };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  };

  const changeSidebarWidth = (value: number) => {
    const w = clampSidebarWidth(value);
    sidebarWidthRef.current = w;
    setSidebarWidth(w);
  };
  const commitSidebarWidth = (value: number) => {
    const w = clampSidebarWidth(value);
    sidebarWidthRef.current = w;
    setSidebarWidth(w);
    persistLayout({ sidebarWidth: w });
  };
  const resetSidebarWidth = () => commitSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
  const nudgeSidebarWidth = (delta: number) =>
    commitSidebarWidth(
      stepWidth(sidebarWidthRef.current, delta, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    );

  const changeDockWidth = (value: number) => {
    const w = clampDockWidth(value);
    dockWidthRef.current = w;
    setDockWidth(w);
  };
  const commitDockWidth = (value: number) => {
    const w = clampDockWidth(value);
    dockWidthRef.current = w;
    setDockWidth(w);
    persistLayout({ dockWidth: w });
  };
  const resetDockWidth = () => commitDockWidth(DOCK_WIDTH_DEFAULT);
  const nudgeDockWidth = (delta: number) =>
    commitDockWidth(stepWidth(dockWidthRef.current, delta, DOCK_WIDTH_MIN, DOCK_WIDTH_MAX));

  const menuActionRef = useRef<(action: string, payload?: unknown) => void>(() => {});
  const vaultChangedRef = useRef<(ev: VaultChangeEvent) => void>(() => {});

  /** Применяет новое состояние вкладок и сохраняет его в localStorage. */
  const applyTabs = (next: TabsState) => {
    const prev = tabsStateRef.current;
    if (next === prev) return;
    tabsStateRef.current = next;
    setTabsState(next);
    saveTabsState(next);
  };

  /** Запоминает позицию прокрутки активной вкладки перед переключением. */
  const rememberScroll = () => {
    const prev = tabsStateRef.current;
    if (!prev.active) return prev;
    const sc = mainRef.current?.scrollTop ?? 0;
    return updateTab(prev, prev.active, { scroll: sc });
  };

  useEffect(() => {
    saveTabsState(tabsState);
  }, [tabsState]);

  useEffect(() => {
    try {
      localStorage.setItem(TABS_VISIBLE_KEY, tabsVisible ? '1' : '0');
    } catch {
      /* игнорируем */
    }
  }, [tabsVisible]);
  const shareHandlerRef = useRef<(payload: unknown) => void>(() => {});

  const registryRef = useRef<PluginRegistry | null>(null);
  if (!registryRef.current) {
    const reg = createPluginRegistry(loadPluginState());
    for (const p of builtinPlugins) {
      try {
        reg.register(p);
      } catch {
        /* дубликат плагина */
      }
    }
    registryRef.current = reg;
  }
  const [, bumpPlugins] = useState(0);

  const plugin2LoaderRef = useRef<PluginLoader | null>(null);
  if (!plugin2LoaderRef.current) {
    let savedPlugins2: Record<string, boolean> = {};
    try {
      const raw = localStorage.getItem(PLUGINS2_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') savedPlugins2 = parsed as Record<string, boolean>;
    } catch {
      /* ignore */
    }
    plugin2LoaderRef.current = createPluginLoader({ state: savedPlugins2 });
  }
  const [plugins2, setPlugins2] = useState<Plugin2Info[]>([]);
  const [plugins2Busy, setPlugins2Busy] = useState(false);
  const [syncConflict, setSyncConflict] = useState<{
    info: SyncConflictInfo;
    resolve: (answer: SyncConflictAnswer) => void;
  } | null>(null);

  const toastStoreRef = useRef<ToastStore | null>(null);
  if (!toastStoreRef.current) toastStoreRef.current = createToastStore();
  const notify = (text: string, kind: ToastKind = 'info') => {
    toastStoreRef.current?.push(text, { kind });
  };

  const updateTrash = (next: TrashEntry[]) => {
    setTrashEntries(next);
    saveTrashEntries(next, getBrowserStorage());
  };

  const updateReminders = (next: Reminder[]) => {
    setReminders(next);
    saveReminders(next, getBrowserStorage());
  };

  const [dialogState, setDialogState] = useState<DialogOptions | null>(null);
  const dialogResolveRef = useRef<
    ((res: { value: string; input?: string } | null) => void) | null
  >(null);
  const askDialog = (opts: DialogOptions) =>
    new Promise<{ value: string; input?: string } | null>((resolve) => {
      dialogResolveRef.current = resolve;
      setDialogState(opts);
    });
  const closeDialog = (value: string | null, inputValue?: string) => {
    setDialogState(null);
    const resolve = dialogResolveRef.current;
    dialogResolveRef.current = null;
    resolve?.(value === null ? null : { value, input: inputValue });
  };

  // Открытый API плагинов: window.itsnotesPlugins (register / commands / slashItems / themes / blockTypes).
  useEffect(() => {
    const w = window as unknown as { itsnotesPlugins?: PluginRegistry };
    w.itsnotesPlugins = registryRef.current ?? undefined;
    return () => {
      if (w.itsnotesPlugins === registryRef.current) delete w.itsnotesPlugins;
    };
  }, []);

  const togglePlugin = (id: string, enabled: boolean) => {
    const reg = registryRef.current;
    if (!reg) return;
    reg.setEnabled(id, enabled);
    const state = loadPluginState();
    state[id] = enabled;
    try {
      localStorage.setItem(PLUGINS_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
    bumpPlugins((v) => v + 1);
    notify(enabled ? tr("Плагин «{0}» включён", id) : tr("Плагин «{0}» выключен", id));
  };

  const loadPlugins2 = async () => {
    const loader = plugin2LoaderRef.current;
    if (!loader) return;
    const api = desktopApi();
    let root: string | null = null;
    try {
      root = localStorage.getItem('itsnotes.vaultRoot');
    } catch {
      root = null;
    }
    if (!api || !root) {
      setPlugins2(loader.list());
      return;
    }
    setPlugins2Busy(true);
    try {
      const files = await readPluginFiles(
        { listDir: (p) => api.listDir(p), readFile: (p) => api.readFile(p) },
        `${root}/plugins`,
      );
      setPlugins2(loader.loadFiles(files));
      bumpPlugins((v) => v + 1);
    } catch {
      setPlugins2(loader.list());
    } finally {
      setPlugins2Busy(false);
    }
  };

  const togglePlugin2 = (id: string, enabled: boolean) => {
    const loader = plugin2LoaderRef.current;
    if (!loader) return;
    const ok = loader.setEnabled(id, enabled);
    try {
      localStorage.setItem(PLUGINS2_KEY, JSON.stringify(loader.state));
    } catch {
      /* ignore */
    }
    setPlugins2(loader.list());
    bumpPlugins((v) => v + 1);
    notify(
      ok
        ? enabled
          ? tr("Плагин «{0}» включён", id)
          : tr("Плагин «{0}» выключен", id)
        : tr("Не удалось загрузить плагин «{0}»", id),
      ok ? 'info' : 'error',
    );
  };

  const removePlugin2 = (id: string, dir: string) => {
    const loader = plugin2LoaderRef.current;
    if (!loader) return;
    loader.remove(id, dir);
    try {
      localStorage.setItem(PLUGINS2_KEY, JSON.stringify(loader.state));
    } catch {
      /* ignore */
    }
    setPlugins2(loader.list());
    bumpPlugins((v) => v + 1);
    notify(tr("Плагин «{0}» убран из списка", id));
  };

  useEffect(() => {
    let alive = true;
    let offVault: (() => void) | undefined;
    let offMenu: (() => void) | undefined;
    let apiRef: ReturnType<typeof desktopApi> = null;
    (async () => {
      const api = desktopApi();
      apiRef = api;
      if (api) {
        try {
          let root = localStorage.getItem('itsnotes.vaultRoot');
          if (!root) {
            root = await api.chooseFolder();
            if (root) localStorage.setItem('itsnotes.vaultRoot', root);
          }
          if (root) {
            storeRef.current = new FolderStore(root, api);
            await api.watchVault?.(root);
          }
        } catch {
          /* остаёмся на localStorage */
        }
        offVault = api.onVaultChanged?.((raw) => {
          if (!alive) return;
          vaultChangedRef.current(normalizeVaultEvent(raw));
        });
        offMenu = api.onMenuAction?.((action, payload) => {
          if (alive) menuActionRef.current(action, payload);
        });
      }
      const store = storeRef.current!;
      let list = await store.listPages();
      if (alive && list.length === 0) {
        const saved = await store.savePage(makeDemoPage());
        list = [saved];
      }
      if (alive) setPages(list);
      try {
        const bases = baseFilesFromDump(await store.dump());
        if (alive) setBaseFiles(bases);
      } catch {
        /* vault может не отдавать .base-файлы */
      }
      if (alive) await loadPlugins2();
    })();
    return () => {
      alive = false;
      offVault?.();
      offMenu?.();
      apiRef?.watchVault?.(null);
      plugin2LoaderRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
    } catch {
      return;
    }
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolveTheme(mode, systemDark);
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* игнорируем */
    }
  }, [mode, systemDark]);

  useEffect(() => {
    applyAppearance(
      settings.appearance ?? defaultAppearance(),
      resolveTheme(mode, systemDark),
    );
  }, [settings.appearance, mode, systemDark]);

  // Приватность: сохраняем конфиг app-lock и следим за бездействием.
  useEffect(() => {
    try {
      localStorage.setItem(APP_LOCK_STORAGE_KEY, serializeAppLockConfig(lockConfig));
    } catch {
      /* ignore */
    }
  }, [lockConfig]);

  // Секреты (ключ ИИ, пароль WebDAV): в Electron — safeStorage, в вебе — память сессии.
  // Legacy-значения из старого localStorage переносятся в хранилище, а в настройках
  // остаются только ссылки-идентификаторы.
  useEffect(() => {
    const store = getSecretStore();
    let alive = true;
    void (async () => {
      const next = await loadSecretsInto(store, settingsRef.current);
      if (!alive) return;
      settingsRef.current = next;
      setSettings(next);
      saveSettings(next);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // «Что нового»: при первом запуске просто запоминаем версию, после обновления — показываем диалог.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const version = await loadAppVersion(desktopApi());
      if (!alive) return;
      const cur = settingsRef.current;
      const last = cur.general.lastVersion;
      if (!last) {
        const next = { ...cur, general: { ...cur.general, lastVersion: version } };
        settingsRef.current = next;
        setSettings(next);
        saveSettings(next);
        return;
      }
      if (compareVersions(version, last) > 0) {
        setWhatsNew({ version });
        const next = { ...cur, general: { ...cur.general, lastVersion: version } };
        settingsRef.current = next;
        setSettings(next);
        saveSettings(next);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!isLockConfigured(lockConfig)) return;
    const touch = () => setLockState((s) => (isUnlocked(s) ? recordActivity(s, Date.now()) : s));
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    const id = window.setInterval(() => {
      setLockState((s) => applyAutoLock(s, lockConfig, Date.now()));
    }, 10000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.clearInterval(id);
    };
  }, [lockConfig]);

  // Android: пауза/возврат приложения — блокировка и авто-блокировка.
  useEffect(() => {
    const onLifecycle = (e: Event) => {
      const ev = parseLifecycleEvent((e as CustomEvent).detail);
      if (!ev) return;
      if (ev.event === 'pause') setLockState((s) => lockOnBackground(s, lockConfig));
      else setLockState((s) => applyAutoLock(s, lockConfig, Date.now()));
    };
    window.addEventListener(NATIVE_LIFECYCLE_EVENT, onLifecycle as EventListener);
    return () =>
      window.removeEventListener(NATIVE_LIFECYCLE_EVENT, onLifecycle as EventListener);
  }, [lockConfig]);

  // Android: шаринг текста в новую заметку.
  useEffect(() => {
    let alive = true;
    const consume = (payload: unknown) => {
      if (alive) shareHandlerRef.current(payload);
    };
    try {
      const native = (
        window as unknown as { itsnotesNative?: { takeShare?: () => unknown } }
      ).itsnotesNative;
      const pending = native?.takeShare?.();
      if (pending) consume(pending);
    } catch {
      /* ignore */
    }
    const onShare = (e: Event) => consume((e as CustomEvent).detail);
    window.addEventListener(NATIVE_SHARE_EVENT, onShare as EventListener);
    return () => {
      alive = false;
      window.removeEventListener(NATIVE_SHARE_EVENT, onShare as EventListener);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(NAV_KEY, navMode);
    } catch {
      /* игнорируем */
    }
  }, [navMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SORT_KEY, sortMode);
    } catch {
      /* игнорируем */
    }
  }, [sortMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? '1' : '0');
    } catch {
      /* игнорируем */
    }
  }, [sidebarOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(DOCK_KEY, dockOpen ? '1' : '0');
    } catch {
      /* игнорируем */
    }
  }, [dockOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(DOCK_TAB_KEY, dockTab);
    } catch {
      /* игнорируем */
    }
  }, [dockTab]);

  useEffect(() => {
    applyLayoutCssVars(appRef.current, {
      sidebarWidth,
      dockWidth,
      sidebarCollapsedWidth,
      sidebarOpen,
      dockOpen,
    });
  }, [sidebarWidth, dockWidth, sidebarCollapsedWidth, sidebarOpen, dockOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Alt+← / Alt+→ — история переходов (в полях ввода не перехватываем).
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing) {
          e.preventDefault();
          tabActionsRef.current.nav(e.key === 'ArrowLeft' ? 'back' : 'forward');
          return;
        }
      }

      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (graphOpenRef.current) {
          e.preventDefault();
          setGraphOpen(false);
          return;
        }
        if (moveTargetRef.current) {
          e.preventDefault();
          setMoveTarget(null);
          return;
        }
        // Открытый диалог, меню или попап редактора закрывается своим обработчиком
        // (useModal, ContextMenu, панель редактора) — не перехватываем Esc у них.
        if (
          typeof document !== 'undefined' &&
          document.querySelector(
            '.search-backdrop, .ctx, .icon-picker, .block-color-picker, .slash-panel, .mention-menu, .comment-pop, .sel-toolbar, .ref-picker, .findbar, .tags__suggest, .filterbar__panel',
          )
        ) {
          return;
        }
        if (
          zenRef.current &&
          !paletteOpen &&
          !searchOpen &&
          !settingsOpen &&
          !helpOpen &&
          dialogState === null
        ) {
          setZenMode(false);
          return;
        }
        if (dockOpenRef.current && !typing) {
          e.preventDefault();
          setDockOpen(false);
          return;
        }
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'p' && !e.shiftKey) {
        e.preventDefault();
        setSearchTag(undefined);
        setSearchOpen(true);
        return;
      }
      if (k === 'k' && !e.shiftKey) {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (k === ' ' && e.shiftKey) {
        e.preventDefault();
        setToolsInitialTab('capture');
        setToolsOpen(true);
        return;
      }
      if (k === 'b' && e.shiftKey) {
        e.preventDefault();
        setSidebarOpen((v) => !v);
        return;
      }
      if (k === 'd' && e.shiftKey) {
        e.preventDefault();
        setDockOpen((v) => !v);
        return;
      }
      if (k === 't' && e.shiftKey) {
        e.preventDefault();
        toggleTabsVisible();
        return;
      }
      if (k === 'f' && e.shiftKey) {
        e.preventDefault();
        setZenMode((v) => !v);
        return;
      }
      if (k === 'g' && e.shiftKey) {
        e.preventDefault();
        setGraphOpen((v) => !v);
        return;
      }
      if (k === 'w' && !e.shiftKey && !e.altKey) {
        if (view === 'editor' && tabsStateRef.current.active) {
          e.preventDefault();
          tabActionsRef.current.closeActive();
        }
        return;
      }
      if (view !== 'editor') return;
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoOnce();
        else undoOnce();
      } else if (k === 'y') {
        e.preventDefault();
        redoOnce();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, paletteOpen, searchOpen, settingsOpen, helpOpen, dialogState]);

  const applyTheme = (m: ThemeMode) => {
    setMode(m);
    // применяем синхронно, не дожидаясь useEffect (важно для фоновых вкладок)
    const resolved = resolveTheme(m, systemDark);
    document.documentElement.dataset.theme = resolved;
    applyAppearance(settings.appearance ?? defaultAppearance(), resolved);
    try {
      localStorage.setItem(THEME_KEY, m);
    } catch {
      /* игнорируем */
    }
  };

  const reloadPages = async (): Promise<Page[]> => {
    const store = storeRef.current!;
    const list = await store.listPages();
    setPages(list);
    try {
      setBaseFiles(baseFilesFromDump(await store.dump()));
    } catch {
      /* ignore */
    }
    return list;
  };

  const persist = async (p: Page) => {
    const store = storeRef.current!;
    setSaveState('saving');
    try {
      const saved = await store.savePage(p);
      if (saved.fileName) {
        maybeSnapshot(saved.fileName, serializePage({ ...p, fileName: saved.fileName }));
      }
      // У только что созданной страницы появляется fileName — обновляем ключ вкладки.
      if (keyOf(saved) !== keyOf(p)) {
        applyTabs(renameTabKey(tabsStateRef.current, keyOf(p), keyOf(saved)));
      }
      setDoc((s) => {
        if (s.page.id !== p.id || !saved.fileName) return s;
        if (s.page.fileName === saved.fileName) return s;
        return { ...s, page: { ...s.page, fileName: saved.fileName } };
      });
      await reloadPages();
      applyTabs(updateTab(tabsStateRef.current, keyOf(saved), { dirty: false }));
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  const applyPage = (next: Page) => {
    // Переякориваем цитаты комментариев при правке текста, но без «усечения»
    // по сохранившимся словам: при посимвольном вводе цитата может временно не
    // находиться, и приближённый поиск обрезал бы её. Приближённое переякоривание
    // выполняется один раз при открытии страницы (openPage).
    const fixed = reanchorComments(next, { approximate: false });
    const stamped: Page = { ...fixed, edited: new Date().toISOString() };
    const key = keyOf(stamped);
    if (tabIndex(tabsStateRef.current, key) >= 0) {
      applyTabs(updateTab(tabsStateRef.current, key, { dirty: true }));
    }
    setDoc((s) => ({ page: stamped, history: pushHistory(s.history, stamped) }));
    void persist(stamped);
  };

  const undoOnce = () => {
    setDoc((s) => {
      const h = undo(s.history);
      if (h === s.history) return s;
      const p = h.stack[h.index];
      queueMicrotask(() => void persist(p));
      return { page: p, history: h };
    });
  };

  const redoOnce = () => {
    setDoc((s) => {
      const h = redo(s.history);
      if (h === s.history) return s;
      const p = h.stack[h.index];
      queueMicrotask(() => void persist(p));
      return { page: p, history: h };
    });
  };

  const closeSidebarOnMobile = () => {
    try {
      if (window.innerWidth <= 760) setSidebarOpen(false);
    } catch {
      /* ignore */
    }
  };

  /**
   * Открывает страницу в редакторе и синхронизирует вкладки.
   * opts.newTab — открыть в новой вкладке (или Ctrl+Click по странице);
   * opts.split — открыть рядом со второй панелью;
   * opts.keepTabs — вкладки уже переключены (активация вкладки/история);
   * opts.skipHistory — не добавлять переход в историю (шаги назад/вперёд).
   */
  const openPage = (
    p: Page,
    opts?: {
      commentId?: string | null;
      newTab?: boolean;
      split?: boolean;
      keepTabs?: boolean;
      skipHistory?: boolean;
    },
  ) => {
    const page = reanchorComments(p);
    const pkey = keyOf(page);
    const ctrlNewTab = ctrlClickRef.current;
    ctrlClickRef.current = false;
    const wantNewTab = opts?.newTab ?? (opts?.keepTabs ? false : ctrlNewTab);
    startViewTransitionSafe(() => {
      setDoc({ page, history: createHistory(page) });
      setView('editor');
      closeSidebarOnMobile();
      setRecent(pushRecent(pkey));
      setFrecency(recordVisit(pkey));
      const cid = opts?.commentId ?? null;
      setActiveCommentId(cid);
      if (cid) {
        setDockTab('comments');
        setDockOpen(true);
      }
      setAiBlockText(null);
      if (!opts?.keepTabs) {
        const prev = tabsStateRef.current;
        let next = wantNewTab
          ? openTab(prev, { key: pkey, title: page.title })
          : navigateTab(prev, { key: pkey, title: page.title });
        if (opts?.split && next.active === pkey) {
          const other = prev.active && prev.active !== pkey ? prev.active : null;
          if (other) next = { ...next, splitKey: other };
        }
        applyTabs(next);
      }
      if (!opts?.skipHistory) {
        const h = navPush(navHistoryRef.current, pkey);
        navHistoryRef.current = h;
        setNavHistory(h);
      }
    });
  };

  /** Активирует существующую вкладку и показывает её страницу. */
  const activateTabByKey = (key: string, opts?: { skipHistory?: boolean }) => {
    const page = pagesRef.current.find((p) => keyOf(p) === key || p.id === key);
    if (!page) return;
    let next = rememberScroll();
    next = activateTab(next, key);
    applyTabs(next);
    openPage(page, { keepTabs: true, skipHistory: opts?.skipHistory });
    const scroll = getTab(next, key)?.scroll ?? 0;
    window.setTimeout(() => {
      if (mainRef.current) mainRef.current.scrollTop = scroll;
    }, 0);
  };

  /** Закрывает вкладку; при закрытии активной показывает соседнюю страницу. */
  const handleCloseTab = (key: string) => {
    const prev = tabsStateRef.current;
    const next = closeTab(prev, key);
    if (next === prev) return;
    applyTabs(next);
    if (next.active === null) {
      startViewTransitionSafe(() => setView('start'));
      return;
    }
    if (next.active !== prev.active) {
      const page = pagesRef.current.find(
        (p) => keyOf(p) === next.active || p.id === next.active,
      );
      if (page) openPage(page, { keepTabs: true });
      else startViewTransitionSafe(() => setView('start'));
    }
  };


  /** Кнопка «Домой»: возвращает к стартовому экрану «Сегодня» и прокручивает его в начало. */
  const goHome = () => {
    const scrollTop = () => {
      const el = mainRef.current;
      if (!el) return;
      const reduce = document.documentElement.dataset.reduceMotion === 'true';
      el.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    };
    if (view !== 'start') {
      startViewTransitionSafe(() => setView('start'));
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollTop));
      return;
    }
    scrollTop();
  };

  /** Переход назад/вперёд по истории (Alt+←/Alt+→, кнопки TabsBar). */
  const goHistory = (dir: 'back' | 'forward') => {
    const cur = navHistoryRef.current;
    const move = dir === 'back' ? navBack(cur) : navForward(cur);
    if (!move) return;
    navHistoryRef.current = move.state;
    setNavHistory(move.state);
    const tab = tabIndex(tabsStateRef.current, move.key);
    if (tab >= 0) {
      activateTabByKey(move.key, { skipHistory: true });
      return;
    }
    const page = pagesRef.current.find(
      (p) => keyOf(p) === move.key || p.id === move.key,
    );
    if (page) openPage(page, { skipHistory: true });
    else notify(tr("Страница не найдена"));
  };

  useEffect(() => {
    document.documentElement.lang = i18n.locale;
  }, [i18n.locale]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('itsnotes.reduceMotion');
      const reduce =
        saved === '1'
          ? true
          : saved === '0'
            ? false
            : typeof window.matchMedia === 'function' &&
              prefersReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)'));
      document.documentElement.dataset.reduceMotion = reduce ? 'true' : 'false';
    } catch {
      /* ignore */
    }
  }, []);

  const openNew = (templateId?: string) => {
    const now = new Date().toISOString();
    const p = templateId ? createPageFromTemplate(templateId, now) : createPage();
    if (!templateId) {
      p.created = now;
      p.edited = now;
    }
    applyTabs(openTab(rememberScroll(), { key: keyOf(p), title: p.title }));
    const h = navPush(navHistoryRef.current, keyOf(p));
    navHistoryRef.current = h;
    setNavHistory(h);
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
    closeSidebarOnMobile();
    setActiveCommentId(null);
    setAiBlockText(null);
  };

  /** Создать доску — страницу только с канвасом на всю страницу. */
  const openNewBoard = () => {
    const now = new Date().toISOString();
    const p = createBoardPage(tr("Новая доска"));
    p.created = now;
    p.edited = now;
    applyTabs(openTab(rememberScroll(), { key: keyOf(p), title: p.title }));
    const h = navPush(navHistoryRef.current, keyOf(p));
    navHistoryRef.current = h;
    setNavHistory(h);
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
    closeSidebarOnMobile();
    setActiveCommentId(null);
    setAiBlockText(null);
  };

  tabActionsRef.current = {
    closeActive: () => {
      const active = tabsStateRef.current.active;
      if (active) handleCloseTab(active);
    },
    nav: goHistory,
  };

  /** Открыть правую панель (док) на нужной вкладке. */
  const openDock = (tab?: DockTab) => {
    if (tab) setDockTab(tab);
    setDockOpen(true);
  };

  /** Выбрать комментарий: открыть док на вкладке комментариев и подсветить цитату. */
  const selectComment = (id: string | null) => {
    setActiveCommentId(id);
    if (id) {
      setDockTab('comments');
      setDockOpen(true);
    }
  };

  // Deep-link на комментарий: #comment=<id> открывает страницу, вкладку комментариев и подсвечивает цитату.
  const deepLinkRef = useRef('');
  useEffect(() => {
    if (!pages.length) return undefined;
    const go = () => {
      const id = parseCommentHash(window.location.hash);
      if (!id) {
        deepLinkRef.current = '';
        return;
      }
      const page = findCommentPage(pages, id);
      if (!page) return;
      const key = `${id}|${page.fileName ?? page.id}`;
      if (deepLinkRef.current === key) return;
      deepLinkRef.current = key;
      window.setTimeout(() => {
        if (deepLinkRef.current === key) deepLinkRef.current = '';
      }, 1200);
      const target = (page.comments ?? []).find((c) => c.id === id);
      // Открываем страницу и сразу выбираем комментарий внутри того же колбэка
      // view-transition (иначе отложенный openPage сбросит activeCommentId).
      openPage(page, { commentId: id });
      if (target?.blockId) {
        window.setTimeout(() => {
          const el = document.querySelector<HTMLElement>(
            `.blocks [data-block-id="${target.blockId}"], .preview [data-block-id="${target.blockId}"]`,
          );
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 180);
      }
      // Убираем hash из адреса, чтобы ссылкой можно было пользоваться повторно.
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        /* некоторые окружения запрещают replaceState для file:// */
      }
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  // Восстановление вкладок после загрузки страниц: сверяем сохранённые ключи
  // с vault и при первом запуске открываем активную вкладку.
  useEffect(() => {
    if (!pages.length) return;
    const prev = tabsStateRef.current;
    // Только что созданная страница ещё может отсутствовать в списке до сохранения —
    // не убираем её вкладку при сверке.
    const known =
      view === 'editor' && !pages.some((p) => keyOf(p) === keyOf(doc.page))
        ? [...pages, doc.page]
        : pages;
    const next = reconcileTabs(prev, known);
    if (next !== prev) applyTabs(next);
    if (!restoredTabsRef.current) {
      restoredTabsRef.current = true;
      if (next.active && view === 'start') {
        const page = pages.find((p) => keyOf(p) === next.active || p.id === next.active);
        if (page) openPage(page, { keepTabs: true });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  // Заголовок активной вкладки следует за заголовком открытой страницы.
  useEffect(() => {
    if (view !== 'editor') return;
    const key = keyOf(doc.page);
    const tab = getTab(tabsStateRef.current, key);
    const title = (doc.page.title || '').trim() || tr("Без названия");
    if (tab && tab.title !== title) {
      applyTabs(updateTab(tabsStateRef.current, key, { title }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, doc.page]);

  const openTagSearch = (tag: string) => {
    setSearchTag(tag);
    setSearchOpen(true);
  };

  /** Обычный поиск (без фильтра по тегу). */
  const openSearch = () => {
    setSearchTag(undefined);
    setSearchOpen(true);
  };

  /** Переход по wiki-ссылке [[…]]: открыть существующую или создать новую страницу. */
  const openWiki = async (title: string) => {
    const found = findPageByTitle(pages, title);
    if (found) {
      openPage(found);
      return;
    }
    const now = new Date().toISOString();
    const p = createPage(title.trim() || tr("Без названия"));
    p.created = now;
    p.edited = now;
    const saved = await storeRef.current!.savePage(p);
    await reloadPages();
    openPage(saved);
    notify(tr("Создана страница «{0}» по ссылке", p.title || tr("Без названия")), 'success');
  };

  // ——— Операции над страницами (контекстное меню) ———

  const createChild = async (parent: Page) => {
    const child = createPage();
    child.parent = keyOf(parent);
    const saved = await storeRef.current!.savePage(child);
    await reloadPages();
    openPage(saved);
    notify(tr("Создана подстраница"), 'success');
  };

  const renamePage = async (p: Page) => {
    const res = await askDialog({
      title: tr("Переименовать страницу"),
      input: { label: tr("Новое название"), initial: p.title, placeholder: tr("Название страницы") },
      actions: [
        { label: tr("Сохранить"), kind: 'primary', value: 'ok' },
        { label: tr("Отмена"), value: 'cancel' },
      ],
    });
    if (!res || res.value !== 'ok') return;
    const t = (res.input ?? '').trim() || tr("Без названия");
    if (t === (p.title || '')) return;
    await storeRef.current!.savePage({ ...p, title: t, edited: new Date().toISOString() });
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) {
      setDoc((s) => ({ ...s, page: { ...s.page, title: t } }));
    }
    notify(tr("Страница переименована"), 'success');
  };

  const togglePinPage = async (p: Page) => {
    const pinned = !p.pinned;
    await storeRef.current!.savePage({ ...p, pinned });
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) {
      setDoc((s) => ({ ...s, page: { ...s.page, pinned } }));
    }
    notify(pinned ? tr("Добавлено в избранное") : tr("Убрано из избранного"));
  };

  const movePage = async (p: Page, parentKey: string | null) => {
    await storeRef.current!.savePage({
      ...p,
      parent: parentKey ?? '',
      edited: new Date().toISOString(),
    });
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) {
      setDoc((s) => ({ ...s, page: { ...s.page, parent: parentKey ?? '' } }));
    }
    setMoveTarget(null);
    notify(tr("Страница перемещена"), 'success');
  };

  const deletePage = async (p: Page) => {
    const title = p.title || tr("Без названия");
    const res = await askDialog({
      title: tr("Удалить страницу"),
      message: tr("Удалить страницу «{0}»? Действие нельзя отменить.", title),
      actions: [
        { label: tr("Удалить"), kind: 'danger', value: 'delete' },
        { label: tr("Отмена"), value: 'cancel' },
      ],
    });
    if (!res || res.value !== 'delete') return;
    try {
      updateTrash(trashAfterDelete(trashEntries, p));
    } catch {
      /* снимок для корзины не критичен для самого удаления */
    }
    await storeRef.current!.deletePage(p);
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) setView('start');
    notify(tr("Страница удалена — её можно восстановить в «Инструментах → Корзина»"));
  };

  const duplicatePage = async (p: Page) => {
    const now = new Date().toISOString();
    const copy: Page = {
      ...p,
      id: newId('p'),
      fileName: undefined,
      title: tr("{0} (копия)", p.title || tr("Без названия")),
      pinned: false,
      created: now,
      edited: now,
      blocks: p.blocks.map((b) => ({
        ...b,
        id: newId(),
        ...(b.type === 'canvas' ? { sketchFile: undefined } : {}),
      })),
    };
    const saved = await storeRef.current!.savePage(copy);
    await reloadPages();
    openPage(saved);
    notify(tr("Создана копия страницы"), 'success');
  };

  /** Устанавливает эмодзи или встроенную иконку странице из контекстного меню/пикера. */
  const updatePageIcon = async (p: Page, icon: string | undefined, color?: string) => {
    const next: Page = {
      ...p,
      icon: icon ?? '',
      iconColor: color ?? '',
    };
    const saved = await storeRef.current!.savePage(next);
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) {
      setDoc((s) => ({
        ...s,
        page: { ...s.page, icon: saved.icon ?? '', iconColor: saved.iconColor ?? '' },
      }));
    }
    notify(tr("Иконка страницы обновлена"), 'success');
  };

  const ctxItems: CtxItem[] = ctx
    ? [
        { label: tr("Открыть"), onClick: () => openPage(ctx.page) },
        {
          label: tr("Эмодзи…"),
          onClick: () => {
            setPageIconPicker({ x: ctx.x, y: ctx.y, page: ctx.page, section: 'emoji' });
            setCtx(null);
          },
        },
        {
          label: tr("Иконка…"),
          onClick: () => {
            setPageIconPicker({ x: ctx.x, y: ctx.y, page: ctx.page, section: 'glyph' });
            setCtx(null);
          },
        },
        { label: tr("Новая подстраница"), onClick: () => void createChild(ctx.page) },
        {
          label: tr("Переименовать…"),
          onClick: () => void renamePage(ctx.page),
        },
        {
          label: ctx.page.pinned ? tr("Убрать из избранного") : tr("В избранное"),
          onClick: () => void togglePinPage(ctx.page),
        },
        { label: tr("Переместить в…"), onClick: () => setMoveTarget(ctx.page) },
        { label: tr("Дублировать"), onClick: () => void duplicatePage(ctx.page) },
        { label: tr("Скачать .md"), onClick: () => downloadPageMd(ctx.page) },
        { label: tr("Удалить"), danger: true, onClick: () => void deletePage(ctx.page) },
      ]
    : [];

  const moveOptions = moveTarget
    ? pages.filter((p) => canMoveTo(pages, moveTarget, keyOf(p)))
    : [];

  const restoreSnapshot = (snap: Snapshot) => {
    const p = parsePage(snap.md, doc.page.id);
    p.fileName = doc.page.fileName;
    applyPage(p);
  };

  const exportZip = async () => {
    const store = storeRef.current!;
    const files = await store.dump();
    downloadVaultZip(files);
  };

  const exportStandaloneSite = () => {
    const html = exportStandaloneHtml(pages, { title: 'itsnotes' });
    downloadText(html, 'itsnotes-site.html', 'text/html;charset=utf-8');
    notify(tr("HTML-сайт сохранён"), 'success');
  };

  /** Сохраняет новую страницу из диалога «Инструменты», обновляет список и открывает её. */
  const createPageFromUi = async (page: Page): Promise<Page> => {
    const nowIso = new Date().toISOString();
    const saved = await storeRef.current!.savePage({
      ...page,
      created: page.created ?? nowIso,
      edited: nowIso,
    });
    await reloadPages();
    openPage(saved);
    return saved;
  };

  const openPageById = (pageId: string) => {
    const page = pagesRef.current.find(
      (p) => p.id === pageId || p.fileName === pageId || keyOf(p) === pageId,
    );
    if (!page) {
      notify(tr("Страница напоминания не найдена"), 'error');
      return;
    }
    setToolsOpen(false);
    openPage(page);
  };

  const importClippedPage = async (page: Page) => {
    const now = new Date().toISOString();
    const next: Page = { ...page, created: page.created ?? now, edited: now };
    try {
      const saved = await storeRef.current!.savePage(next);
      await reloadPages();
      openPage(saved);
      notify(tr("Страница из веб-клипера создана"), 'success');
    } catch (e) {
      notify(tr("Не удалось сохранить страницу: {0}", e instanceof Error ? e.message : String(e)), 'error');
    }
  };

  const runSync = async (s: AppSettings): Promise<string> => {
    const store = storeRef.current!;
    setCloudState('syncing');
    try {
      const res = await syncWithWebDav(store, s, {
        askConflict: (path, info) =>
          new Promise<SyncConflictAnswer>((resolve) => {
            setSyncConflict({
              info: info ?? { path, hasBase: false, local: '', conflicts: [], autoMerged: false },
              resolve,
            });
          }),
      });
      await reloadPages();
      const parts = [tr("загружено {0}", res.uploaded), tr("скачано {0}", res.downloaded)];
      if (res.skipped) parts.push(tr("без изменений {0}", res.skipped));
      if (res.merged) parts.push(tr("объединено {0}", res.merged));
      if (res.conflicts) parts.push(tr("конфликтов {0}", res.conflicts));
      if (res.errors.length) parts.push(tr("ошибок {0}: {1}", res.errors.length, res.errors[0]));
      setCloudState(res.errors.length ? 'error' : 'ok');
      setLastSync(new Date().toISOString());
      return tr("Синхронизация: {0}", parts.join(', '));
    } catch (e) {
      setCloudState('error');
      return tr("Ошибка синхронизации: {0}", e instanceof Error ? e.message : String(e));
    }
  };

  // Автосинхронизация WebDAV по таймеру (раз в 5 минут, пока приложение открыто).
  useEffect(() => {
    if (!settings.autoSync || settings.syncMode !== 'webdav' || !settings.webdavUrl.trim()) return;
    const id = window.setInterval(() => {
      void runSync(settings);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [settings]);

  const breadcrumbs = (() => {
    if (view !== 'editor' || !doc.page.parent) return [] as Page[];
    const byKey = new Map(pages.map((p) => [keyOf(p), p]));
    const chain: Page[] = [];
    let cur: string | undefined = doc.page.parent;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const parentPage = byKey.get(cur);
      if (!parentPage) break;
      chain.unshift(parentPage);
      cur = parentPage.parent;
    }
    return chain;
  })();

  const resolvedTheme = resolveTheme(mode, systemDark);
  const cloudEnabled = settings.syncMode === 'webdav' && !!settings.webdavUrl.trim();

  const pluginCommands: PaletteCommand[] = registryRef.current
    ? registryRef.current.commands().map((c) => ({
        id: `plugin:${c.id}`,
        title: c.title,
        hint: c.hint,
        group: tr("Плагины"),
        run: c.run,
      }))
    : [];

  const plugin2Commands: PaletteCommand[] = (plugin2LoaderRef.current?.commands() ?? []).map(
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
  const menuActions: Record<string, () => void> = {
    'new-page': () => openNew(),
    search: () => openSearch(),
    settings: () => setSettingsOpen(true),
    'toggle-sidebar': () => setSidebarOpen((v) => !v),
    'toggle-dock': () => setDockOpen((v) => !v),
    'toggle-tabs': () => toggleTabsVisible(),
    'toggle-focus': () => setZenMode((v) => !v),
    'open-graph': () => setGraphOpen(true),
    'toggle-split': () => {
      const s = tabsStateRef.current;
      if (s.splitKey) {
        applyTabs(clearSplit(s));
        return;
      }
      const other = s.tabs.find((t) => t.key !== s.active);
      if (other) applyTabs(toggleSplit(s, other.key));
      else notify(tr("Откройте ещё одну вкладку, чтобы разделить экран"));
    },
    'nav-back': () => goHistory('back'),
    'nav-forward': () => goHistory('forward'),
    'sidebar-width-increase': () => nudgeSidebarWidth(RESIZE_STEP),
    'sidebar-width-decrease': () => nudgeSidebarWidth(-RESIZE_STEP),
    'sidebar-width-reset': resetSidebarWidth,
    'dock-width-increase': () => nudgeDockWidth(RESIZE_STEP),
    'dock-width-decrease': () => nudgeDockWidth(-RESIZE_STEP),
    'dock-width-reset': resetDockWidth,
    'dock-comments': () => openDock('comments'),
    'dock-outline': () => openDock('outline'),
    'dock-links': () => openDock('links'),
    'dock-props': () => openDock('props'),
    'dock-ai': () => openDock('ai'),
    'theme-light': () => applyTheme('light'),
    'theme-dark': () => applyTheme('dark'),
    'theme-system': () => applyTheme('system'),
    'web-clip': () => setWebClipOpen(true),
    'publish-site': () => setPublishOpen(true),
    'git-export': () => setGitExportOpen(true),
    'sync-now': () => {
      void runSync(settings).then((msg) =>
        notify(msg, msg.startsWith(tr("Ошибка")) ? 'error' : 'success'),
      );
    },
  };

  const paletteCommands: PaletteCommand[] = [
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
      run: exportStandaloneSite,
    },
    {
      id: QUICK_CAPTURE_COMMAND.id,
      title: QUICK_CAPTURE_COMMAND.title,
      hint: QUICK_CAPTURE_HINT,
      group: tr("Файл"),
      path: tr("Файл"),
      keywords: 'quick capture',
      run: () => {
        setToolsInitialTab('capture');
        setToolsOpen(true);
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
        setToolsInitialTab(undefined);
        setToolsOpen(true);
      },
    },
    ...pluginCommands,
    ...plugin2Commands,
  ];

  // Обработчики Electron: меню, watcher, Android share (через ref, чтобы не пересоздавать подписки).
  menuActionRef.current = (action, payload) => {
    switch (action) {
      case 'new-page':
        openNew();
        break;
      case 'search':
      case 'find':
        openSearch();
        break;
      case 'settings':
        setSettingsOpen(true);
        break;
      case 'palette':
        setPaletteOpen(true);
        break;
      case 'quick-capture':
        setToolsInitialTab('capture');
        setToolsOpen(true);
        break;
      case 'toggle-sidebar':
        setSidebarOpen((v) => !v);
        break;
      case 'toggle-dock':
        setDockOpen((v) => !v);
        break;
      case 'toggle-tabs':
        toggleTabsVisible();
        break;
      case 'toggle-focus':
        setZenMode((v) => !v);
        break;
      case 'open-graph':
        setGraphOpen(true);
        break;
      case 'toggle-split': {
        const s = tabsStateRef.current;
        if (s.splitKey) {
          applyTabs(clearSplit(s));
        } else {
          const other = s.tabs.find((t) => t.key !== s.active);
          if (other) applyTabs(toggleSplit(s, other.key));
          else notify(tr("Откройте ещё одну вкладку, чтобы разделить экран"));
        }
        break;
      }
      case 'nav-back':
        goHistory('back');
        break;
      case 'nav-forward':
        goHistory('forward');
        break;
      case 'help':
        setHelpOpen(true);
        break;
      case 'undo':
        undoOnce();
        break;
      case 'redo':
        redoOnce();
        break;
      case 'sync-now':
        void runSync(settingsRef.current).then((msg) =>
          notify(msg, msg.startsWith(tr("Ошибка")) ? 'error' : 'success'),
        );
        break;
      case 'open-vault': {
        if (typeof payload !== 'string' || !payload) break;
        try {
          localStorage.setItem('itsnotes.vaultRoot', payload);
        } catch {
          /* ignore */
        }
        const api = desktopApi();
        if (api) {
          storeRef.current = new FolderStore(payload, api);
          void api.watchVault?.(payload);
        }
        void reloadPages();
        void loadPlugins2();
        notify(tr("Папка заметок открыта"), 'success');
        break;
      }
      default:
        break;
    }
  };

  vaultChangedRef.current = (ev) => {
    const at = Number.isFinite(ev.at) ? ev.at : Date.now();
    const normalized = ev.files
      .map((f) =>
        normalizeEvent({ path: f, type: 'changed', at }, { defaultType: 'changed', now: at }),
      )
      .filter((x): x is FileChangeEvent => x !== null);
    if (normalized.length) {
      setWatchLog((prev) => [...normalized, ...prev].slice(0, 12));
    } else if (ev.unknown) {
      const fallback: FileChangeEvent = { path: '*', type: 'changed', at };
      setWatchLog((prev) => [fallback, ...prev].slice(0, 12));
    }
    if (
      ev.unknown ||
      ev.files.some(
        (f) =>
          f.startsWith('pages/') ||
          f.startsWith('sketches/') ||
          f.startsWith('plugins/'),
      )
    ) {
      void reloadPages();
      if (ev.files.some((f) => f.startsWith('plugins/'))) void loadPlugins2();
    }
  };

  shareHandlerRef.current = (payload) => {
    const share = parseNativeShare(payload);
    if (!share) return;
    const text = [share.title, share.text, share.url].filter(Boolean).join('\n').trim();
    if (!text) return;
    void (async () => {
      const title = (share.title || text.split('\n')[0] || tr("Опубликовано")).trim().slice(0, 60);
      const page = createPage(title || tr("Опубликовано"));
      const nowIso = new Date().toISOString();
      page.created = nowIso;
      page.edited = nowIso;
      const blocks = parseMarkdown(text);
      if (blocks.length) page.blocks = blocks;
      const saved = await storeRef.current!.savePage(page);
      await reloadPages();
      openPage(saved);
      notify(tr("Заметка добавлена из Android"), 'success');
    })();
  };

  const splitPage = (() => {
    if (view !== 'editor' || !tabsState.splitKey) return null;
    return (
      pages.find(
        (p) => keyOf(p) === tabsState.splitKey || p.id === tabsState.splitKey,
      ) ?? null
    );
  })();
  const splitHtml = useMemo(
    () => (splitPage ? renderPageHtml(splitPage, { pages, baseFiles }) : ''),
    [splitPage, pages, baseFiles],
  );

  const locked = isLockConfigured(lockConfig) && !isUnlocked(lockState);
  if (locked) {
    return (
      <div class="app" data-locked="true">
        <LockScreen
          config={lockConfig}
          state={lockState}
          onChange={setLockState}
          onUnlocked={({ state }) => setLockState(state)}
          onReset={() => {
            setLockConfig(normalizeAppLockConfig({ enabled: false }));
            setLockState(createAppLockState());
          }}
          biometricAvailable={lockConfig.biometric && isWebAuthnAvailable()}
          onBiometric={async () => {
            try {
              if (typeof navigator === 'undefined' || !navigator.credentials) return false;
              const publicKey = buildWebAuthnRequestOptions(
                location.hostname || 'itsnotes.local',
              ) as unknown as PublicKeyCredentialRequestOptions;
              const cred = await navigator.credentials.get({ publicKey });
              return !!cred;
            } catch {
              return false;
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={appRef}
      class="app"
      data-sidebar={sidebarOpen ? 'open' : 'closed'}
      data-dock={view === 'editor' && dockOpen ? 'open' : 'closed'}
      data-sidebar-compact={isCompactSidebarWidth(sidebarWidth) ? 'true' : 'false'}
      data-zen={zenMode ? 'true' : 'false'}
      data-tabs-hidden={tabsVisible ? 'false' : 'true'}
      onClickCapture={(e) => {
        // Ctrl+Click по странице (сайдбар, ссылка, результат поиска) — в новой вкладке.
        if (e.ctrlKey || e.metaKey) {
          ctrlClickRef.current = true;
          window.setTimeout(() => {
            ctrlClickRef.current = false;
          }, 0);
        } else {
          ctrlClickRef.current = false;
        }
      }}
    >
      <header class="topbar">
        <div class="topbar__left">
          <button
            type="button"
            class="topbar__menu"
            aria-label={tr("Показать/скрыть навигацию")}
            title={tr("Показать/скрыть панель (Ctrl+Shift+B)")}
            onClick={() => setSidebarOpen((v) => !v)}
          >
            <Icon name="panel" />
          </button>
          <button
            type="button"
            class="topbar__icon topbar__home"
            aria-label={tr("Домой — Сегодня")}
            title={tr("Домой — Сегодня")}
            onClick={goHome}
          >
            <Icon name="home" />
          </button>
        </div>
        <span class="topbar__spacer" />

        <div class="topbar__right">
          <div
            class="save-status"
            data-state={saveState}
            role="status"
            aria-live="polite"
            title={
              saveState === 'error'
                ? tr("Не удалось сохранить изменения")
                : tr("Изменения сохраняются автоматически")
            }
          >
            <span class="save-status__dot" aria-hidden="true" />
            <span class="save-status__text">
              {saveState === 'saving'
                ? i18n.t('common.saving')
                : saveState === 'error'
                  ? i18n.t('save.failed')
                  : i18n.t('common.saved')}
            </span>
          </div>

          {cloudEnabled && (
            <button
              type="button"
              class={`cloud-btn cloud-btn--${cloudState}`}
              disabled={cloudState === 'syncing'}
              onClick={() => void runSync(settings)}
              title={
                cloudState === 'ok' && lastSync
                  ? tr("Синхронизировано в {0} — нажмите, чтобы синхронизировать снова", new Date(lastSync).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                    }))
                  : tr("Синхронизация с облаком (WebDAV)")
              }
            >
              <Icon name="cloud" size={16} />
              <span class="cloud-btn__label">
                {cloudState === 'syncing'
                  ? tr("Синхронизация…")
                  : cloudState === 'ok'
                    ? tr("В облаке")
                    : cloudState === 'error'
                      ? tr("Ошибка облака")
                      : tr("В облако")}
              </span>
            </button>
          )}

          <button
            type="button"
            class="topbar__search"
            title={tr("Поиск (Ctrl+P)")}
            aria-keyshortcuts="Control+P"
            onClick={() => openSearch()}
          >
            <Icon name="search" size={16} />
            <span class="topbar__search-label">{i18n.t('common.search')}</span>
            <kbd class="topbar__kbd" aria-hidden="true">Ctrl P</kbd>
          </button>

          <div class="topbar__group">
            <button
              type="button"
              class="topbar__icon topbar__icon--subtle"
              aria-label={tr("Инструменты")}
              title={tr("Инструменты: корзина, захват, импорт и экспорт, напоминания")}
              onClick={() => {
                setToolsInitialTab(undefined);
                setToolsOpen(true);
              }}
            >
              <Icon name="archive" />
            </button>
            <button
              type="button"
              class="topbar__icon topbar__icon--subtle"
              aria-label={tr("Справка и горячие клавиши")}
              title={tr("Справка и горячие клавиши")}
              onClick={() => setHelpOpen(true)}
            >
              <Icon name="help" />
            </button>
          </div>

          <div class="theme-switch theme-switch--compact" role="group" aria-label={tr("Оформление")} data-mode={mode}>
            <span class="theme-switch__thumb" aria-hidden="true" />
            {MODES.map((m) => (
              <button
                type="button"
                key={m}
                class={mode === m ? 'theme-switch__btn is-active' : 'theme-switch__btn'}
                aria-pressed={mode === m}
                aria-label={LABELS[m]}
                title={LABELS[m]}
                onClick={() => applyTheme(m)}
              >
                <Icon name={m === 'light' ? 'sun' : m === 'dark' ? 'moon' : 'system'} size={15} />
              </button>
            ))}
          </div>

          <button
            type="button"
            class="topbar__icon topbar__icon--subtle"
            aria-label={i18n.t('settings.title')}
            title={i18n.t('settings.title')}
            onClick={() => setSettingsOpen(true)}
          >
            <Icon name="sliders" />
          </button>
        </div>
      </header>

      <div class="workspace">
        <div class={sidebarOpen ? 'sidebar-wrap is-open' : 'sidebar-wrap'}>
          <Sidebar
            pages={pages}
            currentId={view === 'editor' ? keyOf(doc.page) : undefined}
            mode={navMode}
            onModeChange={setNavMode}
            sortMode={sortMode}
            onSortChange={setSortMode}
            filter={normalizeSidebarFilter(sidebarFilter, pages)}
            onFilterChange={setSidebarFilter}
            onFilterReset={resetSidebarFilter}
            onOpen={openPage}
            onNew={() => openNew()}
            onNewBoard={openNewBoard}
            onTagClick={openTagSearch}
            onPageMenu={(x, y, p) => setCtx({ x, y, page: p })}
            onPageIcon={(x, y, p) => setPageIconPicker({ x, y, page: p, section: 'emoji' })}
            onCollapse={() => setSidebarOpen(false)}
            onNewFromTemplate={(id) => openNew(id)}
            onDropPage={(dragKey, targetKey) => {
              const src = pages.find((p) => keyOf(p) === dragKey);
              if (!src) return;
              if ((src.parent ?? '') === (targetKey ?? '')) return;
              if (!canMoveTo(pages, src, targetKey)) return;
              void movePage(src, targetKey);
            }}
          />
        </div>

        {sidebarOpen && (
          <Resizer
            className="sidebar-resizer"
            testId="sidebar"
            edge="right"
            width={sidebarWidth}
            min={SIDEBAR_WIDTH_MIN}
            max={SIDEBAR_WIDTH_MAX}
            defaultWidth={SIDEBAR_WIDTH_DEFAULT}
            label={tr("Ширина левой панели")}
            onChange={changeSidebarWidth}
            onCommit={commitSidebarWidth}
            onReset={resetSidebarWidth}
          />
        )}

        <main class="workspace__main" ref={mainRef}>
          {tabsVisible && (tabsState.tabs.length > 0 || view === 'editor') && (
            <TabsBar
              tabs={tabsState.tabs}
              active={tabsState.active}
              splitKey={tabsState.splitKey}
              canGoBack={canNavBack(navHistory)}
              canGoForward={canNavForward(navHistory)}
              onBack={() => goHistory('back')}
              onForward={() => goHistory('forward')}
              onActivate={(key) => activateTabByKey(key)}
              onClose={(key) => handleCloseTab(key)}
              onNew={() => openNew()}
              onSplit={(key) => applyTabs(toggleSplit(tabsStateRef.current, key))}
              onCloseSplit={() => applyTabs(clearSplit(tabsStateRef.current))}
              onTogglePin={(key) => applyTabs(togglePinTab(tabsStateRef.current, key))}
              onReorder={(fromKey, toKey) =>
                applyTabs(reorderTabs(tabsStateRef.current, fromKey, toKey))
              }
            />
          )}
          {view === 'start' ? (
            <div class="start start--today" id="today-anchor">
              <TodayPanel
                pages={pages}
                recentKeys={recent}
                onOpenPage={openPage}
                onNewPage={() => openNew()}
                onNewBoard={openNewBoard}
                onNewFromTemplate={(id) => openNew(id)}
                onOpenSearch={() => openSearch()}
                onTagClick={openTagSearch}
                onToggleTask={(task, checked) => {
                  void (async () => {
                    const next = setTodoChecked(pages, task.pageId, task.blockId, checked);
                    const page = next.find((p) => p.id === task.pageId);
                    const prev = pages.find((p) => p.id === task.pageId);
                    if (!page || page === prev) return;
                    await storeRef.current!.savePage({
                      ...page,
                      edited: new Date().toISOString(),
                    });
                    await reloadPages();
                  })();
                }}
              />
            </div>
          ) : (
            <div class={splitPage ? 'split-view' : 'split-view split-view--single'}>
              <div class="split-pane">
                {doc.page.kind === 'board' ? (
                  <BoardPage
                    page={doc.page}
                    onChange={applyPage}
                    onBack={() => startViewTransitionSafe(() => setView('start'))}
                    onToggleDock={() => setDockOpen((v) => !v)}
                    dockOpen={dockOpen}
                  />
                ) : (
                  <BlockEditor
                    page={doc.page}
                    pages={pages}
                    baseFiles={baseFiles}
                    onChange={applyPage}
                    onBack={() => startViewTransitionSafe(() => setView('start'))}
                    onHistory={() => setHistoryOpen(true)}
                    onExportZip={() => void exportZip()}
                    backlinks={backlinksOf(pages, doc.page)}
                    onOpenPage={openPage}
                    onWikiClick={(t) => void openWiki(t)}
                    onTagClick={openTagSearch}
                    onAiBlock={(text) => {
                      setAiBlockText(text);
                      openDock('ai');
                    }}
                    onToast={notify}
                    onStoreAsset={async (dataUrl) => {
                      const store = storeRef.current;
                      if (!store) return null;
                      return saveAssetDataUrl(dataUrl, (fileName, content) =>
                        store.writeFile(fileName, content),
                      );
                    }}
                    pluginSlashItems={plugin2LoaderRef.current?.slashItems() ?? []}
                    snippets={snippetLibrary}
                    onSnippetsChange={(next) => {
                      setSnippetLibrary(next);
                      saveSnippetLibrary(next);
                    }}
                    onToggleDock={() => setDockOpen((v) => !v)}
                    dockOpen={dockOpen}
                    activeCommentId={activeCommentId}
                    onSelectComment={selectComment}
                    breadcrumbs={breadcrumbs}
                  />
                )}
              </div>
              {splitPage && (
                <aside class="split-pane split-pane--secondary" aria-label={tr("Вторая панель")}>
                  <div class="split-pane__head">
                    <span class="split-pane__title">
                      {splitPage.title || tr("Без названия")}
                    </span>
                    <button
                      type="button"
                      class="editor__link"
                      onClick={() => activateTabByKey(keyOf(splitPage))}
                    >
                      {tr("Перейти")} </button>
                    <button
                      type="button"
                      class="editor__link"
                      aria-label={tr("Закрыть вторую панель")}
                      title={tr("Закрыть разделение экрана")}
                      onClick={() => applyTabs(clearSplit(tabsStateRef.current))}
                    >
                      ×
                    </button>
                  </div>
                  <div
                    class="preview split-pane__preview"
                    dangerouslySetInnerHTML={{ __html: splitHtml }}
                  />
                </aside>
              )}
            </div>
          )}
        </main>

        {view === 'editor' && dockOpen && (
          <Resizer
            className="dock-resizer"
            testId="dock"
            edge="left"
            width={dockWidth}
            min={DOCK_WIDTH_MIN}
            max={DOCK_WIDTH_MAX}
            defaultWidth={DOCK_WIDTH_DEFAULT}
            label={tr("Ширина правой панели")}
            onChange={changeDockWidth}
            onCommit={commitDockWidth}
            onReset={resetDockWidth}
          />
        )}

        {view === 'editor' && dockOpen && (
          <Dock
            tab={dockTab}
            onTab={setDockTab}
            onClose={() => setDockOpen(false)}
            page={doc.page}
            pages={pages}
            backlinks={backlinksOf(pages, doc.page)}
            activeCommentId={activeCommentId}
            onSelectComment={selectComment}
            onChange={applyPage}
            onOpenPage={openPage}
            onWikiClick={(t) => void openWiki(t)}
            onScrollToBlock={(id) => {
              const el = document.querySelector<HTMLElement>(`.blocks [data-block-id="${id}"], .preview [data-block-id="${id}"]`);
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            onTagClick={openTagSearch}
            ai={settings.ai}
            aiTextOverride={aiBlockText ?? undefined}
            onAiApply={(next) => {
              applyPage(next);
              setAiBlockText(null);
            }}
            onAiClose={() => setAiBlockText(null)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </div>

      <SearchDialog
        pages={pages}
        open={searchOpen}
        initialTag={searchTag}
        frecency={frecency}
        onClose={() => {
          setSearchOpen(false);
          setSearchTag(undefined);
        }}
        onOpen={(p, blockId) => {
          openPage(p);
          if (blockId) {
            window.setTimeout(() => {
              const el = document.querySelector<HTMLElement>(
                `.blocks [data-block-id="${blockId}"], .preview [data-block-id="${blockId}"]`,
              );
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 140);
          }
        }}
        onCreate={(title) => {
          const now = new Date().toISOString();
          const p = createPage(title.trim() || tr("Без названия"));
          p.created = now;
          p.edited = now;
          setSearchOpen(false);
          setSearchTag(undefined);
          openPage(p);
        }}
        onOpenPalette={() => {
          setSearchOpen(false);
          setSearchTag(undefined);
          setPaletteOpen(true);
        }}
      />
      <HistoryDialog
        open={historyOpen}
        fileName={doc.page.fileName}
        currentMd={serializePage(doc.page)}
        onClose={() => setHistoryOpen(false)}
        onRestore={restoreSnapshot}
      />
      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(s) => {
          const store = getSecretStore();
          const nextSettings: AppSettings = {
            ...s,
            webdavPassRef: s.webdavPass ? SECRET_REFS.webdavPassword : '',
            aiApiKeyRef: s.ai.apiKey ? SECRET_REFS.aiApiKey : '',
            layout: {
              ...s.layout,
              sidebarWidth,
              dockWidth,
              sidebarCollapsedWidth,
            },
          };
          const languageChanged = nextSettings.general.language !== settings.general.language;
          setSettings(nextSettings);
          settingsRef.current = nextSettings;
          setTabsVisible(nextSettings.general.showTabs !== false);
          void saveSecretsToStore(store, nextSettings);
          saveSettings(nextSettings);
          // применяем внешний вид синхронно, не дожидаясь useEffect (важно для фоновых вкладок)
          applyAppearance(nextSettings.appearance ?? defaultAppearance(), resolveTheme(mode, systemDark));
          if (languageChanged) {
            // модульные подписи и tr-строки перечитываются при загрузке — перезагружаем после смены языка
            window.location.reload();
            return;
          }
          notify(tr("Настройки сохранены"), 'success');
        }}
        onSync={runSync}
        plugins={registryRef.current ? registryRef.current.list() : []}
        onTogglePlugin={togglePlugin}
        plugins2={plugins2}
        plugins2Duplicates={plugin2LoaderRef.current?.duplicates()}
        onTogglePlugin2={togglePlugin2}
        onReloadPlugins2={() => void loadPlugins2()}
        onRemovePlugin2={removePlugin2}
        plugins2Busy={plugins2Busy}
        watchLog={watchLog}
        privacyPanel={
          <PrivacySettings
            config={lockConfig}
            webAuthnAvailable={isWebAuthnAvailable()}
            onEnabledChange={(enabled) =>
              setLockConfig((c) => normalizeAppLockConfig({ ...c, enabled }))
            }
            onPinChange={async (pin) => {
              const next = await createAppLockConfig(pin, {
                timeoutMs: lockConfig.timeoutMs,
                maxAttempts: lockConfig.maxAttempts,
                biometric: lockConfig.biometric,
              });
              setLockConfig((c) =>
                normalizeAppLockConfig({
                  ...next,
                  enabled: true,
                  panicPinHash: c.panicPinHash,
                }),
              );
              setLockState(initialAppLockState(next));
              return true;
            }}
            onPinClear={() => {
              setLockConfig((c) =>
                normalizeAppLockConfig({ ...c, enabled: false, pinHash: '' }),
              );
              setLockState(createAppLockState());
            }}
            onTimeoutChange={(timeoutMs) =>
              setLockConfig((c) => normalizeAppLockConfig({ ...c, timeoutMs }))
            }
            onMaxAttemptsChange={(maxAttempts) =>
              setLockConfig((c) => normalizeAppLockConfig({ ...c, maxAttempts }))
            }
            onBiometricChange={(biometric) =>
              setLockConfig((c) => normalizeAppLockConfig({ ...c, biometric }))
            }
            onPanicPinChange={async (pin) => {
              const next = await setPanicPin(lockConfig, pin);
              setLockConfig(next);
              return true;
            }}
            onEncryptedBackup={async (passphrase) => {
              const files = await storeRef.current!.dump();
              const env = await encryptVaultBackup(files, passphrase);
              downloadText(env, 'itsnotes-backup.itsenc', 'text/plain;charset=utf-8');
              return tr("Шифрованный бэкап скачан");
            }}
          />
        }
      />

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <WebClipDialog
        open={webClipOpen}
        onClose={() => setWebClipOpen(false)}
        onImport={importClippedPage}
      />
      <PublishDialog
        open={publishOpen}
        pages={pages}
        onClose={() => setPublishOpen(false)}
      />
      <GitExportDialog
        open={gitExportOpen}
        pages={pages}
        onClose={() => setGitExportOpen(false)}
      />
      <ToolsDialog
        open={toolsOpen}
        initialTab={toolsInitialTab}
        onClose={() => setToolsOpen(false)}
        pages={pages}
        currentPage={view === 'editor' ? doc.page : null}
        trash={trashEntries}
        reminders={reminders}
        onTrashChange={updateTrash}
        onRemindersChange={updateReminders}
        onCreatePage={createPageFromUi}
        onOpenPage={openPageById}
        onToast={notify}
      />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <WhatsNewDialog
        open={!!whatsNew}
        version={whatsNew?.version ?? ''}
        notes={whatsNew?.notes}
        onClose={() => setWhatsNew(null)}
      />

      <Dialog open={dialogState !== null} options={dialogState} onClose={closeDialog} />

      <SyncConflictDialog
        open={syncConflict !== null}
        info={syncConflict?.info ?? null}
        onResolve={(decision) => {
          const pending = syncConflict;
          setSyncConflict(null);
          pending?.resolve(decision);
        }}
        onCancel={() => {
          const pending = syncConflict;
          setSyncConflict(null);
          pending?.resolve('local');
        }}
      />

      {graphOpen && (
        <div class="graph-overlay" onMouseDown={() => setGraphOpen(false)}>
          <div
            ref={graphDialogRef}
            class="graph-overlay__panel"
            tabIndex={-1}
            {...graphModal.dialogProps}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <GraphView
              pages={pages}
              currentId={view === 'editor' ? keyOf(doc.page) : undefined}
              onOpen={(p) => {
                setGraphOpen(false);
                openPage(p);
              }}
              onClose={() => setGraphOpen(false)}
            />
          </div>
        </div>
      )}

      <Toasts store={toastStoreRef.current} />

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctxItems} onClose={() => setCtx(null)} />}

      {pageIconPicker && (
        <PageIconPicker
          x={pageIconPicker.x}
          y={pageIconPicker.y}
          icon={pageIconPicker.page.icon}
          color={pageIconPicker.page.iconColor}
          section={pageIconPicker.section}
          onPick={(icon, color) => void updatePageIcon(pageIconPicker.page, icon, color)}
          onClose={() => setPageIconPicker(null)}
        />
      )}

      {moveTarget && (
        <div class="search-backdrop" onMouseDown={() => setMoveTarget(null)}>
          <div
            ref={moveDialogRef}
            class="search"
            tabIndex={-1}
            {...moveModal.dialogProps}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div class="history__head">
              <strong>
                {tr("Переместить страницу «{0}»", moveTarget.title || tr("Без названия"))}
              </strong>
              <button type="button" class="editor__link" onClick={() => setMoveTarget(null)}>
                {tr("Закрыть")} </button>
            </div>
            <ul class="move__list">
              <li>
                <button
                  type="button"
                  class="move__item"
                  onClick={() => void movePage(moveTarget, null)}
                >
                  {tr("— В корень —")} </button>
              </li>
              {moveOptions.map((p) => (
                <li key={keyOf(p)}>
                  <button
                    type="button"
                    class="move__item"
                    onClick={() => void movePage(moveTarget, keyOf(p))}
                  >
                    {p.title || tr("Без названия")}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
