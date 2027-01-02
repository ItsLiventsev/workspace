import { tr } from './i18n';
import { newId } from './ids';
import {
  addConnector,
  connectorDistance,
  connectorMidpoint,
  removeConnector,
  routeConnector,
  updateConnector,
} from './canvasCore';
import type {
  Connector,
  ConnectorEnd,
  ConnectorRoute,
  ConnectorSide,
  ConnectorStyle,
  Point,
} from './canvasCore';

export type { Connector, ConnectorEnd, ConnectorSide, ConnectorStyle } from './canvasCore';

export type SketchTool =
  | 'select'
  | 'pan'
  | 'note'
  | 'pen'
  | 'marker'
  | 'pencil'
  | 'eraser'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'connector'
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

/** Заметка-стикер на холсте: пастельная карточка с текстом (идея из markboard — markdown-карточки на доске). */
export interface StickyNoteItem {
  kind: 'note';
  id?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Цвет заливки карточки. */
  color: string;
}

export type SketchItem = Stroke | Shape | TextItem | ImageItem | StickyNoteItem;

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
  /** Коннекторы (стрелки) между объектами; ссылаются на id элементов. */
  connectors?: Connector[];
}

export interface SketchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SKETCH_LAYERS = 3;

/** Шаг сетки холста (px) — используется для фона и привязки при перемещении/ресайзе. */
export const SKETCH_GRID = 24;

/** Пастельные цвета заметок-стикеров в стилистике приложения. */
export const STICKY_NOTE_COLORS: readonly string[] = [
  '#fde68a',
  '#bfdbfe',
  '#bbf7d0',
  '#fecdd3',
  '#ddd6fe',
  '#fed7aa',
];

export const STICKY_NOTE_DEFAULT_W = 220;
export const STICKY_NOTE_DEFAULT_H = 140;

/** Оформление коннекторов (холст, SVG-оверлей и экспорт). */
export const CONNECTOR_COLOR = '#3b6cf6';
export const CONNECTOR_WIDTH = 2;
export const CONNECTOR_STYLES: readonly { id: ConnectorStyle; label: string }[] = [
  { id: 'straight', label: tr("Прямая") },
  { id: 'curve', label: tr("Кривая") },
  { id: 'elbow', label: tr("Ломаная") },
];

/** Имя слоя с запасным вариантом «Слой N». */
export function layerName(layer: SketchLayer, index: number): string {
  const n = (layer.name ?? '').trim();
  return n || tr("Слой {0}", index + 1);
}

/** Прозрачность слоя (0..1), по умолчанию 1. */
export function layerOpacity(layer: SketchLayer): number {
  const o = layer.opacity;
  if (typeof o !== 'number' || !Number.isFinite(o)) return 1;
  return Math.max(0, Math.min(1, o));
}

/** Заблокирован ли слой, по умолчанию false. */
export function isLayerLocked(layer: SketchLayer): boolean {
  return layer.locked === true;
}

/** Видим ли слой, по умолчанию true. */
export function isLayerVisible(layer: SketchLayer): boolean {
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
    connectors: [],
    layers: Array.from({ length: SKETCH_LAYERS }, (_, i) => ({
      id: newId('l'),
      name: tr("Слой {0}", i + 1),
      visible: true,
      opacity: 1,
      locked: false,
      items: [],
    })),
  };
}

/** Создаёт заметку-стикер с центром в точке (cx, cy). */
export function createStickyNote(
  cx: number,
  cy: number,
  color: string = STICKY_NOTE_COLORS[0],
  text = '',
): StickyNoteItem {
  const w = STICKY_NOTE_DEFAULT_W;
  const h = STICKY_NOTE_DEFAULT_H;
  return {
    kind: 'note',
    x: Math.round(cx - w / 2),
    y: Math.round(cy - h / 2),
    w,
    h,
    text,
    color: color || STICKY_NOTE_COLORS[0],
  };
}

/**
 * Переносит текст заметки по словам под заданную ширину (приблизительная метрика шрифта —
 * одинаково работает для canvas и SVG). Длинные слова режутся по символам.
 */
