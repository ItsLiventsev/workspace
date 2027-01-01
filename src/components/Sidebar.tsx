import { useState } from 'preact/hooks';
import type { Page } from '../core/types';

export interface SidebarProps {
  pages: Page[];
  currentId?: string;
  mode: 'tree' | 'library';
  onModeChange: (m: 'tree' | 'library') => void;
  recent: string[];
  onOpen: (p: Page) => void;
  onNew: () => void;
}

const keyOf = (p: Page): string => p.fileName ?? p.id;

export function Sidebar({ pages, currentId, mode, onModeChange, recent, onOpen, onNew }: SidebarProps) {
  const [filter, setFilter] = useState('');
  const f = filter.trim().toLowerCase();
  const matches = (p: Page) =>
    !f ||
    (p.title ?? '').toLowerCase().includes(f) ||
    (p.tags ?? []).some((t) => t.toLowerCase().includes(f));

  const pinned = pages.filter((p) => p.pinned && matches(p));
  const byKey = new Map(pages.map((p) => [keyOf(p), p]));
  const recentPages = recent.map((k) => byKey.get(k)).filter((p): p is Page => !!p && matches(p));

  const allSorted = [...pages].filter(matches).sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '', 'ru'));

  const keys = new Set(pages.map(keyOf));
  const roots = [...pages]
    .filter((p) => (!p.parent || !keys.has(p.parent)) && matches(p))
    .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '', 'ru'));

  const renderTree = (parent: string | null, depth: number) => {
    const items = parent === null ? roots : allSorted.filter((p) => (p.parent ?? '') === parent);
    return items.map((p) => {
      const k = keyOf(p);
      const children = allSorted.filter((c) => (c.parent ?? '') === k);
      return (
        <li key={k} class="side__item">
          <button
            type="button"
            class={currentId === k ? 'side__link is-active' : 'side__link'}
            style={depth ? { paddingLeft: `${10 + depth * 14}px` } : undefined}
            onClick={() => onOpen(p)}
          >
            {p.pinned ? '★ ' : ''}
            {p.title || 'Без названия'}
          </button>
          {children.length > 0 && depth < 5 && <ul class="side__list">{renderTree(k, depth + 1)}</ul>}
        </li>
      );
    });
  };

  return (
    <aside class="sidebar" aria-label="Навигация">
      <div class="sidebar__head">
        <span class="sidebar__title">Страницы</span>
        <button type="button" class="sidebar__new" onClick={onNew} title="Новая страница">
          ＋
        </button>
      </div>

      <div class="sidebar__modes" role="group" aria-label="Режим навигации">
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
        <input
          class="sidebar__filter"
          placeholder="Фильтр: название или тег…"
          value={filter}
          onInput={(e) => setFilter(e.currentTarget.value)}
        />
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
          <ul class="side__list">{renderTree(null, 0)}</ul>
        ) : (
          <ul class="side__list">
            {allSorted.map((p) => (
              <li key={keyOf(p)} class="side__item">
                <button
                  type="button"
                  class={currentId === keyOf(p) ? 'side__link is-active' : 'side__link'}
                  onClick={() => onOpen(p)}
                >
                  {p.pinned ? '★ ' : ''}
                  {p.title || 'Без названия'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
