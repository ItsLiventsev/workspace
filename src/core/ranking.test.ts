import { describe, expect, it } from 'vitest';
import {
  frecencyScore,
  fuzzyScore,
  rankPages,
  searchHeadings,
  touchFrecency,
  type FrecencyEntry,
} from './ranking';
import type { Page } from './types';

const DAY = 86_400_000;

function mk(id: string, title: string, extra: Partial<Page> = {}): Page {
  return { id, fileName: id, title, tags: [], blocks: [{ id: `${id}-b`, type: 'p', text: '' }], ...extra };
}

describe('fuzzyScore', () => {
  it('нет совпадения → 0, пустой запрос → 0', () => {
    expect(fuzzyScore('xyz', 'Конспект')).toBe(0);
    expect(fuzzyScore('', 'Конспект')).toBe(0);
    expect(fuzzyScore('abc', '')).toBe(0);
  });

  it('точное вхождение и начало строки ценятся выше «разброса» букв', () => {
    const exactStart = fuzzyScore('кон', 'Конспект');
    const exactMiddle = fuzzyScore('спек', 'Конспект');
    // «кс» — подпоследовательность без точного вхождения («кт» было бы подстрокой в конце слова).
    const spread = fuzzyScore('кс', 'Конспект');
    expect(exactStart).toBeGreaterThan(exactMiddle);
    expect(exactMiddle).toBeGreaterThan(spread);
    expect(spread).toBeGreaterThan(0);
  });

  it('не учитывает регистр и находит подпоследовательность', () => {
    expect(fuzzyScore('встр', 'ВСТРЕЧА')).toBeGreaterThan(0);
    expect(fuzzyScore('кнсп', 'Конспект')).toBeGreaterThan(0);
  });

  it('начало слова даёт бонус', () => {
    expect(fuzzyScore('пл', 'План проекта')).toBeGreaterThan(fuzzyScore('пт', 'План проекта'));
  });
});

describe('frecency', () => {
  const now = 1_800_000_000_000;

  it('touchFrecency увеличивает счётчик и обновляет время', () => {
    let map: Record<string, FrecencyEntry> = {};
    map = touchFrecency(map, 'a', now);
    map = touchFrecency(map, 'a', now + 1000);
    expect(map.a).toEqual({ count: 2, last: now + 1000 });
  });

  it('свежее и частое ценится выше; старые записи затухают', () => {
    const fresh: FrecencyEntry = { count: 1, last: now };
    const old: FrecencyEntry = { count: 1, last: now - 60 * DAY };
    const often: FrecencyEntry = { count: 4, last: now - 30 * DAY };
    expect(frecencyScore(undefined, now)).toBe(0);
    expect(frecencyScore(fresh, now)).toBeGreaterThan(frecencyScore(old, now));
    expect(frecencyScore(often, now)).toBeGreaterThan(frecencyScore(old, now));
  });
});

describe('rankPages', () => {
  const now = 1_800_000_000_000;
  const pages = [
    mk('meet', 'Встреча по проекту'),
    mk('plan', 'План проекта', { tags: ['проекты'] }),
    mk('notes', 'Конспект лекции'),
  ];

  it('запрос ранжирует по заголовку: начало слова выше середины', () => {
    const res = rankPages(pages, 'план', { now });
    expect(res[0].page.id).toBe('plan');
    expect(res.some((r) => r.page.id === 'notes')).toBe(false);
  });

  it('находит по тегам', () => {
    const res = rankPages(pages, 'проекты', { now });
    expect(res.some((r) => r.page.id === 'plan')).toBe(true);
  });

  it('frecency усиливает релевантность, пустой запрос — частые/недавние', () => {
    const frecency = { notes: { count: 5, last: now } };
    const res = rankPages(pages, '', { frecency, now });
    expect(res).toHaveLength(1);
    expect(res[0].page.id).toBe('notes');
    const withBoost = rankPages(pages, 'проект', { frecency, now });
    expect(withBoost.length).toBeGreaterThanOrEqual(2);
  });

  it('limit ограничивает выдачу', () => {
    expect(rankPages(pages, 'проект', { now, limit: 1 })).toHaveLength(1);
  });
});

describe('searchHeadings (режим #)', () => {
  const pages: Page[] = [
    {
      ...mk('p1', 'Страница'),
      blocks: [
        { id: 'h1', type: 'h1', text: 'Цели проекта' },
        { id: 'p', type: 'p', text: 'Цели проекта в тексте' },
        { id: 'h2', type: 'h2', text: 'Риски' },
      ],
    },
  ];

  it('ищет только по заголовкам h1–h3', () => {
    const hits = searchHeadings(pages, 'цел');
    expect(hits).toHaveLength(1);
    expect(hits[0].blockId).toBe('h1');
    expect(hits[0].level).toBe('h1');
  });

  it('пустой запрос ничего не возвращает; limit работает', () => {
    expect(searchHeadings(pages, '  ')).toEqual([]);
    expect(searchHeadings(pages, 'и', { limit: 1 }).length).toBeLessThanOrEqual(1);
  });
});
