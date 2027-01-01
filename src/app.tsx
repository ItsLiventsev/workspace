import { useEffect, useState } from 'preact/hooks';
import { isThemeMode, resolveTheme, type ThemeMode } from './core/theme';
import { createPage, demoPage } from './core/blocks';
import { createHistory, pushHistory, redo, undo, type HistoryState } from './core/history';
import type { Page } from './core/types';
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
  const [doc, setDoc] = useState<DocState>(() => {
    const p = demoPage();
    return { page: p, history: createHistory(p) };
  });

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
    if (view !== 'editor') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setDoc((s) => {
          const h = e.shiftKey ? redo(s.history) : undo(s.history);
          return { page: h.stack[h.index], history: h };
        });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        setDoc((s) => {
          const h = redo(s.history);
          return { page: h.stack[h.index], history: h };
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);

  const applyPage = (next: Page) => {
    setDoc((s) => ({ page: next, history: pushHistory(s.history, next) }));
  };

  const openNew = () => {
    const p = createPage();
    setDoc({ page: p, history: createHistory(p) });
    setView('editor');
  };

  const openDemo = () => {
    const p = demoPage();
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
            <button
              type="button"
              key={m}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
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
            Заметки, сканы и рисунки от руки. Открытые <code>.md</code>-файлы в вашей папке —
            синхронизация через Яндекс.Диск или WebDAV.
          </p>
          <div class="start__actions">
            <button type="button" class="btn btn--primary" onClick={openDemo}>
              Открыть демо-страницу
            </button>
            <button type="button" class="btn" onClick={openNew}>
              Новая страница
            </button>
          </div>
          <p class="start__hint">WP2 · блочный редактор. Следующий шаг — канвас.</p>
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
