import { useEffect } from 'preact/hooks';
import {
  DOCK_WIDTH_DEFAULT,
  DOCK_WIDTH_MAX,
  DOCK_WIDTH_MIN,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  saveSettings,
  type AppSettings,
  type LayoutSettings,
} from '../../core/settings';
import {
  clampDockWidth,
  clampSidebarWidth,
  stepWidth,
} from '../../core/layout';
import { saveTabsState, type TabsState } from '../../core/tabs';
import type { SortMode } from '../../core/pages';
import type { DockTab } from '../Dock';
import {
  DOCK_KEY,
  DOCK_TAB_KEY,
  NAV_KEY,
  SIDEBAR_KEY,
  SORT_KEY,
  TABS_VISIBLE_KEY,
} from './prefs';

export interface LayoutControlsDeps {
  settingsRef: { current: AppSettings };
  setSettings: (settings: AppSettings) => void;
  sidebarWidthRef: { current: number };
  dockWidthRef: { current: number };
  sidebarCollapsedWidthRef: { current: number };
  setSidebarWidth: (width: number) => void;
  setDockWidth: (width: number) => void;
}

export function createLayoutControls(deps: LayoutControlsDeps) {
  const persistLayout = (patch: Partial<LayoutSettings>) => {
    const current = deps.settingsRef.current;
    const next: AppSettings = {
      ...current,
      layout: {
        ...current.layout,
        sidebarWidth: deps.sidebarWidthRef.current,
        dockWidth: deps.dockWidthRef.current,
        sidebarCollapsedWidth: deps.sidebarCollapsedWidthRef.current,
        ...patch,
      },
    };
    deps.settingsRef.current = next;
    deps.setSettings(next);
    saveSettings(next);
  };

  const changeSidebarWidth = (value: number) => {
    const w = clampSidebarWidth(value);
    deps.sidebarWidthRef.current = w;
    deps.setSidebarWidth(w);
  };
  const commitSidebarWidth = (value: number) => {
    const w = clampSidebarWidth(value);
    deps.sidebarWidthRef.current = w;
    deps.setSidebarWidth(w);
    persistLayout({ sidebarWidth: w });
  };
  const resetSidebarWidth = () => commitSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
  const nudgeSidebarWidth = (delta: number) =>
    commitSidebarWidth(
      stepWidth(deps.sidebarWidthRef.current, delta, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    );

  const changeDockWidth = (value: number) => {
    const w = clampDockWidth(value);
    deps.dockWidthRef.current = w;
    deps.setDockWidth(w);
  };
  const commitDockWidth = (value: number) => {
    const w = clampDockWidth(value);
    deps.dockWidthRef.current = w;
    deps.setDockWidth(w);
    persistLayout({ dockWidth: w });
  };
  const resetDockWidth = () => commitDockWidth(DOCK_WIDTH_DEFAULT);
  const nudgeDockWidth = (delta: number) =>
    commitDockWidth(stepWidth(deps.dockWidthRef.current, delta, DOCK_WIDTH_MIN, DOCK_WIDTH_MAX));

  return {
    persistLayout, changeSidebarWidth, commitSidebarWidth, resetSidebarWidth,
    nudgeSidebarWidth, changeDockWidth, commitDockWidth, resetDockWidth, nudgeDockWidth,
  };
}

/** Сохранение простых пользовательских предпочтений (тема, навигация, панели, вкладки). */
export function usePrefsPersistence(deps: {
  tabsState: TabsState;
  tabsVisible: boolean;
  navMode: string;
  sortMode: SortMode;
  sidebarOpen: boolean;
  dockOpen: boolean;
  dockTab: DockTab;
}) {
  const { tabsState, tabsVisible, navMode, sortMode, sidebarOpen, dockOpen, dockTab } = deps;
  const setPref = (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* игнорируем */
    }
  };
  useEffect(() => {
    saveTabsState(tabsState);
  }, [tabsState]);
  useEffect(() => setPref(TABS_VISIBLE_KEY, tabsVisible ? '1' : '0'), [tabsVisible]);
  useEffect(() => setPref(NAV_KEY, navMode), [navMode]);
  useEffect(() => setPref(SORT_KEY, sortMode), [sortMode]);
  useEffect(() => setPref(SIDEBAR_KEY, sidebarOpen ? '1' : '0'), [sidebarOpen]);
  useEffect(() => setPref(DOCK_KEY, dockOpen ? '1' : '0'), [dockOpen]);
  useEffect(() => setPref(DOCK_TAB_KEY, dockTab), [dockTab]);
}
