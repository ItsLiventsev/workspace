import { useEffect, useRef, useState } from 'preact/hooks';
import { isThemeMode, resolveTheme, type ThemeMode } from './core/theme';
import { createPage } from './core/blocks';
import { newId } from './core/ids';
import { createHistory, pushHistory, redo, undo, type HistoryState } from './core/history';
import type { Page } from './core/types';
import { createLocalStore, makeDemoPage, type Store } from './core/store';
import { FolderStore, desktopApi } from './core/fsstore';
import { loadRecent, pushRecent } from './core/recent';
import { BlockEditor } from './components/BlockEditor';
import { Sidebar } from './components/Sidebar';
import { ContextMenu, type CtxItem } from './components/ContextMenu';
import { SearchDialog } from './components/SearchDialog';
import { HistoryDialog } from './components/HistoryDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { AiPanel } from './components/AiPanel';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { maybeSnapshot, type Snapshot } from './core/snapshots';
import { parsePage, serializePage } from './core/md';
import { downloadPageMd, downloadVaultZip } from './core/export';
import { loadSettings, saveSettings, type AppSettings } from './core/settings';
import { syncWithWebDav } from './core/sync';
import { canMoveTo, keyOf, type SortMode } from './core/pages';
import { TEMPLATES, createPageFromTemplate } from './core/templates';
import { backlinksOf, findPageByTitle } from './core/wiki';
import { applyAppearance, defaultAppearance } from './core/appearance';
import {
  builtinPlugins,
  createPluginRegistry,
  type PluginInfo,
  type PluginRegistry,
} from './core/plugins';

