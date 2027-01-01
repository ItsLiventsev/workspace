import { describe, expect, it } from 'vitest';
import {
  addColumn,
  addRow,
  copyRange,
  cycleAlign,
  fillRange,
  filterRowIndices,
  filterRows,
  normalizeRange,
  parseClipboardTable,
  pasteMatrix,
  rangeCells,
  removeColumn,
  removeRow,
  serializeTable,
  setAlign,
  setCell,
  setColType,
  setColWidth,
  setSummary,
  sortRowIndices,
  summaryValue,
  tableModel,
  visibleRowIndices,
  visibleRows,
} from './table';

const SAMPLE = ['| Имя | Балл |', '| :--- | ---: |', '| Анна | 10 |', '| Борис | 2 |'].join('\n');

describe('table: парсинг и сериализация', () => {
  it('tableModel читает шапку, выравнивания и строки', () => {
    const m = tableModel(SAMPLE);
    expect(m.header).toEqual(['Имя', 'Балл']);
    expect(m.align).toEqual(['left', 'right']);
    expect(m.rows).toEqual([['Анна', '10'], ['Борис', '2']]);
  });

  it('пустой текст даёт таблицу по умолчанию', () => {
    const m = tableModel('');
    expect(m.header).toHaveLength(2);
    expect(m.rows).toHaveLength(1);
  });

  it('serializeTable → tableModel без потерь', () => {
    const m = tableModel(SAMPLE);
    const back = tableModel(serializeTable(m));
    expect(back).toEqual(m);
  });

  it('выравнивания кодируются в разделитель', () => {
    let m = tableModel(SAMPLE);
    m = setAlign(m, 0, 'center');
    m = setAlign(m, 1, '');
    const md = serializeTable(m);
    expect(md.split('\n')[1]).toBe('| :---: | --- |');
    expect(tableModel(md).align).toEqual(['center', '']);
  });
});

describe('table: операции со строками и столбцами', () => {
  it('setCell меняет шапку (row=-1) и обычные ячейки', () => {
    let m = setCell(tableModel(SAMPLE), -1, 0, 'Студент');
    m = setCell(m, 1, 1, '3');
    expect(m.header[0]).toBe('Студент');
    expect(m.rows[1][1]).toBe('3');
  });

  it('addRow / removeRow', () => {
    let m = addRow(tableModel(SAMPLE));
    expect(m.rows).toHaveLength(3);
    expect(m.rows[2]).toEqual(['', '']);
    m = removeRow(m, 0);
    expect(m.rows).toHaveLength(2);
    expect(m.rows[0]).toEqual(['Борис', '2']);
    expect(removeRow(m, 99)).toBe(m);
  });

  it('addColumn добавляет столбец во все строки и выравнивания', () => {
    const m = addColumn(tableModel(SAMPLE));
    expect(m.header).toHaveLength(3);
    expect(m.rows[0]).toHaveLength(3);
    expect(m.align).toHaveLength(3);
    expect(m.rows[1][2]).toBe('');
  });

  it('removeColumn удаляет столбец и не трогает последний', () => {
    const m = removeColumn(tableModel(SAMPLE), 0);
    expect(m.header).toEqual(['Балл']);
    expect(m.rows).toEqual([['10'], ['2']]);
    let one = m;
    one = removeColumn(one, 0);
    expect(one.header).toEqual(['Балл']);
  });

  it('cycleAlign идёт по кругу', () => {
    expect(cycleAlign('')).toBe('left');
    expect(cycleAlign('left')).toBe('center');
    expect(cycleAlign('center')).toBe('right');
    expect(cycleAlign('right')).toBe('');
  });
});

describe('table: фильтры и сортировка', () => {
  it('filterRowIndices фильтрует по подстроке во всех активных столбцах', () => {
    const m = tableModel(SAMPLE);
    expect(filterRowIndices(m, { 0: 'ан' })).toEqual([0]);
    expect(filterRowIndices(m, { 0: 'а' })).toEqual([0]);
    expect(filterRowIndices(m, { 0: 'а', 1: '2' })).toEqual([]);
    expect(filterRowIndices(m, {})).toEqual([0, 1]);
  });

  it('sortRowIndices: числа сортируются как числа', () => {
    const m = tableModel(SAMPLE);
    expect(sortRowIndices(m, 1, 'asc')).toEqual([1, 0]);
    expect(sortRowIndices(m, 1, 'desc')).toEqual([0, 1]);
    expect(sortRowIndices(m, 0, 'asc')).toEqual([0, 1]); // Анна, Борис
  });

  it('visibleRowIndices сочетает фильтр и сортировку', () => {
    const m = tableModel('| Имя | Балл |\n| --- | --- |\n| Анна | 10 |\n| Алекс | 5 |\n| Борис | 2 |');
    expect(visibleRowIndices(m, { 0: 'а' }, { col: 1, dir: 'desc' })).toEqual([0, 1]);
    expect(visibleRowIndices(m, { 0: 'а' }, { col: 1, dir: 'asc' })).toEqual([1, 0]);
  });
});

