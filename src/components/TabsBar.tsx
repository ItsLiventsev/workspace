import { tr } from '../core/i18n';
/**
 * TabsBar — полоса вкладок открытых страниц (P1-02) с кнопками истории
 * переходов назад/вперёд (P1-03), кнопкой «+» и разделением экрана.
 */
import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { rovingIndexForKey } from '../core/a11y';
import type { Tab } from '../core/tabs';
import {
  FLIP_EASING,
  flipRects,
  makeFlipDelta,
  measureRect,
  playFlip,
  type FlipController,
  type FlipTarget,
  type MotionRect,
} from '../core/motion';

/** Длительность FLIP-анимации вкладок (перестановка/появление), мс. */
const TAB_FLIP_MS = 180;
/** Дельта «появления» новой вкладки: лёгкий подъём и масштаб. */
const TAB_ENTER_DELTA = makeFlipDelta({ dy: 6, sx: 0.94, sy: 0.94 });

export interface TabsBarProps {
  tabs: Tab[];
  active: string | null;
  splitKey?: string | null;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  onActivate: (key: string) => void;
  onClose: (key: string) => void;
  onNew: () => void;
  /** Разделить/снять разделение для вкладки (если не задано — кнопка не показывается). */
  onSplit?: (key: string) => void;
  onCloseSplit?: () => void;
  onTogglePin?: (key: string) => void;
  onReorder?: (fromKey: string, toKey: string) => void;
}

