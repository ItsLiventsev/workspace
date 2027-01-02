import { describe, expect, it } from 'vitest';
import {
  buildTimeline,
  filterTimeline,
  flattenTimeline,
  formatTimelineDate,
  groupEntriesByDay,
  pageExcerpt,
  parseTimelineDate,
  timelineDateKey,
  timelineStats,
  toTimelineEntry,
  type TimelineEntry,
} from './timeline';
import type { Page } from './types';

function page(extra: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    title: 'Заметка',
    tags: [],
    blocks: [{ id: 'b1', type: 'p', text: 'Текст заметки' }],
    ...extra,
  };
}

describe('timeline: parseTimelineDate', () => {
  it('разбирает ISO-даты и даты с временем', () => {
    expect(parseTimelineDate('2024-05-01')?.toISOString()).toBe('2024-05-01T00:00:00.000Z');
    expect(parseTimelineDate('2024-05-01T10:20:30Z')?.toISOString()).toBe(
      '2024-05-01T10:20:30.000Z',
    );
    expect(parseTimelineDate('2024-05-01 10:20')?.toISOString()).toBe('2024-05-01T10:20:00.000Z');
    expect(parseTimelineDate('2024-05-01T10:20:30.123Z')?.toISOString()).toBe(
      '2024-05-01T10:20:30.123Z',
    );
  });

  it('учитывает смещение часового пояса', () => {
    expect(parseTimelineDate('2024-05-01T01:00:00+03:00')?.toISOString()).toBe(
      '2024-04-30T22:00:00.000Z',
    );
    expect(parseTimelineDate('2024-05-01T01:00:00-02:30')?.toISOString()).toBe(
      '2024-05-01T03:30:00.000Z',
    );
  });

  it('понимает DD.MM.YYYY', () => {
    expect(parseTimelineDate('01.05.2024')?.toISOString()).toBe('2024-05-01T00:00:00.000Z');
    expect(parseTimelineDate('01.05.2024 12:30')?.toISOString()).toBe('2024-05-01T12:30:00.000Z');
  });

  it('отклоняет некорректные значения', () => {
    expect(parseTimelineDate('')).toBeNull();
    expect(parseTimelineDate(null)).toBeNull();
    expect(parseTimelineDate(undefined)).toBeNull();
    expect(parseTimelineDate('не дата')).toBeNull();
    expect(parseTimelineDate('2024-13-01')).toBeNull();
    expect(parseTimelineDate('2024-02-31')).toBeNull();
    expect(parseTimelineDate('2024-05-01T25:00:00Z')).toBeNull();
    expect(parseTimelineDate('01.13.2024')).toBeNull();
    expect(parseTimelineDate('2024-05-01T10:00:00+99:99')).toBeNull();
  });
});

describe('timeline: ключи и форматирование дат', () => {
  it('timelineDateKey возвращает YYYY-MM-DD в UTC', () => {
    expect(timelineDateKey('2024-05-01T23:30:00-03:00')).toBe('2024-05-02');
    expect(timelineDateKey('2024-05-01T01:00:00+03:00')).toBe('2024-04-30');
    expect(timelineDateKey(new Date('2024-05-01T12:00:00Z'))).toBe('2024-05-01');
    expect(timelineDateKey(new Date('invalid'))).toBeNull();
    expect(timelineDateKey('')).toBeNull();
  });

  it('formatTimelineDate форматирует по-русски', () => {
    expect(formatTimelineDate('2024-05-01', 'short')).toBe('01.05.2024');
    expect(formatTimelineDate('2024-05-01', 'long')).toBe('1 мая 2024');
    expect(formatTimelineDate('2024-05-01', 'month')).toBe('Май 2024');
    expect(formatTimelineDate('2024-01-09', 'long')).toBe('9 января 2024');
    expect(formatTimelineDate('2024-12-31', 'month')).toBe('Декабрь 2024');
    expect(formatTimelineDate(new Date('2024-03-08T00:00:00Z'), 'long')).toBe('8 марта 2024');
    expect(formatTimelineDate('битая дата')).toBe('');
  });
});

describe('timeline: выноска pageExcerpt', () => {
  it('собирает текст блоков, сжимает пробелы и обрезает с многоточием', () => {
    const p = page({
      blocks: [
        { id: '1', type: 'divider', text: '' },
        { id: '2', type: 'p', text: '  Первый   абзац\nс переносом ' },
        { id: '3', type: 'link', text: 'и [ссылка](https://example.com)' },
        { id: '4', type: 'tags', text: 'мусор' },
      ],
    });
    expect(pageExcerpt(p)).toBe('Первый абзац с переносом и ссылка');
    const short = pageExcerpt(p, 12);
    expect(short.length).toBeLessThanOrEqual(12);
    expect(short.endsWith('…')).toBe(true);
  });

  it('пустая страница даёт пустую выноску, лимит <= 1 корректен', () => {
    expect(pageExcerpt(page({ blocks: [] }))).toBe('');
    expect(pageExcerpt(page(), 1)).toBe('…');
    expect(pageExcerpt(page(), 0)).toBe('Текст заметки');
  });
});

