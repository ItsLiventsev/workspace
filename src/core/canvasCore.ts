/**
 * Канвас v0.10: undo/redo, коннекторы/стрелки, привязка к сетке и resize-маркеры.
 * Чистые функции без DOM: подходят для тестов и для рендера в SketchCanvas.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// Undo/redo
// ---------------------------------------------------------------------------

export interface UndoStack<T> {
  /** Добавить состояние как текущее (новая ветка сбрасывает redo). */
  push(state: T): void;
  /** Вернуть предыдущее состояние или undefined, если отменять нечего. */
  undo(): T | undefined;
  /** Вернуть отменённое состояние или undefined, если повторять нечего. */
  redo(): T | undefined;
  canUndo(): boolean;
  canRedo(): boolean;
  current(): T | undefined;
  clear(): void;
}

/**
 * Создаёт стек undo/redo для канваса: хранит не более limit состояний
 * (старые вытесняются). push после undo отбрасывает redo-ветку.
 */
export function createUndoStack<T>(limit = 50): UndoStack<T> {
  const max = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 50;
  let states: T[] = [];
  let index = -1;
  return {
    push(state: T): void {
      states = states.slice(0, index + 1);
      states.push(state);
      while (states.length > max) states.shift();
      index = states.length - 1;
    },
    undo(): T | undefined {
      if (index <= 0) return undefined;
      index -= 1;
      return states[index];
    },
    redo(): T | undefined {
      if (index < 0 || index >= states.length - 1) return undefined;
      index += 1;
      return states[index];
    },
    canUndo(): boolean {
      return index > 0;
    },
    canRedo(): boolean {
      return index >= 0 && index < states.length - 1;
    },
    current(): T | undefined {
      return index >= 0 ? states[index] : undefined;
    },
    clear(): void {
      states = [];
      index = -1;
    },
  };
}

// ---------------------------------------------------------------------------
// Коннекторы и стрелки
// ---------------------------------------------------------------------------

export type ConnectorSide = 'n' | 'e' | 's' | 'w' | 'auto';
export type CardinalSide = Exclude<ConnectorSide, 'auto'>;
export type ConnectorStyle = 'straight' | 'curve' | 'elbow';

export interface ConnectorEnd {
  objId: string;
  side?: ConnectorSide;
}

export interface Connector {
  id: string;
  from: ConnectorEnd;
  to: ConnectorEnd;
  label?: string;
  style?: ConnectorStyle;
}

const CARDINAL_SIDES: readonly CardinalSide[] = ['n', 'e', 's', 'w'];

/** Точка якоря прямоугольника на указанной стороне; для 'auto' — центр. */
export function anchorPoint(rect: Rect, side: ConnectorSide): Point {
  switch (side) {
    case 'n':
      return { x: rect.x + rect.w / 2, y: rect.y };
    case 'e':
      return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
    case 's':
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
    case 'w':
      return { x: rect.x, y: rect.y + rect.h / 2 };
    default:
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  }
}

function sideNormal(side: CardinalSide): Point {
  switch (side) {
    case 'n':
      return { x: 0, y: -1 };
    case 'e':
      return { x: 1, y: 0 };
    case 's':
      return { x: 0, y: 1 };
    default:
      return { x: -1, y: 0 };
  }
}

function normalizeSide(side: ConnectorSide | undefined): ConnectorSide {
  return side === 'n' || side === 'e' || side === 's' || side === 'w' || side === 'auto' ? side : 'auto';
}

function resolveSidePair(
  fromRect: Rect,
  toRect: Rect,
  fromSide: ConnectorSide,
  toSide: ConnectorSide,
): { from: CardinalSide; to: CardinalSide } {
  if (fromSide !== 'auto' && toSide !== 'auto') return { from: fromSide, to: toSide };
  const fromCandidates: readonly CardinalSide[] = fromSide === 'auto' ? CARDINAL_SIDES : [fromSide];
  const toCandidates: readonly CardinalSide[] = toSide === 'auto' ? CARDINAL_SIDES : [toSide];
  let best: { from: CardinalSide; to: CardinalSide } = { from: 'e', to: 'w' };
  let bestDist = Infinity;
  for (const f of fromCandidates) {
    const a = anchorPoint(fromRect, f);
    for (const t of toCandidates) {
      const b = anchorPoint(toRect, t);
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < bestDist - 1e-9) {
        bestDist = dist;
        best = { from: f, to: t };
      }
    }
  }
  return best;
}

