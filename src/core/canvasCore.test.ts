import { describe, expect, it } from 'vitest';
import {
  addConnector,
  anchorPoint,
  connectorDistance,
  connectorMidpoint,
  createUndoStack,
  handlePositions,
  hitResizeHandle,
  removeConnector,
  resizeRect,
  routeConnector,
  snapPoint,
  snapRect,
  snapToGrid,
  updateConnector,
} from './canvasCore';
import type { Connector, Rect } from './canvasCore';

describe('createUndoStack (канвас)', () => {
  it('push/current и навигация undo/redo возвращают состояния по шагам', () => {
    const stack = createUndoStack<string>(10);
    expect(stack.current()).toBeUndefined();
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(false);
    expect(stack.undo()).toBeUndefined();
    expect(stack.redo()).toBeUndefined();

    stack.push('s1');
    stack.push('s2');
    stack.push('s3');
    expect(stack.current()).toBe('s3');
    expect(stack.canUndo()).toBe(true);
    expect(stack.undo()).toBe('s2');
    expect(stack.current()).toBe('s2');
    expect(stack.undo()).toBe('s1');
    expect(stack.undo()).toBeUndefined();
    expect(stack.current()).toBe('s1');
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(true);
    expect(stack.redo()).toBe('s2');
    expect(stack.redo()).toBe('s3');
    expect(stack.redo()).toBeUndefined();
    expect(stack.current()).toBe('s3');
  });

  it('новая ветка после undo сбрасывает redo', () => {
    const stack = createUndoStack<number>(10);
    [1, 2, 3].forEach((n) => stack.push(n));
    expect(stack.undo()).toBe(2);
    expect(stack.canRedo()).toBe(true);
    stack.push(99);
    expect(stack.canRedo()).toBe(false);
    expect(stack.current()).toBe(99);
    expect(stack.redo()).toBeUndefined();
    expect(stack.undo()).toBe(2);
    expect(stack.undo()).toBe(1);
  });

  it('соблюдает лимит состояний и очищается через clear', () => {
    const stack = createUndoStack<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => stack.push(n));
    expect(stack.current()).toBe(5);
    expect(stack.undo()).toBe(4);
    expect(stack.undo()).toBe(3);
    expect(stack.undo()).toBeUndefined();
    expect(stack.canUndo()).toBe(false);

    stack.clear();
    expect(stack.current()).toBeUndefined();
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(false);
    expect(stack.undo()).toBeUndefined();
  });
});