describe('timeline: toTimelineEntry и фильтры', () => {
  it('auto берёт edited, затем created, затем свойства', () => {
    const a = toTimelineEntry(
      page({ created: '2024-01-01T00:00:00Z', edited: '2024-02-02T10:00:00Z', tags: ['Работа'] }),
    );
    expect(a?.date).toBe('2024-02-02');
    expect(a?.source).toBe('edited');
    expect(a?.timestamp).toBe('2024-02-02T10:00:00.000Z');

    const b = toTimelineEntry(page({ created: '2024-01-01', edited: undefined }));
    expect(b?.date).toBe('2024-01-01');
    expect(b?.source).toBe('created');

    const c = toTimelineEntry(page({ created: undefined, edited: undefined, properties: { date: '2024-03-03' } }));
    expect(c?.date).toBe('2024-03-03');
    expect(c?.source).toBe('created');

    const d = toTimelineEntry(page({ created: undefined, edited: undefined, properties: { date: '2024-03-03' } }), {
      source: 'created',
    });
    expect(d).toBeNull();
  });

  it('страницы без даты и с нераспознанной датой пропускаются', () => {
    expect(toTimelineEntry(page())).toBeNull();
    expect(toTimelineEntry(page({ created: 'когда-то' }))).toBeNull();
  });

  it('фильтрует по тегу (регистр и # не важны)', () => {
    const pages = [
      page({ id: 'a', title: 'A', created: '2024-05-01', tags: ['Работа', 'важное'] }),
      page({ id: 'b', title: 'B', created: '2024-05-01', tags: ['дом'] }),
    ];
    const res = toTimelineEntry(pages[0]!, { tag: '#РАБОТА' });
    expect(res?.pageId).toBe('a');
    expect(toTimelineEntry(pages[1]!, { tag: 'работа' })).toBeNull();
    expect(buildTimeline(pages, { tag: 'важное' })).toHaveLength(1);
  });

  it('фильтрует по периоду включительно', () => {
    const pages = [
      page({ id: 'a', created: '2024-04-30' }),
      page({ id: 'b', created: '2024-05-01' }),
      page({ id: 'c', created: '2024-05-02' }),
      page({ id: 'd', created: '2024-05-03' }),
    ];
    const res = buildTimeline(pages, { from: '2024-05-01', to: '2024-05-02' });
    expect(flattenTimeline(res).map((e) => e.pageId)).toEqual(['c', 'b']);
  });
});

describe('timeline: группировка и сортировка', () => {
  const pages = [
    page({ id: '1', title: 'Старая', created: '2024-04-01T09:00:00Z' }),
    page({ id: '2', title: 'Утро', created: '2024-05-01T08:00:00Z' }),
    page({ id: '3', title: 'Вечер', created: '2024-05-01T20:00:00Z' }),
    page({ id: '4', title: 'Май 2', created: '2024-05-02T12:00:00Z' }),
  ];

  it('группирует по дням и сортирует новые сверху по умолчанию', () => {
    const days = buildTimeline(pages);
    expect(days.map((d) => d.date)).toEqual(['2024-05-02', '2024-05-01', '2024-04-01']);
    const may1 = days[1]?.entries.map((e) => e.title);
    expect(may1).toEqual(['Вечер', 'Утро']);
  });

  it('сортировка asc и ограничение limit', () => {
    const asc = buildTimeline(pages, { order: 'asc' });
    expect(asc.map((d) => d.date)).toEqual(['2024-04-01', '2024-05-01', '2024-05-02']);
    expect(asc[1]?.entries.map((e) => e.title)).toEqual(['Утро', 'Вечер']);

    const limited = buildTimeline(pages, { limit: 2 });
    expect(flattenTimeline(limited).map((e) => e.pageId)).toEqual(['4', '3']);
  });

  it('groupEntriesByDay сортирует одинаковые метки по заголовку и id', () => {
    const entries: TimelineEntry[] = [
      { pageId: 'b', title: 'Б', date: '2024-05-01', timestamp: '2024-05-01T10:00:00.000Z', tags: [], excerpt: '', source: 'created' },
      { pageId: 'a', title: 'А', date: '2024-05-01', timestamp: '2024-05-01T10:00:00.000Z', tags: [], excerpt: '', source: 'created' },
      { pageId: 'c', title: 'В', date: '2024-05-01', timestamp: '2024-05-01T09:00:00.000Z', tags: [], excerpt: '', source: 'created' },
    ];
    const days = groupEntriesByDay(entries, 'desc');
    expect(days[0]?.entries.map((e) => e.pageId)).toEqual(['a', 'b', 'c']);
  });

  it('filterTimeline фильтрует собранные дни по тегу и периоду', () => {
    const days = buildTimeline([
      page({ id: '1', created: '2024-05-01', tags: ['x'] }),
      page({ id: '2', created: '2024-05-02', tags: ['y'] }),
      page({ id: '3', created: '2024-05-03', tags: ['X'] }),
    ]);
    const onlyX = filterTimeline(days, { tag: 'x' });
    expect(flattenTimeline(onlyX).map((e) => e.pageId)).toEqual(['3', '1']);
    const period = filterTimeline(days, { from: '2024-05-02', to: '2024-05-02' });
    expect(flattenTimeline(period).map((e) => e.pageId)).toEqual(['2']);
  });

  it('timelineStats возвращает дни, записи и крайние даты', () => {
    const days = buildTimeline(pages);
    expect(timelineStats(days)).toEqual({
      days: 3,
      entries: 4,
      firstDate: '2024-04-01',
      lastDate: '2024-05-02',
    });
    expect(timelineStats([])).toEqual({ days: 0, entries: 0, firstDate: null, lastDate: null });
  });
});
