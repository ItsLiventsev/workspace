import { describe, expect, it } from 'vitest';
import {
  allTags,
  makeSnippet,
  matchesPropertyFilters,
  parsePropertyFilters,
  searchBlocks,
  searchBm25,
  searchGroups,
  searchPages,
} from './search';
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

/* ------------------------------------------------------------------ */
/* Расширенный поиск: regex, свойства, блоки, BM25                     */
/* ------------------------------------------------------------------ */

const richPages: Page[] = [
  {
    id: 'r1',
    title: 'Сеть дома',
    tags: ['сеть'],
    properties: { status: 'done', priority: '2', area: 'дом' },
    blocks: [
      { id: 'rb1', type: 'p', text: 'Маршрутизатор и коммутатор' },
      { id: 'rb2', type: 'p', text: 'Настройка сети и Wi-Fi' },
    ],
  },
  {
    id: 'r2',
    title: 'Работа',
    tags: ['работа'],
    properties: { status: 'open', priority: '10' },
    blocks: [
      { id: 'rb3', type: 'p', text: 'Отчёт по проекту сети' },
      { id: 'rb4', type: 'p', text: 'ещё одна строка про сеть' },
    ],
  },
  {
    id: 'r3',
    title: 'Дача',
    tags: [],
    properties: { status: 'done' },
    blocks: [{ id: 'rb5', type: 'p', text: 'Покрасить забор' }],
  },
  {
    id: 'r4',
    title: 'Пустая',
    tags: [],
    blocks: [{ id: 'rb6', type: 'p', text: 'ничего особенного' }],
  },
];

describe('расширенный поиск: regex и регистр', () => {
  it('ищет по регулярному выражению в заголовке и тексте', () => {
    const hits = searchPages(richPages, 'сет[ьи]', { regex: true });
    expect(hits.map((h) => h.page.id).sort()).toEqual(['r1', 'r2']);
    expect(hits.find((h) => h.page.id === 'r1')?.where).toBe('title');
  });

  it('при некорректном regex откатывается к подстрочному поиску', () => {
    const p: Page = {
      id: 'x',
      title: 'Цена',
      tags: [],
      blocks: [{ id: 'b', type: 'p', text: 'цена [руб] указана' }],
    };
    const hits = searchPages([p], '[', { regex: true });
    expect(hits).toHaveLength(1);
    expect(hits[0].page.id).toBe('x');
    expect(hits[0].where).toBe('text');
  });

  it('учитывает регистр при caseSensitive', () => {
    expect(searchPages(richPages, 'СЕТЬ', { caseSensitive: true })).toHaveLength(0);
    expect(searchPages(richPages, 'Сеть', { caseSensitive: true })[0].page.id).toBe('r1');
    expect(searchPages(richPages, 'СЕТЬ').some((h) => h.page.id === 'r1')).toBe(true);
  });

  it('ищет слово целиком при word', () => {
    const p: Page = {
      id: 'w',
      title: 'Слова',
      tags: [],
      blocks: [
        { id: 'w1', type: 'p', text: 'подсеть тут' },
        { id: 'w2', type: 'p', text: 'сеть дома' },
      ],
    };
    const loose = searchPages([p], 'сеть');
    expect(loose[0].blockId).toBe('w1');
    const exact = searchPages([p], 'сеть', { word: true });
    expect(exact[0].blockId).toBe('w2');
  });

  it('строит сниппет вокруг regex-совпадения с многоточиями', () => {
    const p: Page = {
      id: 'long',
      title: 'Длинная',
      tags: [],
      blocks: [{ id: 'b', type: 'p', text: 'а'.repeat(60) + '12345' + 'б'.repeat(60) }],
    };
    const hits = searchPages([p], '\\d+', { regex: true });
    expect(hits).toHaveLength(1);
    expect(hits[0].snippet.includes('12345')).toBe(true);
    expect(hits[0].snippet.startsWith('…')).toBe(true);
    expect(hits[0].snippet.endsWith('…')).toBe(true);
    expect(hits[0].blockId).toBe('b');
  });
});