describe('anchorPoint и маршруты коннекторов', () => {
  const a: Rect = { x: 0, y: 0, w: 100, h: 50 };
  const b: Rect = { x: 200, y: 0, w: 100, h: 50 };

  it('anchorPoint возвращает точки всех сторон и центр для auto', () => {
    expect(anchorPoint(a, 'n')).toEqual({ x: 50, y: 0 });
    expect(anchorPoint(a, 'e')).toEqual({ x: 100, y: 25 });
    expect(anchorPoint(a, 's')).toEqual({ x: 50, y: 50 });
    expect(anchorPoint(a, 'w')).toEqual({ x: 0, y: 25 });
    expect(anchorPoint(a, 'auto')).toEqual({ x: 50, y: 25 });
  });

  it('routeConnector straight: стороны, концы, SVG path и угол стрелки', () => {
    const route = routeConnector(a, b, { fromSide: 'e', toSide: 'w' });
    expect(route.style).toBe('straight');
    expect(route.start).toEqual({ x: 100, y: 25 });
    expect(route.end).toEqual({ x: 200, y: 25 });
    expect(route.d).toBe('M 100 25 L 200 25');
    expect(route.arrow).toEqual({ x: 200, y: 25, angle: 0 });
    expect(route.points).toEqual([
      { x: 100, y: 25 },
      { x: 200, y: 25 },
    ]);

    const left = routeConnector(b, a, { fromSide: 'w', toSide: 'e' });
    expect(left.start).toEqual({ x: 200, y: 25 });
    expect(left.end).toEqual({ x: 100, y: 25 });
    expect(Math.abs(left.arrow.angle)).toBeCloseTo(Math.PI, 6);
  });

  it('routeConnector side=auto выбирает ближайшие стороны для горизонтальной и вертикальной пары', () => {
    const horizontal = routeConnector(a, b);
    expect(horizontal.fromSide).toBe('e');
    expect(horizontal.toSide).toBe('w');
    expect(horizontal.start).toEqual({ x: 100, y: 25 });
    expect(horizontal.end).toEqual({ x: 200, y: 25 });

    const below: Rect = { x: 0, y: 150, w: 100, h: 50 };
    const vertical = routeConnector(a, below);
    expect(vertical.fromSide).toBe('s');
    expect(vertical.toSide).toBe('n');
    expect(vertical.start).toEqual({ x: 50, y: 50 });
    expect(vertical.end).toEqual({ x: 50, y: 150 });
    expect(vertical.arrow.angle).toBeCloseTo(Math.PI / 2, 6);

    // Если одна сторона задана, авто выбирается только для второй:
    // от правой стороны верхнего блока ближайшая сторона нижнего — верхняя.
    const half = routeConnector(a, below, { fromSide: 'e' });
    expect(half.fromSide).toBe('e');
    expect(half.toSide).toBe('n');
    expect(half.start).toEqual({ x: 100, y: 25 });
    expect(half.end).toEqual({ x: 50, y: 150 });
  });

  it('routeConnector curve строит кубическую кривую Безье с наконечником по касательной', () => {
    const route = routeConnector(a, b, { style: 'curve', fromSide: 'e', toSide: 'w' });
    expect(route.style).toBe('curve');
    expect(route.d).toMatch(/^M 100 25 C /);
    expect(route.start).toEqual({ x: 100, y: 25 });
    expect(route.end).toEqual({ x: 200, y: 25 });
    expect(route.arrow.x).toBe(200);
    expect(route.arrow.y).toBe(25);
    expect(route.arrow.angle).toBeCloseTo(0, 6);
    expect(Number.isFinite(route.mid.x)).toBe(true);
    expect(Number.isFinite(route.mid.y)).toBe(true);
    expect(route.mid.x).toBeGreaterThan(100);
    expect(route.mid.x).toBeLessThan(200);

    const vertical = routeConnector(a, { x: 0, y: 150, w: 100, h: 50 }, { style: 'curve' });
    expect(vertical.fromSide).toBe('s');
    expect(vertical.toSide).toBe('n');
    expect(vertical.arrow.angle).toBeCloseTo(Math.PI / 2, 6);
  });

  it('routeConnector elbow даёт ортогональную ломаную без наложений и с верным направлением стрелки', () => {
    const route = routeConnector(a, b, { style: 'elbow', fromSide: 'e', toSide: 'w' });
    expect(route.style).toBe('elbow');
    expect(route.d).toMatch(/^M /);
    expect(route.d).not.toMatch(/C/);
    expect(route.points.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < route.points.length; i++) {
      const p = route.points[i - 1];
      const q = route.points[i];
      expect(p.x === q.x || p.y === q.y).toBe(true);
    }
    expect(route.start).toEqual({ x: 100, y: 25 });
    expect(route.end).toEqual({ x: 200, y: 25 });
    expect(route.arrow.angle).toBeCloseTo(0, 6);

    // Разные высоты → Z-образный elbow.
    const offset: Rect = { x: 220, y: 120, w: 80, h: 40 };
    const z = routeConnector(a, offset, { style: 'elbow', fromSide: 'e', toSide: 'w' });
    for (let i = 1; i < z.points.length; i++) {
      const p = z.points[i - 1];
      const q = z.points[i];
      expect(p.x === q.x || p.y === q.y).toBe(true);
    }
    expect(z.points.length).toBeGreaterThanOrEqual(4);
    expect(z.arrow.angle).toBeCloseTo(0, 6);

    // Однонаправленные стороны ('e' → 'e'): обход без движения назад по той же линии.
    const same = routeConnector(a, b, { style: 'elbow', fromSide: 'e', toSide: 'e' });
    expect(same.start).toEqual({ x: 100, y: 25 });
    expect(same.end).toEqual({ x: 300, y: 25 });
    for (let i = 1; i < same.points.length; i++) {
      const p = same.points[i - 1];
      const q = same.points[i];
      expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeGreaterThan(0);
      expect(p.x === q.x || p.y === q.y).toBe(true);
    }
    // Последний отрезок входит в правую сторону цели слева направо? Нет — справа налево.
    expect(same.arrow.angle).toBeCloseTo(Math.PI, 6);
  });

  it('connectorMidpoint возвращает середину для straight, ломаной и кривой', () => {
    const straight = routeConnector(a, b, { fromSide: 'e', toSide: 'w' });
    expect(connectorMidpoint(straight)).toEqual({ x: 150, y: 25 });

    const elbow = routeConnector(a, { x: 220, y: 120, w: 80, h: 40 }, {
      style: 'elbow',
      fromSide: 'e',
      toSide: 'w',
    });
    const mid = connectorMidpoint(elbow);
    expect(Number.isFinite(mid.x)).toBe(true);
    expect(Number.isFinite(mid.y)).toBe(true);
    expect(mid.x).toBeGreaterThan(100);
    expect(mid.x).toBeLessThan(220);

    const curve = routeConnector(a, b, { style: 'curve', fromSide: 'e', toSide: 'w' });
    expect(connectorMidpoint(curve)).toEqual(curve.mid);

    // Без mid и points — середина отрезка start-end.
    expect(connectorMidpoint({ start: { x: 0, y: 0 }, end: { x: 10, y: 20 } })).toEqual({ x: 5, y: 10 });
  });

  it('connectorDistance находит расстояние до прямой, ломаной и кривой', () => {
    const straight = routeConnector(a, b, { fromSide: 'e', toSide: 'w' });
    expect(connectorDistance(straight, 150, 25)).toBeCloseTo(0, 6);
    expect(connectorDistance(straight, 150, 35)).toBeCloseTo(10, 6);
    expect(connectorDistance(straight, 50, 25)).toBeCloseTo(50, 6);

    const elbow = routeConnector(a, { x: 220, y: 120, w: 80, h: 40 }, {
      style: 'elbow',
      fromSide: 'e',
      toSide: 'w',
    });
    // Любая вершина ломаной лежит на маршруте.
    for (const p of elbow.points) {
      expect(connectorDistance(elbow, p.x, p.y)).toBeCloseTo(0, 6);
    }
    expect(connectorDistance(elbow, 500, 500)).toBeGreaterThan(100);

    const curve = routeConnector(a, b, { style: 'curve', fromSide: 'e', toSide: 'w' });
    expect(curve.controls).toBeDefined();
    expect(curve.controls).toHaveLength(2);
    // Середина кривой Безье лежит на маршруте, а точка далеко в стороне — нет.
    expect(connectorDistance(curve, curve.mid.x, curve.mid.y)).toBeLessThan(1);
    expect(connectorDistance(curve, curve.mid.x, curve.mid.y + 80)).toBeGreaterThan(50);

    // Маршрут без points и controls считается по отрезку start-end.
    const bare = { ...straight, points: [] as { x: number; y: number }[] };
    expect(connectorDistance(bare, 150, 25)).toBeCloseTo(0, 6);
  });

  it('addConnector/updateConnector/removeConnector — чистые операции над массивом', () => {
    const base: Connector[] = [
      { id: 'c1', from: { objId: 'a', side: 'e' }, to: { objId: 'b', side: 'w' }, label: 'связь' },
    ];
    const snapshot = JSON.parse(JSON.stringify(base));

    const added = addConnector(base, {
      id: 'c2',
      from: { objId: 'b', side: 's' },
      to: { objId: 'a', side: 'n' },
      style: 'elbow',
    });
    expect(added).toHaveLength(2);
    expect(added[0]).toBe(base[0]);
    expect(base).toEqual(snapshot);
    // Дубликат id игнорируется.
    const dup = addConnector(added, { id: 'c1', from: { objId: 'x' }, to: { objId: 'y' } });
    expect(dup).toHaveLength(2);
    expect(dup[0].from.objId).toBe('a');

    const updated = updateConnector(added, 'c1', {
      id: 'hack',
      label: 'новая',
      style: 'curve',
      to: { objId: 'z', side: 'n' },
    } as Partial<Connector>);
    expect(updated[0].id).toBe('c1');
    expect(updated[0].label).toBe('новая');
    expect(updated[0].style).toBe('curve');
    expect(updated[0].to).toEqual({ objId: 'z', side: 'n' });
    expect(added[0].label).toBe('связь');
    expect(updated[1]).toBe(added[1]);
    // Неизвестный id — копия без изменений.
    const missing = updateConnector(added, 'нет', { label: 'x' });
    expect(missing).toEqual(added);
    expect(missing).not.toBe(added);

    const removed = removeConnector(added, 'c1');
    expect(removed.map((c) => c.id)).toEqual(['c2']);
    expect(added).toHaveLength(2);
  });
});

