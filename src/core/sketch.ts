import { newId } from './ids';

export type SketchTool =
  | 'select'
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
  id?: string;
  color: string;
  size: number;
  points: [number, number][];
}

export interface Shape {
  kind: 'shape';
  id?: string;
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
  id?: string;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}

export interface ImageItem {
  kind: 'image';
  id?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
}

export type SketchItem = Stroke | Shape | TextItem | ImageItem;

export interface SketchLayer {
  id: string;
  name?: string;
  visible?: boolean;
  opacity?: number;
  locked?: boolean;
  items: SketchItem[];
}

export type SketchBackground = 'none' | 'grid' | 'dots' | 'lines';

export interface Sketch {
  version: 1;
  width: number;
  height: number;
  layers: SketchLayer[];
  activeLayer: number;
  bg?: SketchBackground;
}

export interface SketchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SKETCH_LAYERS = 3;

/** Имя слоя с запасным вариантом «Слой N». */
export function layerName(layer: SketchLayer, index: number): string {
  const n = (layer.name ?? '').trim();
  return n || `Слой ${index + 1}`;
}

/** Прозрачность слоя (0..1), по умолчанию 1. */
export function layerOpacity(layer: SketchLayer): number {
  const o = layer.opacity;
  if (typeof o !== 'number' || !Number.isFinite(o)) return 1;
  return Math.max(0, Math.min(1, o));
}

/** Заблокирован ли слой, по умолчанию false. */
export function layerLocked(layer: SketchLayer): boolean {
  return layer.locked === true;
}

/** Видим ли слой, по умолчанию true. */
export function layerVisible(layer: SketchLayer): boolean {
  return layer.visible !== false;
}

/** Фон холста, по умолчанию 'none'. */
export function getBackground(sketch: Sketch): SketchBackground {
  const bg = sketch.bg;
  return bg === 'grid' || bg === 'dots' || bg === 'lines' ? bg : 'none';
}

export function setBackground(sketch: Sketch, bg: SketchBackground): Sketch {
  const next: SketchBackground = bg === 'grid' || bg === 'dots' || bg === 'lines' ? bg : 'none';
  return { ...sketch, bg: next };
}

export function createSketch(width = 1200, height = 800): Sketch {
  return {
    version: 1,
    width,
    height,
    activeLayer: 0,
    bg: 'none',
    layers: Array.from({ length: SKETCH_LAYERS }, (_, i) => ({
      id: newId('l'),
      name: `Слой ${i + 1}`,
      visible: true,
      opacity: 1,
      locked: false,
      items: [],
    })),
  };
}

export function addItem(sketch: Sketch, item: SketchItem): Sketch {
  const withId: SketchItem = item.id ? item : { ...item, id: newId('i') };
  return {
    ...sketch,
    layers: sketch.layers.map((layer, i) =>
      i === sketch.activeLayer ? { ...layer, items: [...layer.items, withId] } : layer,
    ),
  };
}

export interface AddImageInput {
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
  layer?: number;
}

const MIN_IMAGE_SIZE = 16;

/**
 * Добавляет картинку на слой (по умолчанию — активный) или на явно указанный слой.
 * Размеры ограничиваются снизу 16px; исходный sketch не изменяется.
 */
export function addImage(sketch: Sketch, img: AddImageInput): Sketch {
  if (!sketch.layers.length) return sketch;
  const w = Number.isFinite(img.w) ? Math.max(MIN_IMAGE_SIZE, img.w) : MIN_IMAGE_SIZE;
  const h = Number.isFinite(img.h) ? Math.max(MIN_IMAGE_SIZE, img.h) : MIN_IMAGE_SIZE;
  const requested = img.layer ?? sketch.activeLayer;
  const layerIndex = Math.max(
    0,
    Math.min(sketch.layers.length - 1, Math.trunc(Number.isFinite(requested) ? requested : 0)),
  );
  const item: ImageItem = {
    kind: 'image',
    id: newId('i'),
    x: img.x,
    y: img.y,
    w,
    h,
    src: img.src,
  };
  return {
    ...sketch,
    layers: sketch.layers.map((layer, i) =>
      i === layerIndex ? { ...layer, items: [...layer.items, item] } : layer,
    ),
  };
}

