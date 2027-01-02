/**
 * TabsBar — полоса вкладок открытых страниц (P1-02) с кнопками истории
 * переходов назад/вперёд (P1-03), кнопкой «+» и разделением экрана.
 */
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { Tab } from '../core/tabs';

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

  return (
    <div class="tabsbar" role="tablist" aria-label="Открытые вкладки">
      {(onBack || onForward) && (
        <div class="tabsbar__history">
          <button
            type="button"
            class="tabsbar__btn tabsbar__nav"
            aria-label="Назад (Alt+←)"
            title="Назад (Alt+←)"
            disabled={!canGoBack}
            onClick={() => onBack?.()}
          >
            ←
          </button>
          <button
            type="button"
            class="tabsbar__btn tabsbar__nav"
            aria-label="Вперёд (Alt+→)"
            title="Вперёд (Alt+→)"
            disabled={!canGoForward}
            onClick={() => onForward?.()}
          >
            →
          </button>
        </div>
      )}

      <div class="tabsbar__list">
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
              class={cls}
              role="tab"
              aria-selected={isActive}
              aria-label={tab.title}
              title={`${tab.title}${tab.dirty ? ' • не сохранено' : ''}`}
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
                }
              }}
            >
              {tab.pinned && (
                <span class="tabsbar__pin" aria-hidden="true">
                  ●
                </span>
              )}
              <span class="tabsbar__title">{tab.title}</span>
              {tab.dirty && <span class="tabsbar__dot" aria-label="Не сохранено" />}
              {onSplit && !isActive && (
                <button
                  type="button"
                  class="tabsbar__action"
                  aria-label={isSplit ? 'Убрать разделение' : 'Открыть рядом'}
                  title={isSplit ? 'Убрать разделение' : 'Открыть рядом'}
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
                  aria-label={tab.pinned ? 'Открепить вкладку' : 'Закрепить вкладку'}
                  title={tab.pinned ? 'Открепить вкладку' : 'Закрепить вкладку'}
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
                  aria-label={`Закрыть вкладку ${tab.title}`}
                  title="Закрыть вкладку (Ctrl+W)"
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
        aria-label="Новая вкладка"
        title="Новая страница в новой вкладке"
        onClick={() => onNew()}
      >
        +
      </button>

      {splitKey && onCloseSplit && (
        <button
          type="button"
          class="tabsbar__btn tabsbar__split-off"
          aria-label="Закрыть разделение экрана"
          title="Закрыть разделение экрана"
          onClick={() => onCloseSplit()}
        >
          Снять разделение
        </button>
      )}
    </div>
  );
}

export default TabsBar;
