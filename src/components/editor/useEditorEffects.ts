import { useEffect } from 'preact/hooks';
import type { Block, Page } from '../../core/types';
import {
  EMPTY_SELECTION,
  selectAll,
  selectSingle,
  type SelectionState,
} from '../../core/blockselection';
import {
  findBlockElement,
  placeCaret,
  placeCaretAtOffset,
  quoteRangeInElement,
  type PendingFocus,
  type SuggestState,
} from './editorDom';
import { FALLBACK_VIEWPORT_HEIGHT } from '../../core/blockVirtual';
import type { MenuState } from './editorDom';

export function useFindShortcut(setFindOpen: (open: boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export interface PendingFocusDeps {
  pending: PendingFocus;
  setPending: (pending: PendingFocus) => void;
  blocksRef: { current: HTMLDivElement | null };
  blocks: Block[];
  page: Page;
  virtualActive: boolean;
  virtWindowStart: number;
  virtWindowEnd: number;
}

export function usePendingFocusEffect(deps: PendingFocusDeps) {
  const { pending, setPending, blocksRef, blocks, page, virtualActive, virtWindowStart, virtWindowEnd } = deps;
  useEffect(() => {
    if (!pending) return;
    const el =
      findBlockElement(
        blocksRef.current ?? document,
        pending.id,
        true,
      ) ??
      document.querySelector<HTMLElement>(`.block__text[data-block-id="${pending.id}"]`) ??
      document.querySelector<HTMLElement>(`[data-block-id="${pending.id}"]`);
    if (el) {
      el.focus();
      if (typeof pending.offset === 'number') placeCaretAtOffset(el, pending.offset);
      else placeCaret(el, pending.at === 'end');
      setPending(null);
      return;
    }
    // Виртуализация: блок ещё вне окна рендера — окно расширено через include,
    // дождёмся следующего рендера и не теряем намерение сфокусироваться.
    if (virtualActive && blocks.some((b) => b.id === pending.id)) return;
    setPending(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, page, virtualActive, virtWindowStart, virtWindowEnd]);
}

export interface VirtualScrollDeps {
  virtualActive: boolean;
  blocksRef: { current: HTMLDivElement | null };
  setVirtScroll: (
    updater: { scrollTop: number; viewportHeight: number } | ((prev: { scrollTop: number; viewportHeight: number }) => { scrollTop: number; viewportHeight: number }),
  ) => void;
  pageId: string;
}

export function useVirtualScrollListener(deps: VirtualScrollDeps) {
  const { virtualActive, blocksRef, setVirtScroll, pageId } = deps;
  // Виртуализация: слушаем прокрутку ближайшего скролл-контейнера и resize.
  useEffect(() => {
    if (!virtualActive) return;
    const root = blocksRef.current;
    if (!root) return;
    let scroller: HTMLElement | null = root.closest<HTMLElement>('.workspace__main');
    if (!scroller) {
      let cur: HTMLElement | null = root.parentElement;
      while (cur && cur !== document.body) {
        const oy = window.getComputedStyle(cur).overflowY;
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
          scroller = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    const target: HTMLElement | Window = scroller ?? window;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = scroller;
      if (el && !el.isConnected) return;
      if (el) {
        const rootRect = root.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const offset = rootRect.top - elRect.top + el.scrollTop;
        const top = Math.max(0, el.scrollTop - offset);
        const vh = el.clientHeight || window.innerHeight || FALLBACK_VIEWPORT_HEIGHT;
        setVirtScroll((prev) =>
          Math.abs(prev.scrollTop - top) < 0.5 && prev.viewportHeight === vh
            ? prev
            : { scrollTop: top, viewportHeight: vh },
        );
      } else {
        const rootRect = root.getBoundingClientRect();
        const top = Math.max(0, -rootRect.top);
        const vh = window.innerHeight || FALLBACK_VIEWPORT_HEIGHT;
        setVirtScroll((prev) =>
          Math.abs(prev.scrollTop - top) < 0.5 && prev.viewportHeight === vh
            ? prev
            : { scrollTop: top, viewportHeight: vh },
        );
      }
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    target.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro) {
      if (scroller) ro.observe(scroller);
      ro.observe(root);
    }
    return () => {
      target.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [virtualActive, pageId]);
}

export interface VirtualMeasureDeps {
  virtualActive: boolean;
  blocksRef: { current: HTMLDivElement | null };
  measuredHeightsRef: { current: Map<string, number> };
  virtWindowStart: number;
  virtWindowEnd: number;
  blocks: Block[];
  setVirtMeasureVersion: (updater: number | ((v: number) => number)) => void;
  pageId: string;
}

export function useVirtualMeasure(deps: VirtualMeasureDeps) {
  const {
    virtualActive, blocksRef, measuredHeightsRef,
    virtWindowStart, virtWindowEnd, blocks, setVirtMeasureVersion, pageId,
  } = deps;
  // Виртуализация: запоминаем фактические высоты отрисованных блоков.
  useEffect(() => {
    if (!virtualActive) return;
    const root = blocksRef.current;
    if (!root) return;
    const map = measuredHeightsRef.current;
    let changed = false;
    const els = root.querySelectorAll<HTMLElement>('.block[data-block-id]');
    els.forEach((el) => {
      const id = el.getAttribute('data-block-id');
      if (!id) return;
      const h = el.getBoundingClientRect().height;
      if (!(h > 0)) return;
      const prev = map.get(id);
      if (prev === undefined || Math.abs(prev - h) > 1) {
        map.set(id, h);
        changed = true;
      }
    });
    if (changed) setVirtMeasureVersion((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [virtualActive, virtWindowStart, virtWindowEnd, blocks, pageId]);
}

export interface FocusTrackingDeps {
  preview: boolean;
  blocksRef: { current: HTMLDivElement | null };
  pageId: string;
  setFocusedBlockId: (
    updater: string | null | ((prev: string | null) => string | null),
  ) => void;
}

export function useFocusedBlockTracking(deps: FocusTrackingDeps) {
  const { preview, blocksRef, pageId, setFocusedBlockId } = deps;
  // WYSIWYG: отслеживаем, какой текстовый блок сейчас в фокусе.
  useEffect(() => {
    if (preview) return;
    const root = blocksRef.current;
    if (!root) return;
    const blockIdOf = (node: EventTarget | null): string | null => {
      const el = node as HTMLElement | null;
      const editable = el?.closest?.('.block__text[data-block-id]') as HTMLElement | null;
      return editable ? editable.getAttribute('data-block-id') : null;
    };
    const onFocusIn = (e: FocusEvent) => {
      setFocusedBlockId(blockIdOf(e.target));
    };
    const onFocusOut = (e: FocusEvent) => {
      const cur = blockIdOf(e.target);
      if (!cur) return;
      const next = blockIdOf(e.relatedTarget);
      setFocusedBlockId((prev) => (prev === cur ? next : prev));
    };
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    return () => {
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, pageId]);
}

export function useResetFocusOnPreview(
  preview: boolean,
  setFocusedBlockId: (value: string | null) => void,
) {
  // WYSIWYG: при смене страницы/предпросмотра сбрасываем фокус.
  useEffect(() => {
    if (preview) setFocusedBlockId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);
}

export interface CommentHighlightsDeps {
  comments: NonNullable<Page['comments']>;
  pageBlocks: Block[];
  activeCommentId: string | null;
  preview: boolean;
  blocksRef: { current: HTMLDivElement | null };
  previewRef: { current: HTMLDivElement | null };
}

export function useCommentHighlights(deps: CommentHighlightsDeps) {
  const { comments, pageBlocks, activeCommentId, preview, blocksRef, previewRef } = deps;
  // Подсветка цитат комментариев (CSS Custom Highlight API) — в редакторе и просмотре.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const registry = (
        CSS as unknown as {
          highlights?: { set: (name: string, h: unknown) => void; delete: (name: string) => void };
        }
      ).highlights;
      const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown })
        .Highlight;
      if (!registry || typeof HighlightCtor !== 'function') return;
      const root = preview ? previewRef.current : blocksRef.current;
      const regular = new HighlightCtor();
      const active = new HighlightCtor();
      if (root) {
        for (const c of comments) {
          if (c.resolved) continue;
          const blockEl = findBlockElement(root, c.blockId, !preview);
          if (!blockEl) continue;
          const r = quoteRangeInElement(blockEl, c.quote);
          if (!r) continue;
          const target = (c.id === activeCommentId ? active : regular) as unknown as {
            add: (r: Range) => void;
          };
          target.add(r);
        }
      }
      const sz = (h: unknown) => {
        const o = h as { size?: number; length?: number };
        return o.size ?? o.length ?? 0;
      };
      if (sz(regular) > 0) registry.set('its-comment', regular);
      else registry.delete('its-comment');
      if (sz(active) > 0) registry.set('its-comment-active', active);
      else registry.delete('its-comment-active');
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments, pageBlocks, activeCommentId, preview]);

  useEffect(
    () => () => {
      const registry = (
        CSS as unknown as {
          highlights?: { delete: (name: string) => void };
        }
      ).highlights;
      registry?.delete('its-comment');
      registry?.delete('its-comment-active');
    },
    [],
  );
}

export interface BlockSelectionKeysDeps {
  blockSelection: SelectionState;
  blocks: Block[];
  clipBlocks: Block[];
  page: Page;
  zoomedId: string | null;
  pastePlainRef: { current: boolean };
  setBlockSel: (updater: SelectionState | ((prev: SelectionState) => SelectionState)) => void;
  extendBlockSelection: (dir: 1 | -1) => void;
  moveBlockSelection: (dir: 'up' | 'down') => void;
  copyBlockSelection: () => Block[];
  cutBlockSelection: () => void;
  pasteBlockClipboard: () => boolean;
  requestBlockDelete: (ids: string[]) => void;
}

export function useBlockSelectionKeys(deps: BlockSelectionKeysDeps) {
  const {
    blockSelection, blocks, clipBlocks, page, zoomedId, pastePlainRef,
    setBlockSel, extendBlockSelection, moveBlockSelection,
    copyBlockSelection, cutBlockSelection, pasteBlockClipboard, requestBlockDelete,
  } = deps;
  // Клавиатура в режиме мультивыбора блоков (работает и когда фокус вне contenteditable).
  useEffect(() => {
    if (!blockSelection.ids.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest && target.closest('input, textarea, select')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape' && !mod) {
        e.preventDefault();
        setBlockSel(EMPTY_SELECTION);
        return;
      }
      if (e.shiftKey && !mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        extendBlockSelection(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        moveBlockSelection(e.key === 'ArrowUp' ? 'up' : 'down');
        return;
      }
      if (mod && key === 'a' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setBlockSel(zoomedId ? selectSingle(blocks, zoomedId) : selectAll(blocks));
        return;
      }
      if (mod && key === 'v' && e.shiftKey) {
        pastePlainRef.current = true;
        window.setTimeout(() => {
          pastePlainRef.current = false;
        }, 800);
        return;
      }

      const textSel = window.getSelection();
      const inEditable = !!target?.closest?.('.block__text');
      const hasTextSelection =
        !!textSel && !textSel.isCollapsed && textSel.toString().length > 0 && inEditable;

      if (mod && key === 'c' && !e.shiftKey) {
        if (hasTextSelection) return;
        e.preventDefault();
        copyBlockSelection();
        return;
      }
      if (mod && key === 'x' && !e.shiftKey) {
        if (hasTextSelection) return;
        e.preventDefault();
        cutBlockSelection();
        return;
      }
      if (mod && key === 'v' && !e.shiftKey) {
        if (!clipBlocks.length) return;
        e.preventDefault();
        pasteBlockClipboard();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !mod && !e.altKey) {
        if (hasTextSelection) return;
        e.preventDefault();
        requestBlockDelete(blockSelection.ids);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockSelection, blocks, clipBlocks, page, zoomedId]);
}

export interface EditorEscapeDeps {
  linkOpen: boolean;
  composer: unknown;
  findOpen: boolean;
  colorPicker: unknown;
  blockMenu: unknown;
  refPicker: unknown;
  sel: unknown;
  menu: MenuState;
  suggest: SuggestState | null;
  tagOpen: boolean;
  blockSelection: SelectionState;
  setLinkOpen: (open: boolean) => void;
  setComposer: (v: null) => void;
  setFindOpen: (open: boolean) => void;
  setColorPicker: (v: null) => void;
  setBlockMenu: (v: null) => void;
  setRefPicker: (v: null) => void;
  setSel: (v: null) => void;
  setMenu: (v: null) => void;
  setSuggest: (v: null) => void;
  setTagOpen: (open: boolean) => void;
  setBlockSel: (sel: SelectionState) => void;
}

export function useEditorEscape(deps: EditorEscapeDeps) {
  const {
    linkOpen, composer, findOpen, colorPicker, blockMenu, refPicker, sel, menu, suggest, tagOpen, blockSelection,
    setLinkOpen, setComposer, setFindOpen, setColorPicker, setBlockMenu, setRefPicker, setSel, setMenu, setSuggest,
    setTagOpen, setBlockSel,
  } = deps;
  // Esc закрывает верхний открытый слой редактора (попапы, меню, выделение, поиск).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (linkOpen) {
        e.preventDefault();
        setLinkOpen(false);
        return;
      }
      if (composer) {
        e.preventDefault();
        setComposer(null);
        return;
      }
      if (findOpen) {
        e.preventDefault();
        setFindOpen(false);
        return;
      }
      if (colorPicker) {
        e.preventDefault();
        setColorPicker(null);
        return;
      }
      if (blockMenu) {
        e.preventDefault();
        setBlockMenu(null);
        return;
      }
      if (refPicker) {
        e.preventDefault();
        setRefPicker(null);
        return;
      }
      if (sel) {
        e.preventDefault();
        setSel(null);
        return;
      }
      if (menu) {
        e.preventDefault();
        setMenu(null);
        return;
      }
      if (suggest) {
        e.preventDefault();
        setSuggest(null);
        return;
      }
      if (tagOpen) {
        e.preventDefault();
        setTagOpen(false);
        return;
      }
      if (blockSelection.ids.length > 0) {
        e.preventDefault();
        setBlockSel(EMPTY_SELECTION);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkOpen, composer, findOpen, colorPicker, blockMenu, refPicker, sel, menu, suggest, tagOpen, blockSelection]);
}

export interface ZoomEscapeDeps {
  zoomedId: string | null;
  menu: MenuState;
  suggest: SuggestState | null;
  blockMenu: unknown;
  refPicker: unknown;
  blockSelection: SelectionState;
  setZoomId: (id: string | null) => void;
}

export function useZoomEscape(deps: ZoomEscapeDeps) {
  const { zoomedId, menu, suggest, blockMenu, refPicker, blockSelection, setZoomId } = deps;
  // Выход из zoom блока по Escape (если не открыт попап и не идёт выделение блоков).
  useEffect(() => {
    if (!zoomedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (menu || suggest || blockMenu || refPicker || blockSelection.ids.length > 0) return;
      setZoomId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomedId, menu, suggest, blockMenu, refPicker, blockSelection.ids.length]);
}

export function useScrollTargetEffect(deps: {
  scrollTargetId: string | null;
  setScrollTargetId: (id: string | null) => void;
  virtWindowStart: number;
  virtWindowEnd: number;
}) {
  const { scrollTargetId, setScrollTargetId, virtWindowStart, virtWindowEnd } = deps;
  // Виртуализация: доскролл к блоку, который был вне окна рендера.
  useEffect(() => {
    if (!scrollTargetId) return;
    const el = document.querySelector<HTMLElement>(
      `.blocks [data-block-id="${scrollTargetId}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: 'auto', block: 'center' });
    const timer = window.setTimeout(() => setScrollTargetId(null), 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTargetId, virtWindowStart, virtWindowEnd]);
}

export interface PageResetDeps {
  pageId: string;
  setMenu: (v: null) => void;
  setSuggest: (v: null) => void;
  setBlockMenu: (v: null) => void;
  setSel: (v: null) => void;
  setComposer: (v: null) => void;
  setIconPicker: (v: null) => void;
  setLinkOpen: (open: boolean) => void;
  setLinkUrl: (v: string) => void;
  setTagInput: (v: string) => void;
  setTagOpen: (open: boolean) => void;
  setTagActive: (v: number) => void;
  setBlockSel: (sel: SelectionState) => void;
  setZoomId: (v: null) => void;
  setRefPicker: (v: null) => void;
  setFocusedBlockId: (v: null) => void;
  setScrollTargetId: (v: null) => void;
  measuredHeightsRef: { current: Map<string, number> };
  setVirtScroll: (v: { scrollTop: number; viewportHeight: number }) => void;
  setVirtMeasureVersion: (updater: (v: number) => number) => void;
}

export function usePageReset(deps: PageResetDeps) {
  const {
    pageId, setMenu, setSuggest, setBlockMenu, setSel, setComposer, setIconPicker, setLinkOpen, setLinkUrl,
    setTagInput, setTagOpen, setTagActive, setBlockSel, setZoomId, setRefPicker, setFocusedBlockId,
    setScrollTargetId, measuredHeightsRef, setVirtScroll, setVirtMeasureVersion,
  } = deps;
  // Сброс всплывающих элементов при смене страницы.
  useEffect(() => {
    setMenu(null);
    setSuggest(null);
    setBlockMenu(null);
    setSel(null);
    setComposer(null);
    setIconPicker(null);
    setLinkOpen(false);
    setLinkUrl('');
    setTagInput('');
    setTagOpen(false);
    setTagActive(0);
    setBlockSel(EMPTY_SELECTION);
    setZoomId(null);
    setRefPicker(null);
    setFocusedBlockId(null);
    setScrollTargetId(null);
    measuredHeightsRef.current.clear();
    setVirtScroll({ scrollTop: 0, viewportHeight: 0 });
    setVirtMeasureVersion((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
}