export function stickyNoteTextLines(text: string, maxWidth: number, fontSize = 15): string[] {
  const charW = fontSize * 0.55;
  const maxChars = Math.max(4, Math.floor(Math.max(20, maxWidth) / charW));
  const out: string[] = [];
  for (const para of (text ?? '').split(/\r?\n/)) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of para.trim().split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length <= maxChars) {
        line = candidate;
        continue;
      }
      if (line) out.push(line);
      let rest = word;
      while (rest.length > maxChars) {
        out.push(rest.slice(0, maxChars));
        rest = rest.slice(maxChars);
      }
      line = rest;
    }
    if (line) out.push(line);
  }
  return out;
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
      i === index ? { ...layer, visible: !isLayerVisible(layer) } : layer,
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

// ---------------------------------------------------------------------------
// Коннекторы между объектами
// ---------------------------------------------------------------------------

/** Коннекторы скетча; для старых JSON без поля — пустой массив. */
export function getConnectors(sketch: Sketch): Connector[] {
  return Array.isArray(sketch.connectors) ? sketch.connectors : [];
}

/** Создаёт коннектор между двумя объектами (по умолчанию стороны 'auto'). */
export function createConnector(
  fromId: string,
  toId: string,
  opts: {
    id?: string;
    style?: ConnectorStyle;
    fromSide?: ConnectorSide;
    toSide?: ConnectorSide;
    label?: string;
  } = {},
): Connector {
  const connector: Connector = {
    id: opts.id ?? newId('c'),
    from: { objId: fromId, side: opts.fromSide ?? 'auto' },
    to: { objId: toId, side: opts.toSide ?? 'auto' },
  };
  if (opts.label) connector.label = opts.label;
  if (opts.style) connector.style = opts.style;
  return connector;
}

/** Добавляет коннектор в скетч (чисто); повтор id игнорируется. */
export function addSketchConnector(sketch: Sketch, connector: Connector): Sketch {
  const current = getConnectors(sketch);
  const next = addConnector(current, connector);
  if (next.length === current.length) return sketch;
  return { ...sketch, connectors: next };
}

/** Обновляет коннектор по id (чисто); неизвестный id — без изменений. */
export function updateSketchConnector(
  sketch: Sketch,
  id: string,
  patch: Partial<Omit<Connector, 'id'>>,
): Sketch {
  const current = getConnectors(sketch);
  if (!current.some((c) => c.id === id)) return sketch;
  return { ...sketch, connectors: updateConnector(current, id, patch) };
}

/** Удаляет коннектор по id (чисто). */
export function removeSketchConnector(sketch: Sketch, id: string): Sketch {
  const current = getConnectors(sketch);
  const next = removeConnector(current, id);
  if (next.length === current.length) return sketch;
  return { ...sketch, connectors: next };
}

/** Удаляет коннекторы, привязанные к перечисленным объектам. */
export function removeConnectorsForItems(sketch: Sketch, ids: string[]): Sketch {
  if (!ids.length) return sketch;
  const current = getConnectors(sketch);
  if (!current.length) return sketch;
  const gone = new Set(ids);
  const next = current.filter((c) => !gone.has(c.from?.objId) && !gone.has(c.to?.objId));
  if (next.length === current.length) return sketch;
  return { ...sketch, connectors: next };
}

/** Убирает «висячие» коннекторы, концы которых больше не существуют. */
export function pruneConnectors(sketch: Sketch): Sketch {
  const current = getConnectors(sketch);
  if (!current.length) return sketch;
  const alive = new Set<string>();
  for (const layer of sketch.layers) {
    for (const item of layer.items) {
      if (item.id) alive.add(item.id);
    }
  }
  const next = current.filter(
    (c) =>
      c &&
      c.from &&
      c.to &&
      alive.has(c.from.objId) &&
      alive.has(c.to.objId) &&
      c.from.objId !== c.to.objId,
  );
  if (next.length === current.length) return sketch;
  return { ...sketch, connectors: next };
}

export interface ItemLocation {
  item: SketchItem;
  layer: SketchLayer;
  layerIndex: number;
  index: number;
}

