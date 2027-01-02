import { useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Page } from '../core/types';
import { createI18n, tr, type I18n } from '../core/i18n';
import { loadSettings } from '../core/settings';
import { keyOf, shortDate, sortPages, type SortMode } from '../core/pages';
import { TEMPLATES, applyTemplatePlaceholders } from '../core/templates';
import { collectTagIndex } from '../core/tagSync';
import { tagColorClass } from '../core/tagColor';
import {
  EMPTY_SIDEBAR_FILTER,
  filterSidebarPages,
  isSidebarFilterActive,
  normalizeSidebarFilter,
  type SidebarFilterState,
} from '../core/sidebarFilter';
import { SidebarFilterBar } from './SidebarFilterBar';
import { Icon } from './Icon';
import { PageIconView } from './PageIcon';

export interface SidebarProps {
  pages: Page[];
  currentId?: string;
  mode: 'tree' | 'library';
  onModeChange: (m: 'tree' | 'library') => void;
  sortMode: SortMode;
  onSortChange: (m: SortMode) => void;
  onOpen: (p: Page) => void;
  onNew: () => void;
  onPageMenu: (x: number, y: number, p: Page) => void;
  /** Клик по иконке страницы — открыть меню эмодзи/иконки. */
  onPageIcon?: (x: number, y: number, p: Page) => void;
  onCollapse: () => void;
  onDropPage?: (dragKey: string, targetKey: string | null) => void;
  /** Создать страницу из шаблона (пустое состояние). */
  onNewFromTemplate?: (templateId: string) => void;
  /** Клик по тегу в разделе «Теги» — показать все страницы с этим тегом. */
  onTagClick?: (tag: string) => void;
  /** Создать доску — страницу только с канвасом на всю страницу. */
  onNewBoard?: () => void;
  /** Текущее состояние фильтров (необязательно; без него Sidebar ведёт своё). */
  filter?: SidebarFilterState;
  /** Изменение фильтров (тег, папка, избранное). */
  onFilterChange?: (next: SidebarFilterState) => void;
  /** Полный сброс фильтров. */
  onFilterReset?: () => void;
  /**
   * Интернационализация (необязательно). Без пропса язык берётся из
   * сохранённых настроек (general.language), а при недоступности — ru.
   */
  i18n?: I18n;
}

const SIDE_TEMPLATES = TEMPLATES.slice(0, 3);