const GRADES = [
  '| Имя | Балл | Дата | Сдано |',
  '| --- | --- | --- | --- |',
  '| Анна | 10 | 2027-01-05 | true |',
  '| Борис | 2 | 2026-12-20 | |',
  '| Вера | 7,5 | 2027-01-02 | false |',
].join('\n');

describe('table v2: метаданные (ширины, типы, итоги)', () => {
  it('умолчания не пишутся в markdown, изменённые — пишутся и читаются обратно', () => {
    let m = tableModel(SAMPLE);
    expect(serializeTable(m)).not.toContain('itsnotes-table');
    m = setColWidth(m, 0, 180);
    m = setColType(m, 1, 'number');
    m = setSummary(m, 1, 'sum');
    const md = serializeTable(m);
    expect(md).toContain('<!-- itsnotes-table ');
    const back = tableModel(md);
    expect(back.meta?.widths).toEqual([180, 0]);
    expect(back.meta?.types).toEqual(['text', 'number']);
    expect(back.meta?.summary).toEqual(['', 'sum']);
    expect(back.header).toEqual(m.header);
    expect(back.rows).toEqual(m.rows);
  });

  it('ширина ограничивается диапазоном, addColumn расширяет метаданные', () => {
    let m = setColWidth(tableModel(SAMPLE), 0, 10);
    expect(m.meta?.widths?.[0]).toBe(48);
    m = setColWidth(m, 0, 100000);
    expect(m.meta?.widths?.[0]).toBe(800);
    const added = addColumn(m);
    expect(added.meta?.widths).toHaveLength(3);
    expect(added.meta?.types).toHaveLength(3);
    expect(added.meta?.summary).toHaveLength(3);
    const removed = removeColumn(added, 0);
    expect(removed.meta?.widths).toEqual([0, 0]);
  });

  it('битые метаданные безопасно игнорируются', () => {
    const md = `${SAMPLE}\n<!-- itsnotes-table {не json} -->`;
    const m = tableModel(md);
    expect(m.meta?.widths).toEqual([0, 0]);
    expect(m.meta?.types).toEqual(['text', 'text']);
  });
});

describe('table v2: итоговая строка', () => {
  const m = tableModel(GRADES);

  it('sum / avg / min / max понимают числа с запятой и пробелами', () => {
    expect(summaryValue(m, 1, 'sum')).toBe('19,5');
    expect(summaryValue(m, 1, 'avg')).toBe('6,5');
    expect(summaryValue(m, 1, 'min')).toBe('2');
    expect(summaryValue(m, 1, 'max')).toBe('10');
  });

  it('count считает непустые ячейки, пустая функция — пустая строка', () => {
    expect(summaryValue(m, 3, 'count')).toBe('2');
    expect(summaryValue(m, 1, 'count')).toBe('3');
    expect(summaryValue(m, 1, '')).toBe('');
  });

  it('итог учитывает переданные индексы строк (отфильтрованные)', () => {
    expect(summaryValue(m, 1, 'sum', [0, 2])).toBe('17,5');
    expect(summaryValue(m, 1, 'count', [0])).toBe('1');
  });

  it('колонка без чисел даёт пустой итог', () => {
    expect(summaryValue(m, 0, 'sum')).toBe('');
    expect(summaryValue(m, 0, 'count')).toBe('3');
  });
});

describe('table v2: расширенные фильтры (операторы, И/ИЛИ)', () => {
  const m = tableModel(GRADES);

  it('contains / notContains / equals / notEquals', () => {
    expect(filterRows(m, [{ col: 0, op: 'contains', value: 'ан' }], 'and')).toEqual([0]);
    expect(filterRows(m, [{ col: 0, op: 'notContains', value: 'а' }], 'and')).toEqual([1]);
    expect(filterRows(m, [{ col: 0, op: 'notContains', value: 'ан' }], 'and')).toEqual([1, 2]);
    expect(filterRows(m, [{ col: 0, op: 'equals', value: 'Борис' }], 'and')).toEqual([1]);
    expect(filterRows(m, [{ col: 0, op: 'notEquals', value: 'Борис' }], 'and')).toEqual([0, 2]);
  });

  it('числовые сравнения gt/gte/lt/lte понимают запятую и текст', () => {
    expect(filterRows(m, [{ col: 1, op: 'gt', value: '7' }], 'and')).toEqual([0, 2]);
    expect(filterRows(m, [{ col: 1, op: 'gte', value: '7,5' }], 'and')).toEqual([0, 2]);
    expect(filterRows(m, [{ col: 1, op: 'lt', value: '5' }], 'and')).toEqual([1]);
    expect(filterRows(m, [{ col: 1, op: 'lte', value: '2' }], 'and')).toEqual([1]);
  });

  it('сравнение дат (ISO) и пусто/не пусто', () => {
    expect(filterRows(m, [{ col: 2, op: 'gte', value: '2027-01-01' }], 'and')).toEqual([0, 2]);
    expect(filterRows(m, [{ col: 3, op: 'empty', value: '' }], 'and')).toEqual([1]);
    expect(filterRows(m, [{ col: 3, op: 'notEmpty', value: '' }], 'and')).toEqual([0, 2]);
  });

  it('режим И vs ИЛИ', () => {
    const conds = [
      { col: 0 as const, op: 'equals' as const, value: 'Анна' },
      { col: 1 as const, op: 'lt' as const, value: '5' },
    ];
    const both = filterRows(m, conds, 'and');
    const either = filterRows(m, conds, 'or');
    expect(both).toEqual([]);
    expect(either).toEqual([0, 1]);
    expect(visibleRows(m, conds, 'or', { col: 1, dir: 'desc' })).toEqual([0, 1]);
  });

  it('пустое условие не фильтрует', () => {
    expect(filterRows(m, [{ col: 0, op: 'contains', value: '  ' }], 'and')).toEqual([0, 1, 2]);
  });
});

