import { describe, expect, it } from 'vitest';
import { CODE_INDENT, CODE_PAIRS, codeKeyEdit } from './codeKeyEdit';

const base = {
  shift: false,
  ctrl: false,
  meta: false,
  alt: false,
};

describe('codeKeyEdit', () => {
  it('вставляет два пробела по Tab и сдвигает курсор', () => {
    const res = codeKeyEdit({ ...base, key: 'Tab', text: 'abc', start: 1, end: 1 });
    expect(res).toEqual({ kind: 'edit', text: `a${CODE_INDENT}bc`, caret: 3 });
  });

  it('убирает до двух пробелов в начале строк по Shift+Tab', () => {
    const res = codeKeyEdit({
      ...base,
      shift: true,
      key: 'Tab',
      text: '  a\n    b',
      start: 0,
      end: 7,
    });
    expect(res).toEqual({ kind: 'edit', text: 'a\n  b', caret: 0 });
  });

  it('возвращает none для Shift+Tab без отступов', () => {
    const res = codeKeyEdit({
      ...base,
      shift: true,
      key: 'Tab',
      text: 'abc',
      start: 0,
      end: 0,
    });
    expect(res).toEqual({ kind: 'none' });
  });

  it('продолжает отступ и комментарий // по Enter', () => {
    const res = codeKeyEdit({ ...base, key: 'Enter', text: '  // note', start: 9, end: 9 });
    expect(res).toEqual({
      kind: 'edit',
      text: '  // note\n  // ',
      caret: 15,
    });
    const indented = codeKeyEdit({ ...base, key: 'Enter', text: '  if (x) {', start: 10, end: 10 });
    expect(indented).toEqual({
      kind: 'edit',
      text: `  if (x) {\n    `,
      caret: 15,
    });
  });

  it('ставит автопару для кавычек и скобок', () => {
    const quote = codeKeyEdit({ ...base, key: '"', text: '', start: 0, end: 0 });
    expect(quote).toEqual({ kind: 'edit', text: '""', caret: 1 });
    const paren = codeKeyEdit({ ...base, key: '(', text: 'x', start: 1, end: 1 });
    expect(paren).toEqual({ kind: 'edit', text: 'x()', caret: 2 });
    expect(CODE_PAIRS['(']).toBe(')');
  });

  it('оборачивает выделение в пару', () => {
    const res = codeKeyEdit({ ...base, key: '(', text: 'abc', start: 1, end: 2 });
    expect(res).toEqual({ kind: 'edit', text: 'a(b)c', caret: 4 });
  });

  it('перешагивает уже стоящую закрывающую кавычку и скобку', () => {
    const quote = codeKeyEdit({ ...base, key: '"', text: '""', start: 1, end: 1 });
    expect(quote).toEqual({ kind: 'move', caret: 2 });
    const close = codeKeyEdit({ ...base, key: ')', text: '()', start: 1, end: 1 });
    expect(close).toEqual({ kind: 'move', caret: 2 });
  });

  it('удаляет пустую пару по Backspace', () => {
    const res = codeKeyEdit({ ...base, key: 'Backspace', text: '()', start: 1, end: 1 });
    expect(res).toEqual({ kind: 'edit', text: '', caret: 0 });
  });

  it('не перехватывает клавиши с модификаторами и композицией', () => {
    expect(codeKeyEdit({ ...base, ctrl: true, key: 'Tab', text: 'a', start: 0, end: 0 })).toBeNull();
    expect(
      codeKeyEdit({ ...base, composing: true, key: 'Tab', text: 'a', start: 0, end: 0 }),
    ).toBeNull();
    expect(codeKeyEdit({ ...base, key: 'a', text: 'a', start: 0, end: 0 })).toBeNull();
  });
});
