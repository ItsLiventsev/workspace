import { describe, expect, it } from 'vitest';
import { backlinksOf, extractWikiLinks, findPageByTitle, pageWikiLinks } from './wiki';
import type { Block, Page } from './types';

const blk = (id: string, type: Block['type'], text: string): Block => ({ id, type, text });

const mk = (id: string, title: string, blocks: Block[] = []): Page => ({
  id,
  title,
  tags: [],
  blocks,
});

describe('extractWikiLinks', () => {
  it('extracts a single link', () => {
    expect(extractWikiLinks('см. [[Заметки]] далее')).toEqual(['Заметки']);
  });

  it('extracts multiple links in order', () => {
    expect(extractWikiLinks('[[Первая]] и [[Вторая]] и [[Третья]]')).toEqual([
      'Первая',
      'Вторая',
      'Третья',
    ]);
  });

  it('deduplicates case-insensitively keeping first spelling', () => {
    expect(extractWikiLinks('[[Заметки]] [[заметки]] [[ЗАМЕТКИ]] [[План]]')).toEqual([
      'Заметки',
      'План',
    ]);
  });

  it('uses target of alias form and never includes the label', () => {
    const links = extractWikiLinks('[[Цель|Подпись]]');
    expect(links).toEqual(['Цель']);
    expect(links).not.toContain('Подпись');
  });

  it('trims titles and skips empty ones', () => {
    expect(extractWikiLinks('[[  Цель  ]] и [[   ]]')).toEqual(['Цель']);
  });

  it('returns empty array for empty text', () => {
    expect(extractWikiLinks('')).toEqual([]);
  });
});

describe('pageWikiLinks', () => {
  it('collects unique titles across non-code blocks', () => {
    const page = mk('p1', 'Страница', [
      blk('1', 'p', 'ссылка [[Цель]]'),
      blk('2', 'h1', 'ещё [[Цель|Синоним]]'),
      blk('3', 'p', '[[Другая]]'),
    ]);
    expect(pageWikiLinks(page)).toEqual(['Цель', 'Другая']);
  });

  it('skips code and canvas blocks', () => {
    const page = mk('p1', 'Страница', [
      blk('1', 'p', '[[Видно]]'),
      blk('2', 'code', 'const x = "[[ВКоде]]";'),
      blk('3', 'canvas', '[[ВКанвасе]]'),
    ]);
    expect(pageWikiLinks(page)).toEqual(['Видно']);
  });

  it('skips empty titles', () => {
    const page = mk('p1', 'Страница', [blk('1', 'p', '[[   ]] [[ ]]')]);
    expect(pageWikiLinks(page)).toEqual([]);
  });
});

describe('findPageByTitle', () => {
  const pages: Page[] = [
    mk('a', 'Заметки по сети'),
    mk('b', 'Рецепт пирога'),
  ];

  it('finds case-insensitively and trims the query', () => {
    expect(findPageByTitle(pages, 'рецепт пирога')?.id).toBe('b');
    expect(findPageByTitle(pages, '  ЗАМЕТКИ ПО СЕТИ  ')?.id).toBe('a');
  });

  it('returns undefined for unknown title', () => {
    expect(findPageByTitle(pages, 'Несуществующая')).toBeUndefined();
  });

  it('returns undefined for empty title or empty pages', () => {
    expect(findPageByTitle(pages, '')).toBeUndefined();
    expect(findPageByTitle(pages, '   ')).toBeUndefined();
    expect(findPageByTitle([], 'Заметки по сети')).toBeUndefined();
  });
});

describe('backlinksOf', () => {
  const target = mk('t', 'Цель', [blk('1', 'p', 'сама на себя [[Цель]]')]);
  const refA = mk('a', 'Источник A', [blk('1', 'p', 'ссылка [[Цель]]')]);
  const refB = mk('b', 'Источник B', [blk('1', 'h2', 'ссылка [[цель|туда]]')]);
  const sameTitle = mk('dup', 'цель', [blk('1', 'p', 'дубль заголовка')]);
  const other = mk('c', 'Другое', [blk('1', 'p', 'без ссылок')]);
  const pages: Page[] = [target, refA, sameTitle, refB, other];

  it('returns both referrers in source order', () => {
    const res = backlinksOf(pages, target);
    expect(res.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('excludes the target itself', () => {
    expect(backlinksOf(pages, target).some((p) => p.id === 't')).toBe(false);
  });

  it('excludes pages with the same title as the target', () => {
    expect(backlinksOf(pages, target).some((p) => p.id === 'dup')).toBe(false);
  });

  it('ignores links inside code and canvas blocks', () => {
    const coded = mk('d', 'В коде', [
      blk('1', 'code', '[[Цель]]'),
      blk('2', 'canvas', '[[Цель]]'),
    ]);
    expect(backlinksOf([target, coded], target)).toEqual([]);
  });

  it('returns empty for empty title or empty pages', () => {
    expect(backlinksOf(pages, mk('e', '  '))).toEqual([]);
    expect(backlinksOf([], target)).toEqual([]);
  });
});
