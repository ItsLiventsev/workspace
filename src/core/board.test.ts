import { describe, expect, it } from 'vitest';
import {
  boardBlock,
  boardSketch,
  createBoardPage,
  createBoardSketch,
  isBoard,
  withBoardSketch,
} from './board';
import { parsePage, serializePage } from './md';
import {
  STICKY_NOTE_COLORS,
  addItem,
  alignItems,
  createStickyNote,
  createSketch,
  distributeItems,
  duplicateSelection,
  isItemHit,
  itemBounds,
  itemToSVG,
  moveItems,
  stickyNoteTextLines,
  paintSelection,
  resizeItems,
  selectionBounds,
  updateItemText,
} from './sketch';

describe('страница-доска', () => {
  it('createBoardPage создаёт страницу kind: board с одним блоком canvas и пустым скетчем', () => {
    const page = createBoardPage();
    expect(page.kind).toBe('board');
    expect(isBoard(page)).toBe(true);
    expect(page.title).toBe('Новая доска');
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0].type).toBe('canvas');
    expect(boardBlock(page)).toBe(page.blocks[0]);
    const sketch = boardSketch(page);
    expect(sketch).toBe(page.blocks[0].sketch);
    expect(sketch.width).toBe(2400);
    expect(sketch.height).toBe(1600);
  });

  it('withBoardSketch обновляет существующий блок и добавляет canvas, если его не было', () => {
    const page = createBoardPage();
    const next = withBoardSketch(page, createBoardSketch());
    expect(next.blocks).toHaveLength(1);
    expect(next.blocks[0].id).toBe(page.blocks[0].id);
    expect(next.blocks[0].sketch).toBeDefined();

    const noCanvas = { ...page, blocks: [{ id: 't1', type: 'p' as const, text: 'привет' }] };
    const added = withBoardSketch(noCanvas, createBoardSketch());
    expect(added.kind).toBe('board');
    expect(added.blocks[0].type).toBe('canvas');
    expect(added.blocks[1].type).toBe('p');
  });

  it('md roundtrip сохраняет kind: board и маркер блока canvas', () => {
    const page = createBoardPage('Моя доска');
    const md = serializePage(page);
    expect(md).toContain('kind: board');
    expect(md).toContain(`<!-- itsnotes:canvas sketches/${page.blocks[0].id}.json -->`);
    const back = parsePage(md, page.id);
    expect(back.kind).toBe('board');
    expect(isBoard(back)).toBe(true);
    expect(back.title).toBe('Моя доска');
    expect(back.blocks.map((b) => b.type)).toEqual(['canvas']);
  });

  it('обычная страница не получает kind: board', () => {
    const p = { id: 'p1', title: 'Текст', tags: [], blocks: [{ id: '1', type: 'p' as const, text: 'x' }] };
    const md = serializePage(p);
    expect(md).not.toContain('kind:');
    expect(parsePage(md, p.id).kind).toBeUndefined();
  });

  it('boardSketch без блока canvas возвращает новый пустой скетч', () => {
    const page = { id: 'p', title: 'Доска', kind: 'board' as const, tags: [], blocks: [] };
    const s = boardSketch(page);
    expect(s.width).toBe(2400);
    expect(s.layers.length).toBe(3);
  });
});

describe('заметки-карточки (note)', () => {
  it('createStickyNote центрирует карточку в точке и ставит цвет из палитры', () => {
    const n = createStickyNote(300, 200, STICKY_NOTE_COLORS[1]);
    expect(n.kind).toBe('note');
    expect(n.w).toBe(220);
    expect(n.h).toBe(140);
    expect(n.x).toBe(190);
    expect(n.y).toBe(130);
    expect(n.color).toBe('#bfdbfe');
    expect(createStickyNote(0, 0, '').color).toBe(STICKY_NOTE_COLORS[0]);
  });

  it('itemBounds/isItemHit/moveItems работают с заметкой', () => {
    const n = createStickyNote(200, 150, STICKY_NOTE_COLORS[0], 'привет');
    expect(itemBounds(n)).toEqual({ x: n.x, y: n.y, w: n.w, h: n.h });
    expect(isItemHit(n, n.x + 10, n.y + 10)).toBe(true);
    expect(isItemHit(n, n.x - 50, n.y - 50)).toBe(false);
    let s = createSketch();
    s = addItem(s, { ...n, id: 'note1' });
    s = moveItems(s, ['note1'], 30, -20);
    expect(itemBounds(s.layers[0].items[0])).toMatchObject({ x: n.x + 30, y: n.y - 20 });
  });

  it('duplicateSelection смещает заметку и даёт новый id', () => {
    let s = createSketch();
    s = addItem(s, { ...createStickyNote(100, 100, STICKY_NOTE_COLORS[2], 'заметка'), id: 'n1' });
    const res = duplicateSelection(s, ['n1']);
    expect(res.ids).toHaveLength(1);
    expect(res.ids[0]).not.toBe('n1');
    const copy = res.sketch.layers[0].items.find((it) => it.id === res.ids[0]);
    expect(copy && itemBounds(copy)).toMatchObject({ x: itemBounds(s.layers[0].items[0]).x + 16, y: itemBounds(s.layers[0].items[0]).y + 16 });
  });

  it('stickyNoteTextLines переносит текст по словам и режет длинные слова', () => {
    const lines = stickyNoteTextLines('раз два три четыре пять шесть', 100, 15);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ').replace(/\s+/g, '')).toBe('раздватричетырепятьшесть');
    expect(stickyNoteTextLines('', 100)).toEqual(['']);
    const long = stickyNoteTextLines('abcdefghijklmno', 40, 10);
    expect(long.every((l) => l.length <= 7)).toBe(true);
  });

  it('itemToSVG рисует карточку: скруглённый прямоугольник, цвет и текст', () => {
    const n = { ...createStickyNote(50, 60, STICKY_NOTE_COLORS[3], 'Идея'), id: 'n9' };
    const svg = itemToSVG(n);
    expect(svg).toContain('data-item-id="n9"');
    expect(svg).toContain('rx="14"');
    expect(svg).toContain(STICKY_NOTE_COLORS[3]);
    expect(svg).toContain('Идея');
  });

  it('updateItemText меняет текст заметки по id', () => {
    let s = createSketch();
    s = addItem(s, { ...createStickyNote(10, 10, STICKY_NOTE_COLORS[0], ''), id: 'n1' });
    s = updateItemText(s, 'n1', 'Новый текст');
    const it = s.layers[0].items[0];
    expect(it.kind).toBe('note');
    if (it.kind === 'note') expect(it.text).toBe('Новый текст');
  });

  it('paintSelection перекрашивает заметку и фигуру, не трогая картинку', () => {
    let s = createSketch();
    s = addItem(s, { ...createStickyNote(10, 10, STICKY_NOTE_COLORS[0]), id: 'n1' });
    s = addItem(s, { kind: 'image', id: 'i1', x: 0, y: 0, w: 10, h: 10, src: 'a.png' });
    s = paintSelection(s, ['n1', 'i1'], '#123456');
    const note = s.layers[0].items.find((it) => it.id === 'n1');
    const img = s.layers[0].items.find((it) => it.id === 'i1');
    expect(note && 'color' in note ? note.color : null).toBe('#123456');
    expect(img && 'color' in img ? img.color : null).toBeNull();
  });
});

