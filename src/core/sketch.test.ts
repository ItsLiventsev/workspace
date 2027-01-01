import { describe, expect, it } from 'vitest';
import {
  addImage,
  addItem,
  createSketch,
  deleteItems,
  eraseAt,
  exportSelectionSvg,
  getBackground,
  hitItem,
  itemBounds,
  layerLocked,
  layerName,
  layerOpacity,
  layerVisible,
  moveItems,
  renameLayer,
  selectItems,
  selectionBounds,
  setActiveLayer,
  setBackground,
  setLayerLocked,
  setLayerOpacity,
  setLayerVisible,
  SKETCH_LAYERS,
  toSVG,
  toggleLayerVisible,
  type ImageItem,
  type Shape,
  type Sketch,
  type SketchLayer,
  type Stroke,
  type TextItem,
} from './sketch';

const stroke = (points: [number, number][]): Stroke => ({
  kind: 'stroke',
  color: '#161616',
  size: 3,
  points,
});

describe('createSketch', () => {
  it('creates 3 visible layers and selects the first', () => {
    const s = createSketch();
    expect(s.layers).toHaveLength(SKETCH_LAYERS);
    expect(s.layers.every((l) => l.visible)).toBe(true);
    expect(s.activeLayer).toBe(0);
    expect(s.layers[0].name).toBe('Слой 1');
  });
});

describe('addItem / layers', () => {
  it('adds an item only to the active layer', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10]]));
    expect(s.layers[0].items).toHaveLength(1);
    expect(s.layers[1].items).toHaveLength(0);

    s = setActiveLayer(s, 2);
    s = addItem(s, stroke([[20, 20]]));
    expect(s.layers[2].items).toHaveLength(1);
    expect(s.layers[0].items).toHaveLength(1);
  });

  it('toggles visibility without touching content', () => {
    let s = createSketch();
    s = toggleLayerVisible(s, 1);
    expect(s.layers[1].visible).toBe(false);
    expect(s.layers[1].items).toHaveLength(0);
  });

  it('clamps active layer index', () => {
    const s = setActiveLayer(createSketch(), 99);
    expect(s.activeLayer).toBe(SKETCH_LAYERS - 1);
  });
});

describe('hitItem / eraseAt', () => {
  it('hits a stroke near its line', () => {
    const st = stroke([
      [0, 0],
      [100, 0],
    ]);
    expect(hitItem(st, 50, 3, 8)).toBe(true);
    expect(hitItem(st, 50, 60, 8)).toBe(false);
  });

  it('erases only the hit item in the active layer', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [100, 0]]));
    s = addItem(s, stroke([[0, 50], [100, 50]]));
    s = eraseAt(s, [[50, 1]], 10);
    expect(s.layers[0].items).toHaveLength(1);
    expect((s.layers[0].items[0] as Stroke).points[1]).toEqual([100, 50]);
  });
});

describe('toSVG', () => {
  it('serialises visible layers as svg', () => {
    let s = createSketch();
    s = addItem(s, stroke([[1, 2], [3, 4]]));
    s = addItem(s, { kind: 'shape', shape: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, color: '#000', size: 2 });
    s = addItem(s, { kind: 'text', x: 5, y: 6, text: 'привет', color: '#000', size: 16 });
    const svg = toSVG(s);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path d="M1 2 L3 4"');
    expect(svg).toContain('<rect x="0" y="0" width="10" height="10"');
    expect(svg).toContain('>привет</text>');
  });

  it('skips hidden layers', () => {
    let s = createSketch();
    s = addItem(s, stroke([[1, 2], [3, 4]]));
    s = toggleLayerVisible(s, 0);
    expect(toSVG(s)).not.toContain('<path');
  });

  it('adds layer opacity and background patterns to svg', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [10, 10]]));
    s = setLayerOpacity(s, s.layers[0].id, 0.5);
    expect(toSVG(s)).toContain('opacity="0.5"');

    const dots = toSVG(setBackground(s, 'dots'));
    expect(dots).toContain('<pattern');
    expect(dots).toContain('url(#sketch-bg-dots)');
    const grid = toSVG(setBackground(s, 'grid'));
    expect(grid).toContain('url(#sketch-bg-grid)');
    const lines = toSVG(setBackground(s, 'lines'));
    expect(lines).toContain('url(#sketch-bg-lines)');
    expect(toSVG(s)).not.toContain('<pattern');
  });
});