describe('расширенный поиск: фильтры свойств', () => {
  it('parsePropertyFilters выделяет prop:key=value и prop:key!=value', () => {
    const parsed = parsePropertyFilters('отчёт prop:status=done prop:area!="мой дом" текст');
    expect(parsed.text).toBe('отчёт текст');
    expect(parsed.filters).toEqual([
      { key: 'status', value: 'done', negate: false },
      { key: 'area', value: 'мой дом', negate: true },
    ]);
  });

  it('parsePropertyFilters не меняет запрос без фильтров', () => {
    expect(parsePropertyFilters('  просто текст  ')).toEqual({
      text: 'просто текст',
      filters: [],
    });
  });

  it('фильтрует страницы по свойству из запроса', () => {
    const done = searchPages(richPages, 'prop:status=done');
    expect(done.map((h) => h.page.id)).toEqual(['r1', 'r3']);
    const open = searchPages(richPages, 'prop:status=open');
    expect(open.map((h) => h.page.id)).toEqual(['r2']);
  });

  it('prop:key!=value включает страницы без свойства', () => {
    const res = searchPages(richPages, 'prop:status!=done');
    expect(res.map((h) => h.page.id)).toEqual(['r2', 'r4']);
  });

  it('combines prop-фильтр с текстовым запросом', () => {
    const res = searchPages(richPages, 'сеть prop:status=done');
    expect(res.map((h) => h.page.id)).toEqual(['r1']);
  });

  it('поддерживает opts.properties как объект и массив', () => {
    const byObject = searchPages(richPages, '', { properties: { status: 'done' } });
    expect(byObject.map((h) => h.page.id)).toEqual(['r1', 'r3']);
    const byArray = searchPages(richPages, '', {
      properties: [{ key: 'area', value: 'дом', negate: false }],
    });
    expect(byArray.map((h) => h.page.id)).toEqual(['r1']);
    const negated = searchPages(richPages, '', {
      properties: { area: '!=дом' },
    });
    expect(negated.map((h) => h.page.id)).toEqual(['r2', 'r3', 'r4']);
  });

  it('matchesPropertyFilters сравнивает без учёта регистра и по мультивыбору', () => {
    const p: Page = {
      id: 'p',
      title: 'P',
      tags: [],
      blocks: [],
      properties: { Status: 'Done', tags2: 'красный, синий' },
    };
    expect(matchesPropertyFilters(p, [{ key: 'status', value: 'done' }])).toBe(true);
    expect(matchesPropertyFilters(p, [{ key: 'Status', value: 'DONE' }], true)).toBe(false);
    expect(matchesPropertyFilters(p, [{ key: 'tags2', value: 'синий' }])).toBe(true);
  });

  it('searchGroups также применяет prop-фильтры и regex', () => {
    const res = searchGroups(richPages, 'сеть prop:status=open', { regex: false });
    expect(res.groups.map((g) => g.page.id)).toEqual(['r2']);
    const regexRes = searchGroups(richPages, 'сет[ьи]', { regex: true });
    expect(regexRes.groups.map((g) => g.page.id).sort()).toEqual(['r1', 'r2']);
  });
});

