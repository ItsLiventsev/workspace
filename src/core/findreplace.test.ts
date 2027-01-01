import { describe, expect, it } from 'vitest';
import { findInPage, findInText, getFindError, replaceInPage } from './findreplace';
import type { Block, BlockType, Page } from './types';

const mk = (blocks: Block[], id = 'p1'): Page => ({
  id,
  title: 'Страница',
  tags: [],
  blocks,
});

const b = (id: string, text: string, type: BlockType = 'p'): Block => ({ id, type, text });

describe('findInPage', () => {
  it('returns [] for an empty query', () => {
    const page = mk([b('1', 'кот в мешке')]);
    expect(findInPage(page, '')).toEqual([]);
  });

  it('treats whitespace query as a valid search', () => {
    const page = mk([b('1', 'мой кот спит')]);
    const matches = findInPage(page, ' ');
    expect(matches.map((m) => m.start)).toEqual([3, 7]);
    expect(findInPage(page, '   ')).toEqual([]);
  });

  it('is case-insensitive by default and respects caseSensitive', () => {
    const page = mk([b('1', 'Кот и кот, КОТ')]);
    expect(findInPage(page, 'кот').map((m) => m.start)).toEqual([0, 6, 11]);
    expect(findInPage(page, 'Кот', { caseSensitive: true }).map((m) => m.start)).toEqual([0]);
    expect(findInPage(page, 'КОТ', { caseSensitive: true }).map((m) => m.start)).toEqual([11]);
  });

  it('finds multiple matches in one block with correct start/end', () => {
    const page = mk([b('1', 'abc abc abc')]);
    const matches = findInPage(page, 'abc');
    expect(matches).toHaveLength(3);
    expect(matches.map((m) => [m.start, m.end])).toEqual([
      [0, 3],
      [4, 7],
      [8, 11],
    ]);
    expect(matches.every((m) => m.blockId === '1' && m.blockIndex === 0)).toBe(true);
  });

  it('returns matches across blocks in page order', () => {
    const page = mk([
      b('a', 'кот раз'),
      b('empty', ''),
      b('img', 'кот на картинке', 'image'),
      b('b', 'два кота'),
    ]);
    const matches = findInPage(page, 'кот');
    expect(matches.map((m) => [m.blockId, m.blockIndex, m.start])).toEqual([
      ['a', 0, 0],
      ['b', 3, 4],
    ]);
  });

  it('builds plain snippet for short text and ellipsis for long text', () => {
    const short = mk([b('1', 'мой кот спит')]);
    expect(findInPage(short, 'кот')[0].snippet).toBe('мой кот спит');

    const long = mk([b('1', 'a'.repeat(50) + 'кот' + 'b'.repeat(50))]);
    expect(findInPage(long, 'кот')[0].snippet).toBe(
      '…' + 'a'.repeat(30) + 'кот' + 'b'.repeat(30) + '…',
    );

    const leftCut = mk([b('1', 'x'.repeat(40) + 'кот')]);
    expect(findInPage(leftCut, 'кот')[0].snippet).toBe('…' + 'x'.repeat(30) + 'кот');
  });

  it('collapses newlines to spaces in snippet', () => {
    const page = mk([b('1', 'строка один\nкот\nстрока два')]);
    expect(findInPage(page, 'кот')[0].snippet).toBe('строка один кот строка два');
  });

  it('wholeWord skips matches inside other words', () => {
    const inside = mk([b('1', 'который')]);
    expect(findInPage(inside, 'кот', { wholeWord: true })).toEqual([]);

    const mixed = mk([b('1', 'который мой кот спит')]);
    const found = findInPage(mixed, 'кот', { wholeWord: true });
    expect(found.map((m) => [m.start, m.end])).toEqual([[12, 15]]);
  });

  it('wholeWord matches standalone word at text edges and skips digit-bordered matches', () => {
    const page = mk([b('1', 'кот'), b('2', 'кот2'), b('3', '5кот'), b('4', 'кот!')]);
    const found = findInPage(page, 'кот', { wholeWord: true });
    expect(found.map((m) => m.blockId)).toEqual(['1', '4']);
  });

  it('does not search skipped block types', () => {
    const skipped: BlockType[] = ['canvas', 'image', 'pdf', 'divider', 'db'];
    const blocks: Block[] = [
      ...skipped.map((t, i) => b(`s${i}`, 'кот тут', t)),
      b('p', 'кот здесь', 'p'),
      b('h1', 'кот заголовок', 'h1'),
      b('h2', 'кот подзаголовок', 'h2'),
      b('h3', 'кот третий', 'h3'),
      b('bul', 'кот список', 'bullets'),
      b('ord', 'кот нумерованный', 'ordered'),
      b('todo', 'кот задача', 'todo'),
      b('quote', 'кот цитата', 'quote'),
      b('code', 'кот код', 'code'),
      b('call', 'кот выноска', 'callout'),
      b('table', '| кот | x |', 'table'),
    ];
    const page = mk(blocks);
    const found = findInPage(page, 'кот');
    expect(found.map((m) => m.blockId)).toEqual([
      'p', 'h1', 'h2', 'h3', 'bul', 'ord', 'todo', 'quote', 'code', 'call', 'table',
    ]);
  });

  it('skips blocks with empty text', () => {
    const page = mk([b('1', '', 'p'), b('2', 'кот')]);
    expect(findInPage(page, 'кот').map((m) => m.blockId)).toEqual(['2']);
  });

  it('does not treat query as a regular expression', () => {
    const page = mk([b('1', 'цена 100$ и (скобки) [x]')]);
    expect(findInPage(page, '100$')).toHaveLength(1);
    expect(findInPage(page, '(скобки)')).toHaveLength(1);
    expect(findInPage(page, '[x]')).toHaveLength(1);
    expect(findInPage(page, '.')).toHaveLength(0);
  });
});

