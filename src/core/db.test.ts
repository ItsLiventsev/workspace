import { describe, expect, it } from 'vitest';
import {
  DB_VIEW_LABELS,
  addProperty,
  addRow,
  createDatabase,
  deleteRow,
  filterRows,
  formatCell,
  groupRows,
  monthMatrix,
  parseDatabase,
  rowsByDate,
  serializeDatabase,
  sortRows,
  titlePropOf,
  updateCell,
} from './db';
import type {
  Database,
  DbCellValue,
  DbPropType,
  DbProperty,
  DbRow,
  DbViewType,
} from './db';

const prop = (id: string, type: DbPropType, options?: string[]): DbProperty => ({
  id,
  name: id,
  type,
  options,
});

const row = (id: string, cells: Record<string, DbCellValue> = {}): DbRow => ({ id, cells });

describe('createDatabase', () => {
  it('создаёт базу со свойствами по умолчанию', () => {
    const db = createDatabase();
    expect(typeof db.id).toBe('string');
    expect(db.id.length).toBeGreaterThan(0);
    expect(db.name).toBe('Новая база');
    expect(db.properties.map((p) => p.id)).toEqual(['title', 'status', 'date', 'done']);
    expect(db.properties.map((p) => p.name)).toEqual(['Название', 'Статус', 'Дата', 'Готово']);
    expect(db.properties.map((p) => p.type)).toEqual(['text', 'select', 'date', 'checkbox']);
    expect(db.properties[1]?.options).toEqual(['Не начато', 'В работе', 'Готово']);
    expect(db.properties[0]?.options).toBeUndefined();
  });

  it('принимает своё название базы', () => {
    expect(createDatabase('Проекты').name).toBe('Проекты');
    expect(createDatabase('  Задачи  ').name).toBe('Задачи');
    expect(createDatabase('   ').name).toBe('Новая база');
  });

  it('создаёт две заполненные строки с корректными значениями', () => {
    const db = createDatabase();
    expect(db.rows).toHaveLength(2);
    expect(new Set(db.rows.map((r) => r.id)).size).toBe(2);
    for (const r of db.rows) {
      expect(typeof r.id).toBe('string');
      expect(r.id.length).toBeGreaterThan(0);
      expect(typeof r.cells.title).toBe('string');
      expect(String(r.cells.title).length).toBeGreaterThan(0);
      expect(['Не начато', 'В работе', 'Готово']).toContain(r.cells.status);
      expect(r.cells.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(typeof r.cells.done).toBe('boolean');
      for (const key of Object.keys(r.cells)) {
        expect(db.properties.some((p) => p.id === key)).toBe(true);
      }
    }
  });

  it('создаёт шесть представлений с русскими названиями и настройками', () => {
    const db = createDatabase();
    expect(db.views).toHaveLength(6);
    expect(db.views.map((v) => v.type)).toEqual([
      'table',
      'board',
      'list',
      'gallery',
      'calendar',
      'chart',
    ]);
    expect(db.views.map((v) => v.name)).toEqual([
      'Таблица',
      'Доска',
      'Список',
      'Галерея',
      'Календарь',
      'Диаграмма',
    ]);
    expect(new Set(db.views.map((v) => v.id)).size).toBe(6);
    for (const v of db.views) {
      expect(v.id.length).toBeGreaterThan(0);
    }

    const byType = (t: DbViewType) => db.views.find((v) => v.type === t)!;
    expect(byType('table').name).toBe('Таблица');
    expect(byType('board')).toMatchObject({
      name: 'Доска',
      groupBy: 'status',
      titleProp: 'title',
    });
    expect(byType('list')).toMatchObject({ name: 'Список', titleProp: 'title' });
    expect(byType('gallery')).toMatchObject({ name: 'Галерея', titleProp: 'title' });
    expect(byType('calendar')).toMatchObject({
      name: 'Календарь',
      dateProp: 'date',
      titleProp: 'title',
    });
    expect(byType('chart')).toMatchObject({ name: 'Диаграмма', groupBy: 'status' });
  });

  it('делает активным представление «Таблица»', () => {
    const db = createDatabase();
    const active = db.views.find((v) => v.id === db.activeView);
    expect(active).toBeDefined();
    expect(active?.type).toBe('table');
    expect(active?.name).toBe('Таблица');
  });

  it('выдаёт разные идентификаторы разным базам', () => {
    const a = createDatabase();
    const b = createDatabase();
    expect(a.id).not.toBe(b.id);
    expect(a.views[0]!.id).not.toBe(b.views[0]!.id);
  });

  it('содержит подписи всех типов представлений', () => {
    expect(DB_VIEW_LABELS).toEqual({
      table: 'Таблица',
      board: 'Доска',
      list: 'Список',
      gallery: 'Галерея',
      calendar: 'Календарь',
      chart: 'Диаграмма',
    });
  });
});

describe('titlePropOf', () => {
  it('без представления берёт titleProp активного представления', () => {
    const db = createDatabase();
    expect(titlePropOf(db).id).toBe('title');

    const withCustom: Database = {
      ...db,
      activeView: 'v-custom',
      views: [{ id: 'v-custom', name: 'Список', type: 'list', titleProp: 'date' }],
    };
    expect(titlePropOf(withCustom).id).toBe('date');
  });

  it('для таблицы без titleProp берёт первое текстовое свойство', () => {
    const db = createDatabase();
    const table = db.views.find((v) => v.type === 'table')!;
    expect(titlePropOf(db, table).id).toBe('title');
  });

  it('учитывает явный view.titleProp, даже если это не текст', () => {
    const db = createDatabase();
    const view = { id: 'v', name: 'V', type: 'board' as const, titleProp: 'status' };
    expect(titlePropOf(db, view).id).toBe('status');
  });

  it('при неизвестном titleProp откатывается к первому текстовому свойству', () => {
    const db: Database = {
      ...createDatabase(),
      properties: [prop('n', 'number'), prop('t1', 'text'), prop('t2', 'text')],
      rows: [],
    };
    const view = { id: 'v', name: 'V', type: 'list' as const, titleProp: 'нет-такого' };
    expect(titlePropOf(db, view).id).toBe('t1');
  });

  it('если текстовых свойств нет — берёт первое свойство', () => {
    const db: Database = {
      ...createDatabase(),
      properties: [prop('n', 'number'), prop('d', 'date')],
      rows: [],
    };
    expect(titlePropOf(db).id).toBe('n');
  });

  it('если свойств нет вообще — возвращает запасное свойство-заголовок', () => {
    const db: Database = { ...createDatabase(), properties: [], rows: [] };
    const fallback = titlePropOf(db);
    expect(fallback.type).toBe('text');
    expect(fallback.id.length).toBeGreaterThan(0);
    expect(fallback.name.length).toBeGreaterThan(0);
  });
});

describe('formatCell', () => {
  const text = prop('t', 'text');
  const number = prop('n', 'number');
  const select = prop('s', 'select', ['А', 'Б']);
  const multi = prop('m', 'multi', ['а', 'б']);
  const date = prop('d', 'date');
  const checkbox = prop('c', 'checkbox');
  const url = prop('u', 'url');

  it('null и undefined всегда дают пустую строку', () => {
    for (const p of [text, number, select, multi, date, checkbox, url]) {
      expect(formatCell(p, null)).toBe('');
      expect(formatCell(p, undefined)).toBe('');
    }
  });

  it('text, select и url показывают строку как есть', () => {
    expect(formatCell(text, 'Привет')).toBe('Привет');
    expect(formatCell(text, '')).toBe('');
    expect(formatCell(text, 12)).toBe('12');
    expect(formatCell(select, 'Б')).toBe('Б');
    expect(formatCell(url, 'https://example.com')).toBe('https://example.com');
  });

  it('number показывает число, включая 0 и дробные', () => {
    expect(formatCell(number, 42)).toBe('42');
    expect(formatCell(number, 0)).toBe('0');
    expect(formatCell(number, 3.5)).toBe('3.5');
    expect(formatCell(number, -1)).toBe('-1');
    expect(formatCell(number, '')).toBe('');
  });

  it('multi склеивает значения через запятую с пробелом', () => {
    expect(formatCell(multi, ['а', 'б'])).toBe('а, б');
    expect(formatCell(multi, ['один'])).toBe('один');
    expect(formatCell(multi, [])).toBe('');
  });

  it('checkbox показывает ☑ для истины и ☐ для лжи', () => {
    expect(formatCell(checkbox, true)).toBe('☑');
    expect(formatCell(checkbox, false)).toBe('☐');
  });

  it('date переводит YYYY-MM-DD в DD.MM.YYYY', () => {
    expect(formatCell(date, '2027-01-05')).toBe('05.01.2027');
    expect(formatCell(date, '2024-02-29')).toBe('29.02.2024');
    expect(formatCell(date, '2027-12-31')).toBe('31.12.2027');
    expect(formatCell(date, '2027-09-01')).toBe('01.09.2027');
    expect(formatCell(date, '')).toBe('');
  });

  it('date отбрасывает время после даты и не ломает нераспознанное значение', () => {
    expect(formatCell(date, '2027-01-05T10:20:30Z')).toBe('05.01.2027');
    expect(formatCell(date, 'не дата')).toBe('не дата');
  });
});

describe('sortRows', () => {
  it('не изменяет исходный массив', () => {
    const rows = [row('a', { t: 'б' }), row('b', { t: 'а' })];
    const before = rows.map((r) => r.id);
    const sorted = sortRows(rows, prop('t', 'text'), 'asc');
    expect(sorted).not.toBe(rows);
    expect(rows.map((r) => r.id)).toEqual(before);
    expect(sorted.map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('сортирует числа численно, а не как строки', () => {
    const rows = [
      row('r10', { n: 10 }),
      row('r2', { n: 2 }),
      row('rneg', { n: -5 }),
      row('r0', { n: 0 }),
    ];
    const p = prop('n', 'number');
    expect(sortRows(rows, p, 'asc').map((r) => r.id)).toEqual(['rneg', 'r0', 'r2', 'r10']);
    expect(sortRows(rows, p, 'desc').map((r) => r.id)).toEqual(['r10', 'r2', 'r0', 'rneg']);
  });

  it('сортирует даты как ISO-строки', () => {
    const rows = [
      row('a', { d: '2027-01-10' }),
      row('b', { d: '2026-12-31' }),
      row('c', { d: '2027-01-02' }),
    ];
    const p = prop('d', 'date');
    expect(sortRows(rows, p, 'asc').map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(sortRows(rows, p, 'desc').map((r) => r.id)).toEqual(['a', 'c', 'b']);
  });

  it('сортирует флажки: false < true', () => {
    const rows = [
      row('t', { c: true }),
      row('f', { c: false }),
      row('t2', { c: true }),
    ];
    const p = prop('c', 'checkbox');
    expect(sortRows(rows, p, 'asc').map((r) => r.id)).toEqual(['f', 't', 't2']);
    expect(sortRows(rows, p, 'desc').map((r) => r.id)).toEqual(['t', 't2', 'f']);
  });

  it('сортирует текст через localeCompare с русской локалью', () => {
    const rows = [
      row('a', { t: 'Яблоко' }),
      row('b', { t: 'арбуз' }),
      row('c', { t: 'Банан' }),
    ];
    const p = prop('t', 'text');
    const asc = sortRows(rows, p, 'asc').map((r) => r.cells.t);
    expect(asc).toEqual(['арбуз', 'Банан', 'Яблоко']);
    const desc = sortRows(rows, p, 'desc').map((r) => r.cells.t);
    expect(desc).toEqual(['Яблоко', 'Банан', 'арбуз']);
  });

  it('сортирует множественные значения по склеенной строке', () => {
    const rows = [
      row('a', { m: ['я'] }),
      row('b', { m: ['а', 'б'] }),
      row('c', { m: ['б'] }),
    ];
    const p = prop('m', 'multi', ['а', 'б', 'я']);
    expect(sortRows(rows, p, 'asc').map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  it('пустые значения всегда последние — и по возрастанию, и по убыванию', () => {
    const rows = [
      row('r1', { t: '' }),
      row('r2', { t: 'б' }),
      row('r3', { t: undefined }),
      row('r4', { t: 'а' }),
      row('r5', {}),
      row('r6', { t: null }),
    ];
    const p = prop('t', 'text');
    const asc = sortRows(rows, p, 'asc').map((r) => r.id);
    expect(asc.slice(0, 2)).toEqual(['r4', 'r2']);
    expect(new Set(asc.slice(2))).toEqual(new Set(['r1', 'r3', 'r5', 'r6']));
    const desc = sortRows(rows, p, 'desc').map((r) => r.id);
    expect(desc.slice(0, 2)).toEqual(['r2', 'r4']);
    expect(new Set(desc.slice(2))).toEqual(new Set(['r1', 'r3', 'r5', 'r6']));
  });

  it('пустые числа и пустые даты тоже уходят в конец', () => {
    const nums = [row('e', { n: '' }), row('a', { n: 5 }), row('u', { n: undefined })];
    const np = prop('n', 'number');
    const sortedNums = sortRows(nums, np, 'desc').map((r) => r.id);
    expect(sortedNums[0]).toBe('a');
    expect(new Set(sortedNums.slice(1))).toEqual(new Set(['e', 'u']));

    const dates = [
      row('e', { d: '' }),
      row('a', { d: '2027-01-15' }),
      row('b', { d: '2027-01-02' }),
      row('u', { d: undefined }),
    ];
    const dp = prop('d', 'date');
    const asc = sortRows(dates, dp, 'asc').map((r) => r.id);
    expect(asc.slice(0, 2)).toEqual(['b', 'a']);
    expect(new Set(asc.slice(2))).toEqual(new Set(['e', 'u']));
    const desc = sortRows(dates, dp, 'desc').map((r) => r.id);
    expect(desc.slice(0, 2)).toEqual(['a', 'b']);
    expect(new Set(desc.slice(2))).toEqual(new Set(['e', 'u']));
  });

  it('у флажков пустыми считаются только undefined, null и пустая строка, а не false', () => {
    const rows = [
      row('u', { c: undefined }),
      row('t', { c: true }),
      row('f', { c: false }),
      row('e', { c: '' }),
    ];
    const p = prop('c', 'checkbox');
    const asc = sortRows(rows, p, 'asc').map((r) => r.id);
    expect(asc.slice(0, 2)).toEqual(['f', 't']);
    expect(new Set(asc.slice(2))).toEqual(new Set(['u', 'e']));
    const desc = sortRows(rows, p, 'desc').map((r) => r.id);
    expect(desc.slice(0, 2)).toEqual(['t', 'f']);
    expect(new Set(desc.slice(2))).toEqual(new Set(['u', 'e']));
  });
});

describe('filterRows', () => {
  const makeDb = (): Database => ({
    id: 'd1',
    name: 'Тест',
    properties: [
      { id: 'title', name: 'Название', type: 'text' },
      {
        id: 'status',
        name: 'Статус',
        type: 'select',
        options: ['Не начато', 'В работе', 'Готово'],
      },
      { id: 'date', name: 'Дата', type: 'date' },
      { id: 'done', name: 'Готово', type: 'checkbox' },
      { id: 'tags', name: 'Теги', type: 'multi', options: ['дом', 'дело'] },
    ],
    rows: [
      row('r1', {
        title: 'Купить хлеб',
        status: 'В работе',
        date: '2027-01-10',
        done: false,
        tags: ['дом', 'дело'],
      }),
      row('r2', {
        title: 'Отчёт за квартал',
        status: 'Готово',
        date: '2027-01-15',
        done: true,
        tags: ['дело'],
      }),
      row('r3', {
        title: 'Позвонить маме',
        status: 'Не начато',
        date: '2027-02-01',
        done: false,
        tags: [],
      }),
      row('r4', { title: 'Без статуса', status: '', done: undefined }),
    ],
    views: [{ id: 'v1', name: 'Таблица', type: 'table' }],
    activeView: 'v1',
  });

  it('ищет подстроку без учёта регистра по значениям свойств', () => {
    const db = makeDb();
    expect(filterRows(db, 'хлеб').map((r) => r.id)).toEqual(['r1']);
    expect(filterRows(db, 'ХЛЕБ').map((r) => r.id)).toEqual(['r1']);
    expect(filterRows(db, 'квартал').map((r) => r.id)).toEqual(['r2']);
  });

  it('ищет по отформатированным значениям: статус, дата, флажок, мульти', () => {
    const db = makeDb();
    expect(filterRows(db, 'готово').map((r) => r.id)).toEqual(['r2']);
    expect(filterRows(db, '10.01.2027').map((r) => r.id)).toEqual(['r1']);
    expect(filterRows(db, '2027-01-10')).toEqual([]);
    expect(filterRows(db, '☑').map((r) => r.id)).toEqual(['r2']);
    // у r4 флажок undefined, а он форматируется в пустую строку, а не в «☐»
    expect(filterRows(db, '☐').map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(filterRows(db, 'дело').map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(filterRows(db, 'дом, дело').map((r) => r.id)).toEqual(['r1']);
  });

  it('пустой запрос возвращает копию всех строк', () => {
    const db = makeDb();
    const all = filterRows(db, '');
    expect(all.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(all).not.toBe(db.rows);
    expect(all).toEqual(db.rows);
    expect(filterRows(db, '   ').map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
  });

  it('неизвестный запрос даёт пустой список', () => {
    const db = makeDb();
    expect(filterRows(db, 'нет такого')).toEqual([]);
  });

  it('не ищет по названиям свойств', () => {
    const db = makeDb();
    expect(filterRows(db, 'Название')).toEqual([]);
  });
});

describe('groupRows', () => {
  const selectProp = prop('status', 'select', ['Не начато', 'В работе', 'Готово']);

  const makeDb = (rows: DbRow[]): Database => ({
    id: 'd1',
    name: 'Тест',
    properties: [
      selectProp,
      prop('title', 'text'),
      prop('done', 'checkbox'),
      prop('score', 'number'),
      prop('date', 'date'),
      prop('tags', 'multi', ['а', 'б']),
    ],
    rows,
    views: [{ id: 'v1', name: 'Таблица', type: 'table' }],
    activeView: 'v1',
  });

  it('select: по группе на каждую опцию в порядке options, даже пустые', () => {
    const db = makeDb([
      row('r1', { status: 'В работе' }),
      row('r2', { status: 'Готово' }),
      row('r3', { status: 'В работе' }),
    ]);
    const groups = groupRows(db, 'status');
    expect(groups.map((g) => g.label)).toEqual(['Не начато', 'В работе', 'Готово']);
    expect(groups.map((g) => g.id)).toEqual(['Не начато', 'В работе', 'Готово']);
    expect(groups[0]!.rows).toEqual([]);
    expect(groups[1]!.rows.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(groups[2]!.rows.map((r) => r.id)).toEqual(['r2']);
  });

  it('select: пустые и не подходящие к опциям значения попадают в группу «—»', () => {
    const db = makeDb([
      row('r1', { status: 'В работе' }),
      row('r2', { status: '' }),
      row('r3', { status: 'Чужое значение' }),
      row('r4', {}),
      row('r5', { status: null }),
      row('r6', { status: 'Готово' }),
    ]);
    const groups = groupRows(db, 'status');
    expect(groups.map((g) => g.label)).toEqual(['Не начато', 'В работе', 'Готово', '—']);
    expect(groups[3]!.rows.map((r) => r.id)).toEqual(['r2', 'r3', 'r4', 'r5']);
    expect(groups[3]!.id).not.toBe('—');
    expect(groups[3]!.id).not.toBe('Готово');
  });

  it('select: группа «—» не появляется, если таких строк нет', () => {
    const db = makeDb([row('r1', { status: 'Готово' })]);
    const groups = groupRows(db, 'status');
    expect(groups.map((g) => g.label)).toEqual(['Не начато', 'В работе', 'Готово']);
    expect(groups.some((g) => g.label === '—')).toBe(false);
  });

  it('select: если все строки пустые — остаются группы опций и «—»', () => {
    const db = makeDb([row('r1', {}), row('r2', { status: '' })]);
    const groups = groupRows(db, 'status');
    expect(groups.map((g) => g.label)).toEqual(['Не начато', 'В работе', 'Готово', '—']);
    expect(groups.slice(0, 3).every((g) => g.rows.length === 0)).toBe(true);
    expect(groups[3]!.rows.map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('select без options: все строки уходят в группу «—»', () => {
    const db: Database = {
      ...makeDb([row('r1', { status: 'x' })]),
      properties: [prop('status', 'select')],
    };
    const groups = groupRows(db, 'status');
    expect(groups.map((g) => g.label)).toEqual(['—']);
    expect(groups[0]!.rows.map((r) => r.id)).toEqual(['r1']);
  });

  it('checkbox: две группы «☑ Да» и «☐ Нет»', () => {
    const db = makeDb([
      row('r1', { done: true }),
      row('r2', { done: false }),
      row('r3', { done: true }),
      row('r4', {}),
      row('r5', { done: null }),
    ]);
    const groups = groupRows(db, 'done');
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.label)).toEqual(['☑ Да', '☐ Нет']);
    expect(groups[0]!.rows.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(groups[1]!.rows.map((r) => r.id)).toEqual(['r2', 'r4', 'r5']);
  });

  it('checkbox: обе группы есть всегда, даже если одна пустая', () => {
    const db = makeDb([row('r1', { done: true })]);
    const groups = groupRows(db, 'done');
    expect(groups.map((g) => g.label)).toEqual(['☑ Да', '☐ Нет']);
    expect(groups[0]!.rows.map((r) => r.id)).toEqual(['r1']);
    expect(groups[1]!.rows).toEqual([]);
  });

  it('text: группа на каждое значение в порядке появления, пустые — в «—»', () => {
    const db = makeDb([
      row('r1', { title: 'Альфа' }),
      row('r2', { title: 'Бета' }),
      row('r3', { title: 'Альфа' }),
      row('r4', { title: '' }),
      row('r5', {}),
      row('r6', { title: 'Гамма' }),
    ]);
    const groups = groupRows(db, 'title');
    expect(groups.map((g) => g.label)).toEqual(['Альфа', 'Бета', '—', 'Гамма']);
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([
      ['r1', 'r3'],
      ['r2'],
      ['r4', 'r5'],
      ['r6'],
    ]);
    expect(groups[0]!.id).toBe('Альфа');
    expect(groups[2]!.id).not.toBe('—');
  });

  it('number: ключи — отформатированные значения', () => {
    const db = makeDb([
      row('r1', { score: 5 }),
      row('r2', { score: 1 }),
      row('r3', { score: 5 }),
      row('r4', { score: 0 }),
      row('r5', {}),
    ]);
    const groups = groupRows(db, 'score');
    expect(groups.map((g) => g.label)).toEqual(['5', '1', '0', '—']);
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([
      ['r1', 'r3'],
      ['r2'],
      ['r4'],
      ['r5'],
    ]);
  });

  it('date: группировка по отформатированному значению в порядке появления', () => {
    const db = makeDb([
      row('r1', { date: '2027-01-05' }),
      row('r2', { date: '2027-01-05' }),
      row('r3', { date: '2027-01-06' }),
    ]);
    const groups = groupRows(db, 'date');
    expect(groups.map((g) => g.label)).toEqual(['05.01.2027', '06.01.2027']);
    expect(groups[0]!.rows.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(groups[1]!.rows.map((r) => r.id)).toEqual(['r3']);
  });

  it('multi: группировка по склеенному значению, пустые — в «—»', () => {
    const db = makeDb([
      row('r1', { tags: ['а', 'б'] }),
      row('r2', { tags: ['а', 'б'] }),
      row('r3', { tags: ['б'] }),
      row('r4', { tags: [] }),
      row('r5', {}),
    ]);
    const groups = groupRows(db, 'tags');
    expect(groups.map((g) => g.label)).toEqual(['а, б', 'б', '—']);
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([
      ['r1', 'r2'],
      ['r3'],
      ['r4', 'r5'],
    ]);
  });

  it('строки в группах — копии: исходные строки и база не меняются', () => {
    const db = makeDb([row('r1', { status: 'В работе', title: 'А' })]);
    const groups = groupRows(db, 'status');
    const groupRow = groups[1]!.rows[0]!;
    expect(groupRow).toEqual(db.rows[0]);
    expect(groupRow).not.toBe(db.rows[0]);
    expect(groupRow.cells).not.toBe(db.rows[0]!.cells);
    groupRow.cells.title = 'Изменено';
    expect(db.rows[0]!.cells.title).toBe('А');
  });

  it('неизвестное свойство: все строки в одной группе «—»', () => {
    const db = makeDb([row('r1', { title: 'А' }), row('r2', { title: 'Б' })]);
    const groups = groupRows(db, 'нет-такого');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.label).toBe('—');
    expect(groups[0]!.rows.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(groups[0]!.rows[0]).not.toBe(db.rows[0]);
  });

  it('неизвестное свойство и пустая база дают пустой список групп', () => {
    const db = makeDb([]);
    expect(groupRows(db, 'нет-такого')).toEqual([]);
    expect(groupRows(db, 'status').map((g) => g.label)).toEqual([
      'Не начато',
      'В работе',
      'Готово',
    ]);
  });
});

/** День недели ISO-даты, где 0 — понедельник, 6 — воскресенье (расчёт в UTC). */
function weekdayMonFirst(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() + 6) % 7;
}

describe('monthMatrix', () => {
  it('всегда возвращает 6 недель по 7 дней', () => {
    for (const [y, m] of [
      [2027, 0],
      [2024, 1],
      [2026, 10],
      [2026, 4],
    ] as const) {
      const weeks = monthMatrix(y, m);
      expect(weeks).toHaveLength(6);
      for (const week of weeks) expect(week).toHaveLength(7);
      expect(weeks.flat()).toHaveLength(42);
    }
  });

  it('январь 2027: 1-е — пятница, 31 день', () => {
    const jan = monthMatrix(2027, 0);
    expect(jan[0]).toEqual([null, null, null, null, '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(jan[1]).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
      '2027-01-09',
      '2027-01-10',
    ]);
    expect(jan[4]).toEqual([
      '2027-01-25',
      '2027-01-26',
      '2027-01-27',
      '2027-01-28',
      '2027-01-29',
      '2027-01-30',
      '2027-01-31',
    ]);
    expect(jan[5]).toEqual([null, null, null, null, null, null, null]);
    const dates = jan.flat().filter((x): x is string => x !== null);
    expect(dates).toHaveLength(31);
    expect(dates[0]).toBe('2027-01-01');
    expect(dates[30]).toBe('2027-01-31');
  });

  it('февраль 2024 (високосный): 1-е — четверг, 29 дней', () => {
    const feb = monthMatrix(2024, 1);
    expect(feb[0]).toEqual([
      null,
      null,
      null,
      '2024-02-01',
      '2024-02-02',
      '2024-02-03',
      '2024-02-04',
    ]);
    expect(feb[4]).toEqual(['2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', null, null, null]);
    expect(feb[5]).toEqual([null, null, null, null, null, null, null]);
    const dates = feb.flat().filter((x): x is string => x !== null);
    expect(dates).toHaveLength(29);
    expect(dates).toContain('2024-02-29');
    expect(dates).not.toContain('2024-02-30');
    expect(dates.every((d) => d.startsWith('2024-02-'))).toBe(true);
  });

  it('февраль 2027: 1-е — понедельник, 28 дней, ровно 4 заполненные недели', () => {
    const feb = monthMatrix(2027, 1);
    expect(feb[0]).toEqual([
      '2027-02-01',
      '2027-02-02',
      '2027-02-03',
      '2027-02-04',
      '2027-02-05',
      '2027-02-06',
      '2027-02-07',
    ]);
    expect(feb[3]).toEqual([
      '2027-02-22',
      '2027-02-23',
      '2027-02-24',
      '2027-02-25',
      '2027-02-26',
      '2027-02-27',
      '2027-02-28',
    ]);
    expect(feb[4]).toEqual([null, null, null, null, null, null, null]);
    expect(feb[5]).toEqual([null, null, null, null, null, null, null]);
    expect(feb.flat().filter((x) => x !== null)).toHaveLength(28);
  });

  it('ноябрь 2026: 1-е — воскресенье, поэтому первая неделя почти пустая', () => {
    const nov = monthMatrix(2026, 10);
    expect(nov[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(nov[1]).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      '2026-11-07',
      '2026-11-08',
    ]);
    expect(nov[5]).toEqual(['2026-11-30', null, null, null, null, null, null]);
    expect(nov.flat().filter((x) => x !== null)).toHaveLength(30);
  });

  it('май 2026: ровно 5 заполненных недель, 1-е — пятница', () => {
    const may = monthMatrix(2026, 4);
    expect(may[0]).toEqual([null, null, null, null, '2026-05-01', '2026-05-02', '2026-05-03']);
    expect(may[4]).toEqual([
      '2026-05-25',
      '2026-05-26',
      '2026-05-27',
      '2026-05-28',
      '2026-05-29',
      '2026-05-30',
      '2026-05-31',
    ]);
    expect(may[5]).toEqual([null, null, null, null, null, null, null]);
  });

  it('каждая дата стоит в своей колонке по дню недели, месяцы и дни дополнены нулями', () => {
    for (const [y, m] of [
      [2027, 0],
      [2024, 1],
      [2026, 10],
      [2026, 4],
      [2027, 8],
      [2026, 11],
      [2028, 1],
    ] as const) {
      const weeks = monthMatrix(y, m);
      for (const week of weeks) {
        week.forEach((cell, col) => {
          if (cell === null) return;
          expect(cell).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(weekdayMonFirst(cell)).toBe(col);
          expect(cell.startsWith(`${y}-${String(m + 1).padStart(2, '0')}-`)).toBe(true);
        });
      }
    }
    const sep = monthMatrix(2027, 8).flat().filter((x): x is string => x !== null);
    expect(sep[0]).toBe('2027-09-01');
    expect(sep).toContain('2027-09-30');
  });

  it('все даты месяца идут по порядку без пропусков', () => {
    const weeks = monthMatrix(2024, 1);
    const dates = weeks.flat().filter((x): x is string => x !== null);
    for (let i = 0; i < dates.length; i++) {
      const expected = `2024-02-${String(i + 1).padStart(2, '0')}`;
      expect(dates[i]).toBe(expected);
    }
  });
});

describe('rowsByDate', () => {
  const makeDb = (): Database => {
    const db = createDatabase();
    return {
      ...db,
      rows: [
        row('r1', { title: 'Первая', date: '2027-01-10' }),
        row('r2', { title: 'Вторая', date: '2027-01-15' }),
        row('r3', { title: 'Третья', date: '2027-01-10' }),
        row('r4', { title: 'Без даты', date: '' }),
        row('r5', { title: 'Без даты вовсе' }),
        row('r6', { title: 'С null', date: null }),
        row('r7', { title: 'Другой день', date: '2027-01-20' }),
      ],
    };
  };

  it('раскладывает строки по ISO-датам и пропускает пустые даты', () => {
    const db = makeDb();
    const ids = db.rows.map((r) => r.id);
    const map = rowsByDate(db, ids, 'date');
    expect(Object.keys(map).sort()).toEqual(['2027-01-10', '2027-01-15', '2027-01-20']);
    expect(map['2027-01-10']!.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(map['2027-01-15']!.map((r) => r.id)).toEqual(['r2']);
    expect(map['2027-01-20']!.map((r) => r.id)).toEqual(['r7']);
  });

  it('учитывает только переданные rowIds и сохраняет их порядок', () => {
    const db = makeDb();
    const map = rowsByDate(db, ['r3', 'r2', 'r1', 'r7', 'нет-такого'], 'date');
    expect(Object.keys(map).sort()).toEqual(['2027-01-10', '2027-01-15', '2027-01-20']);
    expect(map['2027-01-10']!.map((r) => r.id)).toEqual(['r3', 'r1']);
    expect(map['2027-01-15']!.map((r) => r.id)).toEqual(['r2']);
    expect(map['2027-01-20']!.map((r) => r.id)).toEqual(['r7']);
  });

  it('строки, не попавшие в rowIds, в результат не входят', () => {
    const db = makeDb();
    const map = rowsByDate(db, ['r1', 'r2'], 'date');
    expect(Object.keys(map).sort()).toEqual(['2027-01-10', '2027-01-15']);
    expect(map['2027-01-20']).toBeUndefined();
  });

  it('строки в результате — копии исходных', () => {
    const db = makeDb();
    const map = rowsByDate(db, ['r1'], 'date');
    const got = map['2027-01-10']![0]!;
    expect(got).toEqual(db.rows[0]);
    expect(got).not.toBe(db.rows[0]);
    expect(got.cells).not.toBe(db.rows[0]!.cells);
  });

  it('возвращает пустой объект для неизвестного свойства-даты или пустого списка', () => {
    const db = makeDb();
    expect(rowsByDate(db, db.rows.map((r) => r.id), 'нет-такого')).toEqual({});
    expect(rowsByDate(db, [], 'date')).toEqual({});
  });

  it('обрезает время у даты до ключа YYYY-MM-DD', () => {
    const db: Database = {
      ...makeDb(),
      rows: [row('r1', { date: '2027-01-20T15:30:00Z' }), row('r2', { date: ' 2027-01-20 ' })],
    };
    const map = rowsByDate(db, ['r1', 'r2'], 'date');
    expect(Object.keys(map)).toEqual(['2027-01-20']);
    expect(map['2027-01-20']!.map((r) => r.id)).toEqual(['r1', 'r2']);
  });
});

describe('addRow', () => {
  it('возвращает новую базу с пустой строкой и не меняет исходную', () => {
    const db = createDatabase('Тест');
    const snapshot = JSON.parse(JSON.stringify(db)) as Database;
    const next = addRow(db);

    expect(next).not.toBe(db);
    expect(next.rows).not.toBe(db.rows);
    expect(next.rows).toHaveLength(db.rows.length + 1);
    expect(db.rows).toHaveLength(2);
    expect(db).toEqual(snapshot);

    const added = next.rows[next.rows.length - 1]!;
    expect(added.id.length).toBeGreaterThan(0);
    expect(added.cells).toEqual({});
    expect(new Set(next.rows.map((r) => r.id)).size).toBe(next.rows.length);
    expect(next.properties).toBe(db.properties);
    expect(next.views).toBe(db.views);
    expect(next.activeView).toBe(db.activeView);
  });

  it('добавленные строки получают разные id', () => {
    const a = addRow(createDatabase());
    const b = addRow(a);
    expect(b.rows[2]!.id).not.toBe(b.rows[3]!.id);
  });
});

describe('updateCell', () => {
  it('меняет значение ячейки в новой базе, не трогая исходную', () => {
    const db = createDatabase('Тест');
    const target = db.rows[0]!;
    const snapshot = JSON.parse(JSON.stringify(db)) as Database;

    const next = updateCell(db, target.id, 'title', 'Новое значение');
    expect(next).not.toBe(db);
    expect(next.rows).not.toBe(db.rows);
    expect(next.rows[0]).not.toBe(target);
    expect(next.rows[0]!.cells.title).toBe('Новое значение');
    expect(next.rows[0]!.cells.status).toBe(target.cells.status);
    expect(next.rows[0]!.id).toBe(target.id);

    expect(db.rows[0]!.cells.title).toBe(target.cells.title);
    expect(db).toEqual(snapshot);
  });

  it('переиспользует неизменённые строки', () => {
    const db = createDatabase();
    const next = updateCell(db, db.rows[0]!.id, 'title', 'X');
    expect(next.rows[1]).toBe(db.rows[1]);
  });

  it('умеет добавлять новое значение, в том числе пустое', () => {
    const db = createDatabase();
    const id = db.rows[0]!.id;
    const withNew = updateCell(db, id, 'note', 'заметка');
    expect(withNew.rows[0]!.cells.note).toBe('заметка');
    expect(db.rows[0]!.cells.note).toBeUndefined();
    const cleared = updateCell(withNew, id, 'title', '');
    expect(cleared.rows[0]!.cells.title).toBe('');
    expect(withNew.rows[0]!.cells.title).not.toBe('');
  });

  it('если строка не найдена — возвращает новую базу с прежними данными', () => {
    const db = createDatabase();
    const next = updateCell(db, 'нет-такой', 'title', 'X');
    expect(next).not.toBe(db);
    expect(next.rows).not.toBe(db.rows);
    expect(next.rows).toEqual(db.rows);
    expect(db.rows[0]!.cells.title).toBe('Подготовить план');
  });
});

describe('addProperty', () => {
  it('добавляет свойство с новым id, не меняя исходную базу', () => {
    const db = createDatabase();
    const snapshot = JSON.parse(JSON.stringify(db)) as Database;
    const next = addProperty(db, 'Ссылка', 'url');

    expect(next).not.toBe(db);
    expect(next.properties).not.toBe(db.properties);
    expect(next.properties).toHaveLength(db.properties.length + 1);
    expect(db.properties).toHaveLength(4);
    expect(db).toEqual(snapshot);

    const added = next.properties[next.properties.length - 1]!;
    expect(added.name).toBe('Ссылка');
    expect(added.type).toBe('url');
    expect(added.id.length).toBeGreaterThan(0);
    expect(db.properties.some((p) => p.id === added.id)).toBe(false);
    expect(added.options).toBeUndefined();
    expect(next.rows).toBe(db.rows);
    expect(next.views).toBe(db.views);
  });

  it('для select и multi создаёт пустой список options', () => {
    const db = createDatabase();
    const withSelect = addProperty(db, 'Приоритет', 'select');
    const sel = withSelect.properties[withSelect.properties.length - 1]!;
    expect(sel.options).toEqual([]);
    const withMulti = addProperty(withSelect, 'Теги', 'multi');
    expect(withMulti.properties[withMulti.properties.length - 1]!.options).toEqual([]);
  });

  it('подставляет имя по умолчанию для пустого названия', () => {
    const db = createDatabase();
    expect(addProperty(db, '  ', 'number').properties[
    addProperty(db, '  ', 'number').properties.length - 1
  ]!.name).toBe('Свойство');
  });

  it('новое свойство можно сразу заполнить через updateCell', () => {
    const db = addProperty(createDatabase(), 'Оценка', 'number');
    const propId = db.properties[db.properties.length - 1]!.id;
    const next = updateCell(db, db.rows[0]!.id, propId, 5);
    expect(next.rows[0]!.cells[propId]).toBe(5);
  });
});

describe('deleteRow', () => {
  it('удаляет строку в новой базе, не меняя исходную', () => {
    const db = createDatabase();
    const removed = db.rows[0]!;
    const snapshot = JSON.parse(JSON.stringify(db)) as Database;

    const next = deleteRow(db, removed.id);
    expect(next).not.toBe(db);
    expect(next.rows).not.toBe(db.rows);
    expect(next.rows).toHaveLength(db.rows.length - 1);
    expect(next.rows.map((r) => r.id)).not.toContain(removed.id);
    expect(next.rows.map((r) => r.id)).toEqual([db.rows[1]!.id]);

    expect(db.rows).toHaveLength(2);
    expect(db.rows[0]).toBe(removed);
    expect(db).toEqual(snapshot);
  });

  it('неизвестный id ничего не меняет в данных', () => {
    const db = createDatabase();
    const next = deleteRow(db, 'нет-такой');
    expect(next.rows).toEqual(db.rows);
    expect(next.rows).not.toBe(db.rows);
  });

  it('удаление всех строк даёт пустой список', () => {
    let db = createDatabase();
    for (const r of [...db.rows]) db = deleteRow(db, r.id);
    expect(db.rows).toEqual([]);
    expect(db.properties).toHaveLength(4);
    expect(db.views).toHaveLength(6);
  });
});

describe('serializeDatabase / parseDatabase', () => {
  it('сериализует в JSON-строку и восстанавливает без потерь', () => {
    const db = createDatabase('Проекты');
    const json = serializeDatabase(db);
    expect(typeof json).toBe('string');
    expect(() => JSON.parse(json)).not.toThrow();
    const restored = parseDatabase(json);
    expect(restored).not.toBeNull();
    expect(restored).toEqual(db);
    expect(restored).not.toBe(db);
  });

  it('сохраняет изменения: новые строки, свойства и значения ячеек', () => {
    let db = createDatabase('Проекты');
    db = addProperty(db, 'Оценка', 'number');
    db = addProperty(db, 'Теги', 'multi');
    const scoreId = db.properties.find((p) => p.name === 'Оценка')!.id;
    const tagsId = db.properties.find((p) => p.name === 'Теги')!.id;
    db = addRow(db);
    const added = db.rows[db.rows.length - 1]!;
    db = updateCell(db, added.id, 'title', 'Новая задача');
    db = updateCell(db, added.id, scoreId, 7);
    db = updateCell(db, added.id, tagsId, ['дом', 'дело']);
    db = updateCell(db, added.id, 'date', '2027-03-08');
    db = updateCell(db, added.id, 'done', false);
    db = deleteRow(db, db.rows[0]!.id);

    const restored = parseDatabase(serializeDatabase(db));
    expect(restored).toEqual(db);
    expect(restored!.rows[restored!.rows.length - 1]!.cells[scoreId]).toBe(7);
    expect(restored!.rows[restored!.rows.length - 1]!.cells[tagsId]).toEqual(['дом', 'дело']);
  });

  it('сохраняет настройки представлений и активное представление', () => {
    const base = createDatabase();
    const board = base.views.find((v) => v.type === 'board')!;
    const db: Database = {
      ...base,
      activeView: board.id,
      views: [
        ...base.views,
        {
          id: 'v-sorted',
          name: 'Сортированная таблица',
          type: 'table',
          sortProp: 'date',
          sortDir: 'desc',
        },
      ],
    };
    const restored = parseDatabase(serializeDatabase(db))!;
    expect(restored).toEqual(db);
    expect(restored.activeView).toBe(board.id);
    expect(restored.views[restored.views.length - 1]).toMatchObject({
    sortProp: 'date',
    sortDir: 'desc',
  });
  });

  it('сохраняет null и пустые массивы в ячейках', () => {
    let db = createDatabase();
    db = updateCell(db, db.rows[0]!.id, 'title', null);
    db = updateCell(db, db.rows[0]!.id, 'done', true);
    db = addProperty(db, 'Метки', 'multi');
    const multiId = db.properties[db.properties.length - 1]!.id;
    db = updateCell(db, db.rows[0]!.id, multiId, []);
    const restored = parseDatabase(serializeDatabase(db))!;
    expect(restored).toEqual(db);
    expect(restored.rows[0]!.cells.title).toBeNull();
    expect(restored.rows[0]!.cells.done).toBe(true);
    expect(restored.rows[0]!.cells[multiId]).toEqual([]);
  });

  it('возвращает null на некорректный JSON', () => {
    expect(parseDatabase('bad')).toBeNull();
    expect(parseDatabase('')).toBeNull();
    expect(parseDatabase('{')).toBeNull();
    expect(parseDatabase('null')).toBeNull();
    expect(parseDatabase('undefined')).toBeNull();
  });

  it('возвращает null, если JSON — не объект базы', () => {
    expect(parseDatabase('123')).toBeNull();
    expect(parseDatabase('"строка"')).toBeNull();
    expect(parseDatabase('true')).toBeNull();
    expect(parseDatabase('[]')).toBeNull();
    expect(parseDatabase('{}')).toBeNull();
  });

  it('возвращает null при отсутствии обязательных полей', () => {
    const db = createDatabase();
    const drop = (field: keyof Database) => {
      const copy: Record<string, unknown> = { ...db };
      delete copy[field];
      return JSON.stringify(copy);
    };
    for (const field of ['id', 'name', 'properties', 'rows', 'views', 'activeView'] as const) {
      expect(parseDatabase(drop(field))).toBeNull();
    }
    expect(parseDatabase(JSON.stringify({ ...db, id: '' }))).toBeNull();
    expect(parseDatabase(JSON.stringify({ ...db, activeView: '' }))).toBeNull();
    expect(parseDatabase(JSON.stringify({ ...db, name: 42 }))).toBeNull();
    expect(parseDatabase(JSON.stringify({ ...db, properties: 'нет' }))).toBeNull();
    expect(parseDatabase(JSON.stringify({ ...db, rows: null }))).toBeNull();
    expect(parseDatabase(JSON.stringify({ ...db, views: {} }))).toBeNull();
  });

  it('возвращает null при некорректном свойстве', () => {
    const db = createDatabase();
    const withProps = (properties: unknown) =>
      parseDatabase(JSON.stringify({ ...db, properties }));
    expect(withProps([null])).toBeNull();
    expect(withProps([{ id: '', name: 'A', type: 'text' }])).toBeNull();
    expect(withProps([{ id: 'a', name: 'A', type: 'нет-типа' }])).toBeNull();
    expect(withProps([{ id: 'a', type: 'text' }])).toBeNull();
    expect(withProps([{ id: 'a', name: 'A', type: 'select', options: 'да' }])).toBeNull();
    expect(withProps([{ id: 'a', name: 'A', type: 'select', options: [1, 2] }])).toBeNull();
    expect(withProps([{ id: 'a', name: 'A', type: 'text', options: null }])).toBeNull();
    expect(withProps([{ id: 'a', name: 'A', type: 'multi', options: ['x'] }])).not.toBeNull();
  });

  it('возвращает null при некорректной строке или значении ячейки', () => {
    const db = createDatabase();
    const withRows = (rows: unknown) => parseDatabase(JSON.stringify({ ...db, rows }));
    expect(withRows([null])).toBeNull();
    expect(withRows([{ id: '', cells: {} }])).toBeNull();
    expect(withRows([{ id: 'r' }])).toBeNull();
    expect(withRows([{ id: 'r', cells: null }])).toBeNull();
    expect(withRows([{ id: 'r', cells: [] }])).toBeNull();
    expect(withRows([{ id: 'r', cells: { title: { вложенный: 1 } } }])).toBeNull();
    expect(withRows([{ id: 'r', cells: { tags: ['a', 1] } }])).toBeNull();
    expect(
      withRows([{ id: 'r', cells: { a: 'x', b: 1, c: true, d: null, e: ['y'] } }]),
    ).not.toBeNull();
  });

  it('возвращает null при некорректном представлении', () => {
    const db = createDatabase();
    const withViews = (views: unknown) => parseDatabase(JSON.stringify({ ...db, views }));
    expect(withViews([null])).toBeNull();
    expect(withViews([{ id: '', name: 'В', type: 'table' }])).toBeNull();
    expect(withViews([{ id: 'v', name: 'В', type: 'kanban' }])).toBeNull();
    expect(withViews([{ id: 'v', type: 'table' }])).toBeNull();
    expect(withViews([{ id: 'v', name: 'В', type: 'board', groupBy: 5 }])).toBeNull();
    expect(withViews([{ id: 'v', name: 'В', type: 'board', titleProp: null }])).toBeNull();
    expect(withViews([{ id: 'v', name: 'В', type: 'calendar', dateProp: 1 }])).toBeNull();
    expect(
      withViews([{ id: 'v', name: 'В', type: 'table', sortProp: 'x', sortDir: 'up' }]),
    ).toBeNull();
    expect(
      withViews([{ id: 'v', name: 'В', type: 'table', sortProp: 'x', sortDir: 'asc' }]),
    ).not.toBeNull();
  });

  it('принимает минимальную пустую базу', () => {
    const json = JSON.stringify({
      id: 'd',
      name: 'Пустая',
      properties: [],
      rows: [],
      views: [],
      activeView: 'v',
    });
    expect(parseDatabase(json)).toEqual({
      id: 'd',
      name: 'Пустая',
      properties: [],
      rows: [],
      views: [],
      activeView: 'v',
    });
  });

  it('отбрасывает лишние поля', () => {
    const db = createDatabase();
    const extended = {
      ...db,
      extra: 'лишнее',
      properties: db.properties.map((p) => ({ ...p, extraProp: 1 })),
      rows: db.rows.map((r) => ({ ...r, extraRow: true })),
      views: db.views.map((v) => ({ ...v, extraView: true })),
    };
    const restored = parseDatabase(JSON.stringify(extended));
    expect(restored).toEqual(db);
    expect(restored).not.toHaveProperty('extra');
    expect(restored!.rows[0]).not.toHaveProperty('extraRow');
  });

  it('parseDatabase(serializeDatabase(db)) устойчив к повторному циклу', () => {
    const db = createDatabase('Цикл');
    const once = parseDatabase(serializeDatabase(db))!;
    const twice = parseDatabase(serializeDatabase(once))!;
    expect(twice).toEqual(once);
  });
});