/** Находит элемент по id (с его слоем и позицией) или null. */
export function findItemById(sketch: Sketch, id: string): ItemLocation | null {
  if (!id) return null;
  for (let li = 0; li < sketch.layers.length; li++) {
    const layer = sketch.layers[li];
    for (let i = 0; i < layer.items.length; i++) {
      const item = layer.items[i];
      if (item.id === id) return { item, layer, layerIndex: li, index: i };
    }
  }
  return null;
}

/** Находит коннектор по id или null. */
export function findConnector(sketch: Sketch, id: string): Connector | null {
  if (!id) return null;
  return getConnectors(sketch).find((c) => c.id === id) ?? null;
}

export interface ResolvedConnector {
  connector: Connector;
  from: ItemLocation;
  to: ItemLocation;
  route: ConnectorRoute;
  /** Прозрачность: минимум прозрачностей слоёв источника и цели. */
  opacity: number;
}

/**
 * Строит маршрут коннектора по текущим положениям объектов.
 * Возвращает null, если конец не найден, концы совпадают или слой скрыт/прозрачен.
 */
export function resolveConnector(sketch: Sketch, connector: Connector): ResolvedConnector | null {
  if (!connector || typeof connector !== 'object') return null;
  if (!connector.from || !connector.to) return null;
  const fromId = connector.from.objId;
  const toId = connector.to.objId;
  if (!fromId || !toId || fromId === toId) return null;
  const from = findItemById(sketch, fromId);
  const to = findItemById(sketch, toId);
  if (!from || !to) return null;
  if (!isLayerVisible(from.layer) || !isLayerVisible(to.layer)) return null;
  const opacity = Math.min(layerOpacity(from.layer), layerOpacity(to.layer));
  if (opacity <= 0) return null;
  const route = routeConnector(itemBounds(from.item), itemBounds(to.item), {
    style: connector.style,
    fromSide: connector.from.side ?? 'auto',
    toSide: connector.to.side ?? 'auto',
  });
  return { connector, from, to, route, opacity };
}

/** Все видимые коннекторы с готовыми маршрутами (для отрисовки и попаданий). */
export function resolvedConnectors(
  sketch: Sketch,
  connectors?: readonly Connector[],
): ResolvedConnector[] {
  const list = connectors ?? getConnectors(sketch);
  const out: ResolvedConnector[] = [];
  for (const c of list) {
    const rc = resolveConnector(sketch, c);
    if (rc) out.push(rc);
  }
  return out;
}

/** Находит ближайший коннектор под точкой (в пределах допуска r) или null. */
export function hitConnector(sketch: Sketch, x: number, y: number, r = 8): string | null {
  let bestId: string | null = null;
  let bestDist = Infinity;
  for (const rc of resolvedConnectors(sketch)) {
    const d = connectorDistance(rc.route, x, y);
    if (d <= r && d < bestDist) {
      bestDist = d;
      bestId = rc.connector.id;
    }
  }
  return bestId;
}

export interface ConnectorPreviewInput {
  fromId: string;
  toId?: string | null;
  point?: Point | null;
  style?: ConnectorStyle;
}

export interface ConnectorPreviewResult {
  route: ConnectorRoute;
  from: ItemLocation;
  /** Объект-цель под курсором (null — тянем к точке курсора). */
  to: ItemLocation | null;
}

/**
 * Маршрут предпросмотра коннектора: от объекта-источника к объекту-цели
 * (если он существует, видим и не совпадает с источником) либо к точке курсора.
 */
