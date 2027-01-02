import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  EMPTY_SIDEBAR_FILTER,
  ROOT_FOLDER_KEY,
  activeSidebarFilterCount,
  countSidebarPages,
  extractFilterFolders,
  extractFilterTags,
  filterSidebarPages,
  isSidebarFilterActive,
  matchesSidebarFilter,
  normalizeSidebarFilter,
  pageFolderKey,
  pageMatchesTag,
  toggleSidebarPinned,
  toggleSidebarTag,
} from './sidebarFilter';

const mk = (id: string, title: string, extra: Partial<Page> = {}): Page => ({
  id,
  title,
  tags: [],
  blocks: [{ id: `${id}-b`, type: 'p', text: '' }],
  ...extra,
});

const pages: Page[] = [
  mk('root1', 'Заметки', { tags: ['работа'], pinned: true, created: '2027-01-01' }),
  mk('f1', 'Проект', { tags: ['работа', 'важное'], created: '2027-01-02' }),
  mk('child1', 'Задача', { parent: 'f1', tags: ['дом'], created: '2027-01-03' }),
  mk('grand1', 'Подзадача', { parent: 'child1', tags: ['важное'], created: '2027-01-04' }),
  mk('orphan', 'Сирота', { parent: 'нет-такой', pinned: true }),
  mk('inline', 'Инлайн', { blocks: [{ id: 'inline-b', type: 'p', text: 'текст #работа' }] }),
];

describe('sidebarFilter: нормализация', () => {
  it('пустой/битый ввод даёт безопасное состояние', () => {
    expect(normalizeSidebarFilter(undefined)).toEqual(EMPTY_SIDEBAR_FILTER);
    expect(normalizeSidebarFilter({ tag: null as unknown as string })).toEqual(EMPTY_SIDEBAR_FILTER);
    expect(normalizeSidebarFilter({ pinned: 'что-то' as never })).toEqual(EMPTY_SIDEBAR_FILTER);
  });

  it('очищает тег от #, обрезает пробелы и приводит написание к каноническому', () => {
    const f = normalizeSidebarFilter({ tag: '  ##РАБОТА ', folder: '  ', query: '  зАм ' }, pages);
    expect(f.tag).toBe('работа');
    expect(f.query).toBe('зАм');
    expect(f.folder).toBe('');
  });

  it('сбрасывает недоступные теги и папки при переданных pages', () => {
    const f = normalizeSidebarFilter({ tag: 'нет', folder: 'нет-папки' }, pages);
    expect(f.tag).toBe('');
    expect(f.folder).toBe('');
    const ok = normalizeSidebarFilter({ folder: 'f1' }, pages);
    expect(ok.folder).toBe('f1');
  });
});

describe('sidebarFilter: теги, папки, флаги', () => {
  it('pageMatchesTag учитывает свойства и инлайн-теги без учёта регистра', () => {
    expect(pageMatchesTag(pages[5], '#РАБОТА')).toBe(true);
    expect(pageMatchesTag(pages[0], 'дом')).toBe(false);
    expect(pageMatchesTag(pages[0], '')).toBe(true);
  });

  it('pageFolderKey: существующий родитель, корень и отсутствующий родитель → корень', () => {
    expect(pageFolderKey(pages[1], pages)).toBe(ROOT_FOLDER_KEY);
    expect(pageFolderKey(pages[2], pages)).toBe('f1');
    expect(pageFolderKey(pages[4], pages)).toBe(ROOT_FOLDER_KEY);
  });

  it('extractFilterTags возвращает доступные теги со счётчиками', () => {
    const tags = extractFilterTags(pages);
    expect(tags.find((t) => t.tag === 'работа')?.count).toBe(3);
    expect(tags.find((t) => t.tag === 'важное')?.count).toBe(2);
    expect(tags.find((t) => t.tag === 'дом')?.count).toBe(1);
  });

  it('extractFilterFolders: корень первым, затем папки по алфавиту со счётчиками', () => {
    const folders = extractFilterFolders(pages);
    expect(folders[0].key).toBe(ROOT_FOLDER_KEY);
    expect(folders[0].count).toBe(4); // root1, f1, orphan, inline
    expect(folders.find((f) => f.key === 'f1')).toMatchObject({ label: 'Проект', count: 1 });
    expect(folders.find((f) => f.key === 'child1')).toMatchObject({ label: 'Задача', count: 1 });
  });
});