export function Sidebar({
  pages,
  currentId,
  mode,
  onModeChange,
  sortMode,
  onSortChange,
  onOpen,
  onNew,
  onPageMenu,
  onPageIcon,
  onCollapse,
  onDropPage,
  onNewFromTemplate,
  onTagClick,
  onNewBoard,
  filter,
  onFilterChange,
  onFilterReset,
  i18n: i18nProp,
}: SidebarProps) {
  const i18n = useMemo(() => {
    if (i18nProp) return i18nProp;
    try {
      return createI18n(loadSettings().general.language);
    } catch {
      return createI18n(undefined);
    }
  }, [i18nProp]);
  const t = i18n.t;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [localFilter, setLocalFilter] = useState<SidebarFilterState>(EMPTY_SIDEBAR_FILTER);
  const [tagsOpen, setTagsOpen] = useState(true);

  const filterState = normalizeSidebarFilter(filter ?? localFilter, pages);
  const filterActive = isSidebarFilterActive(filterState);
  const filteredPages = filterSidebarPages(pages, filterState);

  const applyFilter = (next: SidebarFilterState) => {
    if (onFilterChange) onFilterChange(next);
    else setLocalFilter(next);
  };
  const resetFilter = () => {
    if (onFilterReset) onFilterReset();
    else applyFilter(EMPTY_SIDEBAR_FILTER);
  };

  const allSorted = sortPages(filteredPages, sortMode);
  const pinned = allSorted.filter((p) => p.pinned);
  const unpinned = allSorted.filter((p) => !p.pinned);

  // Ключи — по отфильтрованному списку: если родитель скрыт фильтром, совпавший
  // потомок становится корнем, а не пропадает из дерева.
  const keys = new Set(filteredPages.map(keyOf));
  const roots = unpinned.filter((p) => !p.parent || !keys.has(p.parent));
  const tags = collectTagIndex(pages);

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

  const pageIconButton = (p: Page, size: number, pinnedLook: boolean) => {
    const openPicker = (e: JSX.TargetedMouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!onPageIcon) {
        onOpen(p);
        return;
      }
      const r = e.currentTarget.getBoundingClientRect();
      onPageIcon(r.right + 8, Math.max(8, Math.min(r.top, window.innerHeight - 440)), p);
    };
    return (
      <button
        type="button"
        class={p.icon ? 'page-icon-btn is-set' : 'page-icon-btn'}
        title={tr("Иконка и цвет страницы")}
        aria-label={tr("Иконка страницы")}
        aria-haspopup="dialog"
        onClick={openPicker}
        onContextMenu={(e) => openMenu(e, p)}
      >
        {p.icon ? (
          <PageIconView icon={p.icon} color={p.iconColor} size={size} />
        ) : p.kind === 'board' ? (
          <Icon name="board" size={size - 1} class="row-icon" />
        ) : pinnedLook || p.pinned ? (
          <Icon name="star" size={size - 1} class="row-icon row-icon--star" />
        ) : (
          <Icon name="file" size={size - 1} class="row-icon" />
        )}
      </button>
    );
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
            aria-label={isCollapsed ? t('sidebar.expandNode') : t('sidebar.collapseNode')}
            tabIndex={hasChildren ? 0 : -1}
            onClick={() => hasChildren && toggleNode(k)}
          >
            {hasChildren && (
              <span class={isCollapsed ? 'tree__chev-icon' : 'tree__chev-icon is-open'}>▸</span>
            )}
          </button>
          {pageIconButton(p, 16, false)}
          <button
            type="button"
            class="tree__label"
            title={p.title || t('tabs.untitled')}
            draggable={onDropPage ? true : undefined}
            onClick={() => onOpen(p)}
            onContextMenu={(e) => openMenu(e, p)}
          >
            <span class="tree__title">{p.title || t('tabs.untitled')}</span>
          </button>
        </div>
        {hasChildren && !isCollapsed && (
          <ul class="tree__list">{children.map((c) => renderBranch(c, depth + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <aside class="sidebar" aria-label={t('sidebar.nav')}>
      <div class="sidebar__head">
        <span class="brand brand--side" aria-label="itsnotes">
          <sup>its</sup>notes
        </span>
        <button
          type="button"
          class="sidebar__collapse"
          onClick={onCollapse}
          title={t('sidebar.collapsePanelHint')}
          aria-label={t('sidebar.collapsePanel')}
        >
          <Icon name="panel" />
        </button>
      </div>

      <div class="sidebar__scroll">
        <nav class="sidebar__actions" aria-label={t('common.quickActions')}>
          <button
            type="button"
            class="sidebar__action sidebar__action--primary"
            onClick={onNew}
            title={t('menu.file.new')}
            aria-label={t('menu.file.new')}
          >
            <Icon name="plus" size={16} />
            <span class="sidebar__action-label">{t('menu.file.new')}</span>
          </button>
          {onNewBoard && (
            <button
              type="button"
              class="sidebar__action sidebar__action--board"
              onClick={onNewBoard}
              title={t('sidebar.newBoardHint')}
              aria-label={t('sidebar.newBoard')}
            >
              <Icon name="board" size={16} />
              <span class="sidebar__action-label">{t('sidebar.newBoard')}</span>
            </button>
          )}
        </nav>

        {pinned.length > 0 && (
          <section class="sidebar__section">
            <div class="sidebar__section-head">
              <h3 class="sidebar__h">{t('sidebar.pinned')}</h3>
              <span class="sidebar__count" title={t('sidebar.pinned')}>
                {pinned.length}
              </span>
            </div>
            <ul class="side__list">
              {pinned.map((p) => (
                <li key={keyOf(p)} class={currentId === keyOf(p) ? 'side__item is-active' : 'side__item'}>
                  {pageIconButton(p, 16, true)}
                  <button
                    type="button"
                    class={currentId === keyOf(p) ? 'side__link is-active' : 'side__link'}
                    title={p.title || t('tabs.untitled')}
                    onClick={() => onOpen(p)}
                    onContextMenu={(e) => openMenu(e, p)}
                  >
                    <span class="side__link-title">{p.title || t('tabs.untitled')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section class="sidebar__section">
          <div class="sidebar__section-head">
            <h3 class="sidebar__h">{t('sidebar.pages')}</h3>
            <span class="sidebar__count" title={t('sidebar.pages')}>
              {filteredPages.length}
            </span>
          </div>

          <div class="sidebar__toolbar" role="group" aria-label={t('sidebar.pages')}>
            <select
              class="sidebar__sort-select"
              title={t('sidebar.sort')}
              aria-label={t('sidebar.sort')}
              value={sortMode}
              onChange={(e) => onSortChange(e.currentTarget.value as SortMode)}
            >
              <option value="title">{t('sidebar.sort.title')}</option>
              <option value="edited">{t('sidebar.sort.edited')}</option>
              <option value="created">{t('sidebar.sort.created')}</option>
            </select>
            <button
              type="button"
              class="sidebar__viewbtn"
              title={
                mode === 'tree'
                  ? t('sidebar.view.treeToList')
                  : t('sidebar.view.listToTree')
              }
              aria-label={t('sidebar.view.toggle')}
              onClick={() => onModeChange(mode === 'tree' ? 'library' : 'tree')}
            >
              <Icon name={mode === 'tree' ? 'tree' : 'list'} size={16} />
            </button>
          </div>

          {pages.length > 0 && (
            <SidebarFilterBar
              pages={pages}
              filter={filterState}
              onChange={applyFilter}
              onReset={resetFilter}
            />
          )}

          {pages.length === 0 ? (
            <div class="sidebar__empty-state">
              <p class="sidebar__empty-text">{t('sidebar.empty')}</p>
              {onNewFromTemplate && (
                <div class="sidebar__templates">
                  {SIDE_TEMPLATES.map((tpl) => (
                    <button
                      type="button"
                      key={tpl.id}
                      class="sidebar__template-card"
                      title={tpl.hint}
                      onClick={() => onNewFromTemplate(tpl.id)}
                    >
                      <Icon name="file" size={16} />
                      <span>{applyTemplatePlaceholders(tpl.title, { now: new Date() })}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : filteredPages.length === 0 && filterActive ? (
            <div class="sidebar__filter-empty" role="status">
              <p class="sidebar__empty">{t('sidebar.filterEmpty')}</p>
              <button type="button" class="sidebar__filter-reset" onClick={resetFilter}>
                {t('sidebar.filterReset')}
              </button>
            </div>
          ) : unpinned.length === 0 && pinned.length > 0 ? (
            filterActive ? null : <p class="sidebar__empty">{t('sidebar.otherPagesEmpty')}</p>
          ) : unpinned.length === 0 && filterActive ? null : mode === 'tree' ? (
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
              {unpinned.map((p) => (
                <li key={keyOf(p)} class={currentId === keyOf(p) ? 'side__item is-active' : 'side__item'}>
                  {pageIconButton(p, 16, false)}
                  <button
                    type="button"
                    class={currentId === keyOf(p) ? 'side__link is-active' : 'side__link'}
                    title={p.title || t('tabs.untitled')}
                    onClick={() => onOpen(p)}
                    onContextMenu={(e) => openMenu(e, p)}
                  >
                    <span class="side__link-title">{p.title || t('tabs.untitled')}</span>
                    <span class="side__meta">{shortDate(p.edited)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {tags.length > 0 && onTagClick && (
          <section class="sidebar__section sidebar__section--tags">
            <div class="sidebar__section-head">
              <h3 class="sidebar__h">{t('sidebar.tags')}</h3>
              <span class="sidebar__section-actions">
                <span class="sidebar__count" title={t('sidebar.tagsLabel')}>
                  {tags.length}
                </span>
                <button
                  type="button"
                  class="sidebar__tags-toggle"
                  aria-expanded={tagsOpen}
                  aria-controls="sidebar-tags-panel"
                  aria-label={t('sidebar.tagsLabel')}
                  title={t('sidebar.tagsLabel')}
                  onClick={() => setTagsOpen((v) => !v)}
                >
                  <Icon
                    name="chevron-down"
                    size={14}
                    class={tagsOpen ? 'sidebar__tags-chev is-open' : 'sidebar__tags-chev'}
                  />
                </button>
              </span>
            </div>
            {tagsOpen && (
              <div id="sidebar-tags-panel" class="sidebar__tags-panel">
                {filterActive && (
                  <p class="sidebar__filter-hint">{t('sidebar.filterHint')}</p>
                )}
                <div class="sidebar__tags" role="group" aria-label={t('sidebar.tagsLabel')}>
                  {tags.map((tag) => (
                    <button
                      type="button"
                      key={tag.tag}
                      class={`tag-chip tag-chip--clickable ${tagColorClass(tag.tag)}`}
                      title={t('sidebar.tagHint', { tag: tag.tag, count: tag.count })}
                      onClick={() => onTagClick(tag.tag)}
                    >
                      <span class="tag-chip__name">#{tag.tag}</span>
                      <span class="tag-chip__count">{tag.count}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>

    </aside>
  );
}
