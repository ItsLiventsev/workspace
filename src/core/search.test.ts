import { describe, expect, it } from 'vitest';
import { allTags, searchPages } from './search';
import type { Page } from './types';

const mk = (id: string, title: string, text: string, tags: string[] = []): Page => ({
  id,
  title,
  tags,
  blocks: [
    { id: '1', type: 'p', text },
    { id: '2', type: 'p', text: '' },
  ],
});

const pages: Page[] = [
  mk('a', 'Заметки по сети', 'статическая маршрутизация', ['сеть', 'учёба']),
  mk('b', 'Рецепт пирога', 'мука, масло, яблоки', ['кухня']),
  mk('c', 'План отпуска', 'поездка на море, поезд', ['личное']),
];

describe('searchPages', () => {
  it('finds by title first', () => {
    const hits = searchPages(pages, 'сети');
    expect(hits[0].page.id).toBe('a');
    expect(hits[0].where).toBe('title');
  });

  it('finds by block text', () => {
    const hits = searchPages(pages, 'мука');
    expect(hits).toHaveLength(1);
    expect(hits[0].page.id).toBe('b');
    expect(hits[0].where).toBe('text');
  });

  it('finds by tag', () => {
    const hits = searchPages(pages, 'учёба');
    expect(hits.some((h) => h.page.id === 'a')).toBe(true);
  });

  it('filters by tag', () => {
    const hits = searchPages(pages, '', { tag: 'кухня' });
    expect(hits.map((h) => h.page.id)).toEqual(['b']);
  });

  it('returns empty for unknown query', () => {
    expect(searchPages(pages, 'зубр')).toHaveLength(0);
  });
});

describe('allTags', () => {
  it('collects unique sorted tags', () => {
    expect(allTags(pages)).toEqual(['кухня', 'личное', 'сеть', 'учёба']);
  });
});