export function setActiveLayer(sketch: Sketch, index: number): Sketch {
  const active = Math.max(0, Math.min(Math.max(0, sketch.layers.length - 1), index));
  return { ...sketch, activeLayer: active };
}

export function toggleLayerVisible(sketch: Sketch, index: number): Sketch {
  return {
    ...sketch,
    layers: sketch.layers.map((layer, i) =>
      i === index ? { ...layer, visible: !layerVisible(layer) } : layer,
    ),
  };
}

/** Переименовать слой по id (иммутабельно). Пустое имя отображается как «Слой N». */
export function renameLayer(sketch: Sketch, layerId: string, name: string): Sketch {
  return {
    ...sketch,
    layers: sketch.layers.map((layer) =>
      layer.id === layerId ? { ...layer, name } : layer,
    ),
  };
}

/** Установить прозрачность слоя по id; значение ограничивается 0..1. */
export function setLayerOpacity(sketch: Sketch, layerId: string, opacity: number): Sketch {
  const clamped = typeof opacity === 'number' && Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
  return {
    ...sketch,
    layers: sketch.layers.map((layer) =>
      layer.id === layerId ? { ...layer, opacity: clamped } : layer,
    ),
  };
}

/** Зафиксировать/снять блокировку слоя по id. */
export function setLayerLocked(sketch: Sketch, layerId: string, locked: boolean): Sketch {
  return {
    ...sketch,
    layers: sketch.layers.map((layer) =>
      layer.id === layerId ? { ...layer, locked: !!locked } : layer,
    ),
  };
}

