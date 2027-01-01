import { describe, expect, it } from 'vitest';
import {
  diffChunks,
  diffLines,
  diffStats,
  diffSummary,
  escapeDiffHtml,
  renderDiffHtml,
  splitLines,
  type DiffLine,
} from './diff';

/** Восстанавливает текст «после» из операций same и add. */
function applyToAfter(diff: DiffLine[]): string {
  return diff
    .filter((line) => line.op !== 'del')
    .map((line) => line.text)
    .join('\n');
}

/** Восстанавливает исходный текст «до» из операций same и del. */
function applyToBefore(diff: DiffLine[]): string {
  return diff
    .filter((line) => line.op !== 'add')
    .map((line) => line.text)
    .join('\n');
}

describe('splitLines', () => {
  it('разбивает по \\n и отбрасывает завершающую пустую строку', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\nb')).toEqual(['a', 'b']);
    expect(splitLines('одна строка')).toEqual(['одна строка']);
  });

  it('возвращает пустой массив для пустого текста', () => {
    expect(splitLines('')).toEqual([]);
  });

  it('поддерживает CRLF и сохраняет внутренние пустые строки', () => {
    expect(splitLines('a\r\nb\r\n')).toEqual(['a', 'b']);
    expect(splitLines('a\n\nb\n')).toEqual(['a', '', 'b']);
    expect(splitLines('a\n\n')).toEqual(['a', '']);
  });
});

describe('diffLines', () => {
  it('идентичный текст даёт только same', () => {
    const diff = diffLines('a\nb\nc', 'a\nb\nc');
    expect(diff).toEqual([
      { op: 'same', text: 'a' },
      { op: 'same', text: 'b' },
      { op: 'same', text: 'c' },
    ]);
  });

  it('чистое добавление', () => {
    const diff = diffLines('a\nb', 'a\nx\nb');
    expect(diffStats(diff)).toEqual({ added: 1, removed: 0, same: 2 });
    expect(diff.filter((l) => l.op === 'add').map((l) => l.text)).toEqual(['x']);
    expect(applyToAfter(diff)).toBe('a\nx\nb');
    expect(applyToBefore(diff)).toBe('a\nb');
  });

  it('чистое удаление', () => {
    const diff = diffLines('a\nx\nb', 'a\nb');
    expect(diffStats(diff)).toEqual({ added: 0, removed: 1, same: 2 });
    expect(diff.filter((l) => l.op === 'del').map((l) => l.text)).toEqual(['x']);
    expect(applyToAfter(diff)).toBe('a\nb');
    expect(applyToBefore(diff)).toBe('a\nx\nb');
  });

  it('смешанная правка: замена строки даёт del и add', () => {
    const before = 'a\nстарая\nc';
    const after = 'a\nновая\nc';
    const diff = diffLines(before, after);
    expect(diffStats(diff)).toEqual({ added: 1, removed: 1, same: 2 });
    const delIndex = diff.findIndex((l) => l.op === 'del');
    const addIndex = diff.findIndex((l) => l.op === 'add');
    expect(delIndex).toBeGreaterThanOrEqual(0);
    expect(addIndex).toBeGreaterThan(delIndex);
    expect(applyToAfter(diff)).toBe(after);
    expect(applyToBefore(diff)).toBe(before);
  });

  it('сложная правка восстанавливает оба текста', () => {
    const before = 'один\nдва\nтри\nчетыре\nпять';
    const after = 'ноль\nодин\nтри\nчетыре с половиной\nпять\nшесть';
    const diff = diffLines(before, after);
    expect(applyToAfter(diff)).toBe(after);
    expect(applyToBefore(diff)).toBe(before);
    const stats = diffStats(diff);
    expect(stats.same + stats.added).toBe(splitLines(after).length);
    expect(stats.same + stats.removed).toBe(splitLines(before).length);
  });

  it('пустой before и пустой after', () => {
    expect(diffLines('', '')).toEqual([]);
    expect(diffLines('', 'a\nb')).toEqual([
      { op: 'add', text: 'a' },
      { op: 'add', text: 'b' },
    ]);
    expect(diffLines('a\nb', '')).toEqual([
      { op: 'del', text: 'a' },
      { op: 'del', text: 'b' },
    ]);
  });

  it('корректно обрабатывает CRLF', () => {
    const diff = diffLines('a\r\nb\r\nc', 'a\nb\nc\n');
    expect(diffStats(diff)).toEqual({ added: 0, removed: 0, same: 3 });
  });

  it('для длинных входов срабатывает обрезка без полной матрицы LCS', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `строка ${i}`);
    const text = lines.join('\n');
    const diff = diffLines(text, text);
    expect(diff).toHaveLength(2000);
    expect(diff.every((l) => l.op === 'same')).toBe(true);
    expect(diffStats(diff)).toEqual({ added: 0, removed: 0, same: 2000 });
  });

  it('в длинном fallback-режиме изменения в середине обрамлены общим префиксом и суффиксом', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `строка ${i}`);
    const changed = lines.slice();
    changed[1000] = 'изменённая строка';
    const diff = diffLines(lines.join('\n'), changed.join('\n'));
    expect(diffStats(diff)).toEqual({ added: 1, removed: 1, same: 1999 });
    expect(applyToAfter(diff)).toBe(changed.join('\n'));
    expect(applyToBefore(diff)).toBe(lines.join('\n'));
  });
});

