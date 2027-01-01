import { useEffect, useRef, useState } from 'preact/hooks';
import { isThemeMode, resolveTheme, type ThemeMode } from './core/theme';
import { createPage } from './core/blocks';
import { createHistory, pushHistory, redo, undo, type HistoryState } from './core/history';
import type { Page } from './core/types';
import { createLocalStore, makeDemoPage, type Store } from './core/store';
import { FolderStore, desktopApi } from './core/fsstore';
import { loadRecent, pushRecent } from './core/recent';
import { BlockEditor } from './components/BlockEditor';
import { Sidebar } from './components/Sidebar';
import { SearchDialog } from './components/SearchDialog';
import { HistoryDialog } from './components/HistoryDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { maybeSnapshot, type Snapshot } from './core/snapshots';
import { parsePage, serializePage } from './core/md';
import { downloadVaultZip } from './core/export';
import { loadSettings, saveSettings, type AppSettings } from './core/settings';
import { syncWithWebDav } from './core/sync';

const THEME_KEY = 'itsnotes.theme';
const NAV_KEY = 'itsnotes.navmode';

const MODES: ThemeMode[] = ['light', 'dark', 'system'];
const LABELS: Record<ThemeMode, string> = {
  light: 'Светлая',
  dark: 'Тёмная',
  system: 'Системная',
};

const keyOf = (p: Page): string => p.fileName ?? p.id;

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
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [navMode, setNavMode] = useState<'tree' | 'library'>(loadNavMode);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [doc, setDoc] = useState<DocState>(() => {
    const p = createPage();
    return { page: p, history: createHistory(p) };
  });

  const storeRef = useRef<Store | null>(null);
  if (!storeRef.current) storeRef.current = createLocalStore();

  useEffect(() => {
    let alive = true;
    (async () => {
      const api = desktopApi();
      if (api) {
        try {
          let root = localStorage.getItem('itsnotes.vaultRoot');
          if (!root) {
            root = await api.chooseFolder();
            if (root) localStorage.setItem('itsnotes.vaultRoot', root);
          }
          if (root) storeRef.current = new FolderStore(root, api);
        } catch {
          /* остаёмся на localStorage */
        }
      }
      const store = storeRef.current!;
      let list = await store.listPages();
      if (alive && list.length === 0) {
        const saved = await store.savePage(makeDemoPage());
        list = [saved];
      }
      if (alive) setPages(list);
    })();
    return () => {
      alive = false;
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
    try {
      localStorage.setItem(NAV_KEY, navMode);
    } catch {
      /* игнорируем */
    }
  }, [navMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'p') {
        e.preventDefault();
        setSearchOpen(true);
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
  }, [view]);

  const persist = async (p: Page) => {
    const store = storeRef.current!;
    const saved = await store.savePage(p);
    if (saved.fileName) {
      maybeSnapshot(saved.fileName, serializePage({ ...p, fileName: saved.fileName }));
    }
    setDoc((s) => {
      if (s.page.id !== p.id || !saved.fileName) return s;
      if (s.page.fileName === saved.fileName) return s;
      return { ...s, page: { ...s.page, fileName: saved.fileName } };
    });
    const list = await store.listPages();
    setPages(list);
  };

  const applyPage = (next: Page) => {
    const stamped: Page = { ...next, edited: new Date().toISOString() };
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

  const openPage = (p: Page) => {
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
    setSidebarOpen(false);
    setRecent(pushRecent(keyOf(p)));
  };

  const openNew = () => {
    const p = createPage();
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
    setSidebarOpen(false);
  };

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

  const runSync = async (s: AppSettings): Promise<string> => {
    const store = storeRef.current!;
    try {
      const res = await syncWithWebDav(store, s, {
        askConflict: async (path) => {
          const ok = window.confirm(
            `Конфликт: файл «${path}» изменён и здесь, и на сервере.\n\n` +
              `OK — оставить локальную версию (серверная сохранится как конфликт-копия).\n` +
              `Отмена — взять версию с сервера (локальная сохранится как конфликт-копия).`,
          );
          return ok ? 'local' : 'remote';
        },
      });
      const list = await store.listPages();
      setPages(list);
      const parts = [`загружено ${res.uploaded}`, `скачано ${res.downloaded}`];
      if (res.skipped) parts.push(`без изменений ${res.skipped}`);
      if (res.conflicts) parts.push(`конфликтов ${res.conflicts}`);
      if (res.errors.length) parts.push(`ошибок ${res.errors.length}: ${res.errors[0]}`);
      return `Синхронизация: ${parts.join(', ')}`;
    } catch (e) {
      return `Ошибка синхронизации: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  return (
    <div class="app">
      <header class="topbar">
        <button
          type="button"
          class="topbar__menu"
          aria-label="Показать/скрыть навигацию"
          onClick={() => setSidebarOpen((v) => !v)}
        >
          ☰
        </button>
        <div class="brand" aria-label="itsnotes">
          <sup>its</sup>notes
        </div>
        <button type="button" class="topbar__search" onClick={() => setSearchOpen(true)}>
          Поиск <kbd>Ctrl+P</kbd>
        </button>
        <button
          type="button"
          class="topbar__settings"
          aria-label="Настройки"
          title="Настройки синхронизации"
          onClick={() => setSettingsOpen(true)}
        >
          ⚙
        </button>
        <div class="theme-switch" role="group" aria-label="Оформление">
          {MODES.map((m) => (
            <button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {LABELS[m]}
            </button>
          ))}
        </div>
      </header>

      <div class="workspace">
        <div class={sidebarOpen ? 'sidebar-wrap is-open' : 'sidebar-wrap'}>
          <Sidebar
            pages={pages}
            currentId={view === 'editor' ? keyOf(doc.page) : undefined}
            mode={navMode}
            onModeChange={setNavMode}
            recent={recent}
            onOpen={openPage}
            onNew={openNew}
          />
        </div>

        <main class="workspace__main">
          {view === 'start' ? (
            <div class="start">
              <h1 class="start__title">
                <sup>its</sup>notes
              </h1>
              <p class="start__lead">
                Заметки, сканы и рисунки от руки. Открытые <code>.md</code>-файлы с frontmatter —
                синхронизация через Яндекс.Диск или WebDAV.
              </p>
              <div class="start__actions">
                <button type="button" class="btn btn--primary" onClick={openNew}>
                  Новая страница
                </button>
              </div>
              <p class="start__hint">
                Ctrl+P — поиск. Слева: дерево страниц, библиотека, избранные и недавние.
              </p>
            </div>
          ) : (
            <BlockEditor
              page={doc.page}
              onChange={applyPage}
              onBack={() => setView('start')}
              onNewPage={openNew}
              onHistory={() => setHistoryOpen(true)}
              onExportZip={() => void exportZip()}
            />
          )}
        </main>
      </div>

      <SearchDialog pages={pages} open={searchOpen} onClose={() => setSearchOpen(false)} onOpen={openPage} />
      <HistoryDialog
        open={historyOpen}
        fileName={doc.page.fileName}
        onClose={() => setHistoryOpen(false)}
        onRestore={restoreSnapshot}
      />
      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(s) => {
          setSettings(s);
          saveSettings(s);
        }}
        onSync={runSync}
      />
    </div>
  );
}
