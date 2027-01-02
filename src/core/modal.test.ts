import { describe, expect, it } from 'vitest';
import { MODAL_FOCUSABLE_SELECTOR, isTabKey, modalAria, modalTrapIndex } from './modal';

describe('modal: селектор фокусируемых элементов', () => {
  it('включает интерактивные элементы и исключает отключённые и tabindex=-1', () => {
    expect(MODAL_FOCUSABLE_SELECTOR).toContain('button:not(:disabled)');
    expect(MODAL_FOCUSABLE_SELECTOR).toContain('[href]');
    expect(MODAL_FOCUSABLE_SELECTOR).toContain('input:not(:disabled)');
    expect(MODAL_FOCUSABLE_SELECTOR).toContain('select:not(:disabled)');
    expect(MODAL_FOCUSABLE_SELECTOR).toContain('textarea:not(:disabled)');
    expect(MODAL_FOCUSABLE_SELECTOR).toContain('[tabindex]:not([tabindex="-1"])');
  });
});

describe('modal: ARIA-атрибуты', () => {
  it('по умолчанию задаёт role=dialog и aria-modal=true', () => {
    expect(modalAria()).toEqual({ role: 'dialog', 'aria-modal': true });
    expect(modalAria(null)).toEqual({ role: 'dialog', 'aria-modal': true });
    expect(modalAria(undefined)).toEqual({ role: 'dialog', 'aria-modal': true });
  });

  it('строка трактуется как aria-label', () => {
    expect(modalAria('Настройки')).toEqual({
      role: 'dialog',
      'aria-modal': true,
      'aria-label': 'Настройки',
    });
    expect(modalAria('  Настройки  ')).toEqual({
      role: 'dialog',
      'aria-modal': true,
      'aria-label': 'Настройки',
    });
  });

  it('переносит label, labelledBy, describedBy, modal и id', () => {
    expect(
      modalAria({
        label: '  Удалить  ',
        labelledBy: ' title-id ',
        describedBy: ' desc-id ',
        modal: false,
        id: ' dlg ',
      }),
    ).toEqual({
      role: 'dialog',
      'aria-modal': false,
      'aria-label': 'Удалить',
      'aria-labelledby': 'title-id',
      'aria-describedby': 'desc-id',
      id: 'dlg',
    });
  });

  it('игнорирует пустые строки и мусорные значения', () => {
    expect(modalAria({ label: '   ', labelledBy: '', describedBy: '  ', id: '' })).toEqual({
      role: 'dialog',
      'aria-modal': true,
    });
    expect(modalAria(42 as unknown as string)).toEqual({ role: 'dialog', 'aria-modal': true });
    expect(modalAria([] as unknown as string)).toEqual({ role: 'dialog', 'aria-modal': true });
    expect(modalAria({ label: 123 as unknown as string })).toEqual({
      role: 'dialog',
      'aria-modal': true,
    });
    expect(modalAria({ modal: 'yes' as unknown as boolean })).toEqual({
      role: 'dialog',
      'aria-modal': true,
    });
  });
});

describe('modal: isTabKey', () => {
  it('распознаёт Tab в разных регистрах, с пробелами и из объекта события', () => {
    expect(isTabKey('Tab')).toBe(true);
    expect(isTabKey('tab')).toBe(true);
    expect(isTabKey('TAB')).toBe(true);
    expect(isTabKey('  Tab  ')).toBe(true);
    expect(isTabKey({ key: 'Tab' })).toBe(true);
    expect(isTabKey({ key: 'tab' })).toBe(true);
    expect(isTabKey({ code: 'Tab' })).toBe(true);
  });

  it('возвращает false для других клавиш и мусора', () => {
    for (const value of ['Enter', 'Escape', 'Esc', 't', '', ' ', null, undefined, 42, {}, []]) {
      expect(isTabKey(value), String(value)).toBe(false);
    }
  });
});

describe('modal: modalTrapIndex', () => {
  it('для не-Tab клавиш и пустого списка возвращает -1', () => {
    expect(modalTrapIndex('Enter', 0, 3)).toBe(-1);
    expect(modalTrapIndex('Escape', 0, 3)).toBe(-1);
    expect(modalTrapIndex(null, 0, 3)).toBe(-1);
    expect(modalTrapIndex('Tab', 0, 0)).toBe(-1);
    expect(modalTrapIndex('Tab', 0, -2)).toBe(-1);
    expect(modalTrapIndex('Tab', 0, Number.NaN)).toBe(-1);
    expect(modalTrapIndex('Tab', 0, Number.POSITIVE_INFINITY)).toBe(-1);
  });

  it('Tab движется вперёд и замыкает фокус по кругу', () => {
    expect(modalTrapIndex('Tab', 0, 3)).toBe(1);
    expect(modalTrapIndex('Tab', 1, 3)).toBe(2);
    expect(modalTrapIndex('Tab', 2, 3)).toBe(0);
    expect(modalTrapIndex({ key: 'Tab' }, 0, 2)).toBe(1);
  });

  it('Shift+Tab движется назад и замыкает фокус по кругу', () => {
    expect(modalTrapIndex('Tab', 0, 3, true)).toBe(2);
    expect(modalTrapIndex('Tab', 1, 3, true)).toBe(0);
    expect(modalTrapIndex('Tab', 2, 3, true)).toBe(1);
    expect(modalTrapIndex('tab', 0, 1, true)).toBe(0);
  });

  it('дробный count усекается до целого', () => {
    expect(modalTrapIndex('Tab', 0, 2.9)).toBe(1);
    expect(modalTrapIndex('Tab', 1, 2.9)).toBe(0);
    expect(modalTrapIndex('Tab', 0, 2.9, true)).toBe(1);
  });

  it('текущий индекс вне списка попадает на первый/последний элемент', () => {
    expect(modalTrapIndex('Tab', 99, 3)).toBe(0);
    expect(modalTrapIndex('Tab', -5, 3)).toBe(0);
    expect(modalTrapIndex('Tab', 99, 3, true)).toBe(2);
    expect(modalTrapIndex('Tab', -5, 3, true)).toBe(2);
  });

  it('один элемент остаётся на нулевом индексе при любом направлении', () => {
    expect(modalTrapIndex('Tab', 0, 1)).toBe(0);
    expect(modalTrapIndex('Tab', 0, 1, true)).toBe(0);
  });
});