describe('layers v2: name/opacity/lock/visibility', () => {
  it('renames a layer by id immutably', () => {
    const s = createSketch();
    const id = s.layers[1].id;
    const next = renameLayer(s, id, 'Фон');
    expect(next).not.toBe(s);
    expect(next.layers[1].name).toBe('Фон');
    expect(s.layers[1].name).toBe('Слой 2');
    expect(next.layers[0]).toBe(s.layers[0]);
    expect(renameLayer(s, 'missing', 'X')).toEqual(s);
  });

  it('falls back to «Слой N» for blank or missing names', () => {
    const base: SketchLayer = { id: 'x', items: [] };
    expect(layerName(base, 2)).toBe('Слой 3');
    expect(layerName({ ...base, name: '   ' }, 0)).toBe('Слой 1');
    expect(layerName({ ...base, name: 'Эскиз' }, 0)).toBe('Эскиз');
  });

  it('clamps layer opacity to 0..1', () => {
    const s = createSketch();
    const id = s.layers[0].id;
    expect(setLayerOpacity(s, id, 2).layers[0].opacity).toBe(1);
    expect(setLayerOpacity(s, id, -0.5).layers[0].opacity).toBe(0);
    const mid = setLayerOpacity(s, id, 0.4);
    expect(mid.layers[0].opacity).toBe(0.4);
    expect(mid.layers[1].opacity).toBe(1);
    expect(s.layers[0].opacity).toBe(1);
  });

  it('sets locked and visible by layer id without mutating the original', () => {
    const s = createSketch();
    const id = s.layers[2].id;
    const locked = setLayerLocked(s, id, true);
    expect(locked.layers[2].locked).toBe(true);
    expect(layerLocked(locked.layers[2])).toBe(true);
    expect(layerLocked(s.layers[2])).toBe(false);

    const hidden = setLayerVisible(s, id, false);
    expect(hidden.layers[2].visible).toBe(false);
    expect(layerVisible(hidden.layers[2])).toBe(false);
    expect(layerVisible(s.layers[2])).toBe(true);
  });

  it('uses defaults for legacy layers without new fields', () => {
    const legacy: SketchLayer = { id: 'old', name: 'Слой 1', visible: true, items: [] };
    expect(layerOpacity(legacy)).toBe(1);
    expect(layerLocked(legacy)).toBe(false);
    expect(layerVisible(legacy)).toBe(true);
    expect(layerVisible({ id: 'old', items: [] })).toBe(true);
    expect(layerOpacity({ id: 'old', items: [], opacity: Number.NaN })).toBe(1);
  });

  it('toggles legacy layers without a visible field', () => {
    const sketch: Sketch = {
      version: 1,
      width: 100,
      height: 100,
      activeLayer: 0,
      layers: [{ id: 'l1', items: [] }],
    };
    expect(toggleLayerVisible(sketch, 0).layers[0].visible).toBe(false);
    expect(setLayerVisible(sketch, 'l1', true).layers[0].visible).toBe(true);
  });
});

describe('background', () => {
  it('defaults to none and sets background immutably', () => {
    const s = createSketch();
    expect(getBackground(s)).toBe('none');
    const g = setBackground(s, 'grid');
    expect(g).not.toBe(s);
    expect(g.bg).toBe('grid');
    expect(getBackground(g)).toBe('grid');
    expect(s.bg).toBe('none');
  });

  it('treats missing or unknown bg as none', () => {
    const legacy = JSON.parse(
      JSON.stringify({ version: 1, width: 10, height: 10, activeLayer: 0, layers: [] }),
    ) as Sketch;
    expect(getBackground(legacy)).toBe('none');
    expect(getBackground({ ...legacy, bg: 'unknown' as never })).toBe('none');
  });
});