export function previewConnector(
  sketch: Sketch,
  input: ConnectorPreviewInput,
): ConnectorPreviewResult | null {
  const from = findItemById(sketch, input.fromId);
  if (!from || !isLayerVisible(from.layer)) return null;
  const fromRect = itemBounds(from.item);
  let to: ItemLocation | null = null;
  if (input.toId && input.toId !== input.fromId) {
    const found = findItemById(sketch, input.toId);
    if (found && isLayerVisible(found.layer)) to = found;
  }
  if (to) {
    const route = routeConnector(fromRect, itemBounds(to.item), {
      style: input.style,
      fromSide: 'auto',
      toSide: 'auto',
    });
    return { route, from, to };
  }
  if (input.point) {
    const p = input.point;
    const route = routeConnector(
      fromRect,
      { x: p.x, y: p.y, w: 0, h: 0 },
      { style: input.style, fromSide: 'auto', toSide: 'auto' },
    );
    return { route, from, to: null };
  }
  return null;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function isItemHit(item: SketchItem, x: number, y: number, r = 10): boolean {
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
  if (item.kind === 'image' || item.kind === 'note') {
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
  const next: Sketch = {
    ...sketch,
    layers: sketch.layers.map((layer, i) => {
      if (i !== sketch.activeLayer) return layer;
      const items = layer.items.filter((it) => !points.some(([x, y]) => isItemHit(it, x, y, radius)));
      return items.length === layer.items.length ? layer : { ...layer, items };
    }),
  };
  return pruneConnectors(next);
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
  if (item.kind === 'image' || item.kind === 'note') {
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
    if (!isLayerVisible(layer) || isLayerLocked(layer)) return;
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
    if (!isLayerVisible(layer) || isLayerLocked(layer)) continue;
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
    if (isLayerLocked(layer)) return layer;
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
    if (!isLayerVisible(layer) || isLayerLocked(layer)) continue;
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
  if (!active || isLayerLocked(active)) return { sketch, ids: [] };
  const wanted = new Set(ids);
  const clones: SketchItem[] = [];
  const newIds: string[] = [];
  for (const layer of sketch.layers) {
    if (isLayerLocked(layer)) continue;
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
    if (isLayerLocked(layer)) return layer;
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

/** Сдвигает один элемент на (dx, dy), не проверяя слой. */
export function shiftItem(item: SketchItem, dx: number, dy: number): SketchItem {
  if (dx === 0 && dy === 0) return item;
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
}

/** Режимы выравнивания выделения (по общему bounding box). */
export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** Выравнивает выделенные элементы относительно общего bounding box. */
export function alignItems(sketch: Sketch, ids: string[], mode: AlignMode): Sketch {
  if (ids.length < 2) return sketch;
  const total = selectionBounds(sketch, ids);
  if (!total) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (isLayerLocked(layer)) return layer;
    let layerChanged = false;
    const items = layer.items.map((item, itemIndex) => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return item;
      const b = itemBounds(item);
      let dx = 0;
      let dy = 0;
      if (mode === 'left') dx = total.x - b.x;
      else if (mode === 'right') dx = total.x + total.w - (b.x + b.w);
      else if (mode === 'center') dx = total.x + total.w / 2 - (b.x + b.w / 2);
      else if (mode === 'top') dy = total.y - b.y;
      else if (mode === 'bottom') dy = total.y + total.h - (b.y + b.h);
      else if (mode === 'middle') dy = total.y + total.h / 2 - (b.y + b.h / 2);
      dx = Math.round(dx);
      dy = Math.round(dy);
      if (!dx && !dy) return item;
      layerChanged = true;
      return shiftItem(item, dx, dy);
    });
    if (!layerChanged) return layer;
    changed = true;
    return { ...layer, items };
  });
  return changed ? { ...sketch, layers } : sketch;
}

/**
 * Равномерно распределяет выделенные элементы (минимум 3) по горизонтали или вертикали:
 * крайние остаются на месте, промежутки между соседними элементами выравниваются.
 */
export function distributeItems(sketch: Sketch, ids: string[], axis: 'h' | 'v'): Sketch {
  if (ids.length < 3) return sketch;
  const wanted = new Set(ids);
  type Entry = { layer: SketchLayer; index: number; item: SketchItem; key: string; b: SketchRect };
  const entries: Entry[] = [];
  for (const layer of sketch.layers) {
    if (isLayerLocked(layer)) continue;
    layer.items.forEach((item, index) => {
      const key = itemKey(layer, item, index);
      if (!wanted.has(key)) return;
      entries.push({ layer, index, item, key, b: itemBounds(item) });
    });
  }
  if (entries.length < 3) return sketch;
  const size = (b: SketchRect) => (axis === 'h' ? b.w : b.h);
  const start = (b: SketchRect) => (axis === 'h' ? b.x : b.y);
  const sorted = [...entries].sort((a, b) => start(a.b) + size(a.b) / 2 - (start(b.b) + size(b.b) / 2));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = axis === 'h' ? last.b.x + last.b.w - first.b.x : last.b.y + last.b.h - first.b.y;
  const totalSize = sorted.reduce((sum, e) => sum + size(e.b), 0);
  const gap = (span - totalSize) / (sorted.length - 1);
  const offsets = new Map<string, number>();
  let cursor = axis === 'h' ? first.b.x : first.b.y;
  for (const e of sorted) {
    const target = cursor;
    const delta = Math.round(target - start(e.b));
    if (Math.abs(delta) > 0.0001) offsets.set(e.key, delta);
    cursor += size(e.b) + gap;
  }
  if (!offsets.size) return sketch;
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (isLayerLocked(layer)) return layer;
    let layerChanged = false;
    const items = layer.items.map((item, index) => {
      const key = itemKey(layer, item, index);
      const delta = offsets.get(key);
      if (!delta) return item;
      layerChanged = true;
      return axis === 'h' ? { ...shiftItem(item, delta, 0) } : { ...shiftItem(item, 0, delta) };
    });
    if (!layerChanged) return layer;
    changed = true;
    return { ...layer, items };
  });
  return changed ? { ...sketch, layers } : sketch;
}