export interface ConnectorRouteOptions {
  style?: ConnectorStyle;
  fromSide?: ConnectorSide;
  toSide?: ConnectorSide;
  /** Длина прямого выхода из якоря для curve/elbow (по умолчанию 24). */
  bend?: number;
}

export interface ConnectorRoute {
  /** SVG path (M/L для straight и elbow, M/C для curve). */
  d: string;
  start: Point;
  end: Point;
  /** Наконечник стрелки: точка конца и угол в радианах. */
  arrow: { x: number; y: number; angle: number };
  style: ConnectorStyle;
  fromSide: CardinalSide;
  toSide: CardinalSide;
  /** Середина пути (для подписи коннектора). */
  mid: Point;
  /** Вершины пути: для elbow — ломаная, для straight — [start, end]. */
  points: Point[];
  /** Контрольные точки кубической кривой Безье (только для style='curve'). */
  controls?: [Point, Point];
}

function fmt(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

function isApproxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9;
}

function simplifyPolyline(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) out.push({ x: p.x, y: p.y });
  }
  const res: Point[] = [];
  for (let i = 0; i < out.length; i++) {
    if (i > 0 && i < out.length - 1) {
      const a = res[res.length - 1];
      const b = out[i];
      const c = out[i + 1];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      if (Math.abs(cross) < 1e-9 && dot >= 0) continue;
    }
    res.push(out[i]);
  }
  return res;
}

function polylineMidpoint(points: readonly Point[]): Point {
  if (!points.length) return { x: 0, y: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y };
  let total = 0;
  const lens: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lens.push(len);
    total += len;
  }
  if (total <= 1e-9) return { x: points[0].x, y: points[0].y };
  let target = total / 2;
  for (let i = 1; i < points.length; i++) {
    const len = lens[i - 1];
    if (target <= len || i === points.length - 1) {
      const t = len > 1e-9 ? Math.min(1, Math.max(0, target / len)) : 0;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      };
    }
    target -= len;
  }
  return { x: points[points.length - 1].x, y: points[points.length - 1].y };
}

function bezierPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