describe('поиск по блокам', () => {
  it('includeBlocks возвращает отдельные совпадения с blockId', () => {
    const page: Page = {
      id: 'multi',
      title: 'Разное',
      tags: [],
      blocks: [
        { id: 'b1', type: 'p', text: 'первая мука тут' },
        { id: 'b2', type: 'p', text: 'без совпадений' },
        { id: 'b3', type: 'p', text: 'вторая мука тут' },
      ],
    };
    const one = searchPages([page], 'мука');
    expect(one).toHaveLength(1);
    expect(one[0].blockId).toBe('b1');
    const many = searchPages([page], 'мука', { includeBlocks: true });
    expect(many.map((h) => h.blockId)).toEqual(['b1', 'b3']);
  });

  it('searchBlocks возвращает blockId, индекс блока и фрагмент', () => {
    const hits = searchBlocks(richPages, 'сеть');
    // Литеральный поиск: «сеть» есть только в rb4 («сети» в rb3 — другое слово).
    expect(hits.map((h) => [h.page.id, h.blockId, h.blockIndex])).toEqual([['r2', 'rb4', 1]]);
    expect(hits[0].snippet).toContain('сеть');
  });

  it('searchBlocks поддерживает фильтры свойств и regex', () => {
    const filtered = searchBlocks(richPages, 'сеть', { properties: { status: 'open' } });
    expect(filtered).toHaveLength(1);
    const regexHits = searchBlocks(richPages, 'сет[ьи]', { regex: true });
    expect(regexHits.every((h) => h.snippet.includes('сет'))).toBe(true);
    expect(regexHits.map((h) => h.blockId)).toContain('rb2');
  });

  it('searchBlocks поддерживает фильтры свойств и regex', () => {
    const filtered = searchBlocks(richPages, 'сет', { properties: { status: 'open' } });
    expect(filtered.map((h) => h.blockId)).toEqual(['rb3', 'rb4']);
    const regexHits = searchBlocks(richPages, 'сет[ьи]', { regex: true });
    expect(regexHits.every((h) => h.snippet.includes('сет'))).toBe(true);
    expect(regexHits.map((h) => h.blockId)).toContain('rb2');
  });

  it('searchBlocks возвращает пустой список для пустого запроса', () => {
    expect(searchBlocks(richPages, '')).toEqual([]);
  });
});

describe('ранжирование BM25', () => {
  it('ранжирует по оценке BM25 по убыванию и возвращает score/matchedTerms', () => {
    const docs: Page[] = [
      {
        id: 'weak',
        title: 'Другое',
        tags: [],
        blocks: [{ id: 'w1', type: 'p', text: 'кофе и много других разных слов о погоде' }],
      },
      {
        id: 'strong',
        title: 'Рецепт',
        tags: [],
        blocks: [
          { id: 's1', type: 'p', text: 'кофе кофе кофе кофе' },
          { id: 's2', type: 'p', text: 'крепкий кофе' },
        ],
      },
    ];
    const hits = searchBm25(docs, 'кофе');
    expect(hits).toHaveLength(2);
    expect(hits[0].page.id).toBe('strong');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
    expect(hits[0].matchedTerms.length).toBeGreaterThan(0);
    expect(hits[0].blockId).toBe('s1');
    expect(hits[0].snippet).toContain('кофе');
  });

  it('searchPages с rank: bm25 возвращает score и порядок по релевантности', () => {
    const docs: Page[] = [
      {
        id: 'weak',
        title: 'Другое',
        tags: [],
        blocks: [{ id: 'w1', type: 'p', text: 'кофе и много других разных слов о погоде' }],
      },
      {
        id: 'strong',
        title: 'Рецепт',
        tags: [],
        blocks: [{ id: 's1', type: 'p', text: 'кофе кофе кофе кофе' }],
      },
    ];
    const hits = searchPages(docs, 'кофе', { rank: 'bm25' });
    expect(hits[0].page.id).toBe('strong');
    expect(hits[0].score).toBeGreaterThan(hits[1].score ?? 0);
  });

  it('searchBm25 применяет фильтры тега и свойств до ранжирования', () => {
    const hits = searchBm25(richPages, 'сеть', { properties: { status: 'open' } });
    expect(hits).toHaveLength(1);
    expect(hits[0].page.id).toBe('r2');
    expect(hits[0].where).toBe('text');
    const titled = searchBm25(richPages, 'сеть', { tag: 'сеть' });
    expect(titled[0].page.id).toBe('r1');
    expect(titled[0].where).toBe('title');
  });

  it('searchBm25 возвращает пустой список для стоп-слов и пустого запроса', () => {
    expect(searchBm25(richPages, '')).toEqual([]);
    expect(searchBm25(richPages, 'и на в')).toEqual([]);
  });
});
