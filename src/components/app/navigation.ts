import { createPage } from '../../core/blocks';
import { createBoardPage } from '../../core/board';
import { createHistory } from '../../core/history';
import { keyOf } from '../../core/pages';
import { createPageFromTemplate } from '../../core/templates';
import { startViewTransitionSafe } from '../../core/motion';
import { pushRecent, recordVisit } from '../../core/recent';
import type { FrecencyEntry } from '../../core/ranking';
import { tr } from '../../core/i18n';
import type { Page } from '../../core/types';
import type { ToastKind } from '../../core/toasts';
import { reanchorComments } from '../../core/comments';
import type { DockTab } from '../Dock';
import {
  activateTab, closeTab, getTab, navBack, navForward, navPush, navigateTab, openTab, tabIndex,
  type NavHistoryState, type TabsState,
} from '../../core/tabs';
import type { DocState } from './prefs';

export interface OpenPageOptions {
  commentId?: string | null; newTab?: boolean; split?: boolean;
  keepTabs?: boolean; skipHistory?: boolean;
}

export interface NavigationDeps {
  view: 'start' | 'editor';
  setDoc: (doc: DocState) => void; setView: (view: 'start' | 'editor') => void;
  setRecent: (recent: string[]) => void;
  setFrecency: (frecency: Record<string, FrecencyEntry>) => void;
  setActiveCommentId: (id: string | null) => void; setDockTab: (tab: DockTab) => void;
  setDockOpen: (open: boolean) => void; setAiBlockText: (text: string | null) => void;
  setNavHistory: (history: NavHistoryState) => void; setSidebarOpen: (open: boolean) => void;
  navHistoryRef: { current: NavHistoryState }; pagesRef: { current: Page[] };
  tabsStateRef: { current: TabsState }; ctrlClickRef: { current: boolean };
  mainRef: { current: HTMLElement | null };
  applyTabs: (next: TabsState) => void; rememberScroll: () => TabsState;
  notify: (text: string, kind?: ToastKind) => void;
}