describe('replaceInPage', () => {
  it('replaces all occurrences and preserves other blocks, original page unchanged', () => {
    const original = mk([
      b('1', 'кот и кот'),
      b('2', 'без совпадений'),
      b('img', 'кот', 'image'),
      b('3', 'ещё Кот'),
    ]);
    const result = replaceInPage(original, 'кот', 'пёс', { all: true });

    expect(result.replaced).toBe(3);
    expect(result.page).not.toBe(original);
    expect(result.page.blocks.map((x) => x.text)).toEqual([
      'пёс и пёс',
      'без совпадений',
      'кот',
      'ещё пёс',
    ]);
    // Исходная страница не мутирована.
    expect(original.blocks.map((x) => x.text)).toEqual([
      'кот и кот',
      'без совпадений',
      'кот',
      'ещё Кот',
    ]);
    // Неизменённые блоки сохраняют ссылки.
    expect(result.page.blocks[1]).toBe(original.blocks[1]);
    expect(result.page.blocks[2]).toBe(original.blocks[2]);
    expect(result.page.blocks[0]).not.toBe(original.blocks[0]);
  });

  it('replaces case-sensitively when requested', () => {
    const original = mk([b('1', 'Кот и кот')]);
    const result = replaceInPage(original, 'кот', 'X', { all: true, caseSensitive: true });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0].text).toBe('Кот и X');
  });

  it('replaces only the first occurrence by default', () => {
    const original = mk([b('1', 'кот и кот')]);
    const result = replaceInPage(original, 'кот', 'пёс');
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0].text).toBe('пёс и кот');
    expect(original.blocks[0].text).toBe('кот и кот');
  });

  it('replaces the first match across blocks when blockId is not given', () => {
    const original = mk([b('1', 'нет тут'), b('2', 'кот раз'), b('3', 'кот два')]);
    const result = replaceInPage(original, 'кот', 'пёс');
    expect(result.replaced).toBe(1);
    expect(result.page.blocks.map((x) => x.text)).toEqual(['нет тут', 'пёс раз', 'кот два']);
    expect(result.page.blocks[0]).toBe(original.blocks[0]);
    expect(result.page.blocks[2]).toBe(original.blocks[2]);
  });

  it('replaces the exact occurrence at blockId+start, not an earlier one in another block', () => {
    const original = mk([
      b('1', 'кот и кот'),
      b('2', 'кот и кот'),
    ]);
    const result = replaceInPage(original, 'кот', 'пёс', { blockId: '2', start: 6 });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0]).toBe(original.blocks[0]);
    expect(result.page.blocks[1].text).toBe('кот и пёс');
  });

  it('returns replaced 0 when blockId+start does not match an occurrence', () => {
    const original = mk([b('1', 'кот и кот')]);
    const noStart = replaceInPage(original, 'кот', 'пёс', { blockId: '1', start: 1 });
    expect(noStart.replaced).toBe(0);
    expect(noStart.page.blocks).toEqual(original.blocks);

    const noBlock = replaceInPage(original, 'кот', 'пёс', { blockId: 'zzz', start: 0 });
    expect(noBlock.replaced).toBe(0);
    expect(noBlock.page).toBe(original);

    const skippedBlock = replaceInPage(
      mk([b('img', 'кот', 'image')]),
      'кот',
      'пёс',
      { blockId: 'img', start: 0 },
    );
    expect(skippedBlock.replaced).toBe(0);
  });

  it('replaces occurrence at blockId without start as the first one in that block', () => {
    const original = mk([b('1', 'кот и кот')]);
    const result = replaceInPage(original, 'кот', 'пёс', { blockId: '1' });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0].text).toBe('пёс и кот');
  });

  it('inserts replacement literally without interpreting $& and $1', () => {
    const original = mk([b('1', 'кот и кот')]);
    const result = replaceInPage(original, 'кот', '$&$1$$', { all: true });
    expect(result.replaced).toBe(2);
    expect(result.page.blocks[0].text).toBe('$&$1$$ и $&$1$$');
  });

  it('returns replaced 0 and unchanged blocks when nothing matches', () => {
    const original = mk([b('1', 'кот'), b('2', 'пёс')]);
    const result = replaceInPage(original, 'слон', 'X', { all: true });
    expect(result.replaced).toBe(0);
    expect(result.page.blocks).toEqual(original.blocks);
    expect(result.page.blocks[0]).toBe(original.blocks[0]);
    expect(result.page).toBe(original);
  });

  it('returns replaced 0 for an empty query', () => {
    const original = mk([b('1', 'кот')]);
    const result = replaceInPage(original, '', 'X', { all: true });
    expect(result.replaced).toBe(0);
    expect(result.page).toBe(original);
    expect(original.blocks[0].text).toBe('кот');
  });

  it('respects wholeWord when replacing', () => {
    const original = mk([b('1', 'который и кот')]);
    const result = replaceInPage(original, 'кот', 'пёс', { all: true, wholeWord: true });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0].text).toBe('который и пёс');
  });

  it('replaces non-overlapping occurrences left to right', () => {
    const original = mk([b('1', 'aaaa')]);
    const result = replaceInPage(original, 'aa', 'b', { all: true });
    expect(result.replaced).toBe(2);
    expect(result.page.blocks[0].text).toBe('bb');
  });

  it('does not mutate the original block objects when replacing all', () => {
    const original = mk([b('1', 'кот')]);
    const snapshot = JSON.parse(JSON.stringify(original)) as Page;
    replaceInPage(original, 'кот', 'пёс', { all: true });
    expect(original).toEqual(snapshot);
  });
});

