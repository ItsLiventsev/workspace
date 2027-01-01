import { describe, expect, it } from 'vitest';
import { createDatabase, parseDatabase, serializeDatabase } from './db';
import {
  DB2_META_PROP_ID,
  addColumn,
  addRow,
  addTemplate,
  addView,
  applyViewFilter,
  applyViewSorts,
  buildFormFields,
  columnStatistics,
  computeDerivedRows,
  createUiRow,
  currentView,
  dbToUi,
  deleteRow,
  effectiveCellValue,
  exportViewCsv,
  feedItems,
  formatCellValue,
  groupModelRows,
  importCsvToModel,
  monthGrid,
  normalizeTypedValue,
  parseDbUi,
  removeColumn,
  removeTemplate,
  removeViewFromModel,
  rowsByDateMap,
  rowsForView,
  saveRowValues,
  serializeDbUi,
  setActiveView,
  templateFromRow,
  updateCell,
  updateColumn,
  updateModelName,
  updateView,
  updateViewFilterQuery,
  uiToDb,
  visibleColumns,
} from './db2ui';
import type { Db2Column, Db2Row, Db2UiModel, DbViewConfig } from './db2ui';

const col = (id: string, type: Db2Column['type'], extra: Partial<Db2Column> = {}): Db2Column => ({
  id,
  name: id,
  type,
  ...extra,
});

const row = (id: string, cells: Record<string, Db2Row['cells'][string]> = {}): Db2Row => ({
  id,
  cells,
});

function sampleModel(): Db2UiModel {
  return {
    id: 'd1',
    name: 'Задачи',
    activeView: 'v1',
    templates: [],
    columns: [
      col('title', 'text', { name: 'Название' }),
      col('status', 'select', { name: 'Статус', options: ['Не начато', 'В работе', 'Готово'] }),
      col('score', 'number', { name: 'Балл' }),
      col('date', 'date', { name: 'Дата' }),
      col('done', 'checkbox', { name: 'Готово' }),
    ],
    rows: [
      row('r1', { title: 'План', status: 'В работе', score: 5, date: '2027-01-10', done: false }),
      row('r2', { title: 'Собрать', status: 'Готово', score: '10', date: '2027-01-05', done: true }),
      row('r3', { title: 'Пусто', status: '', score: '', date: '', done: false }),
    ],
    views: [
      { id: 'v1', name: 'Все', type: 'table' },
      { id: 'v2', name: 'Доска', type: 'board', groupBy: 'status', titleProp: 'title' },
      { id: 'v3', name: 'Лента', type: 'feed', titleProp: 'title', dateProp: 'date' },
    ],
  };
}

function extendedModel(): Db2UiModel {
  return {
    id: 'dext',
    name: 'Расширенная',
    activeView: 'vt',
    templates: [
      {
        id: 'tpl1',
        name: 'Задача',
        cells: { title: '{{title}} — {{date}}', price: '10' },
      },
    ],
    columns: [
      col('title', 'text', { name: 'Название', required: true, description: 'Заголовок' }),
      col('status', 'select', { name: 'Статус', options: ['А', 'Б'] }),
      col('price', 'number', { name: 'Цена' }),
      col('qty', 'number', { name: 'Кол-во' }),
      col('total', 'formula', { name: 'Сумма', formula: 'note.price * note.qty' }),
      col('rate', 'rating', { name: 'Рейтинг', max: 10, step: 0.5 }),
      col('progress', 'progress', { name: 'Прогресс', max: 50 }),
      col('files', 'file', { name: 'Файлы' }),
      col('who', 'relation', { name: 'Кто', relatedBase: 'Люди', relatedField: 'name' }),
      col('hours', 'lookup', {
        name: 'Часы',
        relatedBase: 'Люди',
        relationColumn: 'who',
        targetField: 'hours',
        aggregate: 'sum',
      }),
      col('created', 'created', { name: 'Создано' }),
      col('updated', 'updated', { name: 'Изменено' }),
    ],
    rows: [
      {
        id: 'r1',
        cells: {
          title: 'Задача 1',
          status: 'А',
          price: 10,
          qty: 3,
          rate: 4.5,
          progress: 25,
          files: ['a.txt', 'b.txt'],
          who: 'p1',
        },
        createdAt: '2027-01-01T10:00:00.000Z',
        updatedAt: '2027-01-02T11:00:00.000Z',
      },
      {
        id: 'r2',
        cells: {
          title: 'Задача 2',
          status: 'Б',
          price: 5,
          qty: 4,
          rate: 3,
          progress: 60,
          files: [],
          who: 'p2',
        },
        createdAt: '2027-01-03T10:00:00.000Z',
        updatedAt: '2027-01-03T10:00:00.000Z',
      },
    ],
    views: [
      {
        id: 'vt',
        name: 'Таблица',
        type: 'table',
        filter: { query: 'Задача', mode: 'and', conds: [{ col: 'status', op: 'equals', value: 'А' }] },
        sorts: [{ col: 'price', dir: 'desc' }, { col: 'title', dir: 'asc' }],
        hidden: ['updated'],
        statistics: { price: 'sum' },
      },
      { id: 'vf', name: 'Форма', type: 'form', titleProp: 'title' },
      { id: 'vfeed', name: 'Лента', type: 'feed', titleProp: 'title', dateProp: 'created' },
    ],
  };
}