describe('sidebarFilter: фильтрация и счётчики', () => {
  it('фильтр по тегу', () => {
    const res = filterSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, tag: 'работа' });
    expect(res.map((p) => p.id)).toEqual(['root1', 'f1', 'inline']);
  });

  it('фильтр по папке (прямой родитель)', () => {
    const res = filterSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, folder: 'f1' });
    expect(res.map((p) => p.id)).toEqual(['child1']);
  });

  it('фильтр по папке с includeDescendants включает вложенные', () => {
    const res = filterSidebarPages(
      pages,
      { ...EMPTY_SIDEBAR_FILTER, folder: 'f1' },
      { includeDescendants: true },
    );
    expect(res.map((p) => p.id)).toEqual(['child1', 'grand1']);
  });

  it('фильтр ROOT_FOLDER_KEY — без родителя/с отсутствующим родителем', () => {
    const res = filterSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, folder: ROOT_FOLDER_KEY });
    expect(res.map((p) => p.id)).toEqual(['root1', 'f1', 'orphan', 'inline']);
  });

  it('закреплённые и избранные фильтруют одинаково, unpinned — наоборот', () => {
    const pinned = filterSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, pinned: 'pinned' });
    const favorites = filterSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, pinned: 'favorites' });
    expect(pinned.map((p) => p.id)).toEqual(['root1', 'orphan']);
    expect(favorites.map((p) => p.id)).toEqual(['root1', 'orphan']);
    const unpinned = filterSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, pinned: 'unpinned' });
    expect(unpinned).toHaveLength(4);
    expect(unpinned.some((p) => p.pinned)).toBe(false);
  });

  it('комбинация тега, папки, закрепления и поиска', () => {
    const state = { tag: 'работа', folder: ROOT_FOLDER_KEY, pinned: 'pinned' as const, query: 'зам' };
    expect(matchesSidebarFilter(pages[0], state, pages)).toBe(true);
    expect(matchesSidebarFilter(pages[1], state, pages)).toBe(false);
    const res = filterSidebarPages(pages, state);
    expect(res.map((p) => p.id)).toEqual(['root1']);
  });

  it('пустой фильтр возвращает копию исходного списка', () => {
    const res = filterSidebarPages(pages, EMPTY_SIDEBAR_FILTER);
    expect(res).toEqual(pages);
    expect(res).not.toBe(pages);
  });

  it('countSidebarPages считает matched, pinned, byTag и byFolder', () => {
    const c = countSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, tag: 'работа' });
    expect(c.total).toBe(6);
    expect(c.matched).toBe(3);
    expect(c.pinned).toBe(1);
    expect(c.favorites).toBe(1);
    expect(c.byTag['работа']).toBe(3);
    expect(c.byFolder[ROOT_FOLDER_KEY]).toBe(3);
    expect(c.byFolder.f1).toBeUndefined();
    // для страницы с родителем byFolder считает папку
    const c2 = countSidebarPages(pages, { ...EMPTY_SIDEBAR_FILTER, folder: 'f1' });
    expect(c2.matched).toBe(1);
    expect(c2.byFolder.f1).toBe(1);
  });

  it('isSidebarFilterActive и activeSidebarFilterCount', () => {
    expect(isSidebarFilterActive(EMPTY_SIDEBAR_FILTER)).toBe(false);
    expect(activeSidebarFilterCount(EMPTY_SIDEBAR_FILTER)).toBe(0);
    const state = { tag: 'работа', folder: '', pinned: 'pinned' as const, query: '' };
    expect(isSidebarFilterActive(state)).toBe(true);
    expect(activeSidebarFilterCount(state)).toBe(2);
  });

  it('toggleSidebarTag и toggleSidebarPinned переключают значения', () => {
    let s = toggleSidebarTag(EMPTY_SIDEBAR_FILTER, '#Работа');
    expect(s.tag).toBe('Работа');
    s = toggleSidebarTag(s, 'работа');
    expect(s.tag).toBe('');
    let p = toggleSidebarPinned(EMPTY_SIDEBAR_FILTER);
    expect(p.pinned).toBe('pinned');
    p = toggleSidebarPinned(p);
    expect(p.pinned).toBe('all');
  });
});