export function createNavigation(deps: NavigationDeps) {
  const closeSidebarOnMobile = () => {
    try {
      if (window.innerWidth <= 760) deps.setSidebarOpen(false);
    } catch {
      /* ignore */
    }
  };

  /**
   * Открывает страницу в редакторе и синхронизирует вкладки.
   * opts.newTab — открыть в новой вкладке (или Ctrl+Click по странице);
   * opts.split — открыть рядом со второй панелью;
   * opts.keepTabs — вкладки уже переключены (активация вкладки/история);
   * opts.skipHistory — не добавлять переход в историю (шаги назад/вперёд).
   */
  const openPage = (p: Page, opts?: OpenPageOptions) => {
    const page = reanchorComments(p);
    const pkey = keyOf(page);
    const ctrlNewTab = deps.ctrlClickRef.current;
    deps.ctrlClickRef.current = false;
    const wantNewTab = opts?.newTab ?? (opts?.keepTabs ? false : ctrlNewTab);
    startViewTransitionSafe(() => {
      deps.setDoc({ page, history: createHistory(page) });
      deps.setView('editor');
      closeSidebarOnMobile();
      deps.setRecent(pushRecent(pkey));
      deps.setFrecency(recordVisit(pkey));
      const cid = opts?.commentId ?? null;
      deps.setActiveCommentId(cid);
      if (cid) {
        deps.setDockTab('comments');
        deps.setDockOpen(true);
      }
      deps.setAiBlockText(null);
      if (!opts?.keepTabs) {
        const prev = deps.tabsStateRef.current;
        let next = wantNewTab
          ? openTab(prev, { key: pkey, title: page.title })
          : navigateTab(prev, { key: pkey, title: page.title });
        if (opts?.split && next.active === pkey) {
          const other = prev.active && prev.active !== pkey ? prev.active : null;
          if (other) next = { ...next, splitKey: other };
        }
        deps.applyTabs(next);
      }
      if (!opts?.skipHistory) {
        const h = navPush(deps.navHistoryRef.current, pkey);
        deps.navHistoryRef.current = h;
        deps.setNavHistory(h);
      }
    });
  };

  /** Активирует существующую вкладку и показывает её страницу. */
  const activateTabByKey = (key: string, opts?: { skipHistory?: boolean }) => {
    const page = deps.pagesRef.current.find((p) => keyOf(p) === key || p.id === key);
    if (!page) return;
    let next = deps.rememberScroll();
    next = activateTab(next, key);
    deps.applyTabs(next);
    openPage(page, { keepTabs: true, skipHistory: opts?.skipHistory });
    const scroll = getTab(next, key)?.scroll ?? 0;
    window.setTimeout(() => {
      if (deps.mainRef.current) deps.mainRef.current.scrollTop = scroll;
    }, 0);
  };

  /** Закрывает вкладку; при закрытии активной показывает соседнюю страницу. */
  const handleCloseTab = (key: string) => {
    const prev = deps.tabsStateRef.current;
    const next = closeTab(prev, key);
    if (next === prev) return;
    deps.applyTabs(next);
    if (next.active === null) {
      startViewTransitionSafe(() => deps.setView('start'));
      return;
    }
    if (next.active !== prev.active) {
      const page = deps.pagesRef.current.find(
        (p) => keyOf(p) === next.active || p.id === next.active,
      );
      if (page) openPage(page, { keepTabs: true });
      else startViewTransitionSafe(() => deps.setView('start'));
    }
  };

  /** Кнопка «Домой»: возвращает к стартовому экрану «Сегодня» и прокручивает его в начало. */
  const goHome = () => {
    const scrollTop = () => {
      const el = deps.mainRef.current;
      if (!el) return;
      const reduce = document.documentElement.dataset.reduceMotion === 'true';
      el.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    };
    if (deps.view !== 'start') {
      startViewTransitionSafe(() => deps.setView('start'));
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollTop));
      return;
    }
    scrollTop();
  };

  /** Переход назад/вперёд по истории (Alt+←/Alt+→, кнопки TabsBar). */
  const goHistory = (dir: 'back' | 'forward') => {
    const cur = deps.navHistoryRef.current;
    const move = dir === 'back' ? navBack(cur) : navForward(cur);
    if (!move) return;
    deps.navHistoryRef.current = move.state;
    deps.setNavHistory(move.state);
    const tab = tabIndex(deps.tabsStateRef.current, move.key);
    if (tab >= 0) {
      activateTabByKey(move.key, { skipHistory: true });
      return;
    }
    const page = deps.pagesRef.current.find(
      (p) => keyOf(p) === move.key || p.id === move.key,
    );
    if (page) openPage(page, { skipHistory: true });
    else deps.notify(tr("Страница не найдена"));
  };

  const openNew = (templateId?: string) => {
    const now = new Date().toISOString();
    const p = templateId ? createPageFromTemplate(templateId, now) : createPage();
    if (!templateId) {
      p.created = now;
      p.edited = now;
    }
    deps.applyTabs(openTab(deps.rememberScroll(), { key: keyOf(p), title: p.title }));
    const h = navPush(deps.navHistoryRef.current, keyOf(p));
    deps.navHistoryRef.current = h;
    deps.setNavHistory(h);
    deps.setDoc({ page: p, history: createHistory(p) });
    deps.setView('editor');
    closeSidebarOnMobile();
    deps.setActiveCommentId(null);
    deps.setAiBlockText(null);
  };

  /** Создать доску — страницу только с канвасом на всю страницу. */
  const openNewBoard = () => {
    const now = new Date().toISOString();
    const p = createBoardPage(tr("Новая доска"));
    p.created = now;
    p.edited = now;
    deps.applyTabs(openTab(deps.rememberScroll(), { key: keyOf(p), title: p.title }));
    const h = navPush(deps.navHistoryRef.current, keyOf(p));
    deps.navHistoryRef.current = h;
    deps.setNavHistory(h);
    deps.setDoc({ page: p, history: createHistory(p) });
    deps.setView('editor');
    closeSidebarOnMobile();
    deps.setActiveCommentId(null);
    deps.setAiBlockText(null);
  };

  return { openPage, activateTabByKey, handleCloseTab, goHome, goHistory, openNew, openNewBoard };
}