/** Перекрашивает выделенные элементы (штрихи/фигуры/текст — цвет линии, заметки — заливка). */
export function paintSelection(sketch: Sketch, ids: string[], color: string): Sketch {
  if (!ids.length || !color) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (isLayerLocked(layer)) return layer;
    let layerChanged = false;
    const items = layer.items.map((item, itemIndex) => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return item;
      if (item.kind === 'image') return item;
      if (item.color === color) return item;
      layerChanged = true;
      return { ...item, color } as SketchItem;
    });
    if (!layerChanged) return layer;
    changed = true;
    return { ...layer, items };
  });
  return changed ? { ...sketch, layers } : sketch;
}

/** Меняет текст существующего текстового блока или заметки по id. */
export function updateItemText(sketch: Sketch, id: string, text: string): Sketch {
  if (!id) return sketch;
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (isLayerLocked(layer)) return layer;
    let layerChanged = false;
    const items = layer.items.map((item, itemIndex) => {
      if (itemKey(layer, item, itemIndex) !== id) return item;
      if (item.kind !== 'text' && item.kind !== 'note') return item;
      if (item.text === text) return item;
      layerChanged = true;
      return { ...item, text };
    });
    if (!layerChanged) return layer;
    changed = true;
    return { ...layer, items };
  });
  return changed ? { ...sketch, layers } : sketch;
}

/** Можно ли изменять размер элемента маркерами (фигуры, картинки, заметки). */
export function isResizableItem(item: SketchItem): item is Shape | ImageItem | StickyNoteItem {
  return item.kind === 'shape' || item.kind === 'image' || item.kind === 'note';
}

/** Масштабирует элемент из старых границ oldBounds в новые next (для resize-маркеров). */
export function resizeItemRect(item: SketchItem, oldBounds: SketchRect, next: SketchRect): SketchItem {
  if (!isResizableItem(item)) return item;
  if (item.kind === 'shape') {
    const sx = oldBounds.w > 0 ? next.w / oldBounds.w : 1;
    const sy = oldBounds.h > 0 ? next.h / oldBounds.h : 1;
    const mapX = (x: number) => Math.round(next.x + (x - oldBounds.x) * sx);
    const mapY = (y: number) => Math.round(next.y + (y - oldBounds.y) * sy);
    return { ...item, x1: mapX(item.x1), y1: mapY(item.y1), x2: mapX(item.x2), y2: mapY(item.y2) };
  }
  // note / image
  return {
    ...item,
    x: Math.round(next.x),
    y: Math.round(next.y),
    w: Math.max(16, Math.round(next.w)),
    h: Math.max(16, Math.round(next.h)),
  };
}

