import { describe, expect, it } from 'vitest';
import { TAG_COLORS, tagColorClass, tagColorIndex, tagColorName } from './tagColor';

describe('tagColor: палитра', () => {
  it('содержит восемь уникальных цветов в стабильном порядке', () => {
    expect(TAG_COLORS).toEqual([
      'green',
      'violet',
      'blue',
      'amber',
      'rose',
      'teal',
      'orange',
      'slate',
    ]);
    expect(new Set(TAG_COLORS).size).toBe(TAG_COLORS.length);
  });
});

describe('tagColor: индекс цвета', () => {
  it('детерминирован для одного и того же тега', () => {
    for (const tag of ['работа', 'todo', 'Проект', 'идеи 2026', '']) {
      expect(tagColorIndex(tag)).toBe(tagColorIndex(tag));
    }
  });

  it('учитывает регистр и пробелы как одно и то же значение', () => {
    expect(tagColorIndex('Work')).toBe(tagColorIndex('work'));
    expect(tagColorIndex('  Work  ')).toBe(tagColorIndex('work'));
    expect(tagColorIndex('РАБОТА')).toBe(tagColorIndex('работа'));
  });

  it('всегда возвращает целое число в пределах палитры', () => {
    const samples = ['', 'a', 'а', '🦊', 'very long tag name with spaces', '#hash', '12345'];
    for (const tag of samples) {
      const idx = tagColorIndex(tag);
      expect(Number.isInteger(idx)).toBe(true);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(TAG_COLORS.length);
    }
  });

  it('известные значения совпадают с формулой хеша', () => {
    // Пустая строка: стартовое значение 7 → последний цвет палитры.
    expect(tagColorIndex('')).toBe(7);
    expect(tagColorName('')).toBe('slate');
    // 'a': h = 7 * 31 + 97 = 314; 314 % 8 = 2 → blue.
    expect(tagColorIndex('a')).toBe(2);
    expect(tagColorName('a')).toBe('blue');
  });

  it('безопасно обрабатывает null/undefined как пустой тег', () => {
    expect(tagColorIndex(null as unknown as string)).toBe(tagColorIndex(''));
    expect(tagColorIndex(undefined as unknown as string)).toBe(tagColorIndex(''));
    expect(tagColorName(null as unknown as string)).toBe('slate');
  });

  it('разные теги получают разные цвета палитры', () => {
    const tags = ['работа', 'личное', 'идеи', 'проект', 'todo', 'важное', 'книги', 'спорт'];
    const names = new Set(tags.map((t) => tagColorName(t)));
    expect(names.size).toBeGreaterThan(1);
    for (const name of names) expect(TAG_COLORS).toContain(name);
  });
});

describe('tagColor: имена и классы', () => {
  it('tagColorName возвращает элемент палитры', () => {
    for (const tag of ['работа', 'todo', '', '🦊', 'Длинный тег со словами']) {
      expect(TAG_COLORS).toContain(tagColorName(tag));
    }
  });

  it('tagColorClass формирует CSS-класс по имени цвета', () => {
    for (const tag of ['работа', 'todo', '', '🦊']) {
      expect(tagColorClass(tag)).toBe(`tag-color--${tagColorName(tag)}`);
    }
    expect(tagColorClass('')).toBe('tag-color--slate');
    expect(tagColorClass('a')).toBe('tag-color--blue');
  });
});
