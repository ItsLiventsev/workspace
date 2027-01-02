import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUTO_EN } from './i18nAuto';
import { getRuntimeLocale, setRuntimeLocale, tr } from './i18n';

const CYRILLIC = /[а-яА-ЯёЁ]/;
const source = readFileSync(new URL('./i18nAuto.ts', import.meta.url), 'utf8');

/** Пары «ключ: значение» из исходника: строки нужны, чтобы поймать дубликаты,
 *  которые объектный литерал молча перезаписывает при рантайме. */
function readSourceEntries(): Array<[string, string]> {
  const entryRe = /^ {2}"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
  const out: Array<[string, string]> = [];
  for (const match of source.matchAll(entryRe)) {
    out.push([JSON.parse(`"${match[1]}"`) as string, JSON.parse(`"${match[2]}"`) as string]);
  }
  return out;
}

function numericPlaceholders(value: string): number[] {
  return [...new Set(Array.from(value.matchAll(/\{(\d+)\}/g), (m) => Number(m[1])))].sort(
    (a, b) => a - b,
  );
}

describe('i18nAuto: AUTO_EN в рантайме', () => {
  it('объект заморожен и не изменяется снаружи', () => {
    expect(Object.isFrozen(AUTO_EN)).toBe(true);
    const key = '__qa_missing_key__';
    expect(() => {
      (AUTO_EN as Record<string, string>)[key] = 'x';
    }).toThrow(TypeError);
    expect(key in AUTO_EN).toBe(false);
    expect(Object.keys(AUTO_EN).length).toBeGreaterThan(0);
  });

  it('ключи — непустые русские строки-оригиналы', () => {
    for (const key of Object.keys(AUTO_EN)) {
      expect(typeof key).toBe('string');
      expect(key.length, key).toBeGreaterThan(0);
      expect(key.trim().length, key).toBeGreaterThan(0);
      expect(CYRILLIC.test(key), key).toBe(true);
    }
  });

  it('значения — непустые английские переводы без кириллицы', () => {
    for (const [key, value] of Object.entries(AUTO_EN)) {
      expect(typeof value, key).toBe('string');
      expect(value.length, key).toBeGreaterThan(0);
      expect(value.trim(), key).toBe(value);
      expect(value, key).not.toBe(key);
      expect(CYRILLIC.test(value), `${key} → ${value}`).toBe(false);
    }
  });

  it('числовые плейсхолдеры {0}/{1} в ключе и значении совпадают', () => {
    for (const [key, value] of Object.entries(AUTO_EN)) {
      const keyPh = numericPlaceholders(key);
      const valuePh = numericPlaceholders(value);
      expect(valuePh, `${key} → ${value}`).toEqual(keyPh);
      // Плейсхолдеры нумеруются подряд с нуля, без пропусков.
      keyPh.forEach((index, position) => {
        expect(index, `${key} → ${value}`).toBe(position);
      });
    }
  });

  it('tr в английской локали возвращает перевод для всех ключей', () => {
    const prev = getRuntimeLocale();
    try {
      setRuntimeLocale('en');
      for (const [key, value] of Object.entries(AUTO_EN)) {
        expect(tr(key), key).toBe(value);
      }
    } finally {
      setRuntimeLocale(prev);
    }
  });
});

describe('i18nAuto: согласованность исходного файла', () => {
  it('файл содержит ровно те же пары, что и рантайм-объект', () => {
    const entries = readSourceEntries();
    expect(entries.length).toBe(Object.keys(AUTO_EN).length);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, value] of entries) {
      expect(AUTO_EN[key], key).toBe(value);
    }
  });

  it('в исходном файле нет дубликатов ключей (объектный литерал их бы скрыл)', () => {
    const entries = readSourceEntries();
    const keys = entries.map(([key]) => key);
    const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
    expect(duplicates).toEqual([]);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(keys).size).toBe(Object.keys(AUTO_EN).length);
  });

  it('в исходнике нет пустых значений и кириллицы в переводах', () => {
    for (const [key, value] of readSourceEntries()) {
      expect(value.length, key).toBeGreaterThan(0);
      expect(CYRILLIC.test(value), `${key} → ${value}`).toBe(false);
      const keyPh = numericPlaceholders(key);
      expect(numericPlaceholders(value), `${key} → ${value}`).toEqual(keyPh);
    }
  });
});