describe('selection helpers', () => {
  it('computes item bounds for stroke, shape and text', () => {
    const sb = itemBounds(stroke([[0, 0], [100, 0]]));
    expect(sb).toEqual({ x: -1.5, y: -1.5, w: 103, h: 3 });
    const shape: Shape = { kind: 'shape', shape: 'rect', x1: 30, y1: 50, x2: 10, y2: 20, color: '#000', size: 2 };
    expect(itemBounds(shape)).toEqual({ x: 9, y: 19, w: 22, h: 32 });
    const text: TextItem = { kind: 'text', x: 5, y: 6, text: 'привет', color: '#000', size: 16 };
    const tb = itemBounds(text);
    expect(tb.x).toBe(5);
    expect(tb.y).toBe(6);
    expect(tb.w).toBeCloseTo(57.6);
    expect(tb.h).toBeCloseTo(22.4);
  });

  it('selects strokes, shapes and texts inside rect and ignores outside ones', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [50, 10]]));
    s = addItem(s, { kind: 'shape', shape: 'rect', x1: 200, y1: 200, x2: 260, y2: 260, color: '#000', size: 2 });
    s = addItem(s, { kind: 'text', x: 20, y: 40, text: 'hi', color: '#000', size: 20 });
    const ids = selectItems(s, { x: 0, y: 0, w: 100, h: 100 });
    const items = s.layers[0].items;
    expect(ids).toHaveLength(2);
    expect(ids).toEqual([items[0].id, items[2].id]);
    expect(selectionBounds(s, ids)).not.toBeNull();
    expect(selectionBounds(s, [])).toBeNull();

    const all = selectItems(s, { x: 0, y: 0, w: 500, h: 500 });
    expect(all).toHaveLength(3);
    const shapeOnly = selectItems(s, { x: 190, y: 190, w: 100, h: 100 });
    expect(shapeOnly).toEqual([items[1].id]);
  });

  it('includes an item whose bounding box center is inside the rect', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 50], [100, 50]]));
    expect(selectItems(s, { x: 40, y: 40, w: 20, h: 20 })).toHaveLength(1);
    expect(selectItems(s, { x: 300, y: 300, w: 20, h: 20 })).toEqual([]);
    expect(selectItems(s, { x: 80, y: 0, w: 100, h: 100 })).toEqual([]);
  });

  it('normalises rects with negative width/height', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    expect(selectItems(s, { x: 100, y: 100, w: -100, h: -100 })).toHaveLength(1);
  });

  it('skips items on hidden and locked layers', () => {
    let locked = createSketch();
    locked = addItem(locked, stroke([[10, 10], [20, 10]]));
    locked = setLayerLocked(locked, locked.layers[0].id, true);
    expect(selectItems(locked, { x: 0, y: 0, w: 100, h: 100 })).toEqual([]);

    let hidden = createSketch();
    hidden = addItem(hidden, stroke([[10, 10], [20, 10]]));
    hidden = setLayerVisible(hidden, hidden.layers[0].id, false);
    expect(selectItems(hidden, { x: 0, y: 0, w: 100, h: 100 })).toEqual([]);
  });

  it('selects across visible layers and reports union bounds', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [10, 0]]));
    s = setActiveLayer(s, 1);
    s = addItem(s, { kind: 'text', x: 40, y: 40, text: 'a', color: '#000', size: 10 });
    const ids = selectItems(s, { x: -10, y: -10, w: 100, h: 100 });
    expect(ids).toHaveLength(2);
    const bounds = selectionBounds(s, ids);
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeLessThanOrEqual(0);
    expect(bounds!.x + bounds!.w).toBeGreaterThanOrEqual(46);
    expect(bounds!.y + bounds!.h).toBeGreaterThanOrEqual(50);
  });

  it('assigns ids to added items and keeps existing ones', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [1, 1]]));
    s = addItem(s, stroke([[2, 2], [3, 3]]));
    const [a, b] = s.layers[0].items;
    expect(typeof a.id).toBe('string');
    expect(a.id).not.toBe(b.id);

    const withId: Stroke = { ...stroke([[5, 5], [6, 6]]), id: 'fixed-id' };
    s = addItem(s, withId);
    expect(s.layers[0].items[2].id).toBe('fixed-id');
  });

  it('moves selected items and leaves other layers/items intact', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    s = addItem(s, { kind: 'shape', shape: 'rect', x1: 100, y1: 100, x2: 110, y2: 110, color: '#000', size: 2 });
    s = setActiveLayer(s, 1);
    s = addItem(s, { kind: 'text', x: 30, y: 40, text: 'a', color: '#000', size: 16 });

    const strokeId = s.layers[0].items[0].id!;
    const shapeId = s.layers[0].items[1].id!;
    const textId = s.layers[1].items[0].id!;

    const moved = moveItems(s, [strokeId, textId], 5, -3);
    expect(moved).not.toBe(s);
    expect((moved.layers[0].items[0] as Stroke).points).toEqual([[15, 7], [25, 7]]);
    expect(moved.layers[0].items[1]).toBe(s.layers[0].items[1]);
    expect((moved.layers[1].items[0] as TextItem).x).toBe(35);
    expect((moved.layers[1].items[0] as TextItem).y).toBe(37);

    // original untouched
    expect((s.layers[0].items[0] as Stroke).points).toEqual([[10, 10], [20, 10]]);
    expect((s.layers[1].items[0] as TextItem).x).toBe(30);

    const movedShape = moveItems(s, [shapeId], 1, 2);
    const sh = movedShape.layers[0].items[1] as Shape;
    expect([sh.x1, sh.y1, sh.x2, sh.y2]).toEqual([101, 102, 111, 112]);

    expect(moveItems(s, [], 10, 10)).toBe(s);
    expect(moveItems(s, [strokeId], 0, 0)).toBe(s);
  });

  it('does not move or delete items on locked layers', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    const id = s.layers[0].items[0].id!;
    const locked = setLayerLocked(s, s.layers[0].id, true);
    const moved = moveItems(locked, [id], 5, 5);
    expect((moved.layers[0].items[0] as Stroke).points).toEqual([[10, 10], [20, 10]]);
    expect(deleteItems(locked, [id]).layers[0].items).toHaveLength(1);
  });

  it('deletes selected items only and removes them from every unlocked layer', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    s = addItem(s, stroke([[100, 100], [120, 100]]));
    s = setActiveLayer(s, 1);
    s = addItem(s, { kind: 'text', x: 30, y: 40, text: 'keep', color: '#000', size: 16 });

    const first = s.layers[0].items[0].id!;
    const text = s.layers[1].items[0].id!;
    const deleted = deleteItems(s, [first, text]);
    expect(deleted.layers[0].items).toHaveLength(1);
    expect(deleted.layers[0].items[0]).toBe(s.layers[0].items[1]);
    expect(deleted.layers[1].items).toHaveLength(0);
    expect(s.layers[0].items).toHaveLength(2);
    expect(s.layers[1].items).toHaveLength(1);
    expect(deleteItems(s, []).layers[0].items).toHaveLength(2);
    expect(deleteItems(s, ['missing'])).toBe(s);
  });

  it('supports legacy items without ids via stable fallback keys', () => {
    const legacy = JSON.parse(
      JSON.stringify({
        version: 1,
        width: 800,
        height: 600,
        activeLayer: 0,
        layers: [
          {
            id: 'la',
            name: 'Слой 1',
            visible: true,
            items: [{ kind: 'stroke', color: '#000', size: 2, points: [[10, 10], [20, 10]] }],
          },
          { id: 'lb', name: 'Слой 2', visible: true, items: [] },
          { id: 'lc', name: 'Слой 3', visible: true, items: [] },
        ],
      }),
    ) as Sketch;
    const ids = selectItems(legacy, { x: 0, y: 0, w: 100, h: 100 });
    expect(ids).toHaveLength(1);
    expect(typeof ids[0]).toBe('string');
    const moved = moveItems(legacy, ids, 5, 5);
    expect((moved.layers[0].items[0] as Stroke).points).toEqual([[15, 15], [25, 15]]);
    const deleted = deleteItems(moved, ids);
    expect(deleted.layers[0].items).toHaveLength(0);
    expect((legacy.layers[0].items[0] as Stroke).points).toEqual([[10, 10], [20, 10]]);
  });
});