describe('выравнивание, распределение и resize', () => {
  const rect = (id: string, x: number, y: number, w: number, h: number) =>
    ({ id, type: 'shape', shape: 'rect', x1: x, y1: y, x2: x + w, y2: y + h, color: '#161616', size: 0 }) as const;

  it('alignItems выравнивает два элемента по левому краю и по верху', () => {
    let s = createSketch();
    s = addItem(s, { ...rect('a', 20, 30, 100, 50), kind: 'shape' });
    s = addItem(s, { ...rect('b', 120, 200, 60, 40), kind: 'shape' });
    const left = alignItems(s, ['a', 'b'], 'left');
    const ba = selectionBounds(left, ['a']);
    const bb = selectionBounds(left, ['b']);
    expect(ba && bb && Math.round(ba.x - bb.x)).toBe(0);
    const top = alignItems(s, ['a', 'b'], 'top');
    const ta = selectionBounds(top, ['a']);
    const tb = selectionBounds(top, ['b']);
    expect(ta && tb && Math.round(ta.y - tb.y)).toBe(0);
    const right = alignItems(s, ['a', 'b'], 'right');
    const ra = selectionBounds(right, ['a']);
    const rb = selectionBounds(right, ['b']);
    expect(ra && rb && Math.round(ra.x + ra.w - (rb.x + rb.w))).toBe(0);
  });

  it('alignItems при одном элементе возвращает исходный скетч', () => {
    let s = createSketch();
    s = addItem(s, { ...rect('a', 20, 30, 100, 50), kind: 'shape' });
    expect(alignItems(s, ['a'], 'left')).toBe(s);
  });

  it('distributeItems выравнивает промежутки между тремя заметками', () => {
    let s = createSketch();
    const note = (id: string, x: number) => ({ ...createStickyNote(0, 0, STICKY_NOTE_COLORS[0]), id, x, y: 0, w: 20, h: 20 });
    s = addItem(s, note('a', 0));
    s = addItem(s, note('b', 10));
    s = addItem(s, note('c', 100));
    const out = distributeItems(s, ['a', 'b', 'c'], 'h');
    const xs = out.layers[0].items.map((it) => itemBounds(it).x).sort((p, q) => p - q);
    expect(xs).toEqual([0, 50, 100]);
  });

  it('resizeItems масштабирует фигуру и заметку из старых границ в новые', () => {
    let s = createSketch();
    s = addItem(s, { ...rect('a', 10, 10, 100, 50), kind: 'shape' });
    s = addItem(s, { ...createStickyNote(0, 0, STICKY_NOTE_COLORS[0]), id: 'n1', x: 200, y: 60, w: 100, h: 80 });
    const old = selectionBounds(s, ['a']);
    if (!old) throw new Error('bounds');
    const next = { x: 20, y: 40, w: 200, h: 100 };
    s = resizeItems(s, ['a'], old, next);
    const shape = s.layers[0].items.find((it) => it.id === 'a');
    expect(shape && itemBounds(shape)).toMatchObject({ x: 20, y: 40, w: 200, h: 100 });
    s = resizeItems(s, ['n1'], itemBounds(s.layers[0].items[1]), next);
    const note = s.layers[0].items.find((it) => it.id === 'n1');
    expect(note && itemBounds(note)).toEqual({ x: 20, y: 40, w: 200, h: 100 });
  });
});
