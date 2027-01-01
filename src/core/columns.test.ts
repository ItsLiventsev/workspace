import { describe, expect, it } from 'vitest';
import {
  COLUMNS_MAX,
  COLUMNS_MIN,
  addColumn,
  createColumnsModel,
  parseColumns,
  removeColumn,
  serializeColumns,
  setColumnText,
  setColumnsCount,
} from './columns';

describe('columns: модель и сериализация', () => {
  it('createColumnsModel создаёт 2–4 колонки', () => {
    expect(createColumnsModel().cells).toHaveLength(2);
    expect(createColumnsModel(3).cells).toEqual(['', '', '']);
    expect(createColumnsModel(4).cells).toHaveLength(4);
    expect(createColumnsModel(9).cells).toHaveLength(COLUMNS_MAX);
    expect(createColumnsModel(1).cells).toHaveLength(COLUMNS_MIN);
  });

  it('serialize → parse без потерь', () => {
    let m = createColumnsModel(3);
    m = setColumnText(m, 0, 'слева');
    m = setColumnText(m, 2, 'справа\nвторая строка');
    const back = parseColumns(serializeColumns(m));
    expect(back.cells).toEqual(['слева', '', 'справа\nвторая строка']);
  });

  it('битый JSON и меньше двух колонок → 2 пустые колонки', () => {
    expect(parseColumns('').cells).toEqual(['', '']);
    expect(parseColumns('не json').cells).toEqual(['', '']);
    expect(parseColumns('{"columns":["одна"]}').cells).toEqual(['', '']);
  });
});

describe('columns: операции', () => {
  it('setColumnText меняет только нужную колонку', () => {
    const m = createColumnsModel(2);
    const next = setColumnText(m, 1, 'текст');
    expect(next.cells).toEqual(['', 'текст']);
    expect(m.cells).toEqual(['', '']);
    expect(setColumnText(m, 5, 'x')).toBe(m);
  });

  it('addColumn ограничен 4, removeColumn — минимум 2', () => {
    let m = createColumnsModel(2);
    m = addColumn(m);
    m = addColumn(m);
    expect(m.cells).toHaveLength(4);
    expect(addColumn(m)).toBe(m);
    m = removeColumn(m);
    m = removeColumn(m);
    expect(m.cells).toHaveLength(2);
    expect(removeColumn(m)).toBe(m);
  });

  it('setColumnsCount сохраняет текст при изменении числа колонок', () => {
    let m = createColumnsModel(3);
    m = setColumnText(m, 1, 'центр');
    const two = setColumnsCount(m, 2);
    expect(two.cells).toEqual(['', 'центр']);
    const four = setColumnsCount(two, 4);
    expect(four.cells).toEqual(['', 'центр', '', '']);
    expect(setColumnsCount(four, 4)).toBe(four);
  });
});
