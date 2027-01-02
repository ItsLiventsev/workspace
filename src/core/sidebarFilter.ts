import { tr } from './i18n';
import type { Page } from './types';
import { descendantsOf, keyOf } from './pages';
import { collectTagIndex } from './tagSync';
import { pageAllTags } from './wiki';

/** Ключ фильтра «Без папки» — страницы без родителя (или с отсутствующим родителем). */
export const ROOT_FOLDER_KEY = '__root__';

/** Фильтр по закреплённым/избранным. `favorites` — псевдоним `pinned` (в приложении это одно поле). */
export type SidebarPinFilter = 'all' | 'pinned' | 'favorites' | 'unpinned';

export interface SidebarFilterState {
  /** Тег без «#»; пустая строка — без фильтра по тегу. */
  tag: string;
  /** Ключ родителя (`keyOf`) или `ROOT_FOLDER_KEY`; пустая строка — все папки. */
  folder: string;
  /** Закреплённые/избранные. */
  pinned: SidebarPinFilter;
  /** Поиск по названию страницы (без учёта регистра). */
  query: string;
}

export const EMPTY_SIDEBAR_FILTER: SidebarFilterState = {
  tag: '',
  folder: '',
  pinned: 'all',
  query: '',
};

export interface SidebarFilterOptions {
  /** Учитывать вложенные страницы выбранной папки. */
  includeDescendants?: boolean;
}

export interface SidebarTagOption {
  tag: string;
  count: number;
}

export interface SidebarFolderOption {
  key: string;
  label: string;
  count: number;
}

export interface SidebarFilterCounts {
  /** Всего страниц на входе. */
  total: number;
  /** Прошло фильтр. */
  matched: number;
  /** Из прошедших фильтр — закреплённые (они же избранные). */
  pinned: number;
  /** Псевдоним `pinned`. */
  favorites: number;
  /** Число страниц по тегам (ключ — тег в нижнем регистре). */
  byTag: Record<string, number>;
  /** Число страниц по папкам (ключ — `keyOf` родителя или `ROOT_FOLDER_KEY`). */
  byFolder: Record<string, number>;
}

const PIN_FILTERS: ReadonlySet<string> = new Set(['all', 'pinned', 'favorites', 'unpinned']);

/** Нормализует тег: обрезает пробелы и ведущие «#». */
export function normalizeTagFilter(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^#+/, '').trim().replace(/\s+/g, ' ');
}

/**
 * Нормализует состояние фильтра. Если передан `pages`, недоступные теги/папки
 * сбрасываются, а написание тега приводится к каноническому (как в tagSync).
 */
export function normalizeSidebarFilter(
  raw?: Partial<SidebarFilterState> | null,
  pages?: Page[],
): SidebarFilterState {
  const src: Partial<SidebarFilterState> = raw && typeof raw === 'object' ? raw : {};
  let tag = normalizeTagFilter(src.tag);
  let folder = typeof src.folder === 'string' ? src.folder.trim() : '';
  const pinRaw = typeof src.pinned === 'string' ? src.pinned : 'all';
  const pinned: SidebarPinFilter = PIN_FILTERS.has(pinRaw)
    ? (pinRaw as SidebarPinFilter)
    : 'all';
  const query = typeof src.query === 'string' ? src.query.trim() : '';

  if (pages) {
    if (tag) {
      const lower = tag.toLowerCase();
      const found = collectTagIndex(pages).find((t) => t.tag.toLowerCase() === lower);
      tag = found ? found.tag : '';
    }
    if (folder) {
      const options = extractFilterFolders(pages);
      if (!options.some((o) => o.key === folder)) folder = '';
    }
  }

  return { tag, folder, pinned, query };
}

/** Ключ папки страницы: родитель, если он существует, иначе корень. */
export function pageFolderKey(page: Page, pages: Page[]): string {
  const parent = (page.parent ?? '').trim();
  if (!parent) return ROOT_FOLDER_KEY;
  const keys = new Set((pages ?? []).map(keyOf));
  return keys.has(parent) ? parent : ROOT_FOLDER_KEY;
}

/** Совпадает ли страница с тегом (свойства страницы + инлайн-теги, без учёта регистра). */
export function pageMatchesTag(page: Page, tag: string): boolean {
  const needle = normalizeTagFilter(tag).toLowerCase();
  if (!needle) return true;
  return pageAllTags(page).some((t) => t.toLowerCase() === needle);
}

