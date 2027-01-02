import { describe, expect, it } from 'vitest';
import type { Block, BlockType } from './types';
import {
  BLOCK_CHARS_PER_LINE,
  BLOCK_HEIGHT_ESTIMATES,
  VIRTUAL_OVERSCAN,
  VIRTUAL_THRESHOLD,
  computeBlockWindow,
  countBlockLines,
  estimateBlockHeight,
  estimateBlocksTotalHeight,
} from './blockVirtual';

function mkBlock(i: number, type: BlockType = 'p', text = 'Текст блока'): Block {
  return { id: `b${i}`, type, text };
}

function makeList(count: number, type: BlockType = 'p', text = 'Текст блока'): Block[] {
  return Array.from({ length: count }, (_, i) => mkBlock(i, type, text));
}

describe('estimateBlockHeight / countBlockLines', () => {
  it('пустой/битый вход даёт 0', () => {
    expect(estimateBlockHeight(null)).toBe(0);
    expect(estimateBlockHeight(undefined)).toBe(0);
    expect(estimateBlockHeight({ id: 'x', type: 'p', text: '' } as Block)).toBeGreaterThan(0);
  });

  it('короткий текст даёт базовую высоту по типу', () => {
    for (const type of ['p', 'h1', 'h2', 'h3', 'bullets', 'ordered', 'todo', 'quote', 'callout'] as BlockType[]) {
      expect(estimateBlockHeight({ id: 'a', type, text: 'Одна строка' })).toBe(
        BLOCK_HEIGHT_ESTIMATES[type],
      );
    }
  });

  it('длинный текст увеличивает высоту абзаца, а заголовка — сильнее', () => {
    const long = 'слово '.repeat(BLOCK_CHARS_PER_LINE);
    const p = estimateBlockHeight({ id: 'a', type: 'p', text: long });
    const h1 = estimateBlockHeight({ id: 'b', type: 'h1', text: long });
    expect(p).toBeGreaterThan(BLOCK_HEIGHT_ESTIMATES.p);
    expect(h1).toBeGreaterThan(p);
    expect(estimateBlockHeight({ id: 'c', type: 'p', text: 'a\nb\nc' })).toBeGreaterThan(
      BLOCK_HEIGHT_ESTIMATES.p,
    );
  });

  it('код и таблица растут с числом строк, фиксированные типы — нет', () => {
    const shortCode = estimateBlockHeight({ id: 'c', type: 'code', text: 'const a = 1;' });
    const longCode = estimateBlockHeight({ id: 'c', type: 'code', text: 'x\n'.repeat(30) });
    expect(longCode).toBeGreaterThan(shortCode);
    const table = estimateBlockHeight({ id: 't', type: 'table', text: '| a |\n| - |\n| 1 |' });
    expect(table).toBeGreaterThanOrEqual(BLOCK_HEIGHT_ESTIMATES.table);
    expect(estimateBlockHeight({ id: 'd', type: 'divider', text: 'что угодно\n\n\n' })).toBe(
      BLOCK_HEIGHT_ESTIMATES.divider,
    );
    expect(estimateBlockHeight({ id: 'i', type: 'image', text: '' })).toBe(
      BLOCK_HEIGHT_ESTIMATES.image,
    );
    expect(
      estimateBlockHeight({ id: 'i', type: 'image', text: '', caption: 'подпись' }),
    ).toBeGreaterThan(BLOCK_HEIGHT_ESTIMATES.image);
    expect(estimateBlockHeight({ id: 'k', type: 'canvas', text: '' })).toBe(
      BLOCK_HEIGHT_ESTIMATES.canvas,
    );
    expect(estimateBlockHeight({ id: 'db', type: 'db', text: 'строка\nстрока' })).toBeGreaterThan(0);
  });

  it('countBlockLines учитывает переносы и ширину', () => {
    expect(countBlockLines('', 10)).toBe(1);
    expect(countBlockLines('a\nb\nc', 10)).toBe(3);
    expect(countBlockLines('a'.repeat(25), 10)).toBe(3);
    expect(countBlockLines('a'.repeat(10), 10)).toBe(1);
  });
});

