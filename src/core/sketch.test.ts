import { describe, expect, it } from 'vitest';
import {
  addImage,
  addItem,
  addSketchConnector,
  bringToFront,
  cloneItems,
  connectorArrowPoints,
  connectorToSVG,
  createConnector,
  createSketch,
  deleteItems,
  duplicateSelection,
  eraseAt,
  exportSelectionSvg,
  findConnector,
  findItemById,
  getBackground,
  getConnectors,
  hitConnector,
  isItemHit,
  itemBounds,
  isLayerLocked,
  layerName,
  layerOpacity,
  isLayerVisible,
  moveItems,
  pointInPolygon,
  previewConnector,
  pruneConnectors,
  removeConnectorsForItems,
  removeSketchConnector,
  renameLayer,
  resolveConnector,
  resolvedConnectors,
  selectItems,
  selectItemsLasso,
  selectionBounds,
  sendToBack,
  setActiveLayer,
  setBackground,
  setLayerLocked,
  setLayerOpacity,
  setLayerVisible,
  SKETCH_LAYERS,
  toSVG,
  toggleLayerVisible,
  updateSketchConnector,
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

describe('isItemHit / eraseAt', () => {
  it('hits a stroke near its line', () => {
    const st = stroke([
      [0, 0],
      [100, 0],
    ]);
    expect(isItemHit(st, 50, 3, 8)).toBe(true);
    expect(isItemHit(st, 50, 60, 8)).toBe(false);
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
    expect(isLayerLocked(locked.layers[2])).toBe(true);
    expect(isLayerLocked(s.layers[2])).toBe(false);

    const hidden = setLayerVisible(s, id, false);
    expect(hidden.layers[2].visible).toBe(false);
    expect(isLayerVisible(hidden.layers[2])).toBe(false);
    expect(isLayerVisible(s.layers[2])).toBe(true);
  });

  it('uses defaults for legacy layers without new fields', () => {
    const legacy: SketchLayer = { id: 'old', name: 'Слой 1', visible: true, items: [] };
    expect(layerOpacity(legacy)).toBe(1);
    expect(isLayerLocked(legacy)).toBe(false);
    expect(isLayerVisible(legacy)).toBe(true);
    expect(isLayerVisible({ id: 'old', items: [] })).toBe(true);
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
    expect(isLayerLocked(legacy.layers[0])).toBe(false);
    expect(isLayerVisible(legacy.layers[0])).toBe(true);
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
    expect(isLayerLocked(parsed.layers[1])).toBe(true);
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

describe('pointInPolygon', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];

  it('detects inside and outside points of a convex polygon', () => {
    expect(pointInPolygon(50, 50, square)).toBe(true);
    expect(pointInPolygon(1, 99, square)).toBe(true);
    expect(pointInPolygon(150, 50, square)).toBe(false);
    expect(pointInPolygon(-1, 50, square)).toBe(false);
    expect(pointInPolygon(50, 150, square)).toBe(false);
    expect(pointInPolygon(50, -1, square)).toBe(false);
  });

  it('treats points on the border as inside', () => {
    expect(pointInPolygon(0, 50, square)).toBe(true);
    expect(pointInPolygon(50, 0, square)).toBe(true);
    expect(pointInPolygon(100, 100, square)).toBe(true);
  });

  it('handles a concave polygon', () => {
    // «буква П»: верхняя перекладина и две ножки, между ножками — вырез
    const u = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 70, y: 100 },
      { x: 70, y: 30 },
      { x: 30, y: 30 },
      { x: 30, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(pointInPolygon(50, 15, u)).toBe(true);
    expect(pointInPolygon(15, 60, u)).toBe(true);
    expect(pointInPolygon(85, 60, u)).toBe(true);
    expect(pointInPolygon(50, 70, u)).toBe(false);
    expect(pointInPolygon(50, 105, u)).toBe(false);
    expect(pointInPolygon(-5, 50, u)).toBe(false);
  });

  it('returns false for degenerate polygons', () => {
    expect(pointInPolygon(0, 0, [])).toBe(false);
    expect(pointInPolygon(0, 0, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBe(false);
  });
});

describe('selectItemsLasso', () => {
  const box = (x1: number, y1: number, x2: number, y2: number) => [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];

  it('selects a stroke when one of its points is inside the polygon', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [90, 10], [90, 40]]));
    const items = s.layers[0].items;
    // полигон накрывает только угол (90, 40)
    expect(selectItemsLasso(s, box(80, 30, 100, 50))).toEqual([items[0].id]);
    // полигон в стороне
    expect(selectItemsLasso(s, box(200, 200, 260, 260))).toEqual([]);
  });

  it('selects an item whose bounding-box center is inside even if points are outside', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 50], [100, 50]]));
    expect(selectItemsLasso(s, box(40, 40, 60, 60))).toEqual([s.layers[0].items[0].id]);
  });

  it('selects a shape via its corner points', () => {
    let s = createSketch();
    s = addItem(s, { kind: 'shape', shape: 'rect', x1: 300, y1: 300, x2: 360, y2: 360, color: '#000', size: 2 });
    s = addItem(s, { kind: 'shape', shape: 'line', x1: 400, y1: 300, x2: 460, y2: 360, color: '#000', size: 2 });
    const [rect, line] = s.layers[0].items;
    // угол (300, 300) прямоугольника
    expect(selectItemsLasso(s, box(290, 290, 310, 310))).toEqual([rect.id]);
    // конец (460, 360) линии
    expect(selectItemsLasso(s, box(450, 350, 470, 370))).toEqual([line.id]);
  });

  it('selects text and image items via their bounds', () => {
    let s = createSketch();
    s = addItem(s, { kind: 'text', x: 500, y: 500, text: 'hi', color: '#000', size: 20 });
    s = addImage(s, { x: 700, y: 500, w: 60, h: 40, src: PNG_SRC });
    const [text, image] = s.layers[0].items;
    expect(selectItemsLasso(s, box(495, 495, 510, 510))).toEqual([text.id]);
    expect(selectItemsLasso(s, box(695, 495, 710, 510))).toEqual([image.id]);
    expect(selectItemsLasso(s, box(400, 400, 450, 450))).toEqual([]);
  });

  it('selects multiple items across visible layers and skips locked/hidden layers', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [90, 10]]));
    s = setActiveLayer(s, 1);
    s = addImage(s, { x: 30, y: 30, w: 40, h: 40, src: PNG_SRC });
    const big = box(0, 0, 200, 200);
    const ids = selectItemsLasso(s, big);
    expect(ids).toHaveLength(2);

    let locked = setLayerLocked(s, s.layers[0].id, true);
    expect(selectItemsLasso(locked, big)).toEqual([s.layers[1].items[0].id]);

    locked = setLayerLocked(locked, s.layers[1].id, true);
    expect(selectItemsLasso(locked, big)).toEqual([]);

    const hidden = setLayerVisible(s, s.layers[0].id, false);
    expect(selectItemsLasso(hidden, big)).toEqual([s.layers[1].items[0].id]);
  });

  it('returns an empty list for degenerate polygons and empty strokes', () => {
    let s = createSketch();
    s = addItem(s, stroke([]));
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    expect(selectItemsLasso(s, [])).toEqual([]);
    expect(selectItemsLasso(s, [{ x: 0, y: 0 }, { x: 100, y: 100 }])).toEqual([]);
    expect(selectItemsLasso(s, box(0, 0, 100, 100))).toEqual([s.layers[0].items[1].id]);
  });
});