describe('table v2: выделение, буфер и drag-to-fill', () => {
  const m = tableModel(SAMPLE);

  it('normalizeRange и rangeCells дают прямоугольник', () => {
    const r = normalizeRange({ row: 1, col: 1 }, { row: 0, col: 0 });
    expect(r).toEqual({ r1: 0, c1: 0, r2: 1, c2: 1 });
    expect(rangeCells(r)).toHaveLength(4);
  });

  it('copyRange → TSV и Markdown', () => {
    const r = { r1: 0, c1: 0, r2: 1, c2: 1 };
    expect(copyRange(m, r, 'tsv')).toBe('Анна\t10\nБорис\t2');
    const md = copyRange(m, r, 'markdown');
    expect(md.split('\n')[0]).toBe('| Анна | 10 |');
    expect(md.split('\n')[1]).toBe('| :--- | ---: |');
    expect(md.split('\n')[2]).toBe('| Борис | 2 |');
  });

  it('parseClipboardTable понимает TSV и Markdown-таблицу', () => {
    expect(parseClipboardTable('Анна\t10\nБорис\t2')).toEqual([
      ['Анна', '10'],
      ['Борис', '2'],
    ]);
    expect(parseClipboardTable('| Имя | Балл |\n| --- | ---: |\n| Анна | 10 |')).toEqual([
      ['Имя', 'Балл'],
      ['Анна', '10'],
    ]);
    expect(parseClipboardTable('одна строка')).toEqual([['одна строка']]);
    expect(parseClipboardTable('')).toEqual([]);
  });

  it('pasteMatrix вставляет с позиции и расширяет таблицу', () => {
    const next = pasteMatrix(m, { row: 1, col: 1 }, [
      ['20'],
      ['30'],
    ]);
    expect(next.rows).toHaveLength(3);
    expect(next.rows[1][1]).toBe('20');
    expect(next.rows[2][1]).toBe('30');
    // Вставка шире таблицы добавляет столбцы.
    const wide = pasteMatrix(m, { row: 0, col: 0 }, [['x', 'y', 'z']]);
    expect(wide.header).toHaveLength(3);
    expect(wide.rows[0]).toEqual(['x', 'y', 'z']);
  });

  it('fillRange заполняет вниз и вправо с повтором шаблона', () => {
    const m2 = tableModel('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    const down = fillRange(m2, { r1: 0, c1: 0, r2: 1, c2: 1 }, { r1: 0, c1: 0, r2: 2, c2: 1 });
    expect(down.rows.map((r) => r.join(','))).toEqual(['1,2', '3,4', '1,2']);
    // Протяжка одного ряда повторяет его значения.
    const oneRow = fillRange(m2, { r1: 0, c1: 0, r2: 0, c2: 1 }, { r1: 0, c1: 0, r2: 1, c2: 1 });
    expect(oneRow.rows.map((r) => r.join(','))).toEqual(['1,2', '1,2']);
    const right = fillRange(m2, { r1: 0, c1: 0, r2: 1, c2: 0 }, { r1: 0, c1: 0, r2: 1, c2: 1 });
    expect(right.rows.map((r) => r.join(','))).toEqual(['1,1', '3,3']);
    // Исходные ячейки не меняются.
    expect(fillRange(m2, { r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 0, c1: 0, r2: 1, c2: 0 }).rows[0][0]).toBe('1');
  });

  it('fillRange расширяет таблицу вниз при протяжке за край', () => {
    const next = fillRange(m, { r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 0, c1: 0, r2: 2, c2: 0 });
    expect(next.rows).toHaveLength(3);
    expect(next.rows.map((r) => r[0])).toEqual(['Анна', 'Анна', 'Анна']);
  });
});
