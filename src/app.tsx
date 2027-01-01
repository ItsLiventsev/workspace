import { useEffect, useState } from 'preact/hooks';
import { isThemeMode, resolveTheme, type ThemeMode } from './core/theme';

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

export function App() {
  const [mode, setMode] = useState<ThemeMode>(loadTheme);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);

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

      <main class="start">
        <h1 class="start__title">
          <sup>its</sup>notes
        </h1>
        <p class="start__lead">
          Заметки, сканы и рисунки от руки. Открытые <code>.md</code>-файлы в вашей папке —
          синхронизация через Яндекс.Диск или WebDAV.
        </p>
        <p class="start__hint">WP1 · скелет. Следующий шаг — блочный редактор.</p>
      </main>
    </div>
  );
}