describe('cloneItems / duplicateSelection', () => {
  it('clones items with new ids shifted into the active layer without mutating the original', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    s = addItem(s, { kind: 'shape', shape: 'line', x1: 0, y1: 0, x2: 10, y2: 10, color: '#000', size: 2 });
    s = addImage(s, { x: 30, y: 30, w: 40, h: 40, src: PNG_SRC });
    s = addItem(s, { kind: 'text', x: 5, y: 5, text: 'a', color: '#000', size: 12 });
    s = setActiveLayer(s, 1);
    const srcIds = s.layers[0].items.map((it) => it.id!);
    const before = JSON.stringify(s);

    const cloned = cloneItems(s, srcIds, 10, -5);
    expect(cloned).not.toBe(s);
    expect(JSON.stringify(s)).toBe(before);
    expect(cloned.activeLayer).toBe(1);
    expect(cloned.layers[0].items).toHaveLength(4);
    expect(cloned.layers[1].items).toHaveLength(4);
    expect(cloned.layers[2]).toBe(s.layers[2]);

    const copies = cloned.layers[1].items;
    for (const c of copies) expect(srcIds).not.toContain(c.id);
    expect(new Set(copies.map((c) => c.id)).size).toBe(4);

    const st = copies[0] as Stroke;
    expect(st.points).toEqual([[20, 5], [30, 5]]);
    const sh = copies[1] as Shape;
    expect([sh.x1, sh.y1, sh.x2, sh.y2]).toEqual([10, -5, 20, 5]);
    const img = copies[2] as ImageItem;
    expect([img.x, img.y, img.w, img.h, img.src]).toEqual([40, 25, 40, 40, PNG_SRC]);
    const tx = copies[3] as TextItem;
    expect([tx.x, tx.y, tx.text]).toEqual([15, 0, 'a']);
  });

  it('returns the original sketch when nothing matches or the active layer is locked', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    const id = s.layers[0].items[0].id!;
    expect(cloneItems(s, ['missing'], 10, 10)).toBe(s);
    expect(cloneItems(s, [], 10, 10)).toBe(s);

    const withLockedActive = setActiveLayer(setLayerLocked(s, s.layers[1].id, true), 1);
    expect(cloneItems(withLockedActive, [id], 10, 10)).toBe(withLockedActive);

    const lockedSource = setActiveLayer(setLayerLocked(s, s.layers[0].id, true), 1);
    expect(cloneItems(lockedSource, [id], 10, 10)).toBe(lockedSource);
  });

  it('duplicateSelection shifts by +16/+16 and returns the new ids', () => {
    let s = createSketch();
    s = addItem(s, stroke([[10, 10], [20, 10]]));
    s = addImage(s, { x: 5, y: 5, w: 20, h: 20, src: PNG_SRC });
    const [strokeItem, imageItem] = s.layers[0].items;

    const res = duplicateSelection(s, [strokeItem.id!, imageItem.id!]);
    expect(res.ids).toHaveLength(2);
    expect(res.ids).not.toContain(strokeItem.id);
    expect(res.ids).not.toContain(imageItem.id);
    expect(res.sketch.layers[0].items).toHaveLength(4);

    const copies = res.sketch.layers[0].items.slice(2);
    expect(copies.map((c) => c.id)).toEqual(res.ids);
    const st = copies[0] as Stroke;
    expect(st.points).toEqual([[26, 26], [36, 26]]);
    const img = copies[1] as ImageItem;
    expect([img.x, img.y, img.w, img.h, img.src]).toEqual([21, 21, 20, 20, PNG_SRC]);

    // оригинал не изменён
    expect((s.layers[0].items[0] as Stroke).points).toEqual([[10, 10], [20, 10]]);
    expect((s.layers[0].items[1] as ImageItem).x).toBe(5);

    // повторное дублирование по новым id
    const again = duplicateSelection(res.sketch, res.ids);
    expect(again.ids).toHaveLength(2);
    for (const id of again.ids) expect(res.ids).not.toContain(id);
    expect((again.sketch.layers[0].items[4] as Stroke).points).toEqual([[42, 42], [52, 42]]);

    // пустой выбор ничего не меняет
    const empty = duplicateSelection(s, []);
    expect(empty.sketch).toBe(s);
    expect(empty.ids).toEqual([]);
  });
});