export function TabsBar({
  tabs,
  active,
  splitKey,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  onActivate,
  onClose,
  onNew,
  onSplit,
  onCloseSplit,
  onTogglePin,
  onReorder,
}: TabsBarProps): JSX.Element {
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  // ——— FLIP: перестановка и появление вкладок ———
  const listRef = useRef<HTMLDivElement | null>(null);
  const rectsRef = useRef<Map<string, MotionRect>>(new Map());
  const orderRef = useRef<string>('');
  const firstRef = useRef<boolean>(true);
  const flipRef = useRef<FlipController | null>(null);
  // Анимация запускается только при смене порядка/набора ключей, а не при
  // переключении активной вкладки или правке заголовка.
  const orderKey = tabs.map((t) => t.key).join('\u0000');

  useLayoutEffect(() => {
    const orderChanged = orderRef.current !== orderKey;
    const running = flipRef.current;
    if (running && !orderChanged) {
      // Не мешаем идущей анимации и не меряем прямоугольники, искажённые transform.
      return;
    }
    if (running) {
      running.cancel();
      flipRef.current = null;
    }

    const list = listRef.current;
    const after = new Map<string, MotionRect>();
    const elements = new Map<string, HTMLElement>();
    if (list) {
      const nodes = list.querySelectorAll<HTMLElement>('[data-tab-key]');
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        const key = el.dataset.tabKey;
        if (!key) continue;
        elements.set(key, el);
        const r = measureRect(el);
        if (r) after.set(key, r);
      }
    }

    const prev = rectsRef.current;
    rectsRef.current = after;
    orderRef.current = orderKey;

    // На первом монтировании только запоминаем позиции — без анимации.
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    if (!orderChanged) return;

    const targets: FlipTarget[] = [];
    for (const [key, el] of elements) {
      const afterRect = after.get(key);
      if (!afterRect) continue;
      const beforeRect = prev.get(key);
      const delta = beforeRect ? flipRects(beforeRect, afterRect) : TAB_ENTER_DELTA;
      if (delta && delta.changed) targets.push({ el, delta });
    }
    if (targets.length === 0) return;

    const controller = playFlip(targets, { durationMs: TAB_FLIP_MS, easing: FLIP_EASING });
    if (!controller.animated) return;
    flipRef.current = controller;
    void controller.finished.then(() => {
      if (flipRef.current === controller) flipRef.current = null;
    });
  });

  const handleDragStart = (e: JSX.TargetedDragEvent<HTMLDivElement>, key: string) => {
    setDragKey(key);
    try {
      e.dataTransfer?.setData('text/plain', key);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    } catch {
      /* drag-and-drop может быть недоступен */
    }
  };

  const handleDrop = (e: JSX.TargetedDragEvent<HTMLDivElement>, toKey: string) => {
    e.preventDefault();
    const from = dragKey;
    setDragKey(null);
    setOverKey(null);
    if (from && from !== toKey) onReorder?.(from, toKey);
  };

  const activeTabIdx = tabs.findIndex((tab) => tab.key === active);
  const focusTab = (index: number) => {
    const tab = tabs[index];
    if (!tab) return;
    onActivate(tab.key);
    const nodes = listRef.current?.querySelectorAll<HTMLElement>('[data-tab-key]');
    nodes?.[index]?.focus();
  };

  return (
    <div class="tabsbar" role="tablist" aria-label={tr("Открытые вкладки")}>
      {(onBack || onForward) && (
        <div class="tabsbar__history">
          <button
            type="button"
            class="tabsbar__btn tabsbar__nav"
            aria-label={tr("Назад (Alt+←)")}
            title={tr("Назад (Alt+←)")}
            disabled={!canGoBack}
            onClick={() => onBack?.()}
          >
            ←
          </button>
          <button
            type="button"
            class="tabsbar__btn tabsbar__nav"
            aria-label={tr("Вперёд (Alt+→)")}
            title={tr("Вперёд (Alt+→)")}
            disabled={!canGoForward}
            onClick={() => onForward?.()}
          >
            →
          </button>
        </div>
      )}

      <div class="tabsbar__list" ref={listRef}>
        {tabs.map((tab) => {
          const isActive = tab.key === active;
          const isSplit = splitKey === tab.key;
          const cls = [
            'tabsbar__tab',
            isActive ? 'is-active' : '',
            isSplit ? 'is-split' : '',
            tab.pinned ? 'is-pinned' : '',
            tab.dirty ? 'is-dirty' : '',
            overKey === tab.key && dragKey && dragKey !== tab.key ? 'is-drop-target' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <div
              key={tab.key}
              data-tab-key={tab.key}
              class={cls}
              role="tab"
              aria-selected={isActive}
              aria-label={tab.title}
              title={tab.dirty ? tr("{0} • не сохранено", tab.title) : tab.title}
              tabIndex={isActive ? 0 : -1}
              draggable={Boolean(onReorder)}
              onDragStart={(e) => handleDragStart(e, tab.key)}
              onDragOver={(e) => {
                if (!dragKey) return;
                e.preventDefault();
                if (overKey !== tab.key) setOverKey(tab.key);
              }}
              onDragLeave={() => {
                if (overKey === tab.key) setOverKey(null);
              }}
              onDrop={(e) => handleDrop(e, tab.key)}
              onDragEnd={() => {
                setDragKey(null);
                setOverKey(null);
              }}
              onClick={() => onActivate(tab.key)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  if (!tab.pinned) onClose(tab.key);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onActivate(tab.key);
                  return;
                }
                // APG: стрелки ←→, Home/End перемещают фокус и активируют вкладку.
                const next = rovingIndexForKey(e.key, activeTabIdx, tabs.length, {
                  orientation: 'horizontal',
                  loop: true,
                });
                if (next < 0) return;
                e.preventDefault();
                focusTab(next);
              }}
            >
              {tab.pinned && (
                <span class="tabsbar__pin" aria-hidden="true">
                  ●
                </span>
              )}
              <span class="tabsbar__title">{tab.title}</span>
              {tab.dirty && <span class="tabsbar__dot" aria-label={tr("Не сохранено")} />}
              {onSplit && !isActive && (
                <button
                  type="button"
                  class="tabsbar__action"
                  aria-label={isSplit ? tr("Убрать разделение") : tr("Открыть рядом")}
                  title={isSplit ? tr("Убрать разделение") : tr("Открыть рядом")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSplit(tab.key);
                  }}
                >
                  ◫
                </button>
              )}
              {onTogglePin && (
                <button
                  type="button"
                  class="tabsbar__action tabsbar__pin-btn"
                  aria-label={tab.pinned ? tr("Открепить вкладку") : tr("Закрепить вкладку")}
                  title={tab.pinned ? tr("Открепить вкладку") : tr("Закрепить вкладку")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePin(tab.key);
                  }}
                >
                  ⚲
                </button>
              )}
              {!tab.pinned && (
                <button
                  type="button"
                  class="tabsbar__close"
                  aria-label={tr("Закрыть вкладку {0}", tab.title)}
                  title={tr("Закрыть вкладку (Ctrl+W)")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(tab.key);
                  }}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        class="tabsbar__btn tabsbar__new"
        aria-label={tr("Новая вкладка")}
        title={tr("Новая страница в новой вкладке")}
        onClick={() => onNew()}
      >
        +
      </button>

      {splitKey && onCloseSplit && (
        <button
          type="button"
          class="tabsbar__btn tabsbar__split-off"
          aria-label={tr("Закрыть разделение экрана")}
          title={tr("Закрыть разделение экрана")}
          onClick={() => onCloseSplit()}
        >
          {tr("Снять разделение")} </button>
      )}
    </div>
  );
}

export default TabsBar;
