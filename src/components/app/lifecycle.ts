import { useEffect, useRef } from 'preact/hooks';
import type { Page } from '../../core/types';
import { keyOf } from '../../core/pages';
import { getTab, reconcileTabs, updateTab, type TabsState } from '../../core/tabs';
import { findCommentPage, parseCommentHash } from '../../core/comments';
import { tr } from '../../core/i18n';
import type { DocState } from './prefs';

export interface DeepLinkDeps {
  pages: Page[];
  openPage: (page: Page, opts?: { commentId?: string | null }) => void;
}

/** Deep-link на комментарий: #comment=<id> открывает страницу, вкладку комментариев и подсвечивает цитату. */
export function useCommentDeepLink(deps: DeepLinkDeps) {
  const { pages, openPage } = deps;
  const deepLinkRef = useRef('');
  useEffect(() => {
    if (!pages.length) return undefined;
    const go = () => {
      const id = parseCommentHash(window.location.hash);
      if (!id) {
        deepLinkRef.current = '';
        return;
      }
      const page = findCommentPage(pages, id);
      if (!page) return;
      const key = `${id}|${page.fileName ?? page.id}`;
      if (deepLinkRef.current === key) return;
      deepLinkRef.current = key;
      window.setTimeout(() => {
        if (deepLinkRef.current === key) deepLinkRef.current = '';
      }, 1200);
      const target = (page.comments ?? []).find((c) => c.id === id);
      // Открываем страницу и сразу выбираем комментарий внутри того же колбэка
      // view-transition (иначе отложенный openPage сбросит activeCommentId).
      openPage(page, { commentId: id });
      if (target?.blockId) {
        window.setTimeout(() => {
          const el = document.querySelector<HTMLElement>(
            `.blocks [data-block-id="${target.blockId}"], .preview [data-block-id="${target.blockId}"]`,
          );
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 180);
      }
      // Убираем hash из адреса, чтобы ссылкой можно было пользоваться повторно.
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        /* некоторые окружения запрещают replaceState для file:// */
      }
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);
}

export interface TabRestoreDeps {
  pages: Page[];
  view: 'start' | 'editor';
  doc: DocState;
  tabsStateRef: { current: TabsState };
  applyTabs: (next: TabsState) => void;
  openPage: (page: Page, opts?: { keepTabs?: boolean }) => void;
}

/** Восстановление вкладок после загрузки страниц: сверяем сохранённые ключи с vault. */
export function useTabRestore(deps: TabRestoreDeps) {
  const { pages, view, doc, tabsStateRef, applyTabs, openPage } = deps;
  const restoredTabsRef = useRef(false);
  useEffect(() => {
    if (!pages.length) return;
    const prev = tabsStateRef.current;
    // Только что созданная страница ещё может отсутствовать в списке до сохранения —
    // не убираем её вкладку при сверке.
    const known =
      view === 'editor' && !pages.some((p) => keyOf(p) === keyOf(doc.page))
        ? [...pages, doc.page]
        : pages;
    const next = reconcileTabs(prev, known);
    if (next !== prev) applyTabs(next);
    if (!restoredTabsRef.current) {
      restoredTabsRef.current = true;
      if (next.active && view === 'start') {
        const page = pages.find((p) => keyOf(p) === next.active || p.id === next.active);
        if (page) openPage(page, { keepTabs: true });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);
}

export interface TabTitleDeps {
  view: 'start' | 'editor';
  doc: DocState;
  tabsStateRef: { current: TabsState };
  applyTabs: (next: TabsState) => void;
}

/** Заголовок активной вкладки следует за заголовком открытой страницы. */
export function useTabTitleSync(deps: TabTitleDeps) {
  const { view, doc, tabsStateRef, applyTabs } = deps;
  useEffect(() => {
    if (view !== 'editor') return;
    const key = keyOf(doc.page);
    const tab = getTab(tabsStateRef.current, key);
    const title = (doc.page.title || '').trim() || tr("Без названия");
    if (tab && tab.title !== title) {
      applyTabs(updateTab(tabsStateRef.current, key, { title }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, doc.page]);
}
