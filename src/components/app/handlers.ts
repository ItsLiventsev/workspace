import { tr } from '../../core/i18n';
import type { Page } from '../../core/types';
import type { ToastKind } from '../../core/toasts';
import type { Store } from '../../core/store';
import type { AppSettings } from '../../core/settings';
import { desktopApi, FolderStore, type VaultChangeEvent } from '../../core/fsstore';
import { parseNativeShare } from '../../core/platform';
import { normalizeEvent, type FileChangeEvent } from '../../core/watcher';
import { createPage } from '../../core/blocks';
import { parseMarkdown } from '../../core/md';
import { clearSplit, toggleSplit, type TabsState } from '../../core/tabs';
import type { OpenPageOptions } from './navigation';

export interface AppHandlersDeps {
  storeRef: { current: Store | null }; settingsRef: { current: AppSettings };
  tabsStateRef: { current: TabsState };
  setSettingsOpen: (open: boolean) => void; setPaletteOpen: (open: boolean) => void;
  setToolsInitialTab: (tab: 'capture' | undefined) => void; setToolsOpen: (open: boolean) => void;
  setSidebarOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  setDockOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  setZenMode: (updater: boolean | ((v: boolean) => boolean)) => void;
  setGraphOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  setHelpOpen: (open: boolean) => void;
  setWatchLog: (updater: FileChangeEvent[] | ((prev: FileChangeEvent[]) => FileChangeEvent[])) => void;
  notify: (text: string, kind?: ToastKind) => void;
  openNew: () => void; openSearch: () => void; toggleTabsVisible: () => void;
  goHistory: (dir: 'back' | 'forward') => void;
  undoOnce: () => void; redoOnce: () => void; applyTabs: (next: TabsState) => void;
  reloadPages: () => Promise<Page[]>; loadPlugins2: () => Promise<void>;
  openPage: (p: Page, opts?: OpenPageOptions) => void;
  runSync: (s: AppSettings) => Promise<string>;
}

export function createMenuActionHandler(deps: AppHandlersDeps) {
  return (action: string, payload?: unknown) => {
    switch (action) {
      case 'new-page':
        deps.openNew();
        break;
      case 'search':
      case 'find':
        deps.openSearch();
        break;
      case 'settings':
        deps.setSettingsOpen(true);
        break;
      case 'palette':
        deps.setPaletteOpen(true);
        break;
      case 'quick-capture':
        deps.setToolsInitialTab('capture');
        deps.setToolsOpen(true);
        break;
      case 'toggle-sidebar':
        deps.setSidebarOpen((v) => !v);
        break;
      case 'toggle-dock':
        deps.setDockOpen((v) => !v);
        break;
      case 'toggle-tabs':
        deps.toggleTabsVisible();
        break;
      case 'toggle-focus':
        deps.setZenMode((v) => !v);
        break;
      case 'open-graph':
        deps.setGraphOpen(true);
        break;
      case 'toggle-split': {
        const s = deps.tabsStateRef.current;
        if (s.splitKey) {
          deps.applyTabs(clearSplit(s));
        } else {
          const other = s.tabs.find((t) => t.key !== s.active);
          if (other) deps.applyTabs(toggleSplit(s, other.key));
          else deps.notify(tr("Откройте ещё одну вкладку, чтобы разделить экран"));
        }
        break;
      }
      case 'nav-back':
        deps.goHistory('back');
        break;
      case 'nav-forward':
        deps.goHistory('forward');
        break;
      case 'help':
        deps.setHelpOpen(true);
        break;
      case 'undo':
        deps.undoOnce();
        break;
      case 'redo':
        deps.redoOnce();
        break;
      case 'sync-now':
        void deps.runSync(deps.settingsRef.current).then((msg) =>
          deps.notify(msg, msg.startsWith(tr("Ошибка")) ? 'error' : 'success'),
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
          deps.storeRef.current = new FolderStore(payload, api);
          void api.watchVault?.(payload);
        }
        void deps.reloadPages();
        void deps.loadPlugins2();
        deps.notify(tr("Папка заметок открыта"), 'success');
        break;
      }
      default:
        break;
    }
  };
}

export function createVaultChangedHandler(deps: AppHandlersDeps) {
  return (ev: VaultChangeEvent) => {
    const at = Number.isFinite(ev.at) ? ev.at : Date.now();
    const normalized = ev.files
      .map((f) =>
        normalizeEvent({ path: f, type: 'changed', at }, { defaultType: 'changed', now: at }),
      )
      .filter((x): x is FileChangeEvent => x !== null);
    if (normalized.length) {
      deps.setWatchLog((prev) => [...normalized, ...prev].slice(0, 12));
    } else if (ev.unknown) {
      const fallback: FileChangeEvent = { path: '*', type: 'changed', at };
      deps.setWatchLog((prev) => [fallback, ...prev].slice(0, 12));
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
      void deps.reloadPages();
      if (ev.files.some((f) => f.startsWith('plugins/'))) void deps.loadPlugins2();
    }
  };
}

export function createShareHandler(deps: AppHandlersDeps) {
  return (payload: unknown) => {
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
      const saved = await deps.storeRef.current!.savePage(page);
      await deps.reloadPages();
      deps.openPage(saved);
      deps.notify(tr("Заметка добавлена из Android"), 'success');
    })();
  };
}