describe('legacy sketch JSON backward compatibility', () => {
  it('loads sketch JSON without new fields using defaults', () => {
    const legacy = JSON.parse(
      JSON.stringify({
        version: 1,
        width: 800,
        height: 600,
        activeLayer: 1,
        layers: [
          {
            id: 'a',
            name: 'Слой 1',
            visible: true,
            items: [{ kind: 'stroke', color: '#000', size: 2, points: [[0, 0], [10, 10]] }],
          },
          { id: 'b', name: 'Слой 2', visible: true, items: [] },
          { id: 'c', name: 'Слой 3', visible: false, items: [] },
        ],
      }),
    ) as Sketch;
    expect(legacy.bg).toBeUndefined();
    expect(getBackground(legacy)).toBe('none');
    expect(layerOpacity(legacy.layers[0])).toBe(1);
    expect(layerLocked(legacy.layers[0])).toBe(false);
    expect(layerVisible(legacy.layers[0])).toBe(true);
    expect(layerName(legacy.layers[0], 0)).toBe('Слой 1');
    expect(toSVG(legacy)).toContain('<path');
    expect(toSVG(legacy)).not.toContain('data-layer="Слой 3"');

    const updated = setLayerOpacity(legacy, 'a', 0.5);
    expect(updated.layers[0].opacity).toBe(0.5);
    expect(updated.layers[1]).toBe(legacy.layers[1]);

    const parsed = JSON.parse(JSON.stringify(updated)) as Sketch;
    expect(parsed.layers[0].items).toHaveLength(1);
    expect(parsed.layers[0].opacity).toBe(0.5);
  });

  it('round-trips a created sketch through JSON', () => {
    let s = createSketch(640, 480);
    s = addItem(s, stroke([[1, 2], [3, 4]]));
    s = setBackground(s, 'dots');
    s = renameLayer(s, s.layers[0].id, 'Заметки');
    s = setLayerLocked(s, s.layers[1].id, true);
    const parsed = JSON.parse(JSON.stringify(s)) as Sketch;
    expect(parsed).toEqual(s);
    expect(getBackground(parsed)).toBe('dots');
    expect(parsed.layers[0].name).toBe('Заметки');
    expect(layerLocked(parsed.layers[1])).toBe(true);
    expect(toSVG(parsed)).toContain('data-layer="Заметки"');
  });
});