/** Показать/скрыть слой по id. */
export function setLayerVisible(sketch: Sketch, layerId: string, visible: boolean): Sketch {
  return {
    ...sketch,
    layers: sketch.layers.map((layer) =>
      layer.id === layerId ? { ...layer, visible: !!visible } : layer,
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
  if (item.kind === 'image') {
    return x >= item.x - r && x <= item.x + item.w + r && y >= item.y - r && y <= item.y + item.h + r;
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

/** Геометрические границы элемента (с учётом толщины штриха). */
export function itemBounds(item: SketchItem): SketchRect {
  if (item.kind === 'stroke') {
    if (!item.points.length) return { x: 0, y: 0, w: 0, h: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of item.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const pad = item.size / 2;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  }
  if (item.kind === 'text') {
    const w = Math.max(item.size, item.text.length * item.size * 0.6);
    const h = item.size * 1.4;
    return { x: item.x, y: item.y, w, h };
  }
  if (item.kind === 'image') {
    return { x: item.x, y: item.y, w: item.w, h: item.h };
  }
  const pad = item.size / 2;
  const x = Math.min(item.x1, item.x2) - pad;
  const y = Math.min(item.y1, item.y2) - pad;
  return {
    x,
    y,
    w: Math.abs(item.x2 - item.x1) + pad * 2,
    h: Math.abs(item.y2 - item.y1) + pad * 2,
  };
}

/** Стабильный ключ элемента: id (если есть) либо синтетический ключ для старых данных. */
function itemKey(layer: SketchLayer, item: SketchItem, itemIndex: number): string {
  return item.id ?? `~${layer.id}:${itemIndex}`;
}

/**
 * Выделяет элементы в прямоугольнике rect.
 * Элемент попадает в выборку, если его bounding box целиком внутри rect
 * ИЛИ центр его bounding box лежит внутри rect.
 * Скрытые и заблокированные слои не участвуют в выделении.
 */
export function selectItems(sketch: Sketch, rect: SketchRect): string[] {
  const rx1 = Math.min(rect.x, rect.x + rect.w);
  const ry1 = Math.min(rect.y, rect.y + rect.h);
  const rx2 = Math.max(rect.x, rect.x + rect.w);
  const ry2 = Math.max(rect.y, rect.y + rect.h);
  const ids: string[] = [];
  sketch.layers.forEach((layer) => {
    if (!layerVisible(layer) || layerLocked(layer)) return;
    layer.items.forEach((item, itemIndex) => {
      if (item.kind === 'stroke' && item.points.length === 0) return;
      const b = itemBounds(item);
      const bx1 = b.x;
      const by1 = b.y;
      const bx2 = b.x + b.w;
      const by2 = b.y + b.h;
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const fullyInside = bx1 >= rx1 && by1 >= ry1 && bx2 <= rx2 && by2 <= ry2;
      const centerInside = cx >= rx1 && cx <= rx2 && cy >= ry1 && cy <= ry2;
      if (fullyInside || centerInside) ids.push(itemKey(layer, item, itemIndex));
    });
  });
  return ids;
}

/** Общий bounding box выделенных элементов (null, если ничего не найдено). */
export function selectionBounds(sketch: Sketch, ids: string[]): SketchRect | null {
  if (!ids.length) return null;
  const wanted = new Set(ids);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const layer of sketch.layers) {
    if (!layerVisible(layer) || layerLocked(layer)) continue;
    layer.items.forEach((item, itemIndex) => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return;
      if (item.kind === 'stroke' && item.points.length === 0) return;
      const b = itemBounds(item);
      found = true;
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    });
  }
  if (!found) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Сдвигает элементы с указанными id на (dx, dy). Элементы заблокированных слоёв не трогаются. */
export function moveItems(sketch: Sketch, ids: string[], dx: number, dy: number): Sketch {
  if (!ids.length || (dx === 0 && dy === 0)) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (layerLocked(layer)) return layer;
    let layerChanged = false;
    const items = layer.items.map((item, itemIndex): SketchItem => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return item;
      layerChanged = true;
      if (item.kind === 'stroke') {
        return {
          ...item,
          points: item.points.map(([x, y]) => [x + dx, y + dy] as [number, number]),
        };
      }
      if (item.kind === 'shape') {
        return { ...item, x1: item.x1 + dx, y1: item.y1 + dy, x2: item.x2 + dx, y2: item.y2 + dy };
      }
      return { ...item, x: item.x + dx, y: item.y + dy };
    });
    if (!layerChanged) return layer;
    changed = true;
    return { ...layer, items };
  });
  if (!changed) return sketch;
  return { ...sketch, layers };
}

/**
 * Проверяет, лежит ли точка (x, y) внутри многоугольника pts (ray casting).
 * Точки на границе считаются принадлежащими многоугольнику.
 */
export function pointInPolygon(
  x: number,
  y: number,
  pts: readonly { x: number; y: number }[],
): boolean {
  const n = pts.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    // Точка на ребре — считаем внутри.
    const cross = (x - xi) * (yj - yi) - (y - yi) * (xj - xi);
    if (Math.abs(cross) <= 1e-9) {
      const minX = Math.min(xi, xj);
      const maxX = Math.max(xi, xj);
      const minY = Math.min(yi, yj);
      const maxY = Math.max(yi, yj);
      if (x >= minX - 1e-9 && x <= maxX + 1e-9 && y >= minY - 1e-9 && y <= maxY + 1e-9) return true;
    }
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function anyPointInPolygon(
  polygon: readonly { x: number; y: number }[],
  points: readonly { x: number; y: number }[],
): boolean {
  for (const p of points) {
    if (pointInPolygon(p.x, p.y, polygon)) return true;
  }
  return false;
}

/**
 * Выделяет элементы лассо (произвольным многоугольником).
 * Элемент попадает в выборку, если центр его bounding box внутри многоугольника
 * ИЛИ хотя бы одна его точка/вершина внутри: штрихи — по точкам, фигуры — по углам,
 * текст и картинки — по углам bounding box.
 * Скрытые и заблокированные слои не участвуют в выделении.
 */
export function selectItemsLasso(sketch: Sketch, polygon: { x: number; y: number }[]): string[] {
  if (!polygon || polygon.length < 3) return [];
  const ids: string[] = [];
  for (const layer of sketch.layers) {
    if (!layerVisible(layer) || layerLocked(layer)) continue;
    layer.items.forEach((item, itemIndex) => {
      if (item.kind === 'stroke' && item.points.length === 0) return;
      const b = itemBounds(item);
      let hit = pointInPolygon(b.x + b.w / 2, b.y + b.h / 2, polygon);
      if (!hit) {
        if (item.kind === 'stroke') {
          hit = anyPointInPolygon(
            polygon,
            item.points.map(([px, py]) => ({ x: px, y: py })),
          );
        } else if (item.kind === 'shape') {
          const corners: { x: number; y: number }[] = [
            { x: item.x1, y: item.y1 },
            { x: item.x2, y: item.y2 },
          ];
          if (item.shape === 'rect' || item.shape === 'ellipse') {
            corners.push({ x: item.x1, y: item.y2 }, { x: item.x2, y: item.y1 });
          }
          hit = anyPointInPolygon(polygon, corners);
        } else {
          hit = anyPointInPolygon(polygon, [
            { x: b.x, y: b.y },
            { x: b.x + b.w, y: b.y },
            { x: b.x, y: b.y + b.h },
            { x: b.x + b.w, y: b.y + b.h },
          ]);
        }
      }
      if (hit) ids.push(itemKey(layer, item, itemIndex));
    });
  }
  return ids;
}

function shiftedCopy(item: SketchItem, id: string, dx: number, dy: number): SketchItem {
  if (item.kind === 'stroke') {
    return {
      ...item,
      id,
      points: item.points.map(([x, y]) => [x + dx, y + dy] as [number, number]),
    };
  }
  if (item.kind === 'shape') {
    return { ...item, id, x1: item.x1 + dx, y1: item.y1 + dy, x2: item.x2 + dx, y2: item.y2 + dy };
  }
  return { ...item, id, x: item.x + dx, y: item.y + dy };
}

function cloneItemsInternal(
  sketch: Sketch,
  ids: string[],
  dx: number,
  dy: number,
): { sketch: Sketch; ids: string[] } {
  if (!ids.length || !sketch.layers.length) return { sketch, ids: [] };
  const requested = sketch.activeLayer;
  const activeIndex = Math.max(
    0,
    Math.min(sketch.layers.length - 1, Math.trunc(Number.isFinite(requested) ? requested : 0)),
  );
  const active = sketch.layers[activeIndex];
  if (!active || layerLocked(active)) return { sketch, ids: [] };
  const wanted = new Set(ids);
  const clones: SketchItem[] = [];
  const newIds: string[] = [];
  for (const layer of sketch.layers) {
    if (layerLocked(layer)) continue;
    layer.items.forEach((item, itemIndex) => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return;
      const id = newId('i');
      clones.push(shiftedCopy(item, id, dx, dy));
      newIds.push(id);
    });
  }
  if (!clones.length) return { sketch, ids: [] };
  return {
    sketch: {
      ...sketch,
      layers: sketch.layers.map((layer, i) =>
        i === activeIndex ? { ...layer, items: [...layer.items, ...clones] } : layer,
      ),
    },
    ids: newIds,
  };
}

/**
 * Копирует элементы с указанными id в активный слой со сдвигом (dx, dy).
 * Копии получают новые id; картинки сохраняют тот же src. Исходный sketch не изменяется.
 * Элементы заблокированных слоёв не копируются; в заблокированный активный слой копировать нельзя.
 */
export function cloneItems(sketch: Sketch, ids: string[], dx: number, dy: number): Sketch {
  return cloneItemsInternal(sketch, ids, dx, dy).sketch;
}

/** Дублирует выделение со сдвигом +16,+16 и возвращает новые id скопированных элементов. */
export function duplicateSelection(sketch: Sketch, ids: string[]): { sketch: Sketch; ids: string[] } {
  return cloneItemsInternal(sketch, ids, 16, 16);
}

function reorderItems(sketch: Sketch, ids: string[], toFront: boolean): Sketch {
  if (!ids.length) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (layerLocked(layer)) return layer;
    const matched: SketchItem[] = [];
    const rest: SketchItem[] = [];
    layer.items.forEach((item, itemIndex) => {
      if (wanted.has(itemKey(layer, item, itemIndex))) matched.push(item);
      else rest.push(item);
    });
    if (!matched.length || !rest.length) return layer;
    const items = toFront ? [...rest, ...matched] : [...matched, ...rest];
    let same = true;
    for (let i = 0; i < items.length; i++) {
      if (items[i] !== layer.items[i]) {
        same = false;
        break;
      }
    }
    if (same) return layer;
    changed = true;
    return { ...layer, items };
  });
  return changed ? { ...sketch, layers } : sketch;
}