describe('совместимость со старым Database и JSON блока', () => {
  it('старая база переживает круг db -> model -> db -> JSON без изменений', () => {
    const db = createDatabase('Проекты');
    const model = dbToUi(db);
    expect(model.id).toBe(db.id);
    expect(model.name).toBe('Проекты');
    expect(model.columns.map((c) => c.id)).toEqual(db.properties.map((p) => p.id));
    expect(model.rows.map((r) => r.id)).toEqual(db.rows.map((r) => r.id));
    expect(model.views.map((v) => v.id)).toEqual(db.views.map((v) => v.id));
    expect(currentView(model)?.id).toBe(db.activeView);

    const legacy = uiToDb(model);
    expect(legacy).toEqual(db);
    expect(legacy.properties.some((p) => p.id === DB2_META_PROP_ID)).toBe(false);
    expect(parseDatabase(serializeDatabase(legacy))).toEqual(db);
    expect(parseDbUi(serializeDbUi(model))).toEqual(model);
  });

  it('пустая база без представлений сохраняется как есть', () => {
    const db = {
      id: 'd0',
      name: 'Пустая',
      properties: [],
      rows: [],
      views: [],
      activeView: 'v',
    };
    const model = dbToUi(db);
    expect(model.views).toEqual([]);
    expect(uiToDb(model)).toEqual(db);
  });

  it('расширенная схема сохраняется в метаданных и восстанавливается через старый parseDatabase', () => {
    const model = extendedModel();
    const legacy = uiToDb(model);
    const metaProp = legacy.properties.find((p) => p.id === DB2_META_PROP_ID);
    expect(metaProp).toBeDefined();
    expect(metaProp?.type).toBe('text');

    // Старый core/db должен принимать этот JSON без потерь обязательных полей.
    const reparsed = parseDatabase(serializeDatabase(legacy));
    expect(reparsed).not.toBeNull();
    // Расширенные типы отображаются в базовые для старого формата.
    const byId = new Map(legacy.properties.map((p) => [p.id, p]));
    expect(byId.get('rate')?.type).toBe('number');
    expect(byId.get('progress')?.type).toBe('number');
    expect(byId.get('files')?.type).toBe('multi');
    expect(byId.get('created')?.type).toBe('date');
    expect(byId.get('total')?.type).toBe('text');
    expect(byId.get('who')?.type).toBe('text');
    expect(legacy.views.map((v) => v.type)).toEqual(['table', 'list', 'list']);
    expect(legacy.views[0].sortProp).toBe('price');
    expect(legacy.views[0].sortDir).toBe('desc');

    const restored = parseDbUi(serializeDbUi(model));
    expect(restored).not.toBeNull();
    const r = restored as Db2UiModel;
    expect(r.columns.map((c) => c.type)).toEqual(model.columns.map((c) => c.type));
    expect(r.columns.find((c) => c.id === 'title')).toMatchObject({
      required: true,
      description: 'Заголовок',
    });
    expect(r.columns.find((c) => c.id === 'rate')).toMatchObject({ max: 10, step: 0.5 });
    expect(r.columns.find((c) => c.id === 'progress')).toMatchObject({ max: 50 });
    expect(r.columns.find((c) => c.id === 'who')).toMatchObject({
      relatedBase: 'Люди',
      relatedField: 'name',
    });
    expect(r.columns.find((c) => c.id === 'hours')).toMatchObject({
      relationColumn: 'who',
      targetField: 'hours',
      aggregate: 'sum',
    });
    expect(r.columns.find((c) => c.id === 'total')?.formula).toBe('note.price * note.qty');
    expect(r.views).toEqual(model.views);
    expect(r.templates).toEqual(model.templates);
    expect(r.rows.map((x) => x.createdAt)).toEqual([
      '2027-01-01T10:00:00.000Z',
      '2027-01-03T10:00:00.000Z',
    ]);
    expect(r.rows[0].cells.total).toBe('30');
    expect(r.rows[0].cells.who).toBe('p1');
  });

  it('битые метаданные и лишние старые свойства не ломают разбор', () => {
    const base = createDatabase('База');
    const broken = {
      ...base,
      properties: [
        ...base.properties,
        {
          id: DB2_META_PROP_ID,
          name: 'itsnotes-db2',
          type: 'text' as const,
          options: ['__itsnotes_db2__:{битый json'],
        },
      ],
    };
    const parsed = parseDatabase(serializeDatabase(broken));
    expect(parsed).not.toBeNull();
    const model = dbToUi(parsed!);
    expect(model.columns.map((c) => c.id)).toEqual(['title', 'status', 'date', 'done']);
    expect(model.views).toHaveLength(6);

    const extended = extendedModel();
    const legacy = uiToDb(extended);
    legacy.properties.push({ id: 'extra', name: 'Доп', type: 'text' });
    const again = parseDatabase(serializeDatabase(legacy))!;
    const ui = dbToUi(again);
    expect(ui.columns.some((c) => c.id === 'extra')).toBe(true);
    expect(ui.columns.find((c) => c.id === 'extra')?.type).toBe('text');
  });
});

