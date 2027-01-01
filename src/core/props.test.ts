import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  collectPropValues,
  inferPropType,
  loadPropTypes,
  normalizePropValue,
  parseMulti,
  PROP_TYPE_OPTIONS,
  savePropTypes,
  serializeMulti,
  toggleMulti,
} from './props';

function page(id: string, properties?: Record<string, string>): Page {
  return { id, title: id, tags: [], blocks: [], ...(properties ? { properties } : {}) };
}

describe('props: типы свойств', () => {
  it('inferPropType угадывает типы по значению', () => {
    expect(inferPropType('true')).toBe('checkbox');
    expect(inferPropType('false')).toBe('checkbox');
    expect(inferPropType('2027-01-05')).toBe('date');
    expect(inferPropType('https://example.com/a')).toBe('url');
    expect(inferPropType('42')).toBe('number');
    expect(inferPropType('-3,5')).toBe('number');
    expect(inferPropType('Статус')).toBe('text');
    expect(inferPropType('')).toBe('text');
  });

  it('в списке типов есть все шесть редакторов из роадмапа (и текст)', () => {
    const values = PROP_TYPE_OPTIONS.map((o) => o.value);
    expect(values).toEqual(
      expect.arrayContaining(['text', 'number', 'date', 'checkbox', 'url', 'select', 'multi']),
    );
  });

  it('normalizePropValue приводит значения к формату типа', () => {
    expect(normalizePropValue('checkbox', 'да')).toBe('true');
    expect(normalizePropValue('checkbox', 'нет')).toBe('false');
    expect(normalizePropValue('number', ' 12,5 ')).toBe('12.5');
    expect(normalizePropValue('number', 'abc')).toBe('');
    expect(normalizePropValue('date', '2027-01-05')).toBe('2027-01-05');
    expect(normalizePropValue('date', '05.01.2027')).toBe('');
    expect(normalizePropValue('url', 'https://example.com/x')).toBe('https://example.com/x');
    expect(normalizePropValue('url', 'example.com')).toBe('example.com');
    expect(normalizePropValue('url', 'не ссылка')).toBe('');
    expect(normalizePropValue('multi', ' a, b ,, A ')).toBe('a, b');
    expect(normalizePropValue('text', '  привет ')).toBe('привет');
  });

  it('loadPropTypes/savePropTypes переживают отсутствие localStorage', () => {
    expect(loadPropTypes()).toEqual({});
    expect(() => savePropTypes({ Статус: 'select' })).not.toThrow();
    expect(loadPropTypes()).toEqual({});
  });
});

describe('props: мультивыбор', () => {
  it('parseMulti / serializeMulti', () => {
    expect(parseMulti('a, b ,, c')).toEqual(['a', 'b', 'c']);
    expect(serializeMulti([' a ', 'b', 'A', '', 'c'])).toBe('a, b, c');
  });

  it('toggleMulti добавляет и убирает значение без учёта регистра', () => {
    expect(toggleMulti('', 'Срочно')).toBe('Срочно');
    expect(toggleMulti('Срочно', 'обычно')).toBe('Срочно, обычно');
    expect(toggleMulti('Срочно, обычно', 'СРОЧНО')).toBe('обычно');
    expect(toggleMulti('обычно', 'обычно')).toBe('');
  });
});

describe('props: общие значения по страницам', () => {
  const pages = [
    page('a', { Статус: 'Готово', Метки: 'дизайн, код' }),
    page('b', { Статус: 'В работе', Метки: 'код, тесты' }),
    page('c', { Статус: 'готово' }),
    page('d', {}),
  ];

  it('select: уникальные значения без учёта регистра, частые сверху', () => {
    const vals = collectPropValues(pages, 'Статус', 'select');
    expect(vals[0]).toBe('Готово'); // встречается дважды (Готово + готово)
    expect(vals).toEqual(['Готово', 'В работе']);
  });

  it('multi: разбирает значения по запятым, частые — первыми', () => {
    const vals = collectPropValues(pages, 'Метки', 'multi');
    // «код» есть на двух страницах, «дизайн» и «тесты» — по одному разу (по алфавиту).
    expect(vals).toEqual(['код', 'дизайн', 'тесты']);
  });

  it('пустое имя или отсутствие свойства — пустой список', () => {
    expect(collectPropValues(pages, 'Нет', 'text')).toEqual([]);
    expect(collectPropValues([], 'Статус')).toEqual([]);
  });
});
