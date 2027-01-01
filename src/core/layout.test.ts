import { describe, expect, it } from 'vitest';
import {
  RESIZE_STEP,
  SIDEBAR_COMPACT_THRESHOLD,
  applyLayoutCssVars,
  clampCollapsedWidth,
  clampDockWidth,
  clampSidebarWidth,
  clampWidth,
  isCompactSidebarWidth,
  resizeWidthFromPointer,
  stepWidth,
} from './layout';
import {
  DOCK_WIDTH_DEFAULT,
  DOCK_WIDTH_MAX,
  DOCK_WIDTH_MIN,
  SIDEBAR_COLLAPSED_WIDTH_DEFAULT,
  SIDEBAR_COLLAPSED_WIDTH_MAX,
  SIDEBAR_COLLAPSED_WIDTH_MIN,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  defaultLayout,
} from './settings';

describe('layout: ограничения ширин', () => {
  it('clampWidth ограничивает диапазон и откатывается на fallback', () => {
    expect(clampWidth(300, 200, 480, 280)).toBe(300);
    expect(clampWidth(10, 200, 480, 280)).toBe(200);
    expect(clampWidth(9999, 200, 480, 280)).toBe(480);
    expect(clampWidth('300', 200, 480, 280)).toBe(280);
    expect(clampWidth(Number.NaN, 200, 480, 280)).toBe(280);
    expect(clampWidth(300.6, 200, 480, 280)).toBe(301);
  });

  it('clampSidebarWidth / clampDockWidth / clampCollapsedWidth', () => {
    expect(clampSidebarWidth(undefined)).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(clampSidebarWidth(50)).toBe(SIDEBAR_WIDTH_MIN);
    expect(clampSidebarWidth(9999)).toBe(SIDEBAR_WIDTH_MAX);

    expect(clampDockWidth(undefined)).toBe(DOCK_WIDTH_DEFAULT);
    expect(clampDockWidth(10)).toBe(DOCK_WIDTH_MIN);
    expect(clampDockWidth(9999)).toBe(DOCK_WIDTH_MAX);

    expect(clampCollapsedWidth(undefined)).toBe(SIDEBAR_COLLAPSED_WIDTH_DEFAULT);
    expect(clampCollapsedWidth(1)).toBe(SIDEBAR_COLLAPSED_WIDTH_MIN);
    expect(clampCollapsedWidth(999)).toBe(SIDEBAR_COLLAPSED_WIDTH_MAX);
  });

  it('stepWidth прибавляет delta и не выходит за границы', () => {
    expect(stepWidth(280, RESIZE_STEP, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX)).toBe(296);
    expect(stepWidth(280, -RESIZE_STEP, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX)).toBe(264);
    expect(stepWidth(SIDEBAR_WIDTH_MAX, RESIZE_STEP, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX)).toBe(
      SIDEBAR_WIDTH_MAX,
    );
    expect(stepWidth(SIDEBAR_WIDTH_MIN, -RESIZE_STEP, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX)).toBe(
      SIDEBAR_WIDTH_MIN,
    );
    expect(stepWidth(300, Number.NaN, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX)).toBe(300);
  });
});

describe('layout: перетаскивание ручки', () => {
  it('левая панель (edge=right): движение вправо увеличивает ширину', () => {
    expect(
      resizeWidthFromPointer(280, 100, 140, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    ).toBe(320);
    expect(
      resizeWidthFromPointer(280, 100, 60, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    ).toBe(240);
  });

  it('правая панель (edge=left): движение влево увеличивает ширину', () => {
    expect(resizeWidthFromPointer(340, 500, 460, 'left', DOCK_WIDTH_MIN, DOCK_WIDTH_MAX)).toBe(
      380,
    );
    expect(resizeWidthFromPointer(340, 500, 560, 'left', DOCK_WIDTH_MIN, DOCK_WIDTH_MAX)).toBe(
      280,
    );
  });

  it('перетаскивание не выходит за min/max и не ломается на шуме', () => {
    expect(
      resizeWidthFromPointer(280, 100, 9000, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    ).toBe(SIDEBAR_WIDTH_MAX);
    expect(
      resizeWidthFromPointer(280, 100, -9000, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    ).toBe(SIDEBAR_WIDTH_MIN);
    expect(
      resizeWidthFromPointer(280, 100, Number.NaN, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    ).toBe(280);
    expect(
      resizeWidthFromPointer(Number.NaN, 100, 120, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
    ).toBe(220);
    expect(
      resizeWidthFromPointer(Number.NaN, 100, 120, 'right', SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX, 280),
    ).toBe(300);
  });
});

describe('layout: компактный режим и CSS-переменные', () => {
  it('isCompactSidebarWidth срабатывает ниже порога', () => {
    expect(isCompactSidebarWidth(SIDEBAR_COMPACT_THRESHOLD - 1)).toBe(true);
    expect(isCompactSidebarWidth(SIDEBAR_COMPACT_THRESHOLD)).toBe(false);
    expect(isCompactSidebarWidth(280)).toBe(false);
  });

  it('applyLayoutCssVars пишет CSS-переменные и dataset, не мутируя объект', () => {
    const vars: Record<string, string> = {};
    const root = {
      style: {
        setProperty: (name: string, value: string) => {
          vars[name] = value;
        },
      },
      dataset: {} as Record<string, string | undefined>,
    };
    const layout = { ...defaultLayout(), sidebarWidth: 360, dockWidth: 420 };
    applyLayoutCssVars(root, layout);
    expect(vars['--sidebar-width']).toBe('360px');
    expect(vars['--dock-width']).toBe('420px');
    expect(vars['--sidebar-collapsed-width']).toBe('56px');
    expect(root.dataset.sidebarWidth).toBe('360');
    expect(root.dataset.dockWidth).toBe('420');
    expect(layout.sidebarWidth).toBe(360);
    // null-корень не должен падать
    expect(() => applyLayoutCssVars(null, layout)).not.toThrow();
  });
});