describe('bringToFront / sendToBack', () => {
  it('reorders items within their layer and leaves other layers untouched', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [1, 0]])); // a
    s = addItem(s, stroke([[2, 0], [3, 0]])); // b
    s = addItem(s, stroke([[4, 0], [5, 0]])); // c
    s = setActiveLayer(s, 1);
    s = addItem(s, stroke([[6, 0], [7, 0]])); // d
    const [a, b, c] = s.layers[0].items;
    const [d] = s.layers[1].items;

    const front = bringToFront(s, [a.id!]);
    expect(front.layers[0].items.map((i) => i.id)).toEqual([b.id, c.id, a.id]);
    expect(front.layers[1].items).toEqual([d]);
    expect(front.layers[1]).toBe(s.layers[1]);

    const back = sendToBack(s, [c.id!]);
    expect(back.layers[0].items.map((i) => i.id)).toEqual([c.id, a.id, b.id]);
    expect(back.layers[1]).toBe(s.layers[1]);

    // несколько id сохраняют относительный порядок
    const multi = bringToFront(s, [b.id!, a.id!]);
    expect(multi.layers[0].items.map((i) => i.id)).toEqual([c.id, a.id, b.id]);

    // исходный sketch не мутирован
    expect(s.layers[0].items.map((i) => i.id)).toEqual([a.id, b.id, c.id]);
  });

  it('reorders selected items independently in each layer', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [1, 0]])); // a, layer 0
    s = addItem(s, stroke([[2, 0], [3, 0]])); // b, layer 0
    s = setActiveLayer(s, 1);
    s = addItem(s, stroke([[4, 0], [5, 0]])); // c, layer 1
    s = addItem(s, stroke([[6, 0], [7, 0]])); // d, layer 1
    const [a, b] = s.layers[0].items;
    const [c, d] = s.layers[1].items;

    const front = bringToFront(s, [a.id!, c.id!]);
    expect(front.layers[0].items.map((i) => i.id)).toEqual([b.id, a.id]);
    expect(front.layers[1].items.map((i) => i.id)).toEqual([d.id, c.id]);

    const back = sendToBack(s, [b.id!, d.id!]);
    expect(back.layers[0].items.map((i) => i.id)).toEqual([b.id, a.id]);
    expect(back.layers[1].items.map((i) => i.id)).toEqual([d.id, c.id]);
  });

  it('returns the same sketch when order does not change or layer is locked', () => {
    let s = createSketch();
    s = addItem(s, stroke([[0, 0], [1, 0]]));
    s = addItem(s, stroke([[2, 0], [3, 0]]));
    const [a, b] = s.layers[0].items;
    expect(bringToFront(s, [b.id!])).toBe(s);
    expect(sendToBack(s, [a.id!])).toBe(s);
    expect(bringToFront(s, [])).toBe(s);
    expect(sendToBack(s, ['missing'])).toBe(s);

    const locked = setLayerLocked(s, s.layers[0].id, true);
    expect(bringToFront(locked, [a.id!])).toBe(locked);
    expect(sendToBack(locked, [b.id!])).toBe(locked);
  });
});