describe('вычисление formula и lookup', () => {
  it('формулы считаются по note/formula и не мутируют исходные строки', () => {
    const columns = [
      col('title', 'text', { name: 'Название' }),
      col('price', 'number', { name: 'Цена' }),
      col('qty', 'number', { name: 'Кол-во' }),
      col('total', 'formula', { name: 'Сумма', formula: 'note.price * note.qty' }),
      col('vat', 'formula', { name: 'С НДС', formula: 'formula.total * 1.2' }),
      col('label', 'formula', {
        name: 'Подпись',
        formula: 'note.title + " (" + note.total + ")"',
      }),
      col('empty', 'formula', { name: 'Пустая', formula: '' }),
    ];
    const rows = [
      row('r1', { title: 'Товар', price: 10, qty: 3 }),
      row('r2', { title: 'Без цены', price: '', qty: 2 }),
    ];
    const derived = computeDerivedRows(columns, rows);
    expect(derived[0].cells.total).toBe('30');
    expect(derived[0].cells.vat).toBe('36');
    expect(derived[0].cells.label).toBe('Товар (30)');
    expect(derived[0].cells.empty).toBe('');
    expect(derived[1].cells.total).toBe('');
    expect(derived[1].cells.vat).toBe('');
    expect(rows[0].cells.total).toBeUndefined();
    expect(rows[0].cells.vat).toBeUndefined();
  });

  it('lookup считает агрегаты по связанной таблице и молчит при нехватке данных', () => {
    const people: Db2Row[] = [
      row('p1', { name: 'Анна', hours: 8 }),
      row('p2', { name: 'Борис', hours: 12 }),
      row('p3', { name: 'Вера', hours: '' }),
    ];
    const peopleCols = [col('name', 'text', { name: 'Имя' }), col('hours', 'number', { name: 'Часы' })];
    const columns = [
      col('task', 'text'),
      col('who', 'relation', { relatedBase: 'Люди' }),
      col('whoName', 'lookup', {
        relatedBase: 'Люди',
        relationColumn: 'who',
        targetField: 'Имя',
        aggregate: 'first',
      }),
      col('hours', 'lookup', {
        relatedBase: 'Люди',
        relationColumn: 'who',
        targetField: 'hours',
        aggregate: 'sum',
      }),
      col('cnt', 'lookup', {
        relatedBase: 'Люди',
        relationColumn: 'who',
        targetField: 'name',
        aggregate: 'count',
      }),
      col('list', 'lookup', {
        relatedBase: 'Люди',
        relationColumn: 'who',
        targetField: 'name',
        aggregate: 'list',
      }),
      col('missing', 'lookup', {
        relatedBase: 'Нет базы',
        relationColumn: 'who',
        targetField: 'name',
      }),
    ];
    const rows = [
      row('t1', { task: 'A', who: 'p1, p2', missing: 'keep' }),
      row('t2', { task: 'B', who: 'p3' }),
      row('t3', { task: 'C', who: '' }),
    ];
    const derived = computeDerivedRows(columns, rows, {
      related: { Люди: { rows: people, columns: peopleCols } },
    });
    expect(derived[0].cells.whoName).toBe('Анна');
    expect(derived[0].cells.hours).toBe('20');
    expect(derived[0].cells.cnt).toBe('2');
    expect(derived[0].cells.list).toBe('Анна, Борис');
    expect(derived[0].cells.missing).toBe('keep');
    expect(derived[1].cells.hours).toBe('');
    expect(derived[1].cells.cnt).toBe('1');
    expect(derived[2].cells.cnt).toBe('0');
    expect(derived[2].cells.whoName).toBe('');

    // Связь по не-id полю (relatedField) и self-таблица без relatedBase.
    const relCols = [
      col('name', 'text'),
      col('boss', 'relation', { relatedBase: 'Люди', relatedField: 'name' }),
      col('bossHours', 'lookup', {
        relatedBase: 'Люди',
        relationColumn: 'boss',
        targetField: 'hours',
        aggregate: 'sum',
      }),
    ];
    const relDerived = computeDerivedRows(
      relCols,
      [row('x', { name: 'Олег', boss: 'Анна' })],
      { related: { Люди: { rows: people, columns: peopleCols } } },
    );
    expect(relDerived[0].cells.bossHours).toBe('8');

    const selfCols: Db2Column[] = [
      col('name', 'text'),
      col('links', 'relation'),
      col('linked', 'lookup', { relationColumn: 'links', targetField: 'name', aggregate: 'list' }),
    ];
    const selfDerived = computeDerivedRows(selfCols, [
      row('s1', { name: 'A', links: 's2' }),
      row('s2', { name: 'B' }),
    ]);
    expect(selfDerived[0].cells.linked).toBe('B');
  });

  it('нормализация значений расширенных типов и форматирование', () => {
    expect(normalizeTypedValue(col('r', 'rating'), 4.3)).toBe(4.5);
    expect(normalizeTypedValue(col('r', 'rating', { max: 10, step: 1 }), 7.4)).toBe(7);
    expect(normalizeTypedValue(col('p', 'progress'), '42%')).toBe(42);
    expect(normalizeTypedValue(col('p', 'progress', { max: 50 }), 80)).toBe(50);
    expect(normalizeTypedValue(col('f', 'file'), 'a.png, b.png')).toEqual(['a.png', 'b.png']);
    expect(normalizeTypedValue(col('rel', 'relation'), ['r1', ' r2 '])).toBe('r1, r2');
    expect(normalizeTypedValue(col('d', 'date'), '05.01.2027')).toBe('2027-01-05');

    expect(formatCellValue(col('d', 'date'), '2027-01-05')).toBe('05.01.2027');
    expect(formatCellValue(col('p', 'progress'), 42)).toBe('42%');
    expect(formatCellValue(col('r', 'rating'), 4.5)).toBe('4.5');
    expect(formatCellValue(col('c', 'checkbox'), true)).toBe('☑');
    expect(formatCellValue(col('f', 'file'), ['a', 'b'])).toBe('a, b');
    expect(formatCellValue(col('m', 'multi'), ['a', 'b'])).toBe('a, b');

    const created = col('created', 'created');
    const r = row('r1', {});
    r.createdAt = '2027-01-01T10:00:00.000Z';
    expect(effectiveCellValue(r, created)).toBe('2027-01-01T10:00:00.000Z');
    const filled = row('r2', { created: '2027-02-01T00:00:00.000Z' });
    filled.createdAt = '2027-01-01T10:00:00.000Z';
    expect(effectiveCellValue(filled, created)).toBe('2027-02-01T00:00:00.000Z');
  });
});