const PNG_SRC =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('image items: addImage', () => {
  it('adds an image to the active layer, clamps size to min 16px and does not mutate the original', () => {
    const s = createSketch(800, 600);
    const next = addImage(s, { x: 10, y: 20, w: 4, h: 2, src: PNG_SRC });
    expect(next).not.toBe(s);
    expect(next.layers[0].items).toHaveLength(1);
    const item = next.layers[0].items[0] as ImageItem;
    expect(item.kind).toBe('image');
    expect(typeof item.id).toBe('string');
    expect(item.x).toBe(10);
    expect(item.y).toBe(20);
    expect(item.w).toBe(16);
    expect(item.h).toBe(16);
    expect(item.src).toBe(PNG_SRC);
    // original untouched, untouched layers keep identity
    expect(s.layers[0].items).toHaveLength(0);
    expect(next.layers[1]).toBe(s.layers[1]);

    // normal sizes are preserved
    const big = addImage(s, { x: 0, y: 0, w: 120, h: 80, src: PNG_SRC });
    const bigItem = big.layers[0].items[0] as ImageItem;
    expect(bigItem.w).toBe(120);
    expect(bigItem.h).toBe(80);
  });

  it('uses the active layer by default and an explicit layer when provided', () => {
    let s = setActiveLayer(createSketch(), 2);
    s = addImage(s, { x: 0, y: 0, w: 32, h: 32, src: PNG_SRC });
    expect(s.layers[2].items).toHaveLength(1);
    expect(s.layers[0].items).toHaveLength(0);
    expect(s.activeLayer).toBe(2);

    s = addImage(s, { x: 5, y: 5, w: 32, h: 32, src: PNG_SRC, layer: 1 });
    expect(s.layers[1].items).toHaveLength(1);
    expect(s.layers[2].items).toHaveLength(1);
    expect(s.activeLayer).toBe(2);

    // out-of-range layer is clamped
    s = addImage(s, { x: 0, y: 0, w: 32, h: 32, src: PNG_SRC, layer: 99 });
    expect(s.layers[2].items).toHaveLength(2);

    // negative layer clamps to 0
    s = addImage(s, { x: 0, y: 0, w: 32, h: 32, src: PNG_SRC, layer: -5 });
    expect(s.layers[0].items).toHaveLength(1);
  });
});

