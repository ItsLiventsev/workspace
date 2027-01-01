import { describe, expect, it } from 'vitest';
import {
  addColumn,
  addRow,
  cycleAlign,
  filterRowIndices,
  removeColumn,
  removeRow,
  serializeTable,
  setAlign,
  setCell,
  sortRowIndices,
  tableModel,
  visibleRowIndices,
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
