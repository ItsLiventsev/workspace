import { afterEach, describe, expect, it, vi } from 'vitest';
import { newId } from './ids';

const FIXED_NOW = 1_700_000_000_000;
const STAMP = FIXED_NOW.toString(36);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('newId', () => {
  it('по умолчанию использует префикс b', () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    const id = newId();
    expect(id.startsWith('b' + STAMP)).toBe(true);
  });

  it('подставляет произвольный префикс и формат base36', () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    expect(newId('rv').startsWith('rv' + STAMP)).toBe(true);
    expect(newId('page_').startsWith('page_' + STAMP)).toBe(true);
    expect(newId('').startsWith(STAMP)).toBe(true);
  });

  it('при одинаковом Date.now последовательность возрастает на 1 в base36', () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    const head = 'x' + STAMP;
    const first = newId('x');
    const second = newId('x');
    const seq1 = parseInt(first.slice(head.length), 36);
    const seq2 = parseInt(second.slice(head.length), 36);
    expect(Number.isFinite(seq1)).toBe(true);
    expect(seq2).toBe(seq1 + 1);
  });

  it('уникален даже при неизменном времени и разных префиксах', () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    const ids = new Set<string>();
    for (let i = 0; i < 500; i += 1) ids.add(newId(i % 2 === 0 ? 'b' : 'p'));
    expect(ids.size).toBe(500);
  });

  it('разные префиксы дают разные идентификаторы', () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    const a = newId('a');
    const b = newId('b');
    expect(a).not.toBe(b);
    expect(a.startsWith('a')).toBe(true);
    expect(b.startsWith('b')).toBe(true);
    expect(newId() === newId('b')).toBe(false);
  });

  it('возвращает строку из base36-символов без пробелов', () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    const id = newId('tab');
    expect(id).toMatch(/^tab[0-9a-z]+$/);
    expect(id).not.toMatch(/\s/);
  });
});