/** Изменяет размер выделенных элементов: старые границы oldBounds → новые next. */
export function resizeItems(
  sketch: Sketch,
  ids: string[],
  oldBounds: SketchRect,
  next: SketchRect,
): Sketch {
  if (!ids.length) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (isLayerLocked(layer)) return layer;
    let layerChanged = false;
    const items = layer.items.map((item, itemIndex) => {
      if (!wanted.has(itemKey(layer, item, itemIndex))) return item;
      if (!isResizableItem(item)) return item;
      const resized = resizeItemRect(item, oldBounds, next);
      if (resized === item) return item;
      layerChanged = true;
      return resized;
    });
    if (!layerChanged) return layer;
    changed = true;
    return { ...layer, items };
  });
  return changed ? { ...sketch, layers } : sketch;
}

/** Удаляет элементы с указанными id. Элементы заблокированных слоёв не удаляются. */
export function deleteItems(sketch: Sketch, ids: string[]): Sketch {
  if (!ids.length) return sketch;
  const wanted = new Set(ids);
  let changed = false;
  const layers = sketch.layers.map((layer) => {
    if (isLayerLocked(layer)) return layer;
    const items = layer.items.filter((item, itemIndex) => !wanted.has(itemKey(layer, item, itemIndex)));
    if (items.length === layer.items.length) return layer;
    changed = true;
    return { ...layer, items };
  });
  if (!changed) return sketch;
  return pruneConnectors({ ...sketch, layers });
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

/** Контур скруглённого прямоугольника (без зависимости от ctx.roundRect). */
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawItem(ctx: CanvasRenderingContext2D, it: SketchItem): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (it.kind === 'note') {
    const w = Math.max(16, it.w);
    const h = Math.max(16, it.h);
    const r = Math.min(14, w / 2, h / 2);
    // мягкая тень
    ctx.fillStyle = 'rgba(22, 22, 22, 0.10)';
    roundRectPath(ctx, it.x + 1.5, it.y + 2.5, w, h, r);
    ctx.fill();
    // карточка
    ctx.fillStyle = it.color || STICKY_NOTE_COLORS[0];
    roundRectPath(ctx, it.x, it.y, w, h, r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.12)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, it.x + 0.5, it.y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), Math.max(0, r - 0.5));
    ctx.stroke();
    const fontSize = 15;
    const pad = 14;
    const hasText = it.text.trim().length > 0;
    const lines = stickyNoteTextLines(hasText ? it.text : tr("Заметка…"), w - pad * 2, fontSize);
    const maxLines = Math.max(1, Math.floor((h - pad * 2) / (fontSize * 1.4)));
    ctx.fillStyle = hasText ? '#1f2328' : 'rgba(22, 22, 22, 0.42)';
    ctx.font = `${fontSize}px "Golos Text", sans-serif`;
    ctx.textBaseline = 'top';
    lines.slice(0, maxLines).forEach((line, i) => {
      if (!line) return;
      ctx.fillText(line, it.x + pad, it.y + pad + i * fontSize * 1.4, Math.max(10, w - pad * 2));
    });
    ctx.restore();
    return;
  }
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

/** Вершины треугольного наконечника стрелки коннектора (для SVG polygon). */
export function connectorArrowPoints(route: ConnectorRoute, size = 11): string {
  const len = Math.max(4, size);
  const half = len * 0.5;
  const { x, y, angle } = route.arrow;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const bx = x - cos * len;
  const by = y - sin * len;
  const p1x = bx + sin * half;
  const p1y = by - cos * half;
  const p2x = bx - sin * half;
  const p2y = by + cos * half;
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  return `${f(x)},${f(y)} ${f(p1x)},${f(p1y)} ${f(p2x)},${f(p2y)}`;
}

function traceConnectorPath(ctx: CanvasRenderingContext2D, route: ConnectorRoute): void {
  const PathCtor = (globalThis as { Path2D?: typeof Path2D }).Path2D;
  if (typeof PathCtor === 'function') {
    ctx.stroke(new PathCtor(route.d));
    return;
  }
  ctx.beginPath();
  ctx.moveTo(route.start.x, route.start.y);
  if (route.style === 'curve' && route.controls) {
    const [c1, c2] = route.controls;
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, route.end.x, route.end.y);
  } else {
    for (const p of route.points) ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
}