describe('connectors: хранение и сериализация', () => {
  it('createSketch содержит пустой список коннекторов; старый JSON без поля читается как []', () => {
    const s = createSketch();
    expect(getConnectors(s)).toEqual([]);
    expect(s.connectors).toEqual([]);

    const legacy = JSON.parse(
      JSON.stringify({
        version: 1,
        width: 800,
        height: 600,
        activeLayer: 0,
        layers: [
          {
            id: 'l1',
            items: [
              { kind: 'note', id: 'a', x: 0, y: 0, w: 100, h: 50, text: '', color: '#fde68a' },
              { kind: 'note', id: 'b', x: 150, y: 0, w: 100, h: 50, text: '', color: '#bfdbfe' },
            ],
          },
        ],
      }),
    ) as Sketch;
    expect(legacy.connectors).toBeUndefined();
    expect(getConnectors(legacy)).toEqual([]);
    expect(resolvedConnectors(legacy)).toEqual([]);
    expect(toSVG(legacy)).not.toContain('sketch-connectors');
  });

  it('createConnector задаёт id, стороны, стиль и подпись', () => {
    const c = createConnector('a', 'b', {
      id: 'c1',
      style: 'elbow',
      label: 'связь',
      fromSide: 'e',
      toSide: 'w',
    });
    expect(c).toEqual({
      id: 'c1',
      from: { objId: 'a', side: 'e' },
      to: { objId: 'b', side: 'w' },
      style: 'elbow',
      label: 'связь',
    });

    const auto = createConnector('a', 'b', { id: 'c2' });
    expect(auto).toEqual({
      id: 'c2',
      from: { objId: 'a', side: 'auto' },
      to: { objId: 'b', side: 'auto' },
    });
    expect(typeof createConnector('a', 'b').id).toBe('string');
    expect(createConnector('a', 'b').id.length).toBeGreaterThan(0);
  });

  it('add/update/remove коннекторов иммутабельны и не меняют исходный скетч', () => {
    const s = createSketch();
    const c1 = createConnector('a', 'b', { id: 'c1', label: '1' });
    const added = addSketchConnector(s, c1);
    expect(added).not.toBe(s);
    expect(getConnectors(added)).toEqual([c1]);
    expect(getConnectors(s)).toEqual([]);

    // Повтор id игнорируется.
    expect(addSketchConnector(added, createConnector('x', 'y', { id: 'c1' }))).toBe(added);

    const updated = updateSketchConnector(added, 'c1', {
      label: '2',
      style: 'curve',
      to: { objId: 'c', side: 'n' },
    });
    expect(updated).not.toBe(added);
    expect(findConnector(updated, 'c1')).toEqual({
      id: 'c1',
      from: { objId: 'a', side: 'auto' },
      to: { objId: 'c', side: 'n' },
      label: '2',
      style: 'curve',
    });
    expect(findConnector(added, 'c1')?.label).toBe('1');
    expect(updateSketchConnector(added, 'нет', { label: 'x' })).toBe(added);

    const removed = removeSketchConnector(added, 'c1');
    expect(getConnectors(removed)).toEqual([]);
    expect(getConnectors(added)).toHaveLength(1);
    expect(removeSketchConnector(added, 'нет')).toBe(added);
    expect(removeConnectorsForItems(added, ['a'])).not.toBe(added);
    expect(getConnectors(removeConnectorsForItems(added, ['a']))).toEqual([]);
    expect(getConnectors(removeConnectorsForItems(added, ['other']))).toHaveLength(1);
  });

  it('JSON roundtrip сохраняет коннекторы и подпись', () => {
    let s = createSketch(640, 480);
    s = addItem(s, { kind: 'note', id: 'a', x: 0, y: 0, w: 100, h: 50, text: '', color: '#fde68a' });
    s = addItem(s, { kind: 'note', id: 'b', x: 200, y: 0, w: 100, h: 50, text: '', color: '#bfdbfe' });
    s = addSketchConnector(s, createConnector('a', 'b', { id: 'c1', style: 'elbow', label: 'A < B' }));
    const parsed = JSON.parse(JSON.stringify(s)) as Sketch;
    expect(parsed.connectors).toEqual(s.connectors);
    expect(findConnector(parsed, 'c1')?.style).toBe('elbow');
    expect(toSVG(parsed)).toContain('data-connector-id="c1"');
    expect(toSVG(parsed)).toContain('A &lt; B');
  });
});