/** Проверяет одну страницу на соответствие всем активным условиям фильтра. */
export function matchesSidebarFilter(
  page: Page,
  state: SidebarFilterState,
  pages: Page[],
  opts?: SidebarFilterOptions,
): boolean {
  const f = normalizeSidebarFilter(state);
  if (f.tag && !pageMatchesTag(page, f.tag)) return false;

  if (f.pinned === 'pinned' || f.pinned === 'favorites') {
    if (!page.pinned) return false;
  } else if (f.pinned === 'unpinned') {
    if (page.pinned) return false;
  }

  if (f.folder) {
    if (f.folder === ROOT_FOLDER_KEY) {
      if (pageFolderKey(page, pages) !== ROOT_FOLDER_KEY) return false;
    } else if (opts?.includeDescendants) {
      const direct = (page.parent ?? '').trim() === f.folder;
      if (!direct && !descendantsOf(pages, f.folder).has(keyOf(page))) return false;
    } else if ((page.parent ?? '').trim() !== f.folder) {
      return false;
    }
  }

  if (f.query) {
    const q = f.query.toLowerCase();
    if (!(page.title ?? '').toLowerCase().includes(q)) return false;
  }
  return true;
}

/** Отфильтрованные страницы с сохранением исходного порядка. */
export function filterSidebarPages(
  pages: Page[],
  state: SidebarFilterState,
  opts?: SidebarFilterOptions,
): Page[] {
  const list = pages ?? [];
  const f = normalizeSidebarFilter(state);
  if (!isSidebarFilterActive(f)) return list.slice();
  return list.filter((p) => matchesSidebarFilter(p, f, list, opts));
}

/** Доступные теги для фильтра (каноническое написание и число страниц). */
export function extractFilterTags(pages: Page[]): SidebarTagOption[] {
  return collectTagIndex(pages ?? []).map((t) => ({ tag: t.tag, count: t.count }));
}

/** Доступные папки для фильтра: корень (если есть) и существующие родители. */
export function extractFilterFolders(pages: Page[]): SidebarFolderOption[] {
  const list = pages ?? [];
  const byKey = new Map<string, Page>();
  for (const p of list) byKey.set(keyOf(p), p);
  const counts = new Map<string, number>();
  for (const p of list) {
    const key = pageFolderKey(p, list);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const out: SidebarFolderOption[] = [];
  const rootCount = counts.get(ROOT_FOLDER_KEY) ?? 0;
  if (rootCount > 0) {
    out.push({ key: ROOT_FOLDER_KEY, label: tr("Без папки"), count: rootCount });
  }
  for (const [key, count] of counts) {
    if (key === ROOT_FOLDER_KEY) continue;
    const parent = byKey.get(key);
    const title = (parent?.title ?? '').trim();
    out.push({ key, label: title || key, count });
  }
  out.sort((a, b) => {
    if (a.key === ROOT_FOLDER_KEY) return -1;
    if (b.key === ROOT_FOLDER_KEY) return 1;
    return a.label.localeCompare(b.label, 'ru') || a.key.localeCompare(b.key);
  });
  return out;
}

/** Счётчики по отфильтрованным страницам. */
export function countSidebarPages(
  pages: Page[],
  state: SidebarFilterState,
  opts?: SidebarFilterOptions,
): SidebarFilterCounts {
  const list = pages ?? [];
  const matched = filterSidebarPages(list, state, opts);
  const byTag: Record<string, number> = {};
  const byFolder: Record<string, number> = {};
  let pinned = 0;
  for (const p of matched) {
    if (p.pinned) pinned += 1;
    for (const tag of pageAllTags(p)) {
      const k = tag.toLowerCase();
      byTag[k] = (byTag[k] ?? 0) + 1;
    }
    const fk = pageFolderKey(p, list);
    byFolder[fk] = (byFolder[fk] ?? 0) + 1;
  }
  return {
    total: list.length,
    matched: matched.length,
    pinned,
    favorites: pinned,
    byTag,
    byFolder,
  };
}

/** Активен ли хотя бы один фильтр. */
export function isSidebarFilterActive(state: SidebarFilterState): boolean {
  const f = normalizeSidebarFilter(state);
  return Boolean(f.tag || f.folder || f.pinned !== 'all' || f.query);
}

/** Число активных условий фильтра (для бейджа/кнопки сброса). */
export function activeSidebarFilterCount(state: SidebarFilterState): number {
  const f = normalizeSidebarFilter(state);
  return (
    (f.tag ? 1 : 0) +
    (f.folder ? 1 : 0) +
    (f.pinned !== 'all' ? 1 : 0) +
    (f.query ? 1 : 0)
  );
}

/** Переключает тег в фильтре (повторный клик по тому же тегу сбрасывает его). */
export function toggleSidebarTag(state: SidebarFilterState, tag: string): SidebarFilterState {
  const f = normalizeSidebarFilter(state);
  const next = normalizeTagFilter(tag);
  const same = f.tag.toLowerCase() === next.toLowerCase();
  return { ...f, tag: same ? '' : next };
}

/** Переключает фильтр по закреплённым/избранным. */
export function toggleSidebarPinned(
  state: SidebarFilterState,
  value: Exclude<SidebarPinFilter, 'all'> = 'pinned',
): SidebarFilterState {
  const f = normalizeSidebarFilter(state);
  return { ...f, pinned: f.pinned === value ? 'all' : value };
}