function pointsToPath(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${fmt(p.x)} ${fmt(p.y)}`).join(' ');
}

function elbowPoints(
  start: Point,
  end: Point,
  fromSide: CardinalSide,
  toSide: CardinalSide,
  bend: number,
): Point[] {
  const nf = sideNormal(fromSide);
  const nt = sideNormal(toSide);
  const s1: Point = { x: start.x + nf.x * bend, y: start.y + nf.y * bend };
  const e1: Point = { x: end.x + nt.x * bend, y: end.y + nt.y * bend };
  const fromHoriz = fromSide === 'e' || fromSide === 'w';
  const toHoriz = toSide === 'e' || toSide === 'w';
  const pts: Point[] = [start, s1];

  if (fromHoriz && toHoriz) {
    if (isApproxEqual(s1.y, e1.y)) {
      const dir = Math.sign(e1.x - s1.x);
      const reversal = dir !== 0 && dir === Math.sign(nt.x);
      if (reversal) {
        const detourY = s1.y + bend * 2;
        pts.push({ x: s1.x, y: detourY }, { x: e1.x, y: detourY }, e1);
      } else {
        pts.push(e1);
      }
    } else {
      const dir = Math.sign(e1.x - s1.x);
      const reversal = dir !== 0 && dir === Math.sign(nt.x);
      if (reversal) {
        const detourY = (s1.y + e1.y) / 2;
        pts.push({ x: s1.x, y: detourY }, { x: e1.x, y: detourY }, e1);
      } else {
        const midX = (s1.x + e1.x) / 2;
        pts.push({ x: midX, y: s1.y }, { x: midX, y: e1.y }, e1);
      }
    }
  } else if (!fromHoriz && !toHoriz) {
    if (isApproxEqual(s1.x, e1.x)) {
      const dir = Math.sign(e1.y - s1.y);
      const reversal = dir !== 0 && dir === Math.sign(nt.y);
      if (reversal) {
        const detourX = s1.x + bend * 2;
        pts.push({ x: detourX, y: s1.y }, { x: detourX, y: e1.y }, e1);
      } else {
        pts.push(e1);
      }
    } else {
      const dir = Math.sign(e1.y - s1.y);
      const reversal = dir !== 0 && dir === Math.sign(nt.y);
      if (reversal) {
        const detourX = (s1.x + e1.x) / 2;
        pts.push({ x: detourX, y: s1.y }, { x: detourX, y: e1.y }, e1);
      } else {
        const midY = (s1.y + e1.y) / 2;
        pts.push({ x: s1.x, y: midY }, { x: e1.x, y: midY }, e1);
      }
    }
  } else if (fromHoriz) {
    const dir = Math.sign(e1.y - s1.y);
    const reversal = dir !== 0 && dir === Math.sign(nt.y);
    if (reversal) {
      const y0 = end.y + nt.y * bend * 2;
      pts.push({ x: s1.x, y: y0 }, { x: e1.x, y: y0 }, e1);
    } else {
      pts.push({ x: e1.x, y: s1.y }, e1);
    }
  } else {
    const dir = Math.sign(e1.x - s1.x);
    const reversal = dir !== 0 && dir === Math.sign(nt.x);
    if (reversal) {
      const x0 = end.x + nt.x * bend * 2;
      pts.push({ x: x0, y: s1.y }, { x: x0, y: e1.y }, e1);
    } else {
      pts.push({ x: s1.x, y: e1.y }, e1);
    }
  }
  pts.push(end);
  return pts;
}

/**
 * Строит маршрут коннектора между прямоугольниками. При side='auto'
 * выбираются ближайшие друг к другу стороны. Поддерживает straight, curve
 * (кубическая кривая Безье) и elbow (ортогональная ломаная без наложений).
 */
export function routeConnector(
  fromRect: Rect,
  toRect: Rect,
  opts: ConnectorRouteOptions = {},
): ConnectorRoute {
  const style: ConnectorStyle = opts.style === 'curve' || opts.style === 'elbow' ? opts.style : 'straight';
  const sides = resolveSidePair(
    fromRect,
    toRect,
    normalizeSide(opts.fromSide),
    normalizeSide(opts.toSide),
  );
  const start = anchorPoint(fromRect, sides.from);
  const end = anchorPoint(toRect, sides.to);
  const bend =
    typeof opts.bend === 'number' && Number.isFinite(opts.bend) && opts.bend > 0 ? opts.bend : 24;
  const dist = Math.hypot(end.x - start.x, end.y - start.y);

  if (style === 'curve') {
    const nf = sideNormal(sides.from);
    const nt = sideNormal(sides.to);
    const k = Math.max(24, Math.min(160, dist * 0.45));
    const c1: Point = { x: start.x + nf.x * k, y: start.y + nf.y * k };
    const c2: Point = { x: end.x + nt.x * k, y: end.y + nt.y * k };
    const d = `M ${fmt(start.x)} ${fmt(start.y)} C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(end.x)} ${fmt(end.y)}`;
    const mid = bezierPoint(start, c1, c2, end, 0.5);
    const angle = Math.atan2(end.y - c2.y, end.x - c2.x);
    return {
      d,
      start,
      end,
      arrow: { x: end.x, y: end.y, angle },
      style,
      fromSide: sides.from,
      toSide: sides.to,
      mid,
      points: [start, end],
      controls: [c1, c2],
    };
  }

  if (style === 'elbow') {
    const points = simplifyPolyline(elbowPoints(start, end, sides.from, sides.to, bend));
    const d = pointsToPath(points);
    const mid = polylineMidpoint(points);
    let prev: Point | undefined;
    for (let i = points.length - 2; i >= 0; i--) {
      if (Math.hypot(points[i].x - end.x, points[i].y - end.y) > 1e-9) {
        prev = points[i];
        break;
      }
    }
    const angle = prev
      ? Math.atan2(end.y - prev.y, end.x - prev.x)
      : Math.atan2(end.y - start.y, end.x - start.x);
    return {
      d,
      start,
      end,
      arrow: { x: end.x, y: end.y, angle },
      style,
      fromSide: sides.from,
      toSide: sides.to,
      mid,
      points,
    };
  }

  const points: Point[] = [start, end];
  return {
    d: pointsToPath(points),
    start,
    end,
    arrow: { x: end.x, y: end.y, angle: Math.atan2(end.y - start.y, end.x - start.x) },
    style: 'straight',
    fromSide: sides.from,
    toSide: sides.to,
    mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    points,
  };
}

export interface ConnectorRouteLike {
  start: Point;
  end: Point;
  mid?: Point;
  points?: Point[];
}

/** Середина маршрута для подписи: готовая mid, середина ломаной или середина отрезка. */
export function connectorMidpoint(route: ConnectorRouteLike): Point {
  if (
    route &&
    route.mid &&
    Number.isFinite(route.mid.x) &&
    Number.isFinite(route.mid.y)
  ) {
    return { x: route.mid.x, y: route.mid.y };
  }
  if (route && Array.isArray(route.points) && route.points.length >= 2) {
    return polylineMidpoint(route.points);
  }
  if (route && route.start && route.end) {
    return { x: (route.start.x + route.end.x) / 2, y: (route.start.y + route.end.y) / 2 };
  }
  return { x: 0, y: 0 };
}

function cloneConnector(c: Connector): Connector {
  const out: Connector = { id: c.id, from: { ...c.from }, to: { ...c.to } };
  if (c.label !== undefined) out.label = c.label;
  if (c.style !== undefined) out.style = c.style;
  return out;
}

/** Добавляет коннектор (чисто): возвращает новый массив; повтор id игнорируется. */
export function addConnector(connectors: readonly Connector[], connector: Connector): Connector[] {
  if (!connector || typeof connector !== 'object' || typeof connector.id !== 'string' || !connector.id.trim()) {
    return [...(connectors ?? [])];
  }
  if ((connectors ?? []).some((c) => c.id === connector.id)) return [...(connectors ?? [])];
  return [...(connectors ?? []), cloneConnector(connector)];
}

/** Обновляет коннектор по id (чисто); id не меняется, отсутствующий — без изменений. */
export function updateConnector(
  connectors: readonly Connector[],
  id: string,
  patch: Partial<Omit<Connector, 'id'>>,
): Connector[] {
  const list = connectors ?? [];
  if (!list.some((c) => c.id === id)) return [...list];
  return list.map((c) => {
    if (c.id !== id) return c;
    const merged: Connector = { ...cloneConnector(c), ...(patch ?? {}) } as Connector;
    if (patch && patch.from) merged.from = { ...patch.from };
    if (patch && patch.to) merged.to = { ...patch.to };
    merged.id = c.id;
    return merged;
  });
}

/** Удаляет коннектор по id (чисто). */
export function removeConnector(connectors: readonly Connector[], id: string): Connector[] {
  return (connectors ?? []).filter((c) => c.id !== id);
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 1e-12 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Минимальное расстояние от точки (x, y) до маршрута коннектора.
 * Для curve кривая приближается 24 отрезками по сохранённым control-точкам,
 * для straight/elbow — по вершинам route.points.
 */
export function connectorDistance(route: ConnectorRoute, x: number, y: number): number {
  if (!route || !route.start || !route.end) return Infinity;
  if (route.style === 'curve' && route.controls && route.controls.length === 2) {
    const [c1, c2] = route.controls;
    const steps = 24;
    let prev = route.start;
    let best = Infinity;
    for (let i = 1; i <= steps; i++) {
      const cur = bezierPoint(route.start, c1, c2, route.end, i / steps);
      const d = distToSegment(x, y, prev.x, prev.y, cur.x, cur.y);
      if (d < best) best = d;
      prev = cur;
    }
    return best;
  }
  const pts =
    Array.isArray(route.points) && route.points.length >= 2
      ? route.points
      : [route.start, route.end];
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = distToSegment(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    if (d < best) best = d;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Привязка к сетке
// ---------------------------------------------------------------------------

function cleanZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Округляет значение до ближайшего кратного grid. При enabled=false,
 * некорректной сетке (<=0) или нечисловом значении возвращает value как есть.
 * Отрицательные и дробные значения обрабатываются корректно.
 */
export function snapToGrid(value: number, grid: number, enabled = true): number {
  if (!enabled) return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  if (typeof grid !== 'number' || !Number.isFinite(grid) || grid <= 0) return value;
  const snapped = Math.round(value / grid) * grid;
  const rounded = Number(snapped.toPrecision(12));
  return cleanZero(rounded);
}

/** Привязывает точку к сетке (возвращает новую точку). */
export function snapPoint(p: Point, grid: number, enabled = true): Point {
  return {
    x: snapToGrid(p.x, grid, enabled),
    y: snapToGrid(p.y, grid, enabled),
  };
}

/**
 * Привязывает прямоугольник к сетке: x, y, w и h округляются до кратных grid.
 * Отрицательные и дробные компоненты сохраняют знак и корректно округляются.
 */
export function snapRect(rect: Rect, grid: number, enabled = true): Rect {
  return {
    x: snapToGrid(rect.x, grid, enabled),
    y: snapToGrid(rect.y, grid, enabled),
    w: snapToGrid(rect.w, grid, enabled),
    h: snapToGrid(rect.h, grid, enabled),
  };
}

// ---------------------------------------------------------------------------
// Resize-маркеры
// ---------------------------------------------------------------------------

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const RESIZE_HANDLES: readonly ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Позиции всех восьми маркеров изменения размера прямоугольника. */
export function handlePositions(rect: Rect): Record<ResizeHandle, Point> {
  const x0 = rect.x;
  const y0 = rect.y;
  const x1 = rect.x + rect.w;
  const y1 = rect.y + rect.h;
  const mx = rect.x + rect.w / 2;
  const my = rect.y + rect.h / 2;
  return {
    nw: { x: x0, y: y0 },
    n: { x: mx, y: y0 },
    ne: { x: x1, y: y0 },
    e: { x: x1, y: my },
    se: { x: x1, y: y1 },
    s: { x: mx, y: y1 },
    sw: { x: x0, y: y1 },
    w: { x: x0, y: my },
  };
}

/**
 * Определяет маркер resize под точкой: попадание в квадрат size×size вокруг
 * маркера. При нескольких попаданиях выбирается ближайший маркер.
 */
export function hitResizeHandle(rect: Rect, point: Point, size = 8): ResizeHandle | null {
  if (!rect || !point) return null;
  const s = typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 8;
  const half = s / 2;
  const pos = handlePositions(rect);
  let best: ResizeHandle | null = null;
  let bestDist = Infinity;
  for (const handle of RESIZE_HANDLES) {
    const p = pos[handle];
    const dx = Math.abs(point.x - p.x);
    const dy = Math.abs(point.y - p.y);
    if (dx <= half + 1e-9 && dy <= half + 1e-9) {
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist - 1e-9) {
        bestDist = dist;
        best = handle;
      }
    }
  }
  return best;
}

export interface ResizeOptions {
  minW?: number;
  minH?: number;
  keepAspect?: boolean;
}

function isResizeHandle(h: unknown): h is ResizeHandle {
  return h === 'nw' || h === 'n' || h === 'ne' || h === 'e' || h === 'se' || h === 's' || h === 'sw' || h === 'w';
}

/**
 * Изменяет размер прямоугольника перетаскиванием маркера на (dx, dy).
 * Противоположная сторона/угол остаются на месте, минимальные размеры
 * ограничиваются minW/minH (по умолчанию 1), keepAspect сохраняет пропорции.
 * Чистая функция: исходный rect не изменяется.
 */
export function resizeRect(
  rect: Rect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  opts: ResizeOptions = {},
): Rect {
  if (!isResizeHandle(handle)) return { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  const w0 = rect.w;
  const h0 = rect.h;
  const ddx = typeof dx === 'number' && Number.isFinite(dx) ? dx : 0;
  const ddy = typeof dy === 'number' && Number.isFinite(dy) ? dy : 0;
  const minW = typeof opts.minW === 'number' && Number.isFinite(opts.minW) && opts.minW >= 0 ? opts.minW : 1;
  const minH = typeof opts.minH === 'number' && Number.isFinite(opts.minH) && opts.minH >= 0 ? opts.minH : 1;

  const west = handle === 'nw' || handle === 'w' || handle === 'sw';
  const east = handle === 'ne' || handle === 'e' || handle === 'se';
  const north = handle === 'nw' || handle === 'n' || handle === 'ne';
  const south = handle === 'sw' || handle === 's' || handle === 'se';

  let left = rect.x;
  let right = rect.x + w0;
  let top = rect.y;
  let bottom = rect.y + h0;
  if (west) left += ddx;
  if (east) right += ddx;
  if (north) top += ddy;
  if (south) bottom += ddy;

  if (opts.keepAspect && w0 > 0 && h0 > 0) {
    const ratio = w0 / h0;
    const horizontal = west || east;
    const vertical = north || south;
    let newW: number;
    let newH: number;
    if (horizontal && vertical) {
      const wRaw = right - left;
      const hRaw = bottom - top;
      const relW = Math.abs(wRaw - w0) / w0;
      const relH = Math.abs(hRaw - h0) / h0;
      if (relW >= relH) {
        newW = wRaw;
        newH = newW / ratio;
      } else {
        newH = hRaw;
        newW = newH * ratio;
      }
    } else if (horizontal) {
      newW = right - left;
      newH = newW / ratio;
    } else {
      newH = bottom - top;
      newW = newH * ratio;
    }
    const neededW = Math.max(minW, minH * ratio);
    if (newW < neededW) {
      newW = neededW;
      newH = newW / ratio;
    }
    if (newH < minH) {
      newH = minH;
      newW = newH * ratio;
    }

    if (west) {
      const rightFixed = rect.x + w0;
      left = rightFixed - newW;
      right = rightFixed;
    } else if (east) {
      const leftFixed = rect.x;
      left = leftFixed;
      right = leftFixed + newW;
    } else {
      const cx = rect.x + w0 / 2;
      left = cx - newW / 2;
      right = cx + newW / 2;
    }
    if (north) {
      const bottomFixed = rect.y + h0;
      top = bottomFixed - newH;
      bottom = bottomFixed;
    } else if (south) {
      const topFixed = rect.y;
      top = topFixed;
      bottom = topFixed + newH;
    } else {
      const cy = rect.y + h0 / 2;
      top = cy - newH / 2;
      bottom = cy + newH / 2;
    }
    return {
      x: cleanZero(left),
      y: cleanZero(top),
      w: cleanZero(right - left),
      h: cleanZero(bottom - top),
    };
  }

  if (west && !east) {
    const maxLeft = right - minW;
    if (left > maxLeft) left = maxLeft;
  } else if (east && !west) {
    const minRight = left + minW;
    if (right < minRight) right = minRight;
  }
  if (north && !south) {
    const maxTop = bottom - minH;
    if (top > maxTop) top = maxTop;
  } else if (south && !north) {
    const minBottom = top + minH;
    if (bottom < minBottom) bottom = minBottom;
  }
  return {
    x: cleanZero(left),
    y: cleanZero(top),
    w: cleanZero(right - left),
    h: cleanZero(bottom - top),
  };
}