describe('computeBlockWindow', () => {
  it('пустой список — пустое окно', () => {
    expect(computeBlockWindow([], 0, 600)).toEqual({
      start: 0,
      end: 0,
      topPad: 0,
      bottomPad: 0,
      totalHeight: 0,
    });
    expect(computeBlockWindow(null as unknown as Block[], 100, 600).end).toBe(0);
  });

  it('короткий список (< порога) рендерится целиком', () => {
    const list = makeList(VIRTUAL_THRESHOLD - 1);
    const w = computeBlockWindow(list, 0, 600);
    expect(w.start).toBe(0);
    expect(w.end).toBe(list.length);
    expect(w.topPad).toBe(0);
    expect(w.bottomPad).toBe(0);
    expect(w.totalHeight).toBeGreaterThan(0);
  });

  it('ровно на пороге виртуализация включается', () => {
    const list = makeList(VIRTUAL_THRESHOLD, 'p', '');
    const w = computeBlockWindow(list, 0, 600);
    expect(w.end).toBeLessThan(list.length);
    expect(w.end).toBeGreaterThan(0);
    expect(w.topPad).toBe(0);
    expect(w.totalHeight).toBe(list.length * BLOCK_HEIGHT_ESTIMATES.p);
  });

  it('окно в начале списка: start=0, верхний отступ 0, нижний — остаток', () => {
    const h = BLOCK_HEIGHT_ESTIMATES.p;
    const list = makeList(500, 'p', '');
    const total = 500 * h;
    const w = computeBlockWindow(list, 0, 300, { overscan: 2 });
    expect(w.start).toBe(0);
    // 300 / 32 ≈ 9.375 → видимые 10 блоков + overscan 2.
    expect(w.end).toBe(12);
    expect(w.topPad).toBe(0);
    expect(w.bottomPad).toBe(total - 12 * h);
    expect(w.totalHeight).toBe(total);
  });

  it('окно в середине списка с overscan', () => {
    const h = BLOCK_HEIGHT_ESTIMATES.p;
    const list = makeList(500, 'p', '');
    const total = 500 * h;
    // scrollTop = 100 * h → первый видимый блок 100 (высота 32, ровно с границы).
    const w = computeBlockWindow(list, 100 * h, 320, { overscan: 3 });
    expect(w.start).toBe(97);
    // видимая область 100*h .. 110*h — ровно 10 блоков; end = 110 + 3 = 113.
    expect(w.end).toBe(113);
    expect(w.topPad).toBe(97 * h);
    expect(w.bottomPad).toBe(total - 113 * h);
  });

  it('окно в конце списка и за его пределами', () => {
    const h = BLOCK_HEIGHT_ESTIMATES.p;
    const list = makeList(500, 'p', '');
    const atEnd = computeBlockWindow(list, 499 * h, 320, { overscan: 2 });
    expect(atEnd.end).toBe(500);
    expect(atEnd.start).toBeLessThanOrEqual(499);
    expect(atEnd.bottomPad).toBe(0);
    expect(atEnd.topPad).toBe(atEnd.start * h);

    const beyond = computeBlockWindow(list, 10_000_000, 320, { overscan: 2 });
    expect(beyond.end).toBe(500);
    expect(beyond.start).toBe(500 - 1 - 2);
    expect(beyond.bottomPad).toBe(0);
  });

  it('учитывает измеренные высоты (Map и Record)', () => {
    // 200 блоков: первые 100 — по 100px (измерено), остальные — по умолчанию 32px.
    const list = makeList(200, 'p', '');
    const measured = new Map<string, number>();
    for (let i = 0; i < 100; i += 1) measured.set(`b${i}`, 100);
    const record: Record<string, number> = {};
    for (let i = 0; i < 100; i += 1) record[`b${i}`] = 100;

    const wMap = computeBlockWindow(list, 1000, 400, { measured, overscan: 1 });
    const wRec = computeBlockWindow(list, 1000, 400, { measured: record, overscan: 1 });
    expect(wMap).toEqual(wRec);
    // scrollTop=1000 → первый видимый блок 10 (10*100=1000).
    expect(wMap.start).toBe(9);
    expect(wMap.end).toBeGreaterThan(14);
    expect(wMap.topPad).toBe(900);
    expect(wMap.totalHeight).toBe(100 * 100 + 100 * BLOCK_HEIGHT_ESTIMATES.p);

    // Невалидные измеренные значения игнорируются.
    const bad = new Map<string, number>([
      ['b0', 0],
      ['b1', Number.NaN],
      ['b2', -5],
    ]);
    const wBad = computeBlockWindow(list, 0, 200, { measured: bad, overscan: 0 });
    expect(Number.isFinite(wBad.totalHeight)).toBe(true);
    // Невалидные значения (0, NaN, -5) игнорируются — для этих блоков берётся оценка по типу.
    expect(wBad.totalHeight).toBe(200 * BLOCK_HEIGHT_ESTIMATES.p);
  });

  it('include расширяет окно до указанных id и индексов', () => {
    const h = BLOCK_HEIGHT_ESTIMATES.p;
    const list = makeList(500, 'p', '');
    const w = computeBlockWindow(list, 0, 200, { overscan: 0, include: ['b400'] });
    expect(w.start).toBe(0);
    expect(w.end).toBe(401);
    expect(w.bottomPad).toBe((500 - 401) * h);

    const w2 = computeBlockWindow(list, 0, 200, { overscan: 0, include: [450] });
    expect(w2.end).toBe(451);

    const w3 = computeBlockWindow(list, 400 * h, 200, { overscan: 0, include: ['b5', 'нет-такого'] });
    expect(w3.start).toBe(5);
    expect(w3.end).toBeGreaterThanOrEqual(401);
  });

  it('гигантский список (10 000 блоков) считается быстро и не рендерит всё', () => {
    const list = makeList(10_000, 'p', 'Текст');
    const w = computeBlockWindow(list, 100_000, 900, { overscan: VIRTUAL_OVERSCAN });
    expect(w.start).toBeGreaterThan(0);
    expect(w.end - w.start).toBeLessThan(100);
    expect(w.totalHeight).toBeGreaterThan(200_000);
    expect(w.topPad + w.bottomPad).toBeLessThan(w.totalHeight);
  });

  it('устойчив к мусорным аргументам', () => {
    const list = makeList(300, 'p', '');
    const w = computeBlockWindow(list, Number.NaN, Number.POSITIVE_INFINITY, {
      overscan: -10,
      measured: Object.create(null) as Record<string, number>,
    });
    expect(w.start).toBe(0);
    expect(w.end).toBe(300); // viewportHeight <= 0/NaN → рендерим всё
    expect(w.topPad).toBe(0);
    expect(w.bottomPad).toBe(0);

    const w2 = computeBlockWindow(list, 100, 400, { overscan: -5 });
    expect(w2.start).toBeGreaterThanOrEqual(0);
    expect(w2.end).toBeLessThanOrEqual(300);
    expect(w2.start).toBeLessThan(w2.end);
    expect(w2.topPad).toBeGreaterThanOrEqual(0);
    expect(w2.bottomPad).toBeGreaterThanOrEqual(0);
  });

  it('disabled выключает виртуализацию', () => {
    const list = makeList(500);
    const w = computeBlockWindow(list, 1000, 300, { disabled: true });
    expect(w).toMatchObject({ start: 0, end: 500, topPad: 0, bottomPad: 0 });
    expect(w.totalHeight).toBeGreaterThan(0);
  });

  it('estimateBlocksTotalHeight совпадает с totalHeight окна', () => {
    const list = makeList(150);
    const measured = new Map<string, number>([['b3', 77]]);
    expect(estimateBlocksTotalHeight(list, { measured })).toBe(
      computeBlockWindow(list, 0, 300, { measured }).totalHeight,
    );
  });
});
