import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { resolveTheme, type ThemeMode } from './core/theme';
import { createPage } from './core/blocks';
import { createHistory } from './core/history';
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
  saveSecretsToStore,
  type SecretStoreLike,
} from './core/secretStorage';
import { loadFrecency, loadRecent } from './core/recent';
import type { FrecencyEntry } from './core/ranking';
import { BlockEditor } from './components/BlockEditor';
import type { BoardPageProps } from './components/BoardPage';
import { Sidebar } from './components/Sidebar';
import { ContextMenu, type CtxItem } from './components/ContextMenu';
import { PageIconPicker } from './components/PageIconPicker';
import { lazyNamedWhenOpen, lazyWhen } from './components/Lazy';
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
import type { DockProps, DockTab } from './components/Dock';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { TabsBar } from './components/TabsBar';
import { HelpDialog } from './components/HelpDialog';
import { WhatsNewDialog } from './components/WhatsNewDialog';
import { Dialog, type DialogOptions } from './components/Dialog';
import { useModal } from './components/Modal';
import { startViewTransitionSafe } from './core/motion';
import { SyncConflictDialog } from './components/SyncConflictDialog';
import { Toasts } from './components/Toasts';
import { createToastStore, type ToastKind, type ToastStore } from './core/toasts';
import { serializePage } from './core/md';
import { downloadText } from './core/export';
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
} from './core/settings';
import {
  clampCollapsedWidth,
  clampDockWidth,
  clampSidebarWidth,
  isCompactSidebarWidth,
} from './core/layout';
import { compareVersions, loadAppVersion } from './core/updater';
import type { SyncConflictAnswer, SyncConflictInfo } from './core/sync';
import { canMoveTo, keyOf, type SortMode } from './core/pages';
import {
  EMPTY_SIDEBAR_FILTER,
  normalizeSidebarFilter,
  type SidebarFilterState,
} from './core/sidebarFilter';
import { renderPageHtml } from './core/render';
import {
  canNavBack,
  canNavForward,
  clearSplit,
  createNavHistory,
  getTab,
  loadTabsState,
  reconcileTabs,
  reorderTabs,
  saveTabsState,
  togglePinTab,
  toggleSplit,
  updateTab,
  type NavHistoryState,
  type TabsState,
} from './core/tabs';
import { TEMPLATES, applyTemplatePlaceholders, createPageFromTemplate } from './core/templates';
import { backlinksOf } from './core/wiki';
import { findCommentPage, parseCommentHash } from './core/comments';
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
  normalizeAppLockConfig,
  createAppLockConfig,
  setPanicPin,
  initialAppLockState,
  createAppLockState,
  isLockConfigured,
  isUnlocked,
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
const BoardPage = lazyWhen<BoardPageProps>(
  () => import('./components/BoardPage'),
  'BoardPage',
);
const Dock = lazyWhen<DockProps>(
  () => import('./components/Dock'),
  'Dock',
);
import type { TrashEntry } from './core/trash';
import type { Reminder } from './core/reminders';
import {
  getBrowserStorage,
  loadReminders,
  loadTrashEntries,
  saveReminders,
  saveTrashEntries,
} from './core/toolsUi';
import { createI18n, setRuntimeLocale, tr } from './core/i18n';
import type { FileChangeEvent } from './core/watcher';
import {
  THEME_KEY,
  loadDockOpen,
  loadDockTab,
  loadNavMode,
  loadSidebarOpen,
  loadSort,
  loadTheme,
  systemPrefersDark,
  type DocState,
} from './components/app/prefs';
import { createAppKeydownHandler } from './components/app/hotkeys';
import { buildMenuActions, buildPaletteCommands } from './components/app/palette';
import { usePlugins } from './components/app/plugins';
import { Topbar } from './components/app/Topbar';
import { GraphOverlay, MoveDialog } from './components/app/overlays';
import { buildPageContextItems } from './components/app/pageMenu';
import { createLayoutControls, usePrefsPersistence } from './components/app/layout';
import { useVaultMount } from './components/app/mount';
import { useAppHandlers, useNotifications } from './components/app/wiring';
import {
  useCommentDeepLink,
  useTabRestore,
  useTabTitleSync,
} from './components/app/lifecycle';
import { computeBreadcrumbs, createAppPalette, findSplitPage } from './components/app/appPalette';
import { buildAiPluginPaletteCommands, getAiPluginRegistry } from './components/app/aiPluginsUi';
import { LockGate } from './components/app/LockGate';
import { PrivacyPanel, buildSettingsSave } from './components/app/PrivacyPanel';
import { AppDialogs } from './components/app/dialogs';
import {
  useAutoLock,
  useLayoutCssVars,
  useLockPersistence,
  useReduceMotionPref,
  useSecretMigration,
  useShareSubscription,
  useSystemDark,
  useThemeEffects,
  useWhatsNew,
} from './components/app/effects';
import { createNavigation } from './components/app/navigation';
import { createPageActions } from './components/app/pageActions';
import { createRunSync, useAutoSync } from './components/app/sync';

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
  const [sidebarCollapsedWidth] = useState<number>(() =>
    clampCollapsedWidth(settings.layout.sidebarCollapsedWidth),
  );
  const [dockTab, setDockTab] = useState<DockTab>(loadDockTab);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [searchTag, setSearchTag] = useState<string | undefined>(undefined);
  const [searchOpen, setSearchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiBlockText, setAiBlockText] = useState<string | null>(null);
  const [pluginGeneratorOpen, setPluginGeneratorOpen] = useState(false);
  const [aiPluginRequest, setAiPluginRequest] = useState<{ pluginId: string; nonce: number } | null>(
    null,
  );
  const aiPluginRequestSeqRef = useRef(0);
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

  const {
    changeSidebarWidth,
    commitSidebarWidth,
    resetSidebarWidth,
    nudgeSidebarWidth,
    changeDockWidth,
    commitDockWidth,
    resetDockWidth,
    nudgeDockWidth,
  } = createLayoutControls({
    settingsRef,
    setSettings,
    sidebarWidthRef,
    dockWidthRef,
    sidebarCollapsedWidthRef,
    setSidebarWidth,
    setDockWidth,
  });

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

  usePrefsPersistence({
    tabsState,
    tabsVisible,
    navMode,
    sortMode,
    sidebarOpen,
    dockOpen,
    dockTab,
  });
  const { toastStore, notify } = useNotifications();

  const {
    registryRef,
    plugin2LoaderRef,
    plugins2,
    plugins2Busy,
    togglePlugin,
    loadPlugins2,
    togglePlugin2,
    removePlugin2,
  } = usePlugins(notify);
  const [syncConflict, setSyncConflict] = useState<{
    info: SyncConflictInfo;
    resolve: (answer: SyncConflictAnswer) => void;
  } | null>(null);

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

  useSystemDark(setSystemDark);
  useThemeEffects(mode, systemDark, settings);
  // Приватность: сохраняем конфиг app-lock и следим за бездействием.
  useLockPersistence(lockConfig);
  // Секреты (ключ ИИ, пароль WebDAV): в Electron — safeStorage, в вебе — память сессии.
  useSecretMigration(getSecretStore, settingsRef, setSettings);
  // «Что нового»: при первом запуске просто запоминаем версию, после обновления — показываем диалог.
  useWhatsNew(setWhatsNew, settingsRef, setSettings);
  useAutoLock(lockConfig, setLockState);
  useLayoutCssVars(appRef, {
    sidebarWidth,
    dockWidth,
    sidebarCollapsedWidth,
    sidebarOpen,
    dockOpen,
  });

  useEffect(() => {
    const onKey = createAppKeydownHandler({
      view,
      paletteOpen,
      searchOpen,
      settingsOpen,
      helpOpen,
      dialogState,
      graphOpenRef,
      moveTargetRef,
      zenRef,
      dockOpenRef,
      tabsStateRef,
      tabActionsRef,
      setGraphOpen,
      setMoveTarget,
      setZenMode,
      setDockOpen,
      setSearchTag,
      setSearchOpen,
      setPaletteOpen,
      setToolsInitialTab,
      setToolsOpen,
      setSidebarOpen,
      toggleTabsVisible,
      undoOnce,
      redoOnce,
    });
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

  const {
    openPage,
    activateTabByKey,
    handleCloseTab,
    goHome,
    goHistory,
    openNew,
    openNewBoard,
  } = createNavigation({
    view,
    setDoc,
    setView,
    setRecent,
    setFrecency,
    setActiveCommentId,
    setDockTab,
    setDockOpen,
    setAiBlockText,
    setNavHistory,
    setSidebarOpen,
    navHistoryRef,
    pagesRef,
    tabsStateRef,
    ctrlClickRef,
    mainRef,
    applyTabs,
    rememberScroll,
    notify,
  });

  const {
    reloadPages,
    applyPage,
    undoOnce,
    redoOnce,
    openWiki,
    createChild,
    renamePage,
    togglePinPage,
    movePage,
    deletePage,
    duplicatePage,
    updatePageIcon,
    restoreSnapshot,
    exportZip,
    exportStandaloneSite,
    createPageFromUi,
    openPageById,
    importClippedPage,
  } = createPageActions({
    storeRef,
    pages,
    view,
    doc,
    pagesRef,
    tabsStateRef,
    setDoc,
    setPages,
    setBaseFiles,
    setSaveState,
    setView,
    setMoveTarget,
    setToolsOpen,
    notify,
    askDialog,
    updateTrash,
    trashEntries,
    openPage,
    applyTabs,
  });

  useEffect(() => {
    document.documentElement.lang = i18n.locale;
  }, [i18n.locale]);

  useReduceMotionPref();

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

  const aiPlugins = useMemo(() => getAiPluginRegistry().list(), []);

  /** Запустить AI-плагин из палитры/меню: открыть док на вкладке ИИ и попросить AiPanel выполнить плагин. */
  const runAiPluginFromUi = (pluginId: string) => {
    aiPluginRequestSeqRef.current += 1;
    setAiPluginRequest({ pluginId, nonce: aiPluginRequestSeqRef.current });
    openDock('ai');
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

  const ctxItems: CtxItem[] = buildPageContextItems({
    ctx,
    openPage,
    setPageIconPicker,
    setCtx,
    createChild,
    renamePage,
    togglePinPage,
    setMoveTarget,
    duplicatePage,
    deletePage,
  });

  const moveOptions = moveTarget
    ? pages.filter((p) => canMoveTo(pages, moveTarget, keyOf(p)))
    : [];

  const runSync = createRunSync({
    storeRef,
    setCloudState,
    setLastSync,
    setSyncConflict,
    reloadPages,
  });

  // Автосинхронизация WebDAV по таймеру (раз в 5 минут, пока приложение открыто).
  useAutoSync(settings, runSync);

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
  const menuActions = buildMenuActions({
    openNew,
    openSearch,
    setSettingsOpen,
    setSidebarOpen,
    setDockOpen,
    toggleTabsVisible,
    setZenMode,
    setGraphOpen,
    tabsStateRef,
    applyTabs,
    notify,
    goHistory,
    nudgeSidebarWidth,
    resetSidebarWidth,
    nudgeDockWidth,
    resetDockWidth,
    openDock,
    applyTheme,
    setWebClipOpen,
    setPublishOpen,
    setGitExportOpen,
    setPluginGeneratorOpen,
    runSync,
    settings,
  });

  const paletteCommands = buildPaletteCommands({
    menuActions,
    openNew,
    exportStandaloneSite,
    setToolsInitialTab,
    setToolsOpen,
    pluginCommands,
    plugin2Commands,
    aiPluginCommands: buildAiPluginPaletteCommands(aiPlugins, (p) => runAiPluginFromUi(p.id)),
    cloudEnabled,
  });

  // Обработчики Electron: меню, watcher, Android share (через ref, чтобы не пересоздавать подписки).
  const { menuActionRef, vaultChangedRef, shareHandlerRef, watchLog } = useAppHandlers({
    storeRef,
    settingsRef,
    tabsStateRef,
    setSettingsOpen,
    setPaletteOpen,
    setToolsInitialTab,
    setToolsOpen,
    setSidebarOpen,
    setDockOpen,
    setZenMode,
    setGraphOpen,
    setHelpOpen,
    notify,
    openNew,
    openSearch,
    toggleTabsVisible,
    goHistory,
    undoOnce,
    redoOnce,
    applyTabs,
    reloadPages,
    loadPlugins2,
    openPage,
    runSync,
  });

  useVaultMount({
    storeRef,
    vaultChangedRef,
    menuActionRef,
    plugin2LoaderRef,
    setPages,
    setBaseFiles,
    loadPlugins2,
  });
  // Android: шаринг текста в новую заметку.
  useShareSubscription(shareHandlerRef);

  const splitPage = findSplitPage(view, pages, tabsState.splitKey);
  const splitHtml = useMemo(
    () => (splitPage ? renderPageHtml(splitPage, { pages, baseFiles }) : ''),
    [splitPage, pages, baseFiles],
  );

  const locked = isLockConfigured(lockConfig) && !isUnlocked(lockState);
  if (locked) {
    return (
      <LockGate
        config={lockConfig}
        state={lockState}
        setLockState={setLockState}
        setLockConfig={setLockConfig}
      />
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
      <Topbar
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        goHome={goHome}
        saveState={saveState}
        i18n={i18n}
        cloudEnabled={cloudEnabled}
        cloudState={cloudState}
        lastSync={lastSync}
        onSyncNow={() => void runSync(settings)}
        onOpenSearch={() => openSearch()}
        onOpenTools={() => {
          setToolsInitialTab(undefined);
          setToolsOpen(true);
        }}
        onOpenHelp={() => setHelpOpen(true)}
        mode={mode}
        onApplyTheme={applyTheme}
        onOpenSettings={() => setSettingsOpen(true)}
      />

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
            aiPlugins={aiPlugins}
            aiPluginRequest={aiPluginRequest}
            onAiPluginRequestHandled={() => setAiPluginRequest(null)}
            onAiApply={(next) => {
              applyPage(next);
              setAiBlockText(null);
            }}
            onAiClose={() => setAiBlockText(null)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </div>

      <AppDialogs
        pages={pages}
        searchOpen={searchOpen}
        searchTag={searchTag}
        frecency={frecency}
        onSearchClose={() => {
          setSearchOpen(false);
          setSearchTag(undefined);
        }}
        onSearchOpen={(p, blockId) => {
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
        onSearchCreate={(title) => {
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
        historyOpen={historyOpen}
        fileName={doc.page.fileName}
        currentMd={serializePage(doc.page)}
        onHistoryClose={() => setHistoryOpen(false)}
        onRestoreSnapshot={restoreSnapshot}
        settingsOpen={settingsOpen}
        settings={settings}
        onSettingsClose={() => setSettingsOpen(false)}
        onSettingsSave={buildSettingsSave({
          getSecretStore,
          settings,
          settingsRef,
          sidebarWidth,
          dockWidth,
          sidebarCollapsedWidth,
          mode,
          systemDark,
          setSettings,
          setTabsVisible,
          notify,
        })}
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
          <PrivacyPanel
            lockConfig={lockConfig}
            setLockConfig={setLockConfig}
            setLockState={setLockState}
            dumpFiles={() => storeRef.current!.dump()}
          />
        }
        paletteOpen={paletteOpen}
        paletteCommands={paletteCommands}
        onPaletteClose={() => setPaletteOpen(false)}
        webClipOpen={webClipOpen}
        onWebClipClose={() => setWebClipOpen(false)}
        onImportClipped={importClippedPage}
        publishOpen={publishOpen}
        onPublishClose={() => setPublishOpen(false)}
        gitExportOpen={gitExportOpen}
        onGitExportClose={() => setGitExportOpen(false)}
        pluginGeneratorOpen={pluginGeneratorOpen}
        onPluginGeneratorClose={() => setPluginGeneratorOpen(false)}
        toolsOpen={toolsOpen}
        toolsInitialTab={toolsInitialTab}
        onToolsClose={() => setToolsOpen(false)}
        currentPage={view === 'editor' ? doc.page : null}
        trashEntries={trashEntries}
        reminders={reminders}
        onTrashChange={updateTrash}
        onRemindersChange={updateReminders}
        onCreatePage={createPageFromUi}
        onOpenPageById={openPageById}
        notify={notify}
        helpOpen={helpOpen}
        onHelpClose={() => setHelpOpen(false)}
        whatsNew={whatsNew}
        onWhatsNewClose={() => setWhatsNew(null)}
        dialogState={dialogState}
        onDialogClose={closeDialog}
        syncConflict={syncConflict}
        setSyncConflict={setSyncConflict}
      />

      {graphOpen && (
        <GraphOverlay
          pages={pages}
          currentId={view === 'editor' ? keyOf(doc.page) : undefined}
          panelRef={graphDialogRef}
          dialogProps={graphModal.dialogProps}
          onOpen={(p) => openPage(p)}
          onClose={() => setGraphOpen(false)}
        />
      )}

      <Toasts store={toastStore} />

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
        <MoveDialog
          page={moveTarget}
          options={moveOptions}
          panelRef={moveDialogRef}
          dialogProps={moveModal.dialogProps}
          onMove={(parentKey) => void movePage(moveTarget, parentKey)}
          onClose={() => setMoveTarget(null)}
        />
      )}
    </div>
  );
}
