import { newId } from './ids';

export type SketchTool =
  | 'pen'
  | 'marker'
  | 'pencil'
  | 'eraser'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'text';

export interface Stroke {
  kind: 'stroke';
  color: string;
  size: number;
  points: [number, number][];
}

export interface Shape {
  kind: 'shape';
  shape: 'line' | 'rect' | 'ellipse' | 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  size: number;
}

export interface TextItem {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}

export type SketchItem = Stroke | Shape | TextItem;

export interface SketchLayer {
  id: string;
  name: string;
  visible: boolean;
  items: SketchItem[];
}

export interface Sketch {
  version: 1;
  width: number;
  height: number;
  layers: SketchLayer[];
  activeLayer: number;
}

export const SKETCH_LAYERS = 3;

export function createSketch(width = 1200, height = 800): Sketch {
  return {
    version: 1,
    width,
    height,
    activeLayer: 0,
    layers: Array.from({ length: SKETCH_LAYERS }, (_, i) => ({
      id: newId('l'),
      name: `Слой ${i + 1}`,
      visible: true,
      items: [],
    })),
  };
}

export function addItem(sketch: Sketch, item: SketchItem): Sketch {
  return {
    ...sketch,
    layers: sketch.layers.map((layer, i) =>
      i === sketch.activeLayer ? { ...layer, items: [...layer.items, item] } : layer,
    ),
  };
}

export function setActiveLayer(sketch: Sketch, index: number): Sketch {
  const active = Math.max(0, Math.min(SKETCH_LAYERS - 1, index));
  return { ...sketch, activeLayer: active };
}

export function toggleLayerVisible(sketch: Sketch, index: number): Sketch {
  return {
    ...sketch,
    layers: sketch.layers.map((layer, i) =>
      i === index ? { ...layer, visible: !layer.visible } : layer,
    ),
  };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitItem(item: SketchItem, x: number, y: number, r = 10): boolean {
  if (item.kind === 'stroke') {
    const pts = item.points;
    const pad = r + item.size / 2;
    if (pts.length === 0) return false;
    if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= pad;
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= pad) return true;
    }
    return false;
  }
  if (item.kind === 'text') {
    const w = Math.max(item.size, item.text.length * item.size * 0.6);
    const h = item.size * 1.4;
    return x >= item.x - r && x <= item.x + w + r && y >= item.y - r && y <= item.y + h + r;
  }
  const minX = Math.min(item.x1, item.x2);
  const maxX = Math.max(item.x1, item.x2);
  const minY = Math.min(item.y1, item.y2);
  const maxY = Math.max(item.y1, item.y2);
  const pad = r + item.size;
  if (x < minX - pad || x > maxX + pad || y < minY - pad || y > maxY + pad) return false;
  if (item.shape === 'rect') return true;
  if (item.shape === 'ellipse') {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = (maxX - minX) / 2 + pad;
    const ry = (maxY - minY) / 2 + pad;
    const nx = (x - cx) / (rx || 1);
    const ny = (y - cy) / (ry || 1);
    return nx * nx + ny * ny <= 1.15;
  }
  return distToSegment(x, y, item.x1, item.y1, item.x2, item.y2) <= pad;
}

export function eraseAt(sketch: Sketch, points: [number, number][], radius = 12): Sketch {
  if (!points.length) return sketch;
  return {
    ...sketch,
    layers: sketch.layers.map((layer, i) => {
      if (i !== sketch.activeLayer) return layer;
      const items = layer.items.filter((it) => !points.some(([x, y]) => hitItem(it, x, y, radius)));
      return items.length === layer.items.length ? layer : { ...layer, items };
    }),
  };
}

function arrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, size: number): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(10, size * 4);
  const a1 = angle + Math.PI - Math.PI / 7;
  const a2 = angle + Math.PI + Math.PI / 7;
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 + len * Math.cos(a1), y2 + len * Math.sin(a1));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 + len * Math.cos(a2), y2 + len * Math.sin(a2));
}