describe('diffStats', () => {
  it('подсчитывает операции', () => {
    expect(
      diffStats([
        { op: 'same', text: 'a' },
        { op: 'del', text: 'b' },
        { op: 'add', text: 'c' },
        { op: 'add', text: 'd' },
        { op: 'same', text: 'e' },
      ]),
    ).toEqual({ added: 2, removed: 1, same: 2 });
    expect(diffStats([])).toEqual({ added: 0, removed: 0, same: 0 });
  });
});

describe('diffChunks', () => {
  it('группирует подряд идущие строки с одинаковой операцией', () => {
    const chunks = diffChunks([
      { op: 'same', text: 'a' },
      { op: 'same', text: 'b' },
      { op: 'del', text: 'c' },
      { op: 'add', text: 'd' },
      { op: 'add', text: 'e' },
    ]);
    expect(chunks).toEqual([
      { op: 'same', lines: ['a', 'b'] },
      { op: 'del', lines: ['c'] },
      { op: 'add', lines: ['d', 'e'] },
    ]);
  });

  it('возвращает пустой массив для пустого diff', () => {
    expect(diffChunks([])).toEqual([]);
  });
});

describe('escapeDiffHtml', () => {
  it('экранирует &, <, > и двойную кавычку', () => {
    expect(escapeDiffHtml('<script>alert("x") & co</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;) &amp; co&lt;/script&gt;',
    );
  });
});

describe('renderDiffHtml', () => {
  it('рендерит классы, маркеры и экранирует текст', () => {
    const html = renderDiffHtml([
      { op: 'same', text: 'обычный <текст>' },
      { op: 'add', text: 'новая "строка"' },
      { op: 'del', text: 'старая & строка' },
    ]);
    expect(html).toContain('<div class="diff__line diff__line--same"><span class="diff__sign"> </span><span class="diff__text">обычный &lt;текст&gt;</span></div>');
    expect(html).toContain('<div class="diff__line diff__line--add"><span class="diff__sign">+</span><span class="diff__text">новая &quot;строка&quot;</span></div>');
    expect(html).toContain('<div class="diff__line diff__line--del"><span class="diff__sign">\u2212</span><span class="diff__text">старая &amp; строка</span></div>');
    expect(html).not.toContain('<текст>');
    expect(html).not.toContain('<script');
  });

  it('рендерит пустую строку как видимую', () => {
    const html = renderDiffHtml([{ op: 'same', text: '' }]);
    expect(html).toBe('<div class="diff__line diff__line--same"><span class="diff__sign"> </span><span class="diff__text">&nbsp;</span></div>');
  });

  it('возвращает пустую строку для пустого diff', () => {
    expect(renderDiffHtml([])).toBe('');
  });
});

describe('diffSummary', () => {
  it('сообщает об отсутствии изменений', () => {
    expect(diffSummary([])).toBe('Без изменений');
    expect(diffSummary([{ op: 'same', text: 'a' }])).toBe('Без изменений');
  });

  it('показывает добавленные и удалённые строки', () => {
    const diff = diffLines('a\nb', 'a\nc\nd');
    expect(diffSummary(diff)).toBe('Добавлено: 2, удалено: 1');
    expect(diffSummary([{ op: 'add', text: 'x' }])).toBe('Добавлено: 1, удалено: 0');
    expect(diffSummary([{ op: 'del', text: 'x' }])).toBe('Добавлено: 0, удалено: 1');
  });
});