/** Поднимает выбранные элементы на передний план внутри своих слоёв. Заблокированные слои не трогаются. */
export function bringToFront(sketch: Sketch, ids: string[]): Sketch {
  return reorderItems(sketch, ids, true);
}

/** Опускает выбранные элементы на задний план внутри своих слоёв. Заблокированные слои не трогаются. */
export function sendToBack(sketch: Sketch, ids: string[]): Sketch {
  return reorderItems(sketch, ids, false);
}

/** Удаляет элементы с указанными id. Элементы заблокированных слоёв не удаляются. */
export function deleteItems(sketch: Sketch, ids: string[]): Sketch {
  if (!ids.length) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (layerLocked(layer)) return layer;
    const items = layer.items.filter((item, itemIndex) => !wanted.has(itemKey(layer, item, itemIndex)));
    if (items.length === layer.items.length) return layer;
    changed = true;
    return { ...layer, items };
  });
  if (!changed) return sketch;
  return { ...sketch, layers };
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

/** Кэш загруженных изображений для отрисовки на canvas (модульный, общий для всех холстов). */
const imageCache = new Map<string, HTMLImageElement>();
const imagePromises = new Map<string, Promise<void>>();
let imageLoadListener: (() => void) | null = null;

/** Подписка на момент загрузки изображения (SketchCanvas использует её для перерисовки). */
export function setImageLoadListener(listener: (() => void) | null): void {
  imageLoadListener = listener;
}

