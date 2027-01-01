import { useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Page } from '../core/types';
import { keyOf, shortDate, sortPages, type SortMode } from '../core/pages';

export interface SidebarProps {
  pages: Page[];
  currentId?: string;
  mode: 'tree' | 'library';
  onModeChange: (m: 'tree' | 'library') => void;
  recent: string[];
  sortMode: SortMode;
  onSortChange: (m: SortMode) => void;
  onOpen: (p: Page) => void;
  onNew: () => void;
  onPageMenu: (x: number, y: number, p: Page) => void;
  onCollapse: () => void;
  onDropPage?: (dragKey: string, targetKey: string | null) => void;
}

export function Sidebar({
  pages,
  currentId,
  mode,
  onModeChange,
  recent,
  sortMode,
  onSortChange,
  onOpen,
  onNew,
  onPageMenu,
  onCollapse,
  onDropPage,
}: SidebarProps) {
  const [filter, setFilter] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);

  const f = filter.trim().toLowerCase();
  const matches = (p: Page) =>
    !f ||
    (p.title ?? '').toLowerCase().includes(f) ||
    (p.tags ?? []).some((t) => t.toLowerCase().includes(f));

  const pinned = sortPages(
    pages.filter((p) => p.pinned && matches(p)),
    sortMode,
  );
  const byKey = new Map(pages.map((p) => [keyOf(p), p]));
  const recentPages = recent
    .map((k) => byKey.get(k))
    .filter((p): p is Page => !!p && matches(p));

  const allSorted = sortPages(pages.filter(matches), sortMode);
  const allTags = [...new Set(pages.flatMap((p) => p.tags ?? []))].sort((a, b) =>
    a.localeCompare(b, 'ru'),
  );

  const keys = new Set(pages.map(keyOf));
  const roots = allSorted.filter((p) => !p.parent || !keys.has(p.parent));

  const toggleNode = (k: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const openMenu = (
    e: { clientX: number; clientY: number; preventDefault: () => void },
    p: Page,
  ) => {
    e.preventDefault();
    onPageMenu(e.clientX, e.clientY, p);
  };

  const renderBranch = (p: Page, depth: number) => {
    const k = keyOf(p);
    const children = allSorted.filter((c) => (c.parent ?? '') === k);
    const hasChildren = children.length > 0;
    const isCollapsed = collapsed.has(k);
    const rowClass = [
      'tree__row',
      currentId === k ? 'is-active' : '',
      dropKey === k ? 'is-drop' : '',
    ]
      .filter(Boolean)
      .join(' ');

    // Drag-and-drop включается только при переданном onDropPage.
    const dragProps: JSX.HTMLAttributes<HTMLDivElement> = onDropPage
      ? {
          draggable: true,
          onDragStart: (e: JSX.TargetedDragEvent<HTMLDivElement>) => {
            e.stopPropagation();
            setDragKey(k);
            setDropKey(null);
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', k);
            }
          },
          onDragEnd: () => {
            setDragKey(null);
            setDropKey(null);
          },
          onDragOver: (e: JSX.TargetedDragEvent<HTMLDivElement>) => {
            if (dragKey && dragKey !== k) {
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
              if (dropKey !== k) setDropKey(k);
            }
          },
          onDragLeave: (e: JSX.TargetedDragEvent<HTMLDivElement>) => {
            const to = e.relatedTarget as Node | null;
            if (to && e.currentTarget.contains(to)) return;
            if (dropKey === k) setDropKey(null);
          },
          onDrop: (e: JSX.TargetedDragEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            const src = e.dataTransfer?.getData('text/plain') || dragKey;
            setDragKey(null);
            setDropKey(null);
            if (src && src !== k) onDropPage(src, k);
          },
        }
      : {};

    return (
      <li key={k} class="tree__node">
        <div
          class={rowClass}
          style={{ paddingLeft: `${4 + depth * 14}px` }}
          {...dragProps}
        >
          <button
            type="button"
            class={hasChildren ? 'tree__chev' : 'tree__chev is-empty'}
            aria-label={isCollapsed ? 'Развернуть' : 'Свернуть'}
            tabIndex={hasChildren ? 0 : -1}
            onClick={() => hasChildren && toggleNode(k)}
          >
            {hasChildren && (
              <span class={isCollapsed ? 'tree__chev-icon' : 'tree__chev-icon is-open'}>▸</span>
            )}
          </button>
          <button
            type="button"
            class="tree__label"
            title={p.title || 'Без названия'}
            draggable={onDropPage ? true : undefined}
            onClick={() => onOpen(p)}
            onContextMenu={(e) => openMenu(e, p)}
          >
            {p.pinned && <span class="tree__pin">★</span>}
            <span class="tree__title">{p.title || 'Без названия'}</span>
          </button>
        </div>
        {hasChildren && !isCollapsed && (
          <ul class="tree__list">{children.map((c) => renderBranch(c, depth + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <aside class="sidebar" aria-label="Навигация">
      <div class="sidebar__head">
        <span class="sidebar__title">Страницы</span>
        <span class="sidebar__head-actions">
          <button type="button" class="sidebar__new" onClick={onNew} title="Новая страница">
            ＋
          </button>
          <button
            type="button"
            class="sidebar__collapse"
            onClick={onCollapse}
            title="Свернуть панель"
            aria-label="Свернуть панель"
          >
            ‹
          </button>
        </span>
      </div>

      <div class="sidebar__modes" role="group" aria-label="Режим навигации" data-mode={mode}>
        <span class="sidebar__modes-thumb" aria-hidden="true" />
        <button
          type="button"
          class={mode === 'tree' ? 'sidebar__mode is-active' : 'sidebar__mode'}
          aria-pressed={mode === 'tree'}
          onClick={() => onModeChange('tree')}
        >
          Дерево
        </button>
        <button
          type="button"
          class={mode === 'library' ? 'sidebar__mode is-active' : 'sidebar__mode'}
          aria-pressed={mode === 'library'}
          onClick={() => onModeChange('library')}
        >
          Библиотека
        </button>
      </div>

      {mode === 'library' && (
        <>
          <input
            class="sidebar__filter"
            placeholder="Фильтр: название или тег…"
            value={filter}
            onInput={(e) => setFilter(e.currentTarget.value)}
          />
          <label class="sidebar__sort">
            <span>Сортировка</span>
            <select
              value={sortMode}
              onChange={(e) => onSortChange(e.currentTarget.value as SortMode)}
            >
              <option value="title">По названию</option>
              <option value="edited">По изменению</option>
              <option value="created">По созданию</option>
            </select>
          </label>
          {allTags.length > 0 && (
            <div class="sidebar__tags">
              {allTags.map((t) => (
                <button
                  type="button"
                  key={t}
                  class={filter === t ? 'tag-chip is-active' : 'tag-chip'}
                  onClick={() => setFilter(filter === t ? '' : t)}
                >
                  #{t}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {pinned.length > 0 && (
        <section class="sidebar__section">
          <h3 class="sidebar__h">Избранные</h3>
          <ul class="side__list">
            {pinned.map((p) => (
              <li key={keyOf(p)} class="side__item">
                <button
                  type="button"
                  class={currentId === keyOf(p) ? 'side__link is-active' : 'side__link'}
                  onClick={() => onOpen(p)}
                  onContextMenu={(e) => openMenu(e, p)}
                >
                  ★ {p.title || 'Без названия'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recentPages.length > 0 && (
        <section class="sidebar__section">
          <h3 class="sidebar__h">Недавние</h3>
          <ul class="side__list">
            {recentPages.map((p) => (
              <li key={keyOf(p)} class="side__item">
                <button
                  type="button"
                  class={currentId === keyOf(p) ? 'side__link is-active' : 'side__link'}
                  onClick={() => onOpen(p)}
                  onContextMenu={(e) => openMenu(e, p)}
                >
                  {p.title || 'Без названия'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section class="sidebar__section">
        <h3 class="sidebar__h">{mode === 'tree' ? 'Дерево' : 'Все страницы'}</h3>
        {allSorted.length === 0 ? (
          <p class="sidebar__empty">Пусто</p>
        ) : mode === 'tree' ? (
          <ul
            class={dragKey !== null ? 'tree__list is-droptarget' : 'tree__list'}
            onDragOver={
              onDropPage
                ? (e: JSX.TargetedDragEvent<HTMLUListElement>) => {
                    if (dragKey) {
                      e.preventDefault();
                      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                    }
                  }
                : undefined
            }
            onDrop={
              onDropPage
                ? (e: JSX.TargetedDragEvent<HTMLUListElement>) => {
                    e.preventDefault();
                    const src = e.dataTransfer?.getData('text/plain') || dragKey;
                    setDragKey(null);
                    setDropKey(null);
                    if (src) onDropPage(src, null);
                  }
                : undefined
            }
          >
            {roots.map((p) => renderBranch(p, 0))}
          </ul>
        ) : (
          <ul class="side__list">
            {allSorted.map((p) => (
              <li key={keyOf(p)} class="side__item">
                <button
                  type="button"
                  class={currentId === keyOf(p) ? 'side__link is-active' : 'side__link'}
                  onClick={() => onOpen(p)}
                  onContextMenu={(e) => openMenu(e, p)}
                >
                  <span class="side__link-title">
                    {p.pinned ? '★ ' : ''}
                    {p.title || 'Без названия'}
                  </span>
                  <span class="side__meta">{shortDate(p.edited)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
