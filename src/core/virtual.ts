/**
 * Виртуализация длинных списков: вычисляет видимый диапазон строк
 * и размеры верхнего/нижнего отступа, чтобы не рендерить сотни строк сразу.
 * Чистый модуль без DOM — используется таблицами и списками.
 */
export interface VirtualWindowOptions {
  count: number;
  rowHeight: number;
  viewportHeight: number;
  scrollTop: number;
  overscan?: number;
}

export interface VirtualWindow {
  /** Первый видимый индекс (включительно). */
  start: number;
  /** Последний видимый индекс (не включительно). */
  end: number;
  /** Высота отступа сверху, px. */
  topPad: number;
  /** Высота отступа снизу, px. */
  bottomPad: number;
  /** Полная высота списка, px. */
  totalHeight: number;
}

export function computeVirtualWindow(options: VirtualWindowOptions): VirtualWindow {
  const rawCount = Number(options?.count);
  const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
  const rowHeight =
    typeof options?.rowHeight === 'number' && Number.isFinite(options.rowHeight) && options.rowHeight > 0
      ? options.rowHeight
      : 32;
  const viewportHeight =
    typeof options?.viewportHeight === 'number' && Number.isFinite(options.viewportHeight)
      ? Math.max(0, options.viewportHeight)
      : 0;
  const scrollTop =
    typeof options?.scrollTop === 'number' && Number.isFinite(options.scrollTop)
      ? Math.max(0, options.scrollTop)
      : 0;
  const overscanRaw = Number(options?.overscan);
  const overscan = Number.isFinite(overscanRaw) && overscanRaw >= 0 ? Math.floor(overscanRaw) : 4;

  if (count === 0) return { start: 0, end: 0, topPad: 0, bottomPad: 0, totalHeight: 0 };
  if (viewportHeight === 0) {
    return { start: 0, end: count, topPad: 0, bottomPad: 0, totalHeight: count * rowHeight };
  }

  const first = Math.floor(scrollTop / rowHeight);
  const visible = Math.ceil(viewportHeight / rowHeight) + 1;
  const start = Math.max(0, Math.min(count - 1, first - overscan));
  const end = Math.max(start, Math.min(count, first + visible + overscan));
  return {
    start,
    end,
    topPad: start * rowHeight,
    bottomPad: Math.max(0, (count - end) * rowHeight),
    totalHeight: count * rowHeight,
  };
}

/** Возвращает срез массива согласно виртуальному окну. */
export function virtualSlice<T>(items: readonly T[], window: VirtualWindow): T[] {
  return items.slice(window.start, window.end);
}