describe('connectors: маршруты, выделение и экспорт', () => {
  const withPair = (): Sketch => {
    let s = createSketch(800, 600);
    s = addItem(s, { kind: 'note', id: 'a', x: 0, y: 0, w: 100, h: 50, text: '', color: '#fde68a' });
    s = addItem(s, { kind: 'note', id: 'b', x: 200, y: 0, w: 100, h: 50, text: '', color: '#bfdbfe' });
    return addSketchConnector(s, createConnector('a', 'b', { id: 'c1' }));
  };

  it('resolveConnector строит маршрут между объектами и обновляет его при перемещении', () => {
    const s = withPair();
    const c = findConnector(s, 'c1')!;
    const rc = resolveConnector(s, c);
    expect(rc).not.toBeNull();
    expect(rc!.from.item.id).toBe('a');
    expect(rc!.to.item.id).toBe('b');
    expect(rc!.route.fromSide).toBe('e');
    expect(rc!.route.toSide).toBe('w');
    expect(rc!.route.start).toEqual({ x: 100, y: 25 });
    expect(rc!.route.end).toEqual({ x: 200, y: 25 });
    expect(rc!.opacity).toBe(1);

    // Объект-цель переехал под источник — концы маршрута пересчитываются автоматически.
    const moved = moveItems(s, ['b'], -200, 150);
    const rc2 = resolveConnector(moved, c)!;
    expect(rc2.route.fromSide).toBe('s');
    expect(rc2.route.toSide).toBe('n');
    expect(rc2.route.start).toEqual({ x: 50, y: 50 });
    expect(rc2.route.end).toEqual({ x: 50, y: 150 });
    // Исходный скетч не изменился.
    expect(resolveConnector(s, c)!.route.end).toEqual({ x: 200, y: 25 });
  });

  it('resolveConnector возвращает null для отсутствующего/совпадающего конца и скрытого слоя', () => {
    const s = withPair();
    expect(resolveConnector(s, createConnector('a', 'missing'))).toBeNull();
    expect(resolveConnector(s, createConnector('a', 'a'))).toBeNull();
    expect(resolveConnector(s, createConnector('a', 'b', { id: 'c2' }))).not.toBeNull();

    const hidden = setLayerVisible(s, s.layers[0].id, false);
    expect(resolvedConnectors(hidden)).toEqual([]);
    expect(hitConnector(hidden, 150, 25, 8)).toBeNull();

    const zeroOpacity = setLayerOpacity(s, s.layers[0].id, 0);
    expect(resolvedConnectors(zeroOpacity)).toEqual([]);
  });

  it('прозрачность коннектора — минимум прозрачностей слоёв концов', () => {
    let s = withPair();
    s = setActiveLayer(s, 1);
    s = addItem(s, { kind: 'note', id: 'b2', x: 200, y: 0, w: 100, h: 50, text: '', color: '#bfdbfe' });
    s = addSketchConnector(s, createConnector('a', 'b2', { id: 'c2' }));
    s = setLayerOpacity(s, s.layers[0].id, 0.4);
    s = setLayerOpacity(s, s.layers[1].id, 0.7);
    const c1 = findConnector(s, 'c1')!;
    const c2 = findConnector(s, 'c2')!;
    expect(resolveConnector(s, c1)!.opacity).toBeCloseTo(0.4, 6);
    expect(resolveConnector(s, c2)!.opacity).toBeCloseTo(0.4, 6);
  });

  it('hitConnector находит коннектор рядом с линией и не находит в стороне', () => {
    const s = withPair();
    expect(hitConnector(s, 150, 25, 6)).toBe('c1');
    expect(hitConnector(s, 150, 30, 6)).toBe('c1');
    expect(hitConnector(s, 150, 100, 6)).toBeNull();

    // По ломаной: середина вертикального участка тоже попадает.
    const elbow = updateSketchConnector(s, 'c1', { style: 'elbow' });
    const rc = resolveConnector(elbow, findConnector(elbow, 'c1')!)!;
    const mid = rc.route.mid;
    expect(hitConnector(elbow, mid.x, mid.y, 4)).toBe('c1');
  });

  it('previewConnector строит превью к объекту-цели и к точке курсора', () => {
    const s = withPair();
    const toTarget = previewConnector(s, { fromId: 'a', toId: 'b', style: 'curve' });
    expect(toTarget).not.toBeNull();
    expect(toTarget!.to?.item.id).toBe('b');
    expect(toTarget!.route.style).toBe('curve');

    const toPoint = previewConnector(s, { fromId: 'a', toId: null, point: { x: 300, y: 25 } });
    expect(toPoint).not.toBeNull();
    expect(toPoint!.to).toBeNull();
    expect(toPoint!.route.end).toEqual({ x: 300, y: 25 });

    // Цель совпадает с источником — тянем к курсору.
    const self = previewConnector(s, { fromId: 'a', toId: 'a', point: { x: 120, y: 60 } });
    expect(self!.to).toBeNull();
    expect(previewConnector(s, { fromId: 'missing', point: { x: 0, y: 0 } })).toBeNull();
  });

  it('удаление объекта и ластик убирают привязанные коннекторы и висячие ссылки', () => {
    const s = withPair();
    expect(getConnectors(s)).toHaveLength(1);

    const deleted = deleteItems(s, ['b']);
    expect(getConnectors(s)).toHaveLength(1);
    expect(getConnectors(deleted)).toEqual([]);
    expect(getConnectors(deleteItems(s, ['a']))).toEqual([]);

    const erased = eraseAt(s, [[250, 25]], 10);
    expect(getConnectors(erased)).toEqual([]);
    expect(getConnectors(s)).toHaveLength(1);

    const broken: Sketch = { ...s, connectors: [createConnector('a', 'ghost', { id: 'cx' })] };
    expect(getConnectors(pruneConnectors(broken))).toEqual([]);
    expect(pruneConnectors(s)).toBe(s);
  });

  it('toSVG/connectorToSVG включают линию, стрелку, подпись и прозрачность и скрывают скрытые слои', () => {
    let s = updateSketchConnector(withPair(), 'c1', { label: 'A < B', style: 'curve' });
    const rc = resolveConnector(s, findConnector(s, 'c1')!)!;
    expect(connectorArrowPoints(rc.route).split(' ')).toHaveLength(3);

    const svg = toSVG(s);
    expect(svg).toContain('class="sketch-connectors"');
    expect(svg).toContain('data-connector-id="c1"');
    expect(svg).toContain('<path d="M 100 25 C ');
    expect(svg).toContain('<polygon');
    expect(svg).toContain('A &lt; B');

    const half = setLayerOpacity(s, s.layers[0].id, 0.5);
    const part = connectorToSVG(resolveConnector(half, findConnector(half, 'c1')!)!);
    expect(part).toContain('opacity="0.5"');

    const hidden = setLayerVisible(s, s.layers[0].id, false);
    expect(toSVG(hidden)).not.toContain('data-connector-id="c1"');
  });

  it('exportSelectionSvg включает коннектор только когда выбраны оба его конца', () => {
    const s = withPair();
    expect(exportSelectionSvg(s, ['a', 'b'])).toContain('data-connector-id="c1"');
    expect(exportSelectionSvg(s, ['a'])).not.toContain('data-connector-id="c1"');
    expect(exportSelectionSvg(s, [])).toBe('');
  });

  it('findItemById находит объекты во всех слоях', () => {
    const s = withPair();
    expect(findItemById(s, 'a')?.layerIndex).toBe(0);
    expect(findItemById(s, 'missing')).toBeNull();
    expect(findItemById(s, '')).toBeNull();
  });
});
