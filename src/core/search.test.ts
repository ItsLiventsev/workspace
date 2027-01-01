import { describe, expect, it } from 'vitest';
import { allTags, makeSnippet, searchGroups, searchPages } from './search';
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

describe('makeSnippet', () => {
  it('returns a centered window with ellipsis markers on both sides', () => {
    const longText = 'a'.repeat(50) + 'мука' + 'b'.repeat(50);
    expect(makeSnippet(longText, 'мука', 5)).toBe(
      '…' + 'a'.repeat(5) + 'мука' + 'b'.repeat(5) + '…',
    );
  });

  it('marks only the cut side', () => {
    const text = 'x'.repeat(50) + 'мука';
    expect(makeSnippet(text, 'мука', 5)).toBe('…' + 'x'.repeat(5) + 'мука');
  });

  it('keeps the query as-is from the source text', () => {
    expect(makeSnippet('начало МУКА конец', 'мука', 5)).toBe('…чало МУКА коне…');
  });

  it('adds no markers when the whole text fits', () => {
    expect(makeSnippet('мука, масло, яблоки', 'мука', 40)).toBe('мука, масло, яблоки');
  });

  it('uses default radius 40', () => {
    const text = 'x'.repeat(100) + 'цель' + 'y'.repeat(100);
    expect(makeSnippet(text, 'цель')).toBe(
      '…' + 'x'.repeat(40) + 'цель' + 'y'.repeat(40) + '…',
    );
  });

  it('returns the first 2 * radius characters when there is no match', () => {
    expect(makeSnippet('мука, масло, яблоки', 'зубр', 4)).toBe('мука, ма');
  });
});

describe('searchGroups', () => {
  it('creates one group per page with a title match for an empty query', () => {
    const res = searchGroups(pages, '');
    expect(res.groups.map((g) => g.page.id)).toEqual(['a', 'b', 'c']);
    for (const g of res.groups) {
      expect(g.matches).toHaveLength(1);
      expect(g.matches[0].where).toBe('title');
      expect(g.matches[0].snippet).toBe(g.page.title);
      expect(g.matches[0].blockId).toBeUndefined();
    }
    expect(res.total).toBe(3);
  });

  it('collects a title match in addition to text matches', () => {
    const page = mk('t', 'Сеть дома', 'как настроить сеть');
    const res = searchGroups([page], 'сеть');
    expect(res.groups).toHaveLength(1);
    const matches = res.groups[0].matches;
    expect(matches.map((m) => m.where)).toEqual(['title', 'text']);
    expect(matches[0].snippet).toBe('Сеть дома');
    expect(matches[0].blockId).toBeUndefined();
    expect(matches[1].blockId).toBe('1');
    expect(matches[1].snippet).toContain('сеть');
    expect(res.total).toBe(2);
  });

  it('collects multiple text matches per page in block order', () => {
    const page: Page = {
      id: 'm',
      title: 'Разное',
      tags: [],
      blocks: [
        { id: 'b1', type: 'p', text: 'первая мука тут' },
        { id: 'b2', type: 'p', text: 'без совпадений' },
        { id: 'b3', type: 'p', text: 'вторая мука тут' },
      ],
    };
    const res = searchGroups([page], 'мука');
    expect(res.groups).toHaveLength(1);
    expect(res.groups[0].matches.map((m) => m.where)).toEqual(['text', 'text']);
    expect(res.groups[0].matches.map((m) => m.blockId)).toEqual(['b1', 'b3']);
    expect(res.total).toBe(2);
  });

  it('deduplicates text matches with the same blockId', () => {
    const page: Page = {
      id: 'd',
      title: 'Дубль',
      tags: [],
      blocks: [
        { id: 'same', type: 'p', text: 'мука здесь' },
        { id: 'same', type: 'p', text: 'мука снова' },
      ],
    };
    const res = searchGroups([page], 'мука');
    expect(res.groups[0].matches).toHaveLength(1);
    expect(res.groups[0].matches[0].blockId).toBe('same');
    expect(res.total).toBe(1);
  });

  it('builds text snippets with ellipsis markers for long text', () => {
    const longText = 'а'.repeat(100) + 'мука' + 'б'.repeat(100);
    const page = mk('l', 'Длинная', longText);
    const res = searchGroups([page], 'мука');
    const m = res.groups[0].matches[0];
    expect(m.where).toBe('text');
    expect(m.snippet.startsWith('…')).toBe(true);
    expect(m.snippet.endsWith('…')).toBe(true);
    expect(m.snippet).toContain('мука');
    expect(m.snippet).toBe('…' + 'а'.repeat(40) + 'мука' + 'б'.repeat(40) + '…');
  });

  it('filters groups by opts.tag', () => {
    const res = searchGroups(pages, '', { tag: 'кухня' });
    expect(res.groups.map((g) => g.page.id)).toEqual(['b']);
    expect(res.total).toBe(1);

    const none = searchGroups(pages, 'учёба', { tag: 'кухня' });
    expect(none.groups).toHaveLength(0);
    expect(none.total).toBe(0);
  });

  it('collects a tag match with only matched tags in the snippet', () => {
    const page: Page = {
      id: 'g',
      title: 'Без совпадений',
      tags: ['работа', 'домашняя работа', 'отдых'],
      blocks: [{ id: '1', type: 'p', text: 'обычный текст' }],
    };
    const res = searchGroups([page], 'работ');
    expect(res.groups[0].matches).toHaveLength(1);
    expect(res.groups[0].matches[0].where).toBe('tag');
    expect(res.groups[0].matches[0].snippet).toBe('работа, домашняя работа');
    expect(res.groups[0].matches[0].blockId).toBeUndefined();
  });

  it('orders matches: title, then text blocks, then tag', () => {
    const page = mk('o', 'Сеть и дом', 'про сеть тут', ['сеть']);
    const matches = searchGroups([page], 'сеть').groups[0].matches;
    expect(matches.map((m) => m.where)).toEqual(['title', 'text', 'tag']);
    expect(matches[2].snippet).toBe('сеть');
  });

  it('computes total as the sum of matches across groups', () => {
    const many: Page[] = [
      mk('p1', 'Сеть первая', 'сеть в тексте'),
      mk('p2', 'Другая', 'про сеть и ещё сеть'),
      mk('p3', 'Сеть третья', ''),
    ];
    const res = searchGroups(many, 'сеть');
    const sum = res.groups.reduce((acc, g) => acc + g.matches.length, 0);
    expect(res.total).toBe(sum);
    expect(res.total).toBe(4);
  });

  it('keeps title-matched pages first with stable order', () => {
    const list: Page[] = [
      mk('n1', 'Обычная', 'сеть внутри'),
      mk('t1', 'Сеть раз', 'обычный текст'),
      mk('n2', 'Ещё одна', 'сеть снова'),
      mk('t2', 'Про сеть два', 'ничего'),
    ];
    const res = searchGroups(list, 'сеть');
    expect(res.groups.map((g) => g.page.id)).toEqual(['t1', 't2', 'n1', 'n2']);
  });

  it('returns no groups for an unknown query', () => {
    const res = searchGroups(pages, 'зубр');
    expect(res.groups).toHaveLength(0);
    expect(res.total).toBe(0);
  });
});
