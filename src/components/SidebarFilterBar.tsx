import { tr } from '../core/i18n';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon';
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
 * Компактная панель фильтров сайдбара: кнопка «Фильтры» со счётчиком
 * раскрывает тег, папку/родителя, избранное и сброс. Состояние хранит Sidebar/app.
 */
export function SidebarFilterBar({ pages, filter, onChange, onReset }: SidebarFilterBarProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // Esc закрывает панель фильтров и возвращает фокус на кнопку «Фильтры».
  // useLayoutEffect: листенер должен быть активен синхронно с появлением панели
  // в DOM (до отрисовки), иначе под нагрузкой keydown может прийти раньше
  // пассивного useEffect — панель не закроется по первому Esc.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const f = normalizeSidebarFilter(filter, pages);
  const tags = extractFilterTags(pages);
  const folders = extractFilterFolders(pages);
  const activeCount = activeSidebarFilterCount(f);

  return (
    <div class="filterbar" role="search" aria-label={tr("Фильтры страниц")}>
      <button
        ref={triggerRef}
        type="button"
        class={activeCount > 0 ? 'filterbar__trigger is-active' : 'filterbar__trigger'}
        aria-expanded={open}
        aria-controls="sidebar-filter-panel"
        aria-label={open ? tr("Скрыть фильтры") : tr("Фильтры")}
        title={open ? tr("Скрыть фильтры") : tr("Фильтры")}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="sliders" size={15} />
        <span class="filterbar__trigger-label">{tr("Фильтры")}</span>
        {activeCount > 0 && <span class="filterbar__badge">{activeCount}</span>}
        <Icon name={open ? 'chevron-down' : 'chevron-down'} size={14} class={open ? 'filterbar__chev is-open' : 'filterbar__chev'} />
      </button>
      {open && (
        <div id="sidebar-filter-panel" class="filterbar__panel">
          <div class="filterbar__row">
            <select
              class="filterbar__select"
              aria-label={tr("Фильтр по тегу")}
              title={tr("Фильтр по тегу")}
              value={f.tag}
              onChange={(e) => onChange({ ...f, tag: e.currentTarget.value })}
            >
              <option value="">{tr("Все теги")}</option>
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
              aria-label={tr("Фильтр по папке")}
              title={tr("Фильтр по папке или родительской странице")}
              value={f.folder}
              onChange={(e) => onChange({ ...f, folder: e.currentTarget.value })}
            >
              <option value="">{tr("Все папки")}</option>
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
              title={tr("Показать только закреплённые и избранные страницы")}
              onClick={() => onChange({ ...f, pinned: f.pinned === 'pinned' ? 'all' : 'pinned' })}
            >
              {tr("★ Избранное")}
            </button>
            <button
              type="button"
              class={f.pinned === 'unpinned' ? 'filterbar__toggle is-active' : 'filterbar__toggle'}
              aria-pressed={f.pinned === 'unpinned'}
              title={tr("Показать только обычные страницы (без избранного)")}
              onClick={() => onChange({ ...f, pinned: f.pinned === 'unpinned' ? 'all' : 'unpinned' })}
            >
              {tr("Обычные")}
            </button>
            {activeCount > 0 && (
              <button
                type="button"
                class="filterbar__reset"
                title={tr("Сбросить все фильтры")}
                onClick={() => {
                  onReset();
                  setOpen(false);
                }}
              >
                {tr("Сбросить (")}{activeCount})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