const THEME_KEY = 'itsnotes.theme';
const NAV_KEY = 'itsnotes.navmode';
const SORT_KEY = 'itsnotes.sort';
const SIDEBAR_KEY = 'itsnotes.sidebar';
const PLUGINS_KEY = 'itsnotes.plugins';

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
  light: 'Светлая',
  dark: 'Тёмная',
  system: 'Системная',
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
  const [sortMode, setSortMode] = useState<SortMode>(loadSort);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(loadSidebarOpen);
  const [searchOpen, setSearchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [ctx, setCtx] = useState<{ x: number; y: number; page: Page } | null>(null);
  const [moveTarget, setMoveTarget] = useState<Page | null>(null);
  const [doc, setDoc] = useState<DocState>(() => {
    const p = createPage();
    return { page: p, history: createHistory(p) };
  });

  const storeRef = useRef<Store | null>(null);
  if (!storeRef.current) storeRef.current = createLocalStore();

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
  };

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
    applyAppearance(
      settings.appearance ?? defaultAppearance(),
      resolveTheme(mode, systemDark),
    );
  }, [settings.appearance, mode, systemDark]);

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
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'p') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (k === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (k === 'b' && e.shiftKey) {
        e.preventDefault();
        setSidebarOpen((v) => !v);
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
    const list = await storeRef.current!.listPages();
    setPages(list);
    return list;
  };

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
    await reloadPages();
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

  const closeSidebarOnMobile = () => {
    try {
      if (window.innerWidth <= 760) setSidebarOpen(false);
    } catch {
      /* ignore */
    }
  };

  const openPage = (p: Page) => {
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
    closeSidebarOnMobile();
    setRecent(pushRecent(keyOf(p)));
  };

  const openNew = (templateId?: string) => {
    const now = new Date().toISOString();
    const p = templateId ? createPageFromTemplate(templateId, now) : createPage();
    if (!templateId) {
      p.created = now;
      p.edited = now;
    }
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
    closeSidebarOnMobile();
  };

  /** Переход по wiki-ссылке [[…]]: открыть существующую или создать новую страницу. */
  const openWiki = async (title: string) => {
    const found = findPageByTitle(pages, title);
    if (found) {
      openPage(found);
      return;
    }
    const now = new Date().toISOString();
    const p = createPage(title.trim() || 'Без названия');
    p.created = now;
    p.edited = now;
    const saved = await storeRef.current!.savePage(p);
    await reloadPages();
    openPage(saved);
  };

  // ——— Операции над страницами (контекстное меню) ———

  const createChild = async (parent: Page) => {
    const child = createPage();
    child.parent = keyOf(parent);
    const saved = await storeRef.current!.savePage(child);
    await reloadPages();
    openPage(saved);
  };

  const renamePage = async (p: Page, title: string) => {
    const t = title.trim() || 'Без названия';
    if (t === (p.title || '')) return;
    await storeRef.current!.savePage({ ...p, title: t, edited: new Date().toISOString() });
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) {
      setDoc((s) => ({ ...s, page: { ...s.page, title: t } }));
    }
  };

  const togglePinPage = async (p: Page) => {
    const pinned = !p.pinned;
    await storeRef.current!.savePage({ ...p, pinned });
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) {
      setDoc((s) => ({ ...s, page: { ...s.page, pinned } }));
    }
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
  };

  const deletePage = async (p: Page) => {
    const title = p.title || 'Без названия';
    if (!window.confirm(`Удалить страницу «${title}»?`)) return;
    await storeRef.current!.deletePage(p);
    await reloadPages();
    if (view === 'editor' && keyOf(doc.page) === keyOf(p)) setView('start');
  };

  const duplicatePage = async (p: Page) => {
    const now = new Date().toISOString();
    const copy: Page = {
      ...p,
      id: newId('p'),
      fileName: undefined,
      title: `${p.title || 'Без названия'} (копия)`,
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
  };

  const ctxItems: CtxItem[] = ctx
    ? [
        { label: 'Открыть', onClick: () => openPage(ctx.page) },
        { label: 'Новая подстраница', onClick: () => void createChild(ctx.page) },
        {
          label: 'Переименовать…',
          onClick: () => {
            const v = window.prompt('Новое название', ctx.page.title);
            if (v != null) void renamePage(ctx.page, v);
          },
        },
        {
          label: ctx.page.pinned ? 'Убрать из избранного' : 'В избранное',
          onClick: () => void togglePinPage(ctx.page),
        },
        { label: 'Переместить в…', onClick: () => setMoveTarget(ctx.page) },
        { label: 'Дублировать', onClick: () => void duplicatePage(ctx.page) },
        { label: 'Скачать .md', onClick: () => downloadPageMd(ctx.page) },
        { label: 'Удалить', danger: true, onClick: () => void deletePage(ctx.page) },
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
      await reloadPages();
      const parts = [`загружено ${res.uploaded}`, `скачано ${res.downloaded}`];
      if (res.skipped) parts.push(`без изменений ${res.skipped}`);
      if (res.conflicts) parts.push(`конфликтов ${res.conflicts}`);
      if (res.errors.length) parts.push(`ошибок ${res.errors.length}: ${res.errors[0]}`);
      return `Синхронизация: ${parts.join(', ')}`;
    } catch (e) {
      return `Ошибка синхронизации: ${e instanceof Error ? e.message : String(e)}`;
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

  const pluginCommands: PaletteCommand[] = registryRef.current
    ? registryRef.current.commands().map((c) => ({
        id: `plugin:${c.id}`,
        title: c.title,
        hint: c.hint,
        group: 'Плагины',
        run: c.run,
      }))
    : [];

  const paletteCommands: PaletteCommand[] = [
    { id: 'new-page', title: 'Новая страница', group: 'Действия', keywords: 'создать', run: () => openNew() },
    ...TEMPLATES.map(
      (t): PaletteCommand => ({
        id: `tpl-${t.id}`,
        title: `Шаблон: ${t.title}`,
        hint: t.hint,
        group: 'Шаблоны',
        keywords: `новый создать ${t.tags.join(' ')}`,
        run: () => openNew(t.id),
      }),
    ),
    {
      id: 'search',
      title: 'Поиск по заметкам',
      hint: 'Ctrl+P',
      group: 'Навигация',
      run: () => setSearchOpen(true),
    },
    {
      id: 'toggle-sidebar',
      title: 'Показать/скрыть панель',
      hint: 'Ctrl+Shift+B',
      group: 'Вид',
      run: () => setSidebarOpen((v) => !v),
    },
    { id: 'settings', title: 'Настройки', group: 'Действия', run: () => setSettingsOpen(true) },
    { id: 'theme-light', title: 'Тема: светлая', group: 'Вид', run: () => applyTheme('light') },
    { id: 'theme-dark', title: 'Тема: тёмная', group: 'Вид', run: () => applyTheme('dark') },
    { id: 'theme-system', title: 'Тема: системная', group: 'Вид', run: () => applyTheme('system') },
    ...(settings.syncMode === 'webdav' && settings.webdavUrl.trim()
      ? [
          {
            id: 'sync-now',
            title: 'Синхронизировать сейчас (WebDAV)',
            group: 'Синхронизация',
            run: () => {
              void runSync(settings);
            },
          } as PaletteCommand,
        ]
      : []),
    ...pluginCommands,
  ];

  return (
    <div class="app">
      <header class="topbar">
        <button
          type="button"
          class="topbar__menu"
          aria-label="Показать/скрыть навигацию"
          title="Показать/скрыть панель (Ctrl+Shift+B)"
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
        <div class="theme-switch" role="group" aria-label="Оформление" data-mode={mode}>
          <span class="theme-switch__thumb" aria-hidden="true" />
          {MODES.map((m) => (
            <button
              type="button"
              key={m}
              class={mode === m ? 'theme-switch__btn is-active' : 'theme-switch__btn'}
              aria-pressed={mode === m}
              onClick={() => applyTheme(m)}
            >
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
            sortMode={sortMode}
            onSortChange={setSortMode}
            onOpen={openPage}
            onNew={() => openNew()}
            onPageMenu={(x, y, p) => setCtx({ x, y, page: p })}
            onCollapse={() => setSidebarOpen(false)}
            onDropPage={(dragKey, targetKey) => {
              const src = pages.find((p) => keyOf(p) === dragKey);
              if (!src) return;
              if ((src.parent ?? '') === (targetKey ?? '')) return;
              if (!canMoveTo(pages, src, targetKey)) return;
              void movePage(src, targetKey);
            }}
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
                <button type="button" class="btn btn--primary" onClick={() => openNew()}>
                  Новая страница
                </button>
              </div>
              <div class="start__templates">
                <span class="start__templates-label">Шаблоны:</span>
                {TEMPLATES.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    class="template-chip"
                    title={t.hint}
                    onClick={() => openNew(t.id)}
                  >
                    {t.title}
                  </button>
                ))}
              </div>
              <p class="start__hint">
                Ctrl+P — поиск, Ctrl+K — палитра команд. Слева: дерево страниц (перетаскивайте
                страницы для вложенности), библиотека, избранные и недавние. Правая кнопка мыши на
                странице — меню действий. В редакторе: Ctrl+F — поиск и замена, «Просмотр» — рендер
                markdown, <code>[[Страница]]</code> — wiki-ссылка, <code>| a | b |</code> —
                таблица.
              </p>
            </div>
          ) : (
            <BlockEditor
              page={doc.page}
              onChange={applyPage}
              onBack={() => setView('start')}
              onNewPage={() => openNew()}
              onHistory={() => setHistoryOpen(true)}
              onExportZip={() => void exportZip()}
              backlinks={backlinksOf(pages, doc.page)}
              onOpenPage={openPage}
              onWikiClick={(t) => void openWiki(t)}
              onAi={() => setAiOpen(true)}
              breadcrumbs={breadcrumbs}
            />
          )}
        </main>
      </div>

      <SearchDialog pages={pages} open={searchOpen} onClose={() => setSearchOpen(false)} onOpen={openPage} />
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
          setSettings(s);
          saveSettings(s);
          // применяем внешний вид синхронно, не дожидаясь useEffect (важно для фоновых вкладок)
          applyAppearance(s.appearance ?? defaultAppearance(), resolveTheme(mode, systemDark));
        }}
        onSync={runSync}
        plugins={registryRef.current ? registryRef.current.list() : []}
        onTogglePlugin={togglePlugin}
      />

      <AiPanel
        open={aiOpen}
        ai={settings.ai}
        page={doc.page}
        onClose={() => setAiOpen(false)}
        onApply={(next) => applyPage(next)}
        onOpenSettings={() => {
          setAiOpen(false);
          setSettingsOpen(true);
        }}
      />

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctxItems} onClose={() => setCtx(null)} />}

      {moveTarget && (
        <div class="search-backdrop" onMouseDown={() => setMoveTarget(null)}>
          <div class="search" onMouseDown={(e) => e.stopPropagation()}>
            <div class="history__head">
              <strong>Переместить «{moveTarget.title || 'Без названия'}»</strong>
              <button type="button" class="editor__link" onClick={() => setMoveTarget(null)}>
                Закрыть
              </button>
            </div>
            <ul class="move__list">
              <li>
                <button
                  type="button"
                  class="move__item"
                  onClick={() => void movePage(moveTarget, null)}
                >
                  — В корень —
                </button>
              </li>
              {moveOptions.map((p) => (
                <li key={keyOf(p)}>
                  <button
                    type="button"
                    class="move__item"
                    onClick={() => void movePage(moveTarget, keyOf(p))}
                  >
                    {p.title || 'Без названия'}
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