describe('привязка к сетке', () => {
  it('snapToGrid округляет положительные, отрицательные и дробные значения', () => {
    expect(snapToGrid(13, 10)).toBe(10);
    expect(snapToGrid(16, 10)).toBe(20);
    expect(snapToGrid(-13, 10)).toBe(-10);
    expect(snapToGrid(-16, 10)).toBe(-20);
    expect(snapToGrid(0.3, 0.1)).toBe(0.3);
    expect(snapToGrid(1.26, 0.25)).toBe(1.25);
    expect(snapToGrid(-0.04, 10)).toBe(0);
    expect(Object.is(snapToGrid(-0.04, 10), -0)).toBe(false);
  });

  it('snapToGrid возвращает значение без изменений при enabled=false и некорректной сетке', () => {
    expect(snapToGrid(13.7, 10, false)).toBe(13.7);
    expect(snapToGrid(13.7, 0)).toBe(13.7);
    expect(snapToGrid(13.7, -5)).toBe(13.7);
    expect(snapToGrid(13.7, Number.NaN)).toBe(13.7);
    expect(snapToGrid(Number.POSITIVE_INFINITY, 10)).toBe(Number.POSITIVE_INFINITY);
  });

  it('snapPoint и snapRect привязывают все компоненты и не мутируют вход', () => {
    const p = { x: 13, y: -7 };
    expect(snapPoint(p, 10)).toEqual({ x: 10, y: -10 });
    expect(snapPoint(p, 10, false)).toEqual({ x: 13, y: -7 });
    expect(p).toEqual({ x: 13, y: -7 });

    const rect: Rect = { x: 12.4, y: -3.2, w: 25.6, h: 9.9 };
    const snapped = snapRect(rect, 10);
    expect(snapped).toEqual({ x: 10, y: 0, w: 30, h: 10 });
    expect(rect).toEqual({ x: 12.4, y: -3.2, w: 25.6, h: 9.9 });
    expect(snapRect(rect, 10, false)).toEqual(rect);

    const negative: Rect = { x: -12, y: 4, w: -26, h: -4 };
    expect(snapRect(negative, 10)).toEqual({ x: -10, y: 0, w: -30, h: 0 });
  });
});

