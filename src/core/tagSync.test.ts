import { describe, expect, it } from 'vitest';
import { canonicalTag, collectTagIndex, suggestTags } from './tagSync';
import type { Page } from './types';

const mk = (id: string, tags: string[], texts: string[] = []): Page => ({
  id,
  fileName: id,
  title: id,
  tags,
  blocks: texts.map((text, i) => ({ id: `${id}-b${i}`, type: 'p', text })),
});

describe('collectTagIndex', () => {
  it('считает страницы по тегам, включая инлайн-теги, и хранит каноническое написание', () => {
    const pages = [
      mk('a', ['Работа', 'учёба'], ['текст #важное']),
      mk('b', ['работа'], ['ещё #важное и #Работа']),
      mk('c', ['дом']),
    ];
    const index = collectTagIndex(pages);
    const byKey = Object.fromEntries(index.map((i) => [i.tag.toLowerCase(), i]));
    expect(byKey['работа']).toEqual({ tag: 'Работа', count: 2 });
    expect(byKey['важное']).toEqual({ tag: 'важное', count: 2 });
    expect(byKey['учёба']).toEqual({ tag: 'учёба', count: 1 });
    expect(byKey['дом']).toEqual({ tag: 'дом', count: 1 });
    // Сортировка: сначала по частоте.
    expect(index[0].count).toBe(2);
    expect(index[1].count).toBe(2);
  });

  it('пустой список страниц → пустой индекс', () => {
    expect(collectTagIndex([])).toEqual([]);
  });
});

describe('suggestTags', () => {
  const index = collectTagIndex([
    mk('a', ['работа', 'рабочий план', 'учёба']),
    mk('b', ['работа', 'учёба']),
    mk('c', ['дом']),
  ]);

  it('пустой запрос возвращает самые частые теги (с учётом исключений)', () => {
    const top = suggestTags(index, '');
    expect(top[0].tag).toBe('работа');
    // При равной частоте — по алфавиту: «дом» раньше «рабочий план».
    expect(top.map((t) => t.tag)).toEqual(['работа', 'учёба', 'дом', 'рабочий план']);
    const ex = suggestTags(index, '', ['Работа']);
    expect(ex.some((t) => t.tag === 'работа')).toBe(false);
  });

  it('фильтрует по подстроке без учёта регистра и ставит совпадения с начала вперёд', () => {
    const res = suggestTags(index, 'РАБ');
    expect(res.map((t) => t.tag)).toEqual(['работа', 'рабочий план']);
  });

  it('исключает уже добавленные теги (без учёта регистра) и соблюдает limit', () => {
    expect(suggestTags(index, 'раб', ['РАБОТА']).map((t) => t.tag)).toEqual(['рабочий план']);
    expect(suggestTags(index, '', [], 2)).toHaveLength(2);
  });

  it('неизвестный запрос → пустой список', () => {
    expect(suggestTags(index, 'несуществующий')).toEqual([]);
  });
});

describe('canonicalTag', () => {
  const index = collectTagIndex([mk('a', ['Работа', 'Учёба'])]);

  it('существующий тег возвращается в исходном написании', () => {
    expect(canonicalTag('работа', index)).toBe('Работа');
    expect(canonicalTag(' РАБОТА ', index)).toBe('Работа');
    expect(canonicalTag('#учёба', index)).toBe('Учёба');
  });

  it('новый тег очищается (# и лишние пробелы), пустой → пустая строка', () => {
    expect(canonicalTag('  #новый   тег ', index)).toBe('новый тег');
    expect(canonicalTag('   ', index)).toBe('');
    expect(canonicalTag('#', index)).toBe('');
  });
});
