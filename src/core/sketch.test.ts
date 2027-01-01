import { describe, expect, it } from 'vitest';
import {
  addItem,
  createSketch,
  eraseAt,
  hitItem,
  setActiveLayer,
  SKETCH_LAYERS,
  toSVG,
  toggleLayerVisible,
  type Stroke,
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
});