export interface ConnectorDrawOptions {
  color?: string;
  width?: number;
  /** Выделенный коннектор рисуется с мягкой подложкой. */
  selected?: boolean;
}

/** Рисует коннектор на canvas (используется в экспорте PNG и выделении). */
export function drawConnector(
  ctx: CanvasRenderingContext2D,
  rc: ResolvedConnector,
  opts: ConnectorDrawOptions = {},
): void {
  const { route, connector } = rc;
  const color = opts.color ?? CONNECTOR_COLOR;
  const width = opts.width ?? CONNECTOR_WIDTH;
  const alpha = opts.selected ? 1 : rc.opacity;
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (opts.selected) {
    ctx.save();
    ctx.globalAlpha *= 0.25;
    ctx.strokeStyle = color;
    ctx.lineWidth = width + 6;
    traceConnectorPath(ctx, route);
    ctx.restore();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  traceConnectorPath(ctx, route);
  ctx.fillStyle = color;
  const len = 11;
  const half = len * 0.5;
  const cos = Math.cos(route.arrow.angle);
  const sin = Math.sin(route.arrow.angle);
  const ax = route.arrow.x;
  const ay = route.arrow.y;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax - cos * len + sin * half, ay - sin * len - cos * half);
  ctx.lineTo(ax - cos * len - sin * half, ay - sin * len + cos * half);
  ctx.closePath();
  ctx.fill();
  const label = (connector.label ?? '').trim();
  if (label) {
    const mid = connectorMidpoint(route);
    const padX = 5;
    const boxH = 18;
    ctx.font = '12px "Golos Text", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 6;
    const boxW = textW + padX * 2;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    roundRectPath(ctx, mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.12)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH, 6);
    ctx.stroke();
    ctx.fillStyle = '#1f2328';
    ctx.fillText(label, mid.x, mid.y + 0.5);
  }
  ctx.restore();
}

export interface DrawSketchOptions {
  /** Рисовать коннекторы (по умолчанию true; UI рисует их SVG-оверлеем). */
  connectors?: boolean;
}

export function drawSketch(
  ctx: CanvasRenderingContext2D,
  sketch: Sketch,
  draft?: SketchItem | null,
  background?: string,
  opts: DrawSketchOptions = {},
): void {
  ctx.save();
  ctx.clearRect(0, 0, sketch.width, sketch.height);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, sketch.width, sketch.height);
  }
  drawBackgroundPattern(ctx, sketch.width, sketch.height, getBackground(sketch));
  for (const layer of sketch.layers) {
    if (!isLayerVisible(layer)) continue;
    const alpha = layerOpacity(layer);
    if (alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha *= alpha;
    for (const item of layer.items) drawItem(ctx, item);
    ctx.restore();
  }
  if (opts.connectors !== false) {
    for (const rc of resolvedConnectors(sketch)) drawConnector(ctx, rc);
  }
  if (draft) drawItem(ctx, draft);
  ctx.restore();
}