describe('findInPage: regex', () => {
  it('finds regex matches with ranges and capture groups', () => {
    const page = mk([b('1', 'дата 2027-01-02 и 2027-12-31')]);
    const matches = findInPage(page, '(\\d{4})-(\\d{2})-(\\d{2})', { regex: true });
    expect(matches.map((m) => [m.start, m.end])).toEqual([
      [5, 15],
      [18, 28],
    ]);
    expect(matches[0].groups).toEqual(['2027', '01', '02']);
    expect(matches[1].groups).toEqual(['2027', '12', '31']);
  });

  it('regex without groups has no groups field', () => {
    const page = mk([b('1', 'abc 123')]);
    const [m] = findInPage(page, '\\d+', { regex: true });
    expect(m.groups).toBeUndefined();
    expect([m.start, m.end]).toEqual([4, 7]);
  });

  it('is case-insensitive by default and respects caseSensitive', () => {
    const page = mk([b('1', 'Кот кот КОТ')]);
    expect(findInPage(page, 'к[оo]т', { regex: true }).map((m) => m.start)).toEqual([0, 4, 8]);
    expect(
      findInPage(page, 'к[оo]т', { regex: true, caseSensitive: true }).map((m) => m.start),
    ).toEqual([4]);
  });

  it('wholeWord works with regex alternation and unicode letters', () => {
    const page = mk([b('1', 'который кот или пёс, кот2')]);
    const found = findInPage(page, 'кот|пёс', { regex: true, wholeWord: true });
    expect(found.map((m) => [m.start, m.end])).toEqual([
      [8, 11],
      [16, 19],
    ]);
  });

  it('skips zero-length matches without looping forever', () => {
    const page = mk([b('1', 'a b')]);
    expect(findInPage(page, '^', { regex: true })).toEqual([]);
    expect(findInPage(page, '(?:)', { regex: true })).toEqual([]);
    expect(findInPage(page, '\\b', { regex: true })).toEqual([]);
  });

  it('invalid regex yields no matches and a readable error', () => {
    const page = mk([b('1', 'кот')]);
    expect(findInPage(page, '([', { regex: true })).toEqual([]);
    expect(getFindError('([', { regex: true })).toBeTruthy();
    expect(getFindError('кот', { regex: true })).toBeNull();
    expect(getFindError('([', { regex: false })).toBeNull();
    expect(getFindError('', { regex: true })).toBeNull();
  });

  it('invalid regex leaves replaceInPage unchanged', () => {
    const original = mk([b('1', 'кот')]);
    const one = replaceInPage(original, '([', 'x', { regex: true, all: true });
    expect(one.replaced).toBe(0);
    expect(one.page).toBe(original);
    const single = replaceInPage(original, '([', 'x', { regex: true });
    expect(single.replaced).toBe(0);
    expect(single.page).toBe(original);
  });

  it('non-regex mode still treats the query literally even with regex-like chars', () => {
    const page = mk([b('1', 'a.b axb')]);
    expect(findInPage(page, 'a.b').map((m) => m.start)).toEqual([0]);
    expect(findInPage(page, 'a.b', { regex: true }).map((m) => m.start)).toEqual([0, 4]);
  });
});

