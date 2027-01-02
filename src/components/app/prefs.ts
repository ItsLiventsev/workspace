import { tr } from '../../core/i18n';
import { isThemeMode, type ThemeMode } from '../../core/theme';
import type { HistoryState } from '../../core/history';
import type { Page } from '../../core/types';
import type { SortMode } from '../../core/pages';
import type { DockTab } from '../Dock';

export const THEME_KEY = 'itsnotes.theme';
export const PLUGINS2_KEY = 'itsnotes.plugins2';
export const NAV_KEY = 'itsnotes.navmode';
export const SORT_KEY = 'itsnotes.sort';
export const SIDEBAR_KEY = 'itsnotes.sidebar';
export const DOCK_KEY = 'itsnotes.dock';
export const DOCK_TAB_KEY = 'itsnotes.docktab';
export const PLUGINS_KEY = 'itsnotes.plugins';
export const TABS_VISIBLE_KEY = 'itsnotes.tabsvisible';

export function loadTabsVisible(): boolean {
  try {
    return localStorage.getItem(TABS_VISIBLE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function loadPluginState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PLUGINS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export const MODES: ThemeMode[] = ['light', 'dark', 'system'];
export const LABELS: Record<ThemeMode, string> = {
  light: tr("Светлая"),
  dark: tr("Тёмная"),
  system: tr("Системная"),
};

export function loadTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (isThemeMode(raw)) return raw;
  } catch {
    /* localStorage может быть недоступен */
  }
  return 'system';
}

export function loadNavMode(): 'tree' | 'library' {
  try {
    return localStorage.getItem(NAV_KEY) === 'library' ? 'library' : 'tree';
  } catch {
    return 'tree';
  }
}

export function loadSort(): SortMode {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (v === 'edited' || v === 'created' || v === 'title') return v;
  } catch {
    /* ignore */
  }
  return 'title';
}

export function loadSidebarOpen(): boolean {
  try {
    const v = localStorage.getItem(SIDEBAR_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch {
    /* ignore */
  }
  return typeof window === 'undefined' ? true : window.innerWidth > 760;
}

export function loadDockOpen(): boolean {
  try {
    const v = localStorage.getItem(DOCK_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch {
    /* ignore */
  }
  return typeof window === 'undefined' ? false : window.innerWidth > 1150;
}

export function loadDockTab(): DockTab {
  try {
    const v = localStorage.getItem(DOCK_TAB_KEY);
    if (v === 'comments' || v === 'outline' || v === 'links' || v === 'props' || v === 'ai') return v;
  } catch {
    /* ignore */
  }
  return 'comments';
}

export function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export interface DocState {
  page: Page;
  history: HistoryState<Page>;
}