function ensureImage(src: string): Promise<void> {
  const pending = imagePromises.get(src);
  if (pending) return pending;
  if (typeof Image === 'undefined') return Promise.resolve();
  const img = new Image();
  imageCache.set(src, img);
  const promise = new Promise<void>((resolve) => {
    img.onload = () => {
      resolve();
      imageLoadListener?.();
    };
    img.onerror = () => resolve();
  });
  imagePromises.set(src, promise);
  img.src = src;
  return promise;
}

/**
 * Загружает все изображения из sketch (без DOM — немедленно завершается).
 * Используется перед экспортом PNG, чтобы картинки успели попасть в кэш.
 */
export async function preloadImages(sketch: Sketch): Promise<void> {
  if (typeof Image === 'undefined') return;
  const sources = new Set<string>();
  for (const layer of sketch.layers) {
    for (const item of layer.items) {
      if (item.kind === 'image' && item.src) sources.add(item.src);
    }
  }
  await Promise.all([...sources].map((src) => ensureImage(src)));
}

function drawItem(ctx: CanvasRenderingContext2D, it: SketchItem): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (it.kind === 'image') {
    const img = imageCache.get(it.src);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, it.x, it.y, it.w, it.h);
    } else {
      // Загрузка ещё идёт (или недоступна) — рисуем светлую заглушку и запускаем загрузку.
      if (typeof Image !== 'undefined') void ensureImage(it.src);
      ctx.fillStyle = 'rgba(22, 22, 22, 0.06)';
      ctx.fillRect(it.x, it.y, it.w, it.h);
      ctx.strokeStyle = 'rgba(22, 22, 22, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.min(it.x, it.x + it.w) + 0.5, Math.min(it.y, it.y + it.h) + 0.5, Math.max(0, it.w - 1), Math.max(0, it.h - 1));
    }
    ctx.restore();
    return;
  }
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

const BG_STEP = 24;

function drawBackgroundPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: SketchBackground,
): void {
  if (bg === 'none') return;
  ctx.save();
  if (bg === 'grid') {
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = BG_STEP; x < width; x += BG_STEP) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = BG_STEP; y < height; y += BG_STEP) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'dots') {
    ctx.fillStyle = 'rgba(22, 22, 22, 0.22)';
    for (let y = BG_STEP / 2; y < height; y += BG_STEP) {
      for (let x = BG_STEP / 2; x < width; x += BG_STEP) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = BG_STEP; y < height; y += BG_STEP) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawSketch(
  ctx: CanvasRenderingContext2D,
  sketch: Sketch,
  draft?: SketchItem | null,
  background?: string,
): void {
  ctx.save();
  ctx.clearRect(0, 0, sketch.width, sketch.height);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, sketch.width, sketch.height);
  }
  drawBackgroundPattern(ctx, sketch.width, sketch.height, getBackground(sketch));
  for (const layer of sketch.layers) {
    if (!layerVisible(layer)) continue;
    const alpha = layerOpacity(layer);
    if (alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha *= alpha;
    for (const item of layer.items) drawItem(ctx, item);
    ctx.restore();
  }
  if (draft) drawItem(ctx, draft);
  ctx.restore();
}

/** Рисует только выделенные элементы (для экспорта выделения в PNG). Скрытые и заблокированные слои пропускаются. */
export function drawSelection(ctx: CanvasRenderingContext2D, sketch: Sketch, ids: string[]): void {
  if (!ids.length) return;
  const wanted = new Set(ids);
  for (const layer of sketch.layers) {
    if (!layerVisible(layer) || layerLocked(layer)) continue;
    const alpha = layerOpacity(layer);
    if (alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha *= alpha;
    layer.items.forEach((item, itemIndex) => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return;
      if (item.kind === 'stroke' && item.points.length === 0) return;
      drawItem(ctx, item);
    });
    ctx.restore();
  }
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function itemIdAttr(it: SketchItem): string {
  return it.id ? ` data-item-id="${esc(it.id)}"` : '';
}

export function itemToSVG(it: SketchItem): string {
  const idAttr = itemIdAttr(it);
  if (it.kind === 'stroke') {
    const d = it.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
    return `<path d="${d}" fill="none" stroke="${it.color}" stroke-width="${it.size}" stroke-linecap="round" stroke-linejoin="round"${idAttr}/>`;
  }
  if (it.kind === 'shape') {
    if (it.shape === 'rect') {
      const x = Math.min(it.x1, it.x2);
      const y = Math.min(it.y1, it.y2);
      return `<rect x="${x}" y="${y}" width="${Math.abs(it.x2 - it.x1)}" height="${Math.abs(it.y2 - it.y1)}" fill="none" stroke="${it.color}" stroke-width="${it.size}"${idAttr}/>`;
    }
    if (it.shape === 'ellipse') {
      const cx = (it.x1 + it.x2) / 2;
      const cy = (it.y1 + it.y2) / 2;
      return `<ellipse cx="${cx}" cy="${cy}" rx="${Math.abs(it.x2 - it.x1) / 2}" ry="${Math.abs(it.y2 - it.y1) / 2}" fill="none" stroke="${it.color}" stroke-width="${it.size}"${idAttr}/>`;
    }
    if (it.shape === 'arrow') {
      const angle = Math.atan2(it.y2 - it.y1, it.x2 - it.x1);
      const len = Math.max(10, it.size * 4);
      const a1 = angle + Math.PI - Math.PI / 7;
      const a2 = angle + Math.PI + Math.PI / 7;
      const x = it.x2;
      const y = it.y2;
      return `<path d="M${it.x1} ${it.y1} L${x} ${y} M${x} ${y} L${(x + len * Math.cos(a1)).toFixed(1)} ${(y + len * Math.sin(a1)).toFixed(1)} M${x} ${y} L${(x + len * Math.cos(a2)).toFixed(1)} ${(y + len * Math.sin(a2)).toFixed(1)}" fill="none" stroke="${it.color}" stroke-width="${it.size}" stroke-linecap="round"${idAttr}/>`;
    }
    return `<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" stroke="${it.color}" stroke-width="${it.size}" stroke-linecap="round"${idAttr}/>`;
  }
  if (it.kind === 'image') {
    return `<image href="${esc(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="xMidYMid meet"${idAttr}/>`;
  }
  return `<text x="${it.x}" y="${it.y}" fill="${it.color}" font-size="${it.size}" font-family="Golos Text, sans-serif" dominant-baseline="hanging"${idAttr}>${esc(it.text)}</text>`;
}

function svgBackground(bg: SketchBackground, width: number, height: number): { defs: string; rect: string } {
  if (bg === 'grid') {
    return {
      defs: `<pattern id="sketch-bg-grid" width="${BG_STEP}" height="${BG_STEP}" patternUnits="userSpaceOnUse"><path d="M${BG_STEP} 0H0V${BG_STEP}" fill="none" stroke="#e4e4e4" stroke-width="1"/></pattern>`,
      rect: `<rect width="${width}" height="${height}" fill="url(#sketch-bg-grid)"/>`,
    };
  }
  if (bg === 'dots') {
    const c = BG_STEP / 2;
    return {
      defs: `<pattern id="sketch-bg-dots" width="${BG_STEP}" height="${BG_STEP}" patternUnits="userSpaceOnUse"><circle cx="${c}" cy="${c}" r="1.2" fill="#d2d2d2"/></pattern>`,
      rect: `<rect width="${width}" height="${height}" fill="url(#sketch-bg-dots)"/>`,
    };
  }
  if (bg === 'lines') {
    return {
      defs: `<pattern id="sketch-bg-lines" width="${BG_STEP}" height="${BG_STEP}" patternUnits="userSpaceOnUse"><line x1="0" y1="${BG_STEP}" x2="${BG_STEP}" y2="${BG_STEP}" stroke="#e4e4e4" stroke-width="1"/></pattern>`,
      rect: `<rect width="${width}" height="${height}" fill="url(#sketch-bg-lines)"/>`,
    };
  }
  return { defs: '', rect: `<rect width="${width}" height="${height}" fill="#ffffff"/>` };
}

export function toSVG(sketch: Sketch): string {
  const bg = svgBackground(getBackground(sketch), sketch.width, sketch.height);
  const groups: string[] = [];
  sketch.layers.forEach((layer, i) => {
    if (!layerVisible(layer)) return;
    const alpha = layerOpacity(layer);
    const opacityAttr = alpha < 1 ? ` opacity="${alpha}"` : '';
    groups.push(`<g data-layer="${esc(layerName(layer, i))}"${opacityAttr}>`);
    for (const it of layer.items) groups.push(itemToSVG(it));
    groups.push('</g>');
  });
  const defs = bg.defs ? `<defs>${bg.defs}</defs>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sketch.width}" height="${sketch.height}" viewBox="0 0 ${sketch.width} ${sketch.height}">${defs}${bg.rect}${groups.join('')}</svg>`;
}

/** Отступ вокруг выделения при экспорте (px). */
export const SELECTION_PADDING = 8;

/**
 * SVG для выделенных элементов: standalone <svg> с viewBox вокруг bounds выделения (+ padding).
 * Скрытые и заблокированные слои пропускаются; пустые id / отсутствие пересечений — ''.
 */
export function exportSelectionSvg(
  sketch: Sketch,
  ids: string[],
  padding: number = SELECTION_PADDING,
): string {
  if (!ids.length) return '';
  const bounds = selectionBounds(sketch, ids);
  if (!bounds) return '';
  const pad = Number.isFinite(padding) ? Math.max(0, padding) : 0;
  const minX = bounds.x - pad;
  const minY = bounds.y - pad;
  const w = bounds.w + pad * 2;
  const h = bounds.h + pad * 2;
  const wanted = new Set(ids);
  const groups: string[] = [];
  sketch.layers.forEach((layer, i) => {
    if (!layerVisible(layer) || layerLocked(layer)) return;
    const alpha = layerOpacity(layer);
    const opacityAttr = alpha < 1 ? ` opacity="${alpha}"` : '';
    const parts: string[] = [];
    layer.items.forEach((it, itemIndex) => {
      if (!wanted.has(itemKey(layer, it, itemIndex))) return;
      if (it.kind === 'stroke' && it.points.length === 0) return;
      parts.push(itemToSVG(it));
    });
    if (parts.length) {
      groups.push(`<g data-layer="${esc(layerName(layer, i))}"${opacityAttr}>${parts.join('')}</g>`);
    }
  });
  if (!groups.length) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX} ${minY} ${w} ${h}">${groups.join('')}</svg>`;
}