describe('сохраняемые представления, фильтр, сортировка, статистика', () => {
  it('фильтр по строке и условия с режимом и/или', () => {
    const model = sampleModel();
    expect(applyViewFilter(model.rows, model.columns, { query: 'план' }).map((r) => r.id)).toEqual([
      'r1',
    ]);
    expect(applyViewFilter(model.rows, model.columns, { query: 'СОБР' }).map((r) => r.id)).toEqual([
      'r2',
    ]);
    expect(
      applyViewFilter(model.rows, model.columns, {
        conds: [{ col: 'score', op: 'gt', value: '6' }],
      }).map((r) => r.id),
    ).toEqual(['r2']);
    expect(
      applyViewFilter(model.rows, model.columns, {
        conds: [{ col: 'score', op: 'empty' }],
      }).map((r) => r.id),
    ).toEqual(['r3']);
    expect(
      applyViewFilter(model.rows, model.columns, {
        conds: [{ col: 'date', op: 'not_empty' }],
      }).map((r) => r.id),
    ).toEqual(['r1', 'r2']);
    expect(
      applyViewFilter(model.rows, model.columns, {
        mode: 'or',
        conds: [
          { col: 'score', op: 'gt', value: '6' },
          { col: 'status', op: 'equals', value: 'Не начато' },
        ],
      }).map((r) => r.id),
    ).toEqual(['r2']);
    expect(
      applyViewFilter(model.rows, model.columns, {
        query: 'план',
        conds: [{ col: 'score', op: 'gt', value: '6' }],
      }),
    ).toEqual([]);
    expect(
      applyViewFilter(model.rows, model.columns, {
        conds: [{ col: 'title', op: 'contains', value: 'обр' }],
      }).map((r) => r.id),
    ).toEqual(['r2']);
  });

  it('сортировка по нескольким колонкам, пустые всегда в конце', () => {
    const model = sampleModel();
    const byScoreAsc = applyViewSorts(model.rows, model.columns, [{ col: 'score', dir: 'asc' }]);
    expect(byScoreAsc.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    const byScoreDesc = applyViewSorts(model.rows, model.columns, [{ col: 'score', dir: 'desc' }]);
    expect(byScoreDesc.map((r) => r.id)).toEqual(['r2', 'r1', 'r3']);
    const multi = applyViewSorts(model.rows, model.columns, [
      { col: 'done', dir: 'desc' },
      { col: 'title', dir: 'asc' },
    ]);
    expect(multi[0].id).toBe('r2');
    expect(applyViewSorts(model.rows, model.columns, [])).toEqual(model.rows);
  });

  it('addView/removeView/updateView/updateViewFilterQuery/visibleColumns', () => {
    let model = sampleModel();
    model = addView(model, 'form');
    expect(model.views).toHaveLength(4);
    const formId = model.activeView;
    expect(currentView(model)?.type).toBe('form');
    expect(currentView(model)?.titleProp).toBe('title');

    model = addView(model, 'feed');
    expect(currentView(model)?.type).toBe('feed');
    expect(currentView(model)?.dateProp).toBe('date');

    model = addView(model, 'board');
    expect(currentView(model)?.groupBy).toBe('status');

    model = setActiveView(model, 'v1');
    expect(currentView(model)?.id).toBe('v1');

    model = updateView(model, 'v1', {
      name: 'Мои задачи',
      filter: { query: 'план' },
      hidden: ['date'],
      statistics: { score: 'sum' },
      sorts: [{ col: 'score', dir: 'desc' }],
    });
    expect(currentView(model)).toMatchObject({
      name: 'Мои задачи',
      filter: { query: 'план' },
      hidden: ['date'],
      statistics: { score: 'sum' },
    });
    expect(visibleColumns(model, currentView(model)).map((c) => c.id)).toEqual([
      'title',
      'status',
      'score',
      'done',
    ]);

    model = updateViewFilterQuery(model, 'v1', '');
    expect(currentView(model)?.filter).toBeUndefined();
    model = updateViewFilterQuery(model, 'v1', 'собр');
    expect(currentView(model)?.filter?.query).toBe('собр');
    expect(rowsForView(model, currentView(model)).map((r) => r.id)).toEqual(['r2']);

    model = removeViewFromModel(model, 'v1');
    expect(model.views.some((v) => v.id === 'v1')).toBe(false);
    expect(model.activeView).not.toBe('v1');
    model = removeViewFromModel(model, formId);
    expect(model.views.some((v) => v.id === formId)).toBe(false);

    const single: Db2UiModel = { ...sampleModel(), views: [sampleModel().views[0]] };
    expect(removeViewFromModel(single, single.views[0].id)).toBe(single);
  });

  it('статистика по колонкам', () => {
    const model = sampleModel();
    const score = model.columns.find((c) => c.id === 'score')!;
    const title = model.columns.find((c) => c.id === 'title')!;
    const status = model.columns.find((c) => c.id === 'status')!;
    expect(columnStatistics(model.rows, score, 'sum')).toBe('15');
    expect(columnStatistics(model.rows, score, 'avg')).toBe('7.5');
    expect(columnStatistics(model.rows, score, 'min')).toBe('5');
    expect(columnStatistics(model.rows, score, 'max')).toBe('10');
    expect(columnStatistics(model.rows, score, 'count')).toBe('2');
    expect(columnStatistics(model.rows, score, 'empty')).toBe('1');
    expect(columnStatistics(model.rows, title, 'count')).toBe('3');
    expect(columnStatistics(model.rows, status, 'unique')).toBe('2');
    expect(columnStatistics(model.rows, score, '')).toBe('');
  });

  it('правки модели: названия, колонки, ячейки, строки, шаблоны', () => {
    let model = sampleModel();
    model = updateModelName(model, 'Новое имя');
    expect(model.name).toBe('Новое имя');

    model = addColumn(model, 'rating', 'Рейтинг');
    const rating = model.columns[model.columns.length - 1];
    expect(rating).toMatchObject({ type: 'rating', max: 5, step: 0.5 });
    model = addColumn(model, 'progress', 'Прогресс');
    const progress = model.columns[model.columns.length - 1];
    expect(progress).toMatchObject({ type: 'progress', max: 100 });
    model = addColumn(model, 'formula', 'Сумма');
    const formulaCol = model.columns[model.columns.length - 1];
    expect(formulaCol.type).toBe('formula');

    const date = new Date('2027-01-02T00:00:00.000Z');
    model = updateCell(model, 'r1', rating.id, 4.3, date);
    expect(model.rows[0].cells[rating.id]).toBe(4.5);
    expect(model.rows[0].updatedAt).toBe('2027-01-02T00:00:00.000Z');

    model = updateCell(model, 'r1', progress.id, 150, date);
    expect(model.rows[0].cells[progress.id]).toBe(100);

    model = addColumn(model, 'file', 'Файлы');
    const fileCol = model.columns[model.columns.length - 1];
    model = updateCell(model, 'r1', fileCol.id, 'a.png, b.png', date);
    expect(model.rows[0].cells[fileCol.id]).toEqual(['a.png', 'b.png']);

    model = addColumn(model, 'relation', 'Связь');
    const relCol = model.columns[model.columns.length - 1];
    model = updateCell(model, 'r1', relCol.id, ['r1', ' r2 '], date);
    expect(model.rows[0].cells[relCol.id]).toBe('r1, r2');

    model = addColumn(model, 'date', 'Дата2');
    const dateCol = model.columns[model.columns.length - 1];
    model = updateCell(model, 'r2', dateCol.id, '05.01.2027', date);
    expect(model.rows.find((r) => r.id === 'r2')!.cells[dateCol.id]).toBe('2027-01-05');

    // derived-поле не редактируется через updateCell.
    const before = model;
    expect(updateCell(model, 'r1', formulaCol.id, 'x', date)).toBe(before);

    // Смена типа колонки нормализует значения строк.
    let typed = sampleModel();
    typed = updateColumn(typed, 'score', { type: 'rating' });
    expect(typed.rows.map((r) => r.cells.score)).toEqual([5, 5, 0]);
    typed = updateColumn(typed, 'score', { name: 'Оценка', options: ['a', 'b'] });
    expect(typed.columns.find((c) => c.id === 'score')?.options).toBeUndefined();

    // updateColumn для formula очищает значения и пересчитывает.
    let withFormula = updateColumn(sampleModel(), 'score', {
      type: 'formula',
      formula: '1 + 2',
    });
    expect(withFormula.rows.every((r) => r.cells.score === '3')).toBe(true);
    withFormula = updateColumn(withFormula, 'score', { formula: 'note.done ? "да" : "нет"' });
    expect(withFormula.rows[0].cells.score).toBe('нет');
    expect(withFormula.rows[1].cells.score).toBe('да');

    // removeColumn чистит ячейки и ссылки во view.
    let removable: Db2UiModel = {
      ...sampleModel(),
      views: [
        {
          id: 'v1',
          name: 'Все',
          type: 'table',
          filter: { conds: [{ col: 'score', op: 'gt', value: '1' }] },
          sorts: [{ col: 'score', dir: 'desc' }],
          hidden: ['score'],
          statistics: { score: 'sum' },
          groupBy: 'score',
          dateProp: 'score',
          titleProp: 'score',
        },
      ],
    };
    removable = removeColumn(removable, 'score');
    expect(removable.columns.some((c) => c.id === 'score')).toBe(false);
    expect(removable.rows[0].cells.score).toBeUndefined();
    expect(removable.views[0]).toEqual({ id: 'v1', name: 'Все', type: 'table' });

    // saveRowValues: создание и обновление.
    const saved = saveRowValues(
      sampleModel(),
      null,
      { title: 'Новая', score: '42' },
      new Date('2027-01-03T00:00:00.000Z'),
    );
    const newRow = saved.model.rows.find((r) => r.id === saved.rowId)!;
    expect(newRow.cells.title).toBe('Новая');
    expect(newRow.cells.score).toBe(42);
    expect(newRow.createdAt).toBe('2027-01-03T00:00:00.000Z');
    const updated = saveRowValues(
      saved.model,
      saved.rowId,
      { title: 'Изменено' },
      new Date('2027-01-04T00:00:00.000Z'),
    );
    const updRow = updated.model.rows.find((r) => r.id === saved.rowId)!;
    expect(updRow.cells.title).toBe('Изменено');
    expect(updRow.cells.score).toBe(42);
    expect(updRow.updatedAt).toBe('2027-01-04T00:00:00.000Z');

    // Удаление строки.
    const deleted = deleteRow(sampleModel(), 'r2');
    expect(deleted.rows.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(deleteRow(deleted, 'нет')).toBe(deleted);

    // Шаблоны записей.
    let tplModel = addTemplate(sampleModel(), {
      name: 'Задача',
      cells: { title: '{{title}} — {{date}}', date: '{{date}}', score: '{{score}}', gone: 'x' },
    });
    expect(tplModel.templates).toHaveLength(1);
    expect(tplModel.templates[0].name).toBe('Задача');
    expect(tplModel.templates[0].cells.gone).toBeUndefined();
    const tpl = tplModel.templates[0];
    const newRowFromTpl = createUiRow(tplModel, tpl, {
      now: new Date('2027-01-02T09:05:00Z'),
      vars: { title: 'Релиз', date: '2027-01-02', score: 7 },
    });
    expect(newRowFromTpl.cells.title).toBe('Релиз — 2027-01-02');
    expect(newRowFromTpl.cells.date).toBe('2027-01-02');
    expect(newRowFromTpl.cells.score).toBe(7);
    const withRow = addRow(tplModel, tpl, {
      now: new Date('2027-01-02T09:05:00Z'),
      vars: { title: 'Релиз', date: '2027-01-02' },
    });
    expect(withRow.rows).toHaveLength(4);
    expect(withRow.rows[3].createdAt).toBe('2027-01-02T09:05:00.000Z');

    tplModel = templateFromRow(tplModel, 'r1', 'Из строки');
    expect(tplModel.templates).toHaveLength(2);
    expect(tplModel.templates[1].name).toBe('Из строки');
    expect(tplModel.templates[1].cells.title).toBe('План');
    expect(tplModel.templates[1].cells.score).toBe(5);
    tplModel = removeTemplate(tplModel, tpl.id);
    expect(tplModel.templates).toHaveLength(1);
    expect(removeTemplate(tplModel, 'нет')).toBe(tplModel);

    // Шаблоны переживают сохранение в JSON.
    const restored = parseDbUi(serializeDbUi(tplModel));
    expect(restored?.templates).toEqual(tplModel.templates);
  });
});

describe('CSV, группировка, календарь, форма и лента', () => {
  it('экспорт текущего view учитывает фильтр, сортировку и скрытые колонки', () => {
    const model = sampleModel();
    const view: DbViewConfig = {
      ...model.views[0],
      filter: { conds: [{ col: 'score', op: 'not_empty' }] },
      sorts: [{ col: 'score', dir: 'desc' }],
      hidden: ['date'],
    };
    const csv = exportViewCsv({ ...model, views: [view], activeView: view.id }, view);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Название,Статус,Балл,Готово');
    expect(lines).toHaveLength(3);
    expect(lines[1].startsWith('Собрать')).toBe(true);
    expect(lines[2].startsWith('План')).toBe(true);
  });

  it('импорт CSV добавляет колонки с типами и строки с уникальными id', () => {
    const model = sampleModel();
    const csv = 'Новое,Цена\nТовар,"1 200,50"\n';
    const imported = importCsvToModel(model, csv);
    expect(imported.columns).toHaveLength(7);
    expect(imported.columns.slice(5).map((c) => c.id)).toEqual(['col1', 'col2']);
    expect(imported.columns.slice(5).map((c) => c.type)).toEqual(['text', 'number']);
    expect(imported.rows).toHaveLength(4);
    const added = imported.rows[3];
    expect(added.cells.col1).toBe('Товар');
    expect(added.cells.col2).toBe(1200.5);
    expect(added.createdAt).toBeTruthy();
    expect(imported.views).toEqual(model.views);

    const second = importCsvToModel(imported, csv);
    expect(second.columns).toHaveLength(9);
    expect(second.columns.slice(7).every((c) => c.id !== 'col1' && c.id !== 'col2')).toBe(true);
    expect(second.rows).toHaveLength(5);

    expect(importCsvToModel(model, '')).toBe(model);

    const emptyModel: Db2UiModel = {
      id: 'd0',
      name: 'Новая',
      activeView: 'v',
      templates: [],
      columns: [],
      rows: [],
      views: [],
    };
    const fromEmpty = importCsvToModel(emptyModel, 'A,B\n1,true\n');
    expect(fromEmpty.columns.map((c) => c.name)).toEqual(['A', 'B']);
    expect(fromEmpty.views).toHaveLength(1);
    expect(fromEmpty.activeView).toBe(fromEmpty.views[0].id);
  });

  it('группировка строк по select/checkbox/значению', () => {
    const model = sampleModel();
    const byStatus = groupModelRows(model.rows, model.columns, 'status');
    expect(byStatus.map((g) => [g.label, g.rows.length])).toEqual([
      ['Не начато', 0],
      ['В работе', 1],
      ['Готово', 1],
      ['—', 1],
    ]);
    const byDone = groupModelRows(model.rows, model.columns, 'done');
    expect(byDone.map((g) => [g.label, g.rows.length])).toEqual([
      ['☑ Да', 1],
      ['☐ Нет', 2],
    ]);
    const byScore = groupModelRows(model.rows, model.columns, 'score');
    expect(byScore.map((g) => g.label)).toEqual(['5', '10', '—']);
    const unknown = groupModelRows(model.rows, model.columns, 'нет');
    expect(unknown).toEqual([{ id: '__empty', label: '—', rows: model.rows }]);
    expect(groupModelRows([], model.columns, 'status').map((g) => g.rows.length)).toEqual([
      0, 0, 0,
    ]);
  });

  it('сетка месяца и раскладка строк по датам', () => {
    const grid = monthGrid(2027, 0);
    expect(grid).toHaveLength(6);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    const flat = grid.reduce<Array<string | null>>((acc, week) => acc.concat(week), []);
    expect(flat.filter(Boolean)).toHaveLength(31);
    expect(flat.indexOf('2027-01-01')).toBe(4);
    expect(flat).toContain(null);

    const model = sampleModel();
    const byDate = rowsByDateMap(model.rows, 'date');
    expect(Object.keys(byDate).sort()).toEqual(['2027-01-05', '2027-01-10']);
    expect(byDate['2027-01-10'].map((r) => r.id)).toEqual(['r1']);
  });

  it('форма и лента работают с моделью адаптера', () => {
    const model = dbToUi(uiToDb(extendedModel()));
    const fields = buildFormFields(model.columns, model.rows[0]);
    expect(fields.find((f) => f.id === 'title')).toMatchObject({
      value: 'Задача 1',
      required: true,
    });
    expect(fields.find((f) => f.id === 'total')).toMatchObject({
      readonly: true,
      value: '30',
    });
    expect(fields.find((f) => f.id === 'rate')?.value).toBe(4.5);
    expect(fields.find((f) => f.id === 'progress')?.value).toBe(25);
    expect(fields.find((f) => f.id === 'files')?.value).toEqual(['a.txt', 'b.txt']);
    expect(fields.find((f) => f.id === 'created')?.value).toBe('2027-01-01T10:00:00.000Z');

    const feed = feedItems(model.rows, model.columns, {
      titleCol: 'title',
      dateCol: 'created',
    });
    expect(feed.map((item) => item.id)).toEqual(['r2', 'r1']);
    expect(feed[0]).toMatchObject({ title: 'Задача 2' });
    expect(feed[1].props.find((p) => p.id === 'total')?.display).toBe('30');
  });
});
