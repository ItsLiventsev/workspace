import { describe, expect, it } from 'vitest';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redo,
  undo,
  type HistoryState,
} from './history';

describe('history: создание и снимки', () => {
  it('createHistory создаёт стек из одного начального состояния', () => {
    const h = createHistory('start');
    expect(h).toEqual({ stack: ['start'], index: 0 });
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });

  it('pushHistory добавляет снимок в конец и переводит индекс на него', () => {
    const h0 = createHistory('a');
    const h1 = pushHistory(h0, 'b');
    expect(h1.stack).toEqual(['a', 'b']);
    expect(h1.index).toBe(1);
    expect(canUndo(h1)).toBe(true);
    expect(canRedo(h1)).toBe(false);
  });

  it('pushHistory не мутирует исходное состояние', () => {
    const h0 = createHistory('a');
    const h1 = pushHistory(h0, 'b');
    expect(h0).toEqual({ stack: ['a'], index: 0 });
    expect(h1).not.toBe(h0);
    expect(h1.stack).not.toBe(h0.stack);
  });

  it('pushHistory после undo отбрасывает ветку redo', () => {
    let h = createHistory('init');
    h = pushHistory(h, 'one');
    h = pushHistory(h, 'two');
    h = undo(h);
    expect(h.index).toBe(1);
    expect(canRedo(h)).toBe(true);

    const branched = pushHistory(h, 'three');
    expect(branched.stack).toEqual(['init', 'one', 'three']);
    expect(branched.index).toBe(2);
    expect(canRedo(branched)).toBe(false);
  });

  it('pushHistory ограничивает стек предельным размером, отбрасывая старые', () => {
    let h = createHistory('0');
    for (let i = 1; i <= 5; i += 1) h = pushHistory(h, String(i), 3);
    expect(h.stack).toEqual(['3', '4', '5']);
    expect(h.index).toBe(2);
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);
  });

  it('limit=1 оставляет только последний снимок', () => {
    let h = createHistory('init');
    h = pushHistory(h, 'next', 1);
    expect(h.stack).toEqual(['next']);
    expect(h.index).toBe(0);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });

  it('большой limit не обрезает стек', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i += 1) h = pushHistory(h, i, 1000);
    expect(h.stack).toHaveLength(11);
    expect(h.index).toBe(10);
  });
});

describe('history: undo/redo', () => {
  const build = (): HistoryState<string> => {
    let h = createHistory('a');
    h = pushHistory(h, 'b');
    h = pushHistory(h, 'c');
    return h;
  };

  it('canUndo/canRedo на границах стека', () => {
    let h = build();
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);

    h = undo(h);
    expect(h.index).toBe(1);
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(true);

    h = undo(h);
    expect(h.index).toBe(0);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(true);

    h = redo(h);
    expect(h.index).toBe(1);
    h = redo(h);
    expect(h.index).toBe(2);
    expect(canRedo(h)).toBe(false);
  });

  it('undo в начале и redo в конце возвращают состояние без изменений', () => {
    const h = createHistory('only');
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);

    const atStart = undo(undo(build()));
    expect(atStart.index).toBe(0);
    expect(undo(atStart)).toBe(atStart);

    const atEnd = build();
    expect(redo(atEnd)).toBe(atEnd);
  });

  it('undo/redo не мутируют стек и исходный объект', () => {
    const h = build();
    const afterUndo = undo(h);
    expect(h.index).toBe(2);
    expect(afterUndo.index).toBe(1);
    expect(afterUndo.stack).toBe(h.stack);
    expect(afterUndo.stack).toEqual(['a', 'b', 'c']);

    const afterRedo = redo(afterUndo);
    expect(afterUndo.index).toBe(1);
    expect(afterRedo.index).toBe(2);
    expect(afterRedo.stack).toEqual(['a', 'b', 'c']);
  });

  it('целая последовательность undo/redo сохраняет согласованность индекса', () => {
    let h = build();
    for (let i = 0; i < 5; i += 1) h = undo(h);
    expect(h.index).toBe(0);
    for (let i = 0; i < 5; i += 1) h = redo(h);
    expect(h.index).toBe(h.stack.length - 1);
  });
});
