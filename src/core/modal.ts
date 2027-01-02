/**
 * Общие чистые хелперы для модальных окон: селектор фокусируемых элементов,
 * ARIA-атрибуты диалога (через dialogAria из a11y) и расчёт следующего
 * индекса фокуса по Tab/Shift+Tab (через trapFocusKey из a11y).
 * Без DOM-обращений и побочных эффектов.
 */

import {
  dialogAria,
  normalizeKey,
  trapFocusKey,
  type AriaAttrs,
  type DialogAriaOptions,
} from './a11y';

/** Селектор интерактивных элементов, участвующих в ловушке фокуса модалки. */
export const MODAL_FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** ARIA-атрибуты модального диалога (делегирует в dialogAria, чтобы не дублировать логику). */
export function modalAria(options?: DialogAriaOptions | string | null): AriaAttrs {
  return dialogAria(options);
}

/** Является ли клавиша Tab (с учётом алиасов и объекта события). */
export function isTabKey(key: unknown): boolean {
  return normalizeKey(key) === 'Tab';
}

/**
 * Следующий индекс фокуса внутри модального окна при Tab/Shift+Tab.
 * Возвращает -1 для остальных клавиш и пустого списка.
 */
export function modalTrapIndex(
  key: unknown,
  current: number,
  count: number,
  shift = false,
): number {
  if (!Number.isFinite(count) || count <= 0) return -1;
  if (!isTabKey(key)) return -1;
  const total = Math.trunc(count);
  const indices: number[] = [];
  for (let i = 0; i < total; i++) indices.push(i);
  return trapFocusKey(key, current, indices, { shift, loop: true });
}
