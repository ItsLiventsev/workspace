import { useEffect, useRef, useState } from 'preact/hooks';
import { isThemeMode, resolveTheme, type ThemeMode } from './core/theme';
import { createPage } from './core/blocks';
import { createHistory, pushHistory, redo, undo, type HistoryState } from './core/history';
import type { Page } from './core/types';
import { createLocalStore, makeDemoPage, type Store } from './core/store';
import { BlockEditor } from './components/BlockEditor';

const THEME_KEY = 'itsnotes.theme';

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
  const [doc, setDoc] = useState<DocState>(() => {
    const p = createPage();
    return { page: p, history: createHistory(p) };
  });

  const storeRef = useRef<Store | null>(null);
  if (!storeRef.current) storeRef.current = createLocalStore();

  useEffect(() => {
    let alive = true;
    (async () => {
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

  const persist = async (p: Page) => {
    const store = storeRef.current!;
    const saved = await store.savePage(p);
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

  useEffect(() => {
    if (view !== 'editor') return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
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

  const openPage = (p: Page) => {
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
  };

  const openNew = () => {
    const p = createPage();
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
  };

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand" aria-label="itsnotes">
          <sup>its</sup>notes
        </div>
        <div class="theme-switch" role="group" aria-label="Оформление">
          {MODES.map((m) => (
            <button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {LABELS[m]}
            </button>
          ))}
        </div>
      </header>

      {view === 'start' ? (
        <main class="start">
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

          <section class="library" aria-label="Страницы">
            <h2 class="library__title">Страницы</h2>
            {pages.length === 0 ? (
              <p class="library__empty">Страниц пока нет — создайте первую.</p>
            ) : (
              <ul class="library__list">
                {pages.map((p) => (
                  <li class="library__item" key={p.id + (p.fileName ?? '')}>
                    <button type="button" class="library__open" onClick={() => openPage(p)}>
                      {p.title || 'Без названия'}
                    </button>
                    <span class="library__file">{p.fileName ?? ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p class="start__hint">WP4 · стор .md (pages + frontmatter, sketches). Дальше — поиск и навигация.</p>
        </main>
      ) : (
        <BlockEditor
          page={doc.page}
          onChange={applyPage}
          onBack={() => setView('start')}
          onNewPage={openNew}
        />
      )}
    </div>
  );
}