describe('image items: selection helpers', () => {
  it('computes bounds and supports select/move/delete like other items', () => {
    let s = createSketch();
    s = addImage(s, { x: 100, y: 50, w: 200, h: 100, src: PNG_SRC });
    const id = s.layers[0].items[0].id!;

    expect(itemBounds(s.layers[0].items[0])).toEqual({ x: 100, y: 50, w: 200, h: 100 });
    expect(selectItems(s, { x: 90, y: 40, w: 250, h: 150 })).toEqual([id]);
    expect(selectItems(s, { x: 0, y: 0, w: 50, h: 50 })).toEqual([]);

    const moved = moveItems(s, [id], 15, -10);
    const mi = moved.layers[0].items[0] as ImageItem;
    expect([mi.x, mi.y, mi.w, mi.h]).toEqual([115, 40, 200, 100]);
    expect((s.layers[0].items[0] as ImageItem).x).toBe(100);

    const deleted = deleteItems(moved, [id]);
    expect(deleted.layers[0].items).toHaveLength(0);
    expect(moved.layers[0].items).toHaveLength(1);
  });

  it('does not select, move or delete images on locked or hidden layers', () => {
    let s = createSketch();
    s = addImage(s, { x: 10, y: 10, w: 50, h: 50, src: PNG_SRC });
    const id = s.layers[0].items[0].id!;

    const locked = setLayerLocked(s, s.layers[0].id, true);
    expect(selectItems(locked, { x: 0, y: 0, w: 200, h: 200 })).toEqual([]);
    const movedLocked = moveItems(locked, [id], 5, 5);
    expect((movedLocked.layers[0].items[0] as ImageItem).x).toBe(10);
    expect(deleteItems(locked, [id]).layers[0].items).toHaveLength(1);

    const hidden = setLayerVisible(s, s.layers[0].id, false);
    expect(selectItems(hidden, { x: 0, y: 0, w: 200, h: 200 })).toEqual([]);
  });

  it('round-trips a sketch with an image through JSON', () => {
    let s = createSketch(640, 480);
    s = addImage(s, { x: 10, y: 20, w: 64, h: 48, src: PNG_SRC });
    const parsed = JSON.parse(JSON.stringify(s)) as Sketch;
    expect(parsed).toEqual(s);
    const it = parsed.layers[0].items[0] as ImageItem;
    expect(it.kind).toBe('image');
    expect(it.src).toBe(PNG_SRC);
  });
});

