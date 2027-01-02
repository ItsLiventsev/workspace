import type { Page } from '../core/types';
import {
  activeSidebarFilterCount,
  extractFilterFolders,
  extractFilterTags,
  normalizeSidebarFilter,
  type SidebarFilterState,
} from '../core/sidebarFilter';

export interface SidebarFilterBarProps {
  pages: Page[];
  filter: SidebarFilterState;
  onChange: (next: SidebarFilterState) => void;
  onReset: () => void;
}

/**
 * Компактная панель фильтров сайдбара: тег, папка/родитель, избранное и сброс.
 * Полностью управляемая — состояние хранит Sidebar/app.
 */
export function SidebarFilterBar({ pages, filter, onChange, onReset }: SidebarFilterBarProps) {
  const f = normalizeSidebarFilter(filter, pages);
  const tags = extractFilterTags(pages);
  const folders = extractFilterFolders(pages);
  const activeCount = activeSidebarFilterCount(f);

  return (
    <div class="filterbar" role="search" aria-label="Фильтры страниц">
      <div class="filterbar__row">
        <select
          class="filterbar__select"
          aria-label="Фильтр по тегу"
          title="Фильтр по тегу"
          value={f.tag}
          onChange={(e) => onChange({ ...f, tag: e.currentTarget.value })}
        >
          <option value="">Все теги</option>
          {tags.map((t) => (
            <option key={t.tag} value={t.tag}>
              #{t.tag} ({t.count})
            </option>
          ))}
          {f.tag && !tags.some((t) => t.tag === f.tag) && (
            <option value={f.tag}>#{f.tag}</option>
          )}
        </select>
        <select
          class="filterbar__select"
          aria-label="Фильтр по папке"
          title="Фильтр по папке или родительской странице"
          value={f.folder}
          onChange={(e) => onChange({ ...f, folder: e.currentTarget.value })}
        >
          <option value="">Все папки</option>
          {folders.map((folder) => (
            <option key={folder.key} value={folder.key}>
              {folder.label} ({folder.count})
            </option>
          ))}
        </select>
      </div>
      <div class="filterbar__row">
        <button
          type="button"
          class={f.pinned === 'pinned' ? 'filterbar__toggle is-active' : 'filterbar__toggle'}
          aria-pressed={f.pinned === 'pinned'}
          title="Показать только закреплённые и избранные страницы"
          onClick={() => onChange({ ...f, pinned: f.pinned === 'pinned' ? 'all' : 'pinned' })}
        >
          ★ Избранное
        </button>
        <button
          type="button"
          class="filterbar__toggle"
          aria-pressed={f.pinned === 'unpinned'}
          title="Показать только обычные страницы (без избранного)"
          onClick={() => onChange({ ...f, pinned: f.pinned === 'unpinned' ? 'all' : 'unpinned' })}
        >
          Обычные
        </button>
        {activeCount > 0 && (
          <button
            type="button"
            class="filterbar__reset"
            title="Сбросить все фильтры"
            onClick={onReset}
          >
            Сбросить ({activeCount})
          </button>
        )}
      </div>
    </div>
  );
}
