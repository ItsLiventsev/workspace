import { describe, expect, it } from 'vitest';
import { computeVirtualWindow, virtualSlice } from './virtual';

describe('computeVirtualWindow', () => {
  it('пустой список даёт пустое окно', () => {
    expect(computeVirtualWindow({ count: 0, rowHeight: 32, viewportHeight: 400, scrollTop: 0 })).toEqual({
      start: 0,
      end: 0,
      topPad: 0,
      bottomPad: 0,
      totalHeight: 0,
    });
  });

  it('в начале списка рендерит первые строки с overscan', () => {
    const w = computeVirtualWindow({ count: 1000, rowHeight: 40, viewportHeight: 400, scrollTop: 0, overscan: 2 });
    expect(w.start).toBe(0);
    expect(w.end).toBe(13);
    expect(w.topPad).toBe(0);
    expect(w.bottomPad).toBe((1000 - 13) * 40);
    expect(w.totalHeight).toBe(40000);
  });

  it('при прокрутке сдвигает окно и считает отступы', () => {
    const w = computeVirtualWindow({ count: 1000, rowHeight: 40, viewportHeight: 400, scrollTop: 2000, overscan: 2 });
    expect(w.start).toBe(48);
    expect(w.end).toBe(63);
    expect(w.topPad).toBe(48 * 40);
    expect(w.bottomPad).toBe((1000 - 63) * 40);
  });

  it('не выходит за границы и поддерживает viewportHeight=0', () => {
    const end = computeVirtualWindow({ count: 5, rowHeight: 30, viewportHeight: 300, scrollTop: 99999 });
    expect(end.start).toBeLessThan(5);
    expect(end.end).toBeLessThanOrEqual(5);
    const all = computeVirtualWindow({ count: 7, rowHeight: 20, viewportHeight: 0, scrollTop: 0 });
    expect(all).toEqual({ start: 0, end: 7, topPad: 0, bottomPad: 0, totalHeight: 140 });
  });

  it('защищён от мусорных значений и возвращает срез', () => {
    const w = computeVirtualWindow({
      count: -3,
      rowHeight: 0,
      viewportHeight: Number.NaN,
      scrollTop: -10,
      overscan: -1,
    });
    expect(w.start).toBe(0);
    expect(w.end).toBe(0);
    const list = Array.from({ length: 20 }, (_, i) => i);
    const view = computeVirtualWindow({ count: list.length, rowHeight: 10, viewportHeight: 50, scrollTop: 40, overscan: 1 });
    expect(virtualSlice(list, view)).toEqual(list.slice(view.start, view.end));
  });
});
