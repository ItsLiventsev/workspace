import { createPage } from '../../core/blocks';
import { newId } from '../../core/ids';
import { tr } from '../../core/i18n';
import type { Page } from '../../core/types';
import type { ToastKind } from '../../core/toasts';
import type { Store } from '../../core/store';
import { baseFilesFromDump } from '../../core/baseEmbed';
import { maybeSnapshot, type Snapshot } from '../../core/snapshots';
import { parsePage, serializePage } from '../../core/md';
import { downloadText, downloadVaultZip } from '../../core/export';
import { exportStandaloneHtml } from '../../core/standalone';
import { keyOf } from '../../core/pages';
import { findPageByTitle } from '../../core/wiki';
import { reanchorComments } from '../../core/comments';
import { renameTabKey, tabIndex, updateTab, type TabsState } from '../../core/tabs';
import { trashAfterDelete } from '../../core/toolsUi';
import type { TrashEntry } from '../../core/trash';
import type { DialogOptions } from '../Dialog';
import type { DocState } from './prefs';
import type { OpenPageOptions } from './navigation';
import { pushHistory, redo, undo } from '../../core/history';

export interface PageActionsDeps {
  storeRef: { current: Store | null }; pages: Page[];
  view: 'start' | 'editor'; doc: DocState;
  pagesRef: { current: Page[] }; tabsStateRef: { current: TabsState };
  setDoc: (doc: DocState | ((prev: DocState) => DocState)) => void;
  setPages: (pages: Page[]) => void;
  setBaseFiles: (files: Record<string, string>) => void;
  setSaveState: (state: 'saved' | 'saving' | 'error') => void;
  setView: (view: 'start' | 'editor') => void;
  setMoveTarget: (page: Page | null) => void;
  setToolsOpen: (open: boolean) => void;
  notify: (text: string, kind?: ToastKind) => void;
  askDialog: (opts: DialogOptions) => Promise<{ value: string; input?: string } | null>;
  updateTrash: (next: TrashEntry[]) => void; trashEntries: TrashEntry[];
  openPage: (p: Page, opts?: OpenPageOptions) => void;
  applyTabs: (next: TabsState) => void;
}

