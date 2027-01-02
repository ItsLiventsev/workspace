import { redo, undo } from '../../core/history';
import type { Page } from '../../core/types';
import type { TabsState } from '../../core/tabs';

export interface AppKeyEvent {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  key: string;
  defaultPrevented?: boolean;
  target: (EventTarget & { tagName?: string; isContentEditable?: boolean }) | null;
  preventDefault(): void;
}

export function isTypingTarget(target: AppKeyEvent['target']): boolean {
  return (
    !!target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable === true)
  );
}

export interface AppKeyDeps {
  view: 'start' | 'editor';
  paletteOpen: boolean;
  searchOpen: boolean;
  settingsOpen: boolean;
  helpOpen: boolean;
  dialogState: unknown;
  graphOpenRef: { current: boolean };
  moveTargetRef: { current: Page | null };
  zenRef: { current: boolean };
  dockOpenRef: { current: boolean };
  tabsStateRef: { current: TabsState };
  tabActionsRef: {
    current: {
      closeActive: () => void;
      nav: (dir: 'back' | 'forward') => void;
    };
  };
  setGraphOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  setMoveTarget: (page: Page | null) => void;
  setZenMode: (updater: boolean | ((v: boolean) => boolean)) => void;
  setDockOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  setSearchTag: (tag: string | undefined) => void;
  setSearchOpen: (open: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setToolsInitialTab: (tab: 'capture' | undefined) => void;
  setToolsOpen: (open: boolean) => void;
  setSidebarOpen: (updater: boolean | ((v: boolean) => boolean)) => void;
  toggleTabsVisible: () => void;
  undoOnce: () => void;
  redoOnce: () => void;
}

export function createAppKeydownHandler(deps: AppKeyDeps): (e: AppKeyEvent) => void {
  const {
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
  } = deps;
  return (e: AppKeyEvent) => {
    const target = e.target;
    const typing = isTypingTarget(target);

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
}