describe('findInText', () => {
  it('returns all matches with text, groups and named groups', () => {
    const found = findInText('id=7, id=42', 'id=(?<num>\\d+)', {
      regex: true,
      caseSensitive: true,
    });
    expect(found.map((m) => [m.start, m.end, m.text])).toEqual([
      [0, 4, 'id=7'],
      [6, 11, 'id=42'],
    ]);
    expect(found[0].groups).toEqual(['7']);
    expect(found[0].namedGroups).toEqual({ num: '7' });
    expect(found[1].namedGroups).toEqual({ num: '42' });
  });

  it('returns empty for empty text or query', () => {
    expect(findInText('', 'x')).toEqual([]);
    expect(findInText('abc', '')).toEqual([]);
  });
});

describe('replaceInPage: regex groups', () => {
  it('expands numbered groups and $& / $$ safely', () => {
    const original = mk([b('1', '2027-01-02 и 2027-12-31')]);
    const result = replaceInPage(original, '(\\d{4})-(\\d{2})-(\\d{2})', '$3.$2.$1 ($$)', {
      regex: true,
      all: true,
    });
    expect(result.replaced).toBe(2);
    expect(result.page.blocks[0].text).toBe('02.01.2027 ($) и 31.12.2027 ($)');
  });

  it('supports named groups and $&', () => {
    const original = mk([b('1', 'кот Вася')]);
    const result = replaceInPage(original, '(?<who>\\p{L}+)\\s+(?<name>\\p{L}+)', '$<name> — $<who> [$&]', {
      regex: true,
    });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0].text).toBe('Вася — кот [кот Вася]');
  });

  it('leaves nonexistent groups literal and unmatched groups empty', () => {
    const original = mk([b('1', 'a b')]);
    const result = replaceInPage(original, '(a)|(z)', '[$1][$2][$3][$10]', {
      regex: true,
      all: true,
    });
    expect(result.replaced).toBe(1);
    // Для 'a': $1='a', $2='' (не участвовала), $3 не существует → как есть,
    // $10 трактуется как группа 1 + '0' (как в String.replace).
    expect(result.page.blocks[0].text).toBe('[a][][$3][a0] b');
  });

  it('replaces a single regex match at blockId+start with groups', () => {
    const original = mk([b('1', 'x1 x22'), b('2', 'y333')]);
    const result = replaceInPage(original, '(\\w)(\\d+)', '$1#$2', {
      regex: true,
      blockId: '2',
      start: 0,
    });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0]).toBe(original.blocks[0]);
    expect(result.page.blocks[1].text).toBe('y#333');
  });

  it('keeps replacement literal in non-regex mode', () => {
    const original = mk([b('1', 'a a')]);
    const result = replaceInPage(original, 'a', '$1 $& $<x>', { all: true });
    expect(result.page.blocks[0].text).toBe('$1 $& $<x> $1 $& $<x>');
  });

  it('regex replace respects wholeWord and caseSensitive', () => {
    const original = mk([b('1', 'Кот который кот и кот2')]);
    const result = replaceInPage(original, 'кот', 'X', {
      regex: true,
      wholeWord: true,
      caseSensitive: true,
      all: true,
    });
    expect(result.replaced).toBe(1);
    expect(result.page.blocks[0].text).toBe('Кот который X и кот2');
  });

  it('replaces all regex matches across blocks in page order', () => {
    const original = mk([b('1', 'a1 a2'), b('2', 'b3')]);
    const result = replaceInPage(original, '([ab])(\\d)', '$2$1', { regex: true, all: true });
    expect(result.replaced).toBe(3);
    expect(result.page.blocks.map((x) => x.text)).toEqual(['1a 2a', '3b']);
  });
});