function drawItem(ctx: CanvasRenderingContext2D, it: SketchItem): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (it.kind === 'stroke') {
    ctx.strokeStyle = it.color;
    ctx.lineWidth = it.size;
    ctx.beginPath();
    const [first, ...rest] = it.points;
    if (!first) {
      ctx.restore();
      return;
    }
    ctx.moveTo(first[0], first[1]);
    if (rest.length === 0) ctx.lineTo(first[0] + 0.01, first[1]);
    for (const [x, y] of rest) ctx.lineTo(x, y);
    ctx.stroke();
  } else if (it.kind === 'shape') {
    ctx.strokeStyle = it.color;
    ctx.lineWidth = it.size;
    ctx.beginPath();
    if (it.shape === 'line' || it.shape === 'arrow') {
      ctx.moveTo(it.x1, it.y1);
      ctx.lineTo(it.x2, it.y2);
      if (it.shape === 'arrow') arrowHead(ctx, it.x1, it.y1, it.x2, it.y2, it.size);
    } else if (it.shape === 'rect') {
      ctx.rect(
        Math.min(it.x1, it.x2),
        Math.min(it.y1, it.y2),
        Math.abs(it.x2 - it.x1),
        Math.abs(it.y2 - it.y1),
      );
    } else {
      ctx.ellipse(
        (it.x1 + it.x2) / 2,
        (it.y1 + it.y2) / 2,
        Math.abs(it.x2 - it.x1) / 2,
        Math.abs(it.y2 - it.y1) / 2,
        0,
        0,
        Math.PI * 2,
      );
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = it.color;
    ctx.font = `${it.size}px "Golos Text", sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(it.text, it.x, it.y);
  }
  ctx.restore();
}

export function drawSketch(
  ctx: CanvasRenderingContext2D,
  sketch: Sketch,
  draft?: SketchItem | null,
  background?: string,
): void {
  ctx.clearRect(0, 0, sketch.width, sketch.height);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, sketch.width, sketch.height);
  }
  for (const layer of sketch.layers) {
    if (!layer.visible) continue;
    for (const item of layer.items) drawItem(ctx, item);
  }
  if (draft) drawItem(ctx, draft);
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function itemToSVG(it: SketchItem): string {
  if (it.kind === 'stroke') {
    const d = it.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
    return `<path d="${d}" fill="none" stroke="${it.color}" stroke-width="${it.size}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (it.kind === 'shape') {
    if (it.shape === 'rect') {
      const x = Math.min(it.x1, it.x2);
      const y = Math.min(it.y1, it.y2);
      return `<rect x="${x}" y="${y}" width="${Math.abs(it.x2 - it.x1)}" height="${Math.abs(it.y2 - it.y1)}" fill="none" stroke="${it.color}" stroke-width="${it.size}"/>`;
    }
    if (it.shape === 'ellipse') {
      const cx = (it.x1 + it.x2) / 2;
      const cy = (it.y1 + it.y2) / 2;
      return `<ellipse cx="${cx}" cy="${cy}" rx="${Math.abs(it.x2 - it.x1) / 2}" ry="${Math.abs(it.y2 - it.y1) / 2}" fill="none" stroke="${it.color}" stroke-width="${it.size}"/>`;
    }
    if (it.shape === 'arrow') {
      const angle = Math.atan2(it.y2 - it.y1, it.x2 - it.x1);
      const len = Math.max(10, it.size * 4);
      const a1 = angle + Math.PI - Math.PI / 7;
      const a2 = angle + Math.PI + Math.PI / 7;
      const x = it.x2;
      const y = it.y2;
      return `<path d="M${it.x1} ${it.y1} L${x} ${y} M${x} ${y} L${(x + len * Math.cos(a1)).toFixed(1)} ${(y + len * Math.sin(a1)).toFixed(1)} M${x} ${y} L${(x + len * Math.cos(a2)).toFixed(1)} ${(y + len * Math.sin(a2)).toFixed(1)}" fill="none" stroke="${it.color}" stroke-width="${it.size}" stroke-linecap="round"/>`;
    }
    return `<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" stroke="${it.color}" stroke-width="${it.size}" stroke-linecap="round"/>`;
  }
  return `<text x="${it.x}" y="${it.y}" fill="${it.color}" font-size="${it.size}" font-family="Golos Text, sans-serif" dominant-baseline="hanging">${esc(it.text)}</text>`;
}

export function toSVG(sketch: Sketch): string {
  const groups: string[] = [];
  for (const layer of sketch.layers) {
    if (!layer.visible) continue;
    groups.push(`<g data-layer="${esc(layer.name)}">`);
    for (const it of layer.items) groups.push(itemToSVG(it));
    groups.push('</g>');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sketch.width}" height="${sketch.height}" viewBox="0 0 ${sketch.width} ${sketch.height}"><rect width="${sketch.width}" height="${sketch.height}" fill="#ffffff"/>${groups.join('')}</svg>`;
}