describe('image items: SVG export', () => {
  it('toSVG includes image items as <image> with href, position and size', () => {
    let s = createSketch();
    s = addImage(s, { x: 10, y: 20, w: 120, h: 80, src: PNG_SRC });
    const id = s.layers[0].items[0].id!;
    const svg = toSVG(s);
    expect(svg).toContain('<image');
    expect(svg).toContain('href="data:');
    expect(svg).toContain(`href="${PNG_SRC}"`);
    expect(svg).toContain('x="10"');
    expect(svg).toContain('y="20"');
    expect(svg).toContain('width="120"');
    expect(svg).toContain('height="80"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(svg).toContain(`data-item-id="${id}"`);
  });

  it('escapes special characters in image src attributes', () => {
    let s = createSketch();
    const tricky = 'data:image/svg+xml,<svg a="1"&b>';
    s = addImage(s, { x: 0, y: 0, w: 20, h: 20, src: tricky });
    const svg = toSVG(s);
    expect(svg).toContain('<image');
    expect(svg).toContain('href="data:image/svg+xml,&lt;svg a=&quot;1&quot;&amp;b&gt;"');
    expect(svg).not.toContain('<svg a="1"');
  });

  it('skips images on hidden layers', () => {
    let s = createSketch();
    s = addImage(s, { x: 0, y: 0, w: 20, h: 20, src: PNG_SRC });
    s = toggleLayerVisible(s, 0);
    expect(toSVG(s)).not.toContain('<image');
  });
});

describe('exportSelectionSvg', () => {
  it('exports only the selected item with data-item-id and padded viewBox', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 20], [110, 20]]));
    s = addItem(s, stroke([[200, 200], [300, 200]]));
    const [first, second] = s.layers[0].items;

    const svg = exportSelectionSvg(s, [first.id!]);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain(`data-item-id="${first.id}"`);
    expect(svg).not.toContain(`data-item-id="${second.id}"`);
    expect(svg).toContain('M10 20 L110 20');
    expect(svg).not.toContain('M200 200');

    // selection bounds of first stroke: x = 8.5, y = 18.5, w = 103, h = 3
    const b = itemBounds(first)!;
    const expectedViewBox = `${b.x - 8} ${b.y - 8} ${b.w + 16} ${b.h + 16}`;
    expect(expectedViewBox).toBe('0.5 10.5 119 19');
    expect(svg).toContain(`viewBox="${expectedViewBox}"`);
    // padding applied: minX - 8
    expect(svg).toContain('viewBox="0.5 ');
    expect(svg).toContain(`width="119" height="19"`);
  });

  it('returns empty string for empty or unknown selection', () => {
    let s = createSketch();
    s = addItem(s, stroke([[1, 1], [2, 2]]));
    expect(exportSelectionSvg(s, [])).toBe('');
    expect(exportSelectionSvg(s, ['missing-id'])).toBe('');
  });

  it('includes selected images and texts, and skips items on other layers', () => {
    let s = createSketch();
    s = addImage(s, { x: 50, y: 60, w: 100, h: 80, src: PNG_SRC });
    s = addItem(s, { kind: 'text', x: 10, y: 10, text: 'hi', color: '#000', size: 12 });
    s = setActiveLayer(s, 1);
    s = addItem(s, stroke([[500, 500], [520, 500]]));

    const img = s.layers[0].items[0];
    const svg = exportSelectionSvg(s, [img.id!]);
    expect(svg).toContain('<image');
    expect(svg).toContain('href="data:');
    expect(svg).toContain('width="100"');
    expect(svg).toContain('height="80"');
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('M500 500');
    // image bounds 50,60,100,80 with 8px padding
    expect(svg).toContain('viewBox="42 52 116 96"');
  });
});