describe('resize-маркеры', () => {
  const rect: Rect = { x: 0, y: 0, w: 100, h: 60 };

  it('handlePositions возвращает все восемь маркеров', () => {
    expect(handlePositions(rect)).toEqual({
      nw: { x: 0, y: 0 },
      n: { x: 50, y: 0 },
      ne: { x: 100, y: 0 },
      e: { x: 100, y: 30 },
      se: { x: 100, y: 60 },
      s: { x: 50, y: 60 },
      sw: { x: 0, y: 60 },
      w: { x: 0, y: 30 },
    });
  });

  it('hitResizeHandle находит угол/сторону в пределах маркера и null вне его', () => {
    expect(hitResizeHandle(rect, { x: 0, y: 0 })).toBe('nw');
    expect(hitResizeHandle(rect, { x: 100, y: 60 })).toBe('se');
    expect(hitResizeHandle(rect, { x: 50, y: 0 })).toBe('n');
    expect(hitResizeHandle(rect, { x: 0, y: 30 })).toBe('w');
    expect(hitResizeHandle(rect, { x: 103, y: 30 })).toBe('e');
    expect(hitResizeHandle(rect, { x: 50, y: 30 })).toBeNull();
    // Вне допуска size/2.
    expect(hitResizeHandle(rect, { x: 10, y: 0 })).toBeNull();
    // Увеличенный размер попадания.
    expect(hitResizeHandle(rect, { x: 7, y: 0 }, 16)).toBe('nw');
    expect(hitResizeHandle(rect, { x: 7, y: 0 }, 8)).toBeNull();
    // Несколько маркеров рядом: выбирается ближайший.
    const tiny: Rect = { x: 0, y: 0, w: 6, h: 6 };
    expect(hitResizeHandle(tiny, { x: 6, y: 6 }, 20)).toBe('se');
    expect(hitResizeHandle(tiny, { x: 0, y: 0 }, 20)).toBe('nw');
  });

  it('resizeRect тянет нужные стороны, сохраняя противоположные, и не мутирует rect', () => {
    const r: Rect = { x: 10, y: 20, w: 100, h: 60 };
    const snapshot = { ...r };
    expect(resizeRect(r, 'e', 15, 999)).toEqual({ x: 10, y: 20, w: 115, h: 60 });
    expect(resizeRect(r, 's', 999, 10)).toEqual({ x: 10, y: 20, w: 100, h: 70 });
    // Западная сторона сдвигает левый край и меняет ширину.
    expect(resizeRect(r, 'w', 10, 0)).toEqual({ x: 20, y: 20, w: 90, h: 60 });
    expect(resizeRect(r, 'n', 0, 5)).toEqual({ x: 10, y: 25, w: 100, h: 55 });
    // Углы меняют обе стороны.
    expect(resizeRect(r, 'se', 20, 30)).toEqual({ x: 10, y: 20, w: 120, h: 90 });
    expect(resizeRect(r, 'nw', 10, 10)).toEqual({ x: 20, y: 30, w: 90, h: 50 });
    expect(resizeRect(r, 'ne', 10, 10)).toEqual({ x: 10, y: 30, w: 110, h: 50 });
    expect(resizeRect(r, 'sw', -10, 10)).toEqual({ x: 0, y: 20, w: 110, h: 70 });
    expect(r).toEqual(snapshot);
  });

  it('resizeRect соблюдает minW/minH, не сдвигая противоположный край', () => {
    const r: Rect = { x: 10, y: 20, w: 100, h: 60 };
    const east = resizeRect(r, 'e', -200, 0, { minW: 20 });
    expect(east).toEqual({ x: 10, y: 20, w: 20, h: 60 });
    const west = resizeRect(r, 'w', 500, 0, { minW: 20 });
    expect(west).toEqual({ x: 90, y: 20, w: 20, h: 60 });
    const north = resizeRect(r, 'n', 0, 500, { minH: 15 });
    expect(north).toEqual({ x: 10, y: 65, w: 100, h: 15 });
    const south = resizeRect(r, 's', 0, -500, { minH: 15 });
    expect(south).toEqual({ x: 10, y: 20, w: 100, h: 15 });
    const corner = resizeRect(r, 'nw', 1000, 1000, { minW: 30, minH: 30 });
    expect(corner).toEqual({ x: 80, y: 50, w: 30, h: 30 });
    // Лимит ниже единицы допустим при явном minW:0.
    const zero = resizeRect(r, 'e', -500, 0, { minW: 0 });
    expect(zero.w).toBe(0);
  });

  it('resizeRect keepAspect сохраняет пропорции для углов и сторон', () => {
    const r: Rect = { x: 0, y: 0, w: 100, h: 50 }; // ratio 2
    const corner = resizeRect(r, 'se', 50, 0, { keepAspect: true });
    expect(corner).toEqual({ x: 0, y: 0, w: 150, h: 75 });
    expect(corner.w / corner.h).toBeCloseTo(2, 9);

    // Северо-западный угол: неподвижен правый нижний угол (100, 50).
    const nw = resizeRect(r, 'nw', -50, -25, { keepAspect: true });
    expect(nw.w / nw.h).toBeCloseTo(2, 9);
    expect(nw.x + nw.w).toBeCloseTo(100, 9);
    expect(nw.y + nw.h).toBeCloseTo(50, 9);
    expect(nw.w).toBeCloseTo(150, 9);

    // Боковой маркер 'e': высота меняется симметрично по центру.
    const east = resizeRect(r, 'e', 50, 0, { keepAspect: true });
    expect(east.w / east.h).toBeCloseTo(2, 9);
    expect(east.w).toBeCloseTo(150, 9);
    expect(east.h).toBeCloseTo(75, 9);
    expect(east.y + east.h / 2).toBeCloseTo(25, 9);

    // Вертикальный маркер 's': ширина меняется по центру.
    const south = resizeRect(r, 's', 0, 25, { keepAspect: true });
    expect(south.w / south.h).toBeCloseTo(2, 9);
    expect(south.h).toBeCloseTo(75, 9);
    expect(south.w).toBeCloseTo(150, 9);
    expect(south.x + south.w / 2).toBeCloseTo(50, 9);
    expect(south.y).toBeCloseTo(0, 9);

    // Соблюдение минимумов вместе с пропорциями.
    const clamped = resizeRect(r, 'e', -100, 0, { keepAspect: true, minW: 40, minH: 30 });
    expect(clamped.w / clamped.h).toBeCloseTo(2, 9);
    expect(clamped.w).toBeGreaterThanOrEqual(40);
    expect(clamped.h).toBeGreaterThanOrEqual(30);
    expect(clamped.w).toBeCloseTo(60, 9);
    expect(clamped.h).toBeCloseTo(30, 9);
  });
});
