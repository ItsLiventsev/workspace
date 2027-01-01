import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import { canMoveTo, descendantsOf, keyOf, shortDate, sortPages } from './pages';

const mk = (id: string, title: string, extra: Partial<Page> = {}): Page => ({
  id,
  title,
  tags: [],
  blocks: [],
  ...extra,
});

const pages: Page[] = [
  mk('a', 'Альфа', { edited: '2027-01-02T10:00:00Z', created: '2026-12-01T10:00:00Z' }),
  mk('b', 'Бета', { edited: '2027-01-01T10:00:00Z', created: '2027-01-01T10:00:00Z', parent: 'a' }),
  mk('c', 'Гамма', { edited: '2026-12-15T10:00:00Z', created: '2026-11-01T10:00:00Z', parent: 'b' }),
  mk('d', 'Дельта', { edited: '2026-12-10T10:00:00Z', created: '2027-01-03T10:00:00Z' }),
];

describe('sortPages', () => {
  it('sorts by title in Russian', () => {
    expect(sortPages(pages, 'title').map((p) => p.title)).toEqual([
      'Альфа',
      'Бета',
      'Гамма',
      'Дельта',
    ]);
  });

  it('sorts by edited date descending', () => {
    expect(sortPages(pages, 'edited').map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sorts by created date descending', () => {
    expect(sortPages(pages, 'created').map((p) => p.id)).toEqual(['d', 'b', 'a', 'c']);
  });
});

describe('descendantsOf / canMoveTo', () => {
  it('collects all nested descendants', () => {
    expect([...descendantsOf(pages, 'a')].sort()).toEqual(['b', 'c']);
  });

  it('forbids moving a page into itself or its descendant', () => {
    const a = pages[0];
    expect(canMoveTo(pages, a, 'a')).toBe(false);
    expect(canMoveTo(pages, a, 'b')).toBe(false);
    expect(canMoveTo(pages, a, 'c')).toBe(false);
    expect(canMoveTo(pages, a, 'd')).toBe(true);
    expect(canMoveTo(pages, a, null)).toBe(true);
  });
});

describe('shortDate / keyOf', () => {
  it('formats dates and keys', () => {
    expect(shortDate('2027-01-02T10:00:00Z')).toBe('02.01.2027');
    expect(shortDate(undefined)).toBe('');
    expect(keyOf(pages[0])).toBe('a');
    expect(keyOf({ ...pages[0], fileName: 'Альфа.md' })).toBe('Альфа.md');
  });
});