export function createPageActions(deps: PageActionsDeps) {
  const reloadPages = async (): Promise<Page[]> => {
    const store = deps.storeRef.current!;
    const list = await store.listPages();
    deps.setPages(list);
    try {
      deps.setBaseFiles(baseFilesFromDump(await store.dump()));
    } catch {
      /* ignore */
    }
    return list;
  };

  const persist = async (p: Page) => {
    const store = deps.storeRef.current!;
    deps.setSaveState('saving');
    try {
      const saved = await store.savePage(p);
      if (saved.fileName) {
        maybeSnapshot(saved.fileName, serializePage({ ...p, fileName: saved.fileName }));
      }
      // У только что созданной страницы появляется fileName — обновляем ключ вкладки.
      if (keyOf(saved) !== keyOf(p)) {
        deps.applyTabs(renameTabKey(deps.tabsStateRef.current, keyOf(p), keyOf(saved)));
      }
      deps.setDoc((s) => {
        if (s.page.id !== p.id || !saved.fileName) return s;
        if (s.page.fileName === saved.fileName) return s;
        return { ...s, page: { ...s.page, fileName: saved.fileName } };
      });
      await reloadPages();
      deps.applyTabs(updateTab(deps.tabsStateRef.current, keyOf(saved), { dirty: false }));
      deps.setSaveState('saved');
    } catch {
      deps.setSaveState('error');
    }
  };

  const applyPage = (next: Page) => {
    // Переякориваем цитаты комментариев при правке текста, но без «усечения»
    // по сохранившимся словам: при посимвольном вводе цитата может временно не
    // находиться, и приближённый поиск обрезал бы её. Приближённое переякоривание
    // выполняется один раз при открытии страницы (openPage).
    const fixed = reanchorComments(next, { approximate: false });
    const stamped: Page = { ...fixed, edited: new Date().toISOString() };
    const key = keyOf(stamped);
    if (tabIndex(deps.tabsStateRef.current, key) >= 0) {
      deps.applyTabs(updateTab(deps.tabsStateRef.current, key, { dirty: true }));
    }
    deps.setDoc((s) => ({ page: stamped, history: pushHistory(s.history, stamped) }));
    void persist(stamped);
  };

  const undoOnce = () => {
    deps.setDoc((s) => {
      const h = undo(s.history);
      if (h === s.history) return s;
      const p = h.stack[h.index];
      queueMicrotask(() => void persist(p));
      return { page: p, history: h };
    });
  };

  const redoOnce = () => {
    deps.setDoc((s) => {
      const h = redo(s.history);
      if (h === s.history) return s;
      const p = h.stack[h.index];
      queueMicrotask(() => void persist(p));
      return { page: p, history: h };
    });
  };

  /** Переход по wiki-ссылке [[…]]: открыть существующую или создать новую страницу. */
  const openWiki = async (title: string) => {
    const found = findPageByTitle(deps.pages, title);
    if (found) {
      deps.openPage(found);
      return;
    }
    const now = new Date().toISOString();
    const p = createPage(title.trim() || tr("Без названия"));
    p.created = now;
    p.edited = now;
    const saved = await deps.storeRef.current!.savePage(p);
    await reloadPages();
    deps.openPage(saved);
    deps.notify(tr("Создана страница «{0}» по ссылке", p.title || tr("Без названия")), 'success');
  };

  // ——— Операции над страницами (контекстное меню) ———

  const createChild = async (parent: Page) => {
    const child = createPage();
    child.parent = keyOf(parent);
    const saved = await deps.storeRef.current!.savePage(child);
    await reloadPages();
    deps.openPage(saved);
    deps.notify(tr("Создана подстраница"), 'success');
  };

  const renamePage = async (p: Page) => {
    const res = await deps.askDialog({
      title: tr("Переименовать страницу"),
      input: { label: tr("Новое название"), initial: p.title, placeholder: tr("Название страницы") },
      actions: [
        { label: tr("Сохранить"), kind: 'primary', value: 'ok' },
        { label: tr("Отмена"), value: 'cancel' },
      ],
    });
    if (!res || res.value !== 'ok') return;
    const t = (res.input ?? '').trim() || tr("Без названия");
    if (t === (p.title || '')) return;
    await deps.storeRef.current!.savePage({ ...p, title: t, edited: new Date().toISOString() });
    await reloadPages();
    if (deps.view === 'editor' && keyOf(deps.doc.page) === keyOf(p)) {
      deps.setDoc((s) => ({ ...s, page: { ...s.page, title: t } }));
    }
    deps.notify(tr("Страница переименована"), 'success');
  };

  const togglePinPage = async (p: Page) => {
    const pinned = !p.pinned;
    await deps.storeRef.current!.savePage({ ...p, pinned });
    await reloadPages();
    if (deps.view === 'editor' && keyOf(deps.doc.page) === keyOf(p)) {
      deps.setDoc((s) => ({ ...s, page: { ...s.page, pinned } }));
    }
    deps.notify(pinned ? tr("Добавлено в избранное") : tr("Убрано из избранного"));
  };

  const movePage = async (p: Page, parentKey: string | null) => {
    await deps.storeRef.current!.savePage({
      ...p,
      parent: parentKey ?? '',
      edited: new Date().toISOString(),
    });
    await reloadPages();
    if (deps.view === 'editor' && keyOf(deps.doc.page) === keyOf(p)) {
      deps.setDoc((s) => ({ ...s, page: { ...s.page, parent: parentKey ?? '' } }));
    }
    deps.setMoveTarget(null);
    deps.notify(tr("Страница перемещена"), 'success');
  };

  const deletePage = async (p: Page) => {
    const title = p.title || tr("Без названия");
    const res = await deps.askDialog({
      title: tr("Удалить страницу"),
      message: tr("Удалить страницу «{0}»? Действие нельзя отменить.", title),
      actions: [
        { label: tr("Удалить"), kind: 'danger', value: 'delete' },
        { label: tr("Отмена"), value: 'cancel' },
      ],
    });
    if (!res || res.value !== 'delete') return;
    try {
      deps.updateTrash(trashAfterDelete(deps.trashEntries, p));
    } catch {
      /* снимок для корзины не критичен для самого удаления */
    }
    await deps.storeRef.current!.deletePage(p);
    await reloadPages();
    if (deps.view === 'editor' && keyOf(deps.doc.page) === keyOf(p)) deps.setView('start');
    deps.notify(tr("Страница удалена — её можно восстановить в «Инструментах → Корзина»"));
  };

  const duplicatePage = async (p: Page) => {
    const now = new Date().toISOString();
    const copy: Page = {
      ...p,
      id: newId('p'),
      fileName: undefined,
      title: tr("{0} (копия)", p.title || tr("Без названия")),
      pinned: false,
      created: now,
      edited: now,
      blocks: p.blocks.map((b) => ({
        ...b,
        id: newId(),
        ...(b.type === 'canvas' ? { sketchFile: undefined } : {}),
      })),
    };
    const saved = await deps.storeRef.current!.savePage(copy);
    await reloadPages();
    deps.openPage(saved);
    deps.notify(tr("Создана копия страницы"), 'success');
  };

  /** Устанавливает эмодзи или встроенную иконку странице из контекстного меню/пикера. */
  const updatePageIcon = async (p: Page, icon: string | undefined, color?: string) => {
    const next: Page = {
      ...p,
      icon: icon ?? '',
      iconColor: color ?? '',
    };
    const saved = await deps.storeRef.current!.savePage(next);
    await reloadPages();
    if (deps.view === 'editor' && keyOf(deps.doc.page) === keyOf(p)) {
      deps.setDoc((s) => ({
        ...s,
        page: { ...s.page, icon: saved.icon ?? '', iconColor: saved.iconColor ?? '' },
      }));
    }
    deps.notify(tr("Иконка страницы обновлена"), 'success');
  };

  const restoreSnapshot = (snap: Snapshot) => {
    const p = parsePage(snap.md, deps.doc.page.id);
    p.fileName = deps.doc.page.fileName;
    applyPage(p);
  };

  const exportZip = async () => {
    const store = deps.storeRef.current!;
    const files = await store.dump();
    downloadVaultZip(files);
  };

  const exportStandaloneSite = () => {
    const html = exportStandaloneHtml(deps.pages, { title: 'itsnotes' });
    downloadText(html, 'itsnotes-site.html', 'text/html;charset=utf-8');
    deps.notify(tr("HTML-сайт сохранён"), 'success');
  };

  /** Сохраняет новую страницу из диалога «Инструменты», обновляет список и открывает её. */
  const createPageFromUi = async (page: Page): Promise<Page> => {
    const nowIso = new Date().toISOString();
    const saved = await deps.storeRef.current!.savePage({
      ...page,
      created: page.created ?? nowIso,
      edited: nowIso,
    });
    await reloadPages();
    deps.openPage(saved);
    return saved;
  };

  const openPageById = (pageId: string) => {
    const page = deps.pagesRef.current.find(
      (p) => p.id === pageId || p.fileName === pageId || keyOf(p) === pageId,
    );
    if (!page) {
      deps.notify(tr("Страница напоминания не найдена"), 'error');
      return;
    }
    deps.setToolsOpen(false);
    deps.openPage(page);
  };

  const importClippedPage = async (page: Page) => {
    const now = new Date().toISOString();
    const next: Page = { ...page, created: page.created ?? now, edited: now };
    try {
      const saved = await deps.storeRef.current!.savePage(next);
      await reloadPages();
      deps.openPage(saved);
      deps.notify(tr("Страница из веб-клипера создана"), 'success');
    } catch (e) {
      deps.notify(tr("Не удалось сохранить страницу: {0}", e instanceof Error ? e.message : String(e)), 'error');
    }
  };

  return {
    reloadPages, persist, applyPage, undoOnce, redoOnce, openWiki, createChild, renamePage,
    togglePinPage, movePage, deletePage, duplicatePage, updatePageIcon, restoreSnapshot,
    exportZip, exportStandaloneSite, createPageFromUi, openPageById, importClippedPage,
  };
}