/** Рисует только выделенные элементы (для экспорта выделения в PNG). Скрытые и заблокированные слои пропускаются. */
export function drawSelection(ctx: CanvasRenderingContext2D, sketch: Sketch, ids: string[]): void {
  if (!ids.length) return;
  const wanted = new Set(ids);
  for (const layer of sketch.layers) {
    if (!isLayerVisible(layer) || isLayerLocked(layer)) continue;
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
  for (const rc of resolvedConnectors(sketch)) {
    if (!wanted.has(rc.connector.from.objId) || !wanted.has(rc.connector.to.objId)) continue;
    drawConnector(ctx, rc);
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
  if (it.kind === 'note') {
    const w = Math.max(16, it.w);
    const h = Math.max(16, it.h);
    const r = Math.min(14, w / 2, h / 2);
    const pad = 14;
    const fontSize = 15;
    const hasText = it.text.trim().length > 0;
    const lines = stickyNoteTextLines(hasText ? it.text : tr("Заметка…"), w - pad * 2, fontSize);
    const maxLines = Math.max(1, Math.floor((h - pad * 2) / (fontSize * 1.4)));
    const shown = lines.slice(0, maxLines);
    const tspans = shown
      .map(
        (ln, i) =>
          `<tspan x="${it.x + pad}" dy="${i ? (fontSize * 1.4).toFixed(1) : 0}">${esc(ln)}</tspan>`,
      )
      .join('');
    return (
      `<g${idAttr}>` +
      `<rect x="${it.x + 1.5}" y="${it.y + 2.5}" width="${w}" height="${h}" rx="${r}" fill="rgba(22, 22, 22, 0.10)"/>` +
      `<rect x="${it.x}" y="${it.y}" width="${w}" height="${h}" rx="${r}" fill="${esc(it.color || STICKY_NOTE_COLORS[0])}" stroke="rgba(22, 22, 22, 0.12)"/>` +
      `<text x="${it.x + pad}" y="${it.y + pad}" fill="${hasText ? '#1f2328' : 'rgba(22, 22, 22, 0.42)'}" font-size="${fontSize}" font-family="Golos Text, sans-serif" dominant-baseline="hanging">${tspans}</text>` +
      `</g>`
    );
  }
  if (it.kind === 'image') {
    return `<image href="${esc(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="xMidYMid meet"${idAttr}/>`;
  }
  return `<text x="${it.x}" y="${it.y}" fill="${it.color}" font-size="${it.size}" font-family="Golos Text, sans-serif" dominant-baseline="hanging"${idAttr}>${esc(it.text)}</text>`;
}

/** SVG-группа коннектора: линия/кривая, наконечник стрелки и подпись. */
export function connectorToSVG(rc: ResolvedConnector): string {
  const { route, connector } = rc;
  const opacity = rc.opacity < 1 ? ` opacity="${Math.round(rc.opacity * 1000) / 1000}"` : '';
  const parts: string[] = [
    `<path d="${route.d}" fill="none" stroke="${CONNECTOR_COLOR}" stroke-width="${CONNECTOR_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<polygon points="${connectorArrowPoints(route)}" fill="${CONNECTOR_COLOR}"/>`,
  ];
  const label = (connector.label ?? '').trim();
  if (label) {
    const mid = connectorMidpoint(route);
    parts.push(
      `<text x="${Math.round(mid.x * 100) / 100}" y="${Math.round(mid.y * 100) / 100}" fill="#1f2328" font-size="12" font-family="Golos Text, sans-serif" text-anchor="middle" dominant-baseline="middle" stroke="#ffffff" stroke-width="4" paint-order="stroke" stroke-linejoin="round">${esc(label)}</text>`,
    );
  }
  return `<g class="sketch-connector" data-connector-id="${esc(connector.id)}"${opacity}>${parts.join('')}</g>`;
}

function svgBackground(bg: SketchBackground, width: number, height: number): { defs: string; rect: string } {  if (bg === 'grid') {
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
    if (!isLayerVisible(layer)) return;
    const alpha = layerOpacity(layer);
    const opacityAttr = alpha < 1 ? ` opacity="${alpha}"` : '';
    groups.push(`<g data-layer="${esc(layerName(layer, i))}"${opacityAttr}>`);
    for (const it of layer.items) groups.push(itemToSVG(it));
    groups.push('</g>');
  });
  const defs = bg.defs ? `<defs>${bg.defs}</defs>` : '';
  const connectors = resolvedConnectors(sketch);
  const connectorLayer = connectors.length
    ? `<g class="sketch-connectors">${connectors.map(connectorToSVG).join('')}</g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sketch.width}" height="${sketch.height}" viewBox="0 0 ${sketch.width} ${sketch.height}">${defs}${bg.rect}${groups.join('')}${connectorLayer}</svg>`;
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
    if (!isLayerVisible(layer) || isLayerLocked(layer)) return;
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
  const connectorParts: string[] = [];
  for (const rc of resolvedConnectors(sketch)) {
    if (!wanted.has(rc.connector.from.objId) || !wanted.has(rc.connector.to.objId)) continue;
    connectorParts.push(connectorToSVG(rc));
  }
  if (connectorParts.length) {
    groups.push(`<g class="sketch-connectors">${connectorParts.join('')}</g>`);
  }
  if (!groups.length) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX} ${minY} ${w} ${h}">${groups.join('')}</svg>`;
}
