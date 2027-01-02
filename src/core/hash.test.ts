import { describe, expect, it } from 'vitest';
import { hashContent } from './hash';
import { hashText } from './sync';
import { hashContent as adapterHash } from './syncAdapter';

describe('hashContent (общий util)', () => {
  it('детерминирован и различает разное содержимое', () => {
    expect(hashContent('abc')).toBe(hashContent('abc'));
    expect(hashContent('abc')).not.toBe(hashContent('abd'));
  });

  it('возвращает hex-строку, включая пустую строку и кириллицу', () => {
    expect(hashContent('')).toMatch(/^[0-9a-f]+$/);
    expect(hashContent('Привет')).toMatch(/^[0-9a-f]+$/);
    // 5381 (начальное значение djb2) в hex.
    expect(hashContent('')).toBe('1505');
  });

  it('совпадает с реэкспортами hashText (sync) и hashContent (syncAdapter)', () => {
    for (const sample of ['', 'abc', 'Привет, мир', '# Заголовок\n- пункт']) {
      expect(hashText(sample)).toBe(hashContent(sample));
      expect(adapterHash(sample)).toBe(hashContent(sample));
    }
  });
});
