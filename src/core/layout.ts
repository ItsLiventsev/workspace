/**
 * Геометрия панелей (левое меню и правая панель-док): ограничения ширин,
 * перетаскивание и клавиатурные шаги. Модуль без DOM-зависимостей.
 */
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
  type LayoutSettings,
} from './settings';

/** Шаг изменения ширины с клавиатуры/командами палитры. */
export const RESIZE_STEP = 16;
/** Порог, ниже которого левая панель визуально считается компактной (только иконки). */
export const SIDEBAR_COMPACT_THRESHOLD = 180;

export type ResizeEdge = 'left' | 'right';

/** Ограничивает число диапазоном [min, max]; нечисловое значение заменяет fallback. */
export function clampWidth(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function clampSidebarWidth(value: unknown, fallback = SIDEBAR_WIDTH_DEFAULT): number {
  return clampWidth(value, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX, fallback);
}

export function clampDockWidth(value: unknown, fallback = DOCK_WIDTH_DEFAULT): number {
  return clampWidth(value, DOCK_WIDTH_MIN, DOCK_WIDTH_MAX, fallback);
}

export function clampCollapsedWidth(
  value: unknown,
  fallback = SIDEBAR_COLLAPSED_WIDTH_DEFAULT,
): number {
  return clampWidth(
    value,
    SIDEBAR_COLLAPSED_WIDTH_MIN,
    SIDEBAR_COLLAPSED_WIDTH_MAX,
    fallback,
  );
}

/** Шаг изменения ширины на delta с ограничением диапазона. */
export function stepWidth(
  current: number,
  delta: number,
  min: number,
  max: number,
  fallback = min,
): number {
  const base = clampWidth(current, min, max, fallback);
  const d = typeof delta === 'number' && Number.isFinite(delta) ? delta : 0;
  return clampWidth(base + d, min, max, base);
}

/**
 * Новая ширина при перетаскивании ручки.
 * - edge='right' (левая панель): движение вправо (currentX > startX) увеличивает ширину;
 * - edge='left' (правая панель): движение влево (currentX < startX) увеличивает ширину.
 */
export function resizeWidthFromPointer(
  startWidth: number,
  startX: number,
  currentX: number,
  edge: ResizeEdge,
  min: number,
  max: number,
  fallback = min,
): number {
  const start = clampWidth(startWidth, min, max, fallback);
  const dx = (typeof currentX === 'number' ? currentX : startX) - startX;
  const raw = edge === 'right' ? start + dx : start - dx;
  return clampWidth(raw, min, max, start);
}

/** Визуальный компактный режим левой панели (иконки без подписей). */
export function isCompactSidebarWidth(width: number): boolean {
  return width < SIDEBAR_COMPACT_THRESHOLD;
}

/** Минимальный интерфейс корня со стилями (для setProperty). */
export interface LayoutStyleRoot {
  style: { setProperty(name: string, value: string): void };
  dataset?: Record<string, string | undefined>;
}

const LAYOUT_VAR_NAMES = [
  '--sidebar-width',
  '--dock-width',
  '--sidebar-collapsed-width',
] as const;

/** Записывает CSS-переменные раскладки в корень (обычно элемент .app). */
export function applyLayoutCssVars(root: LayoutStyleRoot | null | undefined, layout: LayoutSettings): void {
  if (!root) return;
  const sidebar = clampSidebarWidth(layout.sidebarWidth);
  const dock = clampDockWidth(layout.dockWidth);
  const collapsed = clampCollapsedWidth(layout.sidebarCollapsedWidth);
  root.style.setProperty('--sidebar-width', `${sidebar}px`);
  root.style.setProperty('--dock-width', `${dock}px`);
  root.style.setProperty('--sidebar-collapsed-width', `${collapsed}px`);
  if (root.dataset) {
    root.dataset.sidebarWidth = String(sidebar);
    root.dataset.dockWidth = String(dock);
  }
}

/** Имена CSS-переменных раскладки (для тестов и очистки). */
export const LAYOUT_CSS_VARS = LAYOUT_VAR_NAMES;