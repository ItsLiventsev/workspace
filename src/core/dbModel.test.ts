import { describe, expect, it } from 'vitest';
import {
  DB_PROP_TYPES,
  DB2_VIEW_LABELS,
  buildFormFields,
  computeLookup,
  createRecordFromTemplate,
  csvImportToTable,
  evaluateFormula,
  feedItems,
  formatBaseEmbed,
  formatDbValue,
  formatFormulaResult,
  formulaSuggestions,
  normalizeCellValue,
  normalizeFile,
  normalizeProgress,
  normalizeRating,
  normalizeTimestamp,
  parseBaseEmbed,
  parseBaseFile,
  parseCsv,
  parseRelationIds,
  parseViews,
  removeView,
  resolveRelation,
  serializeBaseFile,
  serializeViews,
  tableToCsv,
  upsertView,
} from './dbModel';
import type { Db2Column, Db2Row, DbViewConfig } from './dbModel';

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

describe('типы свойств v2', () => {
  it('DB_PROP_TYPES содержит расширенные типы с русскими подписями', () => {
    const values = DB_PROP_TYPES.map((p) => p.value);
    for (const type of [
      'text',
      'number',
      'select',
      'multi',
      'date',
      'checkbox',
      'url',
      'relation',
      'lookup',
      'formula',
      'rating',
      'progress',
      'file',
      'created',
      'updated',
    ]) {
      expect(values).toContain(type);
    }
    expect(new Set(values).size).toBe(values.length);
    for (const p of DB_PROP_TYPES) {
      expect(p.label.length).toBeGreaterThan(0);
      // eslint-disable-next-line no-control-regex
      expect(/[\u0400-\u04FF]/.test(p.label)).toBe(true);
    }
    expect(DB2_VIEW_LABELS.form).toBe('Форма');
    expect(DB2_VIEW_LABELS.feed).toBe('Лента');
  });
});

describe('нормализация значений', () => {
  it('normalizeProgress ограничивает 0..100 и понимает проценты', () => {
    expect(normalizeProgress(42)).toBe(42);
    expect(normalizeProgress('42%')).toBe(42);
    expect(normalizeProgress(' 12,5 % ')).toBe(12.5);
    expect(normalizeProgress(150)).toBe(100);
    expect(normalizeProgress(-5)).toBe(0);
    expect(normalizeProgress('abc')).toBe(0);
    expect(normalizeProgress(null)).toBe(0);
    expect(normalizeProgress(75, 50)).toBe(50);
  });

  it('normalizeRating поддерживает шаг 0.5 и целый, ограничивает 0..5', () => {
    expect(normalizeRating(4.3)).toBe(4.5);
    expect(normalizeRating(4.3, { step: 1 })).toBe(4);
    expect(normalizeRating('3,7')).toBe(3.5);
    expect(normalizeRating(10)).toBe(5);
    expect(normalizeRating(-1)).toBe(0);
    expect(normalizeRating('x')).toBe(0);
    expect(normalizeRating(7, { max: 10, step: 1 })).toBe(7);
  });

  it('normalizeFile принимает строку и список, убирает пустые и повторы', () => {
    expect(normalizeFile('a.png, b.png\n c.png')).toEqual(['a.png', 'b.png', 'c.png']);
    expect(normalizeFile([' a.png ', 'a.png', '', 'b.png'])).toEqual(['a.png', 'b.png']);
    expect(normalizeFile([{ name: 'doc.pdf' }])).toEqual(['doc.pdf']);
    expect(normalizeFile(null)).toEqual([]);
  });

  it('normalizeTimestamp и normalizeCellValue приводят created/updated и другие типы', () => {
    expect(normalizeTimestamp(0)).toBe('1970-01-01T00:00:00.000Z');
    expect(normalizeTimestamp(1700000000000)).toBe(new Date(1700000000000).toISOString());
    expect(normalizeTimestamp(1700000000)).toBe(new Date(1700000000000).toISOString());
    expect(normalizeTimestamp('2027-01-05T10:00:00Z')).toBe('2027-01-05T10:00:00.000Z');
    expect(normalizeTimestamp('мусор')).toBe('');
    expect(normalizeTimestamp(null)).toBe('');

    expect(normalizeCellValue('checkbox', 'да')).toBe(true);
    expect(normalizeCellValue('checkbox', 'нет')).toBe(false);
    expect(normalizeCellValue('number', '1 234,5')).toBe(1234.5);
    expect(normalizeCellValue('number', 'abc')).toBe('');
    expect(normalizeCellValue('date', '05.01.2027')).toBe('2027-01-05');
    expect(normalizeCellValue('multi', 'a, b; c')).toEqual(['a', 'b', 'c']);
    expect(normalizeCellValue('relation', ['r1', 'r2'])).toBe('r1, r2');
    expect(normalizeCellValue('updated', 1700000000000)).toBe('2023-11-14T22:13:20.000Z');
    expect(formatDbValue('progress', 42)).toBe('42%');
    expect(formatDbValue('checkbox', true)).toBe('☑');
    expect(formatDbValue('file', ['a', 'b'])).toBe('a, b');
  });
});

describe('представления «Форма» и «Лента»', () => {
  it('buildFormFields готовит значения по умолчанию и существующую запись', () => {
    const columns = [
      col('title', 'text', { required: true }),
      col('done', 'checkbox'),
      col('rate', 'rating'),
      col('progress', 'progress', { max: 50 }),
      col('rel', 'relation'),
      col('sum', 'formula', { formula: '1+1' }),
      col('created', 'created'),
      col('files', 'file'),
    ];
    const fields = buildFormFields(columns);
    expect(fields).toHaveLength(8);
    expect(fields[0]).toMatchObject({ id: 'title', value: '', required: true, readonly: false });
    expect(fields[1].value).toBe(false);
    expect(fields[2].value).toBe(0);
    expect(fields[2].step).toBe(0.5);
    expect(fields[3]).toMatchObject({ value: 0, max: 50, display: '0%' });
    expect(fields[4].value).toBe('');
    expect(fields[5]).toMatchObject({ readonly: true, value: '' });
    expect(fields[6].readonly).toBe(true);
    expect(fields[7].value).toEqual([]);

    const existing = buildFormFields(columns, {
      id: 'r1',
      cells: { title: 'Задача', done: true, rate: 4.7, progress: 80, created: '' },
      createdAt: '2027-01-01T00:00:00.000Z',
    });
    expect(existing[0].value).toBe('Задача');
    expect(existing[2].value).toBe(4.5);
    expect(existing[3].value).toBe(50);
    expect(existing[3].display).toBe('50%');
    expect(existing[6].value).toBe('2027-01-01T00:00:00.000Z');
    expect(existing[6].display).toBe('2027-01-01T00:00:00.000Z');
  });

  it('feedItems сортирует по дате, находит заголовок/текст и применяет лимит', () => {
    const columns = [
      col('title', 'text'),
      col('body', 'text'),
      col('day', 'date'),
    ];
    const rows = [
      row('r1', { title: 'Первая', body: 'Текст 1', day: '2027-01-01' }),
      row('r2', { title: 'Вторая', body: 'Текст 2', day: '2027-01-03' }),
      row('r3', { title: '', body: 'Текст 3', day: '2027-01-02' }),
      row('r4', { title: 'Без даты', body: 'Текст 4', day: '' }),
    ];
    const desc = feedItems(rows, columns);
    expect(desc.map((i) => i.id)).toEqual(['r2', 'r3', 'r1', 'r4']);
    expect(desc[0]).toMatchObject({ title: 'Вторая', text: 'Текст 2', timestamp: '2027-01-03' });
    expect(desc[1].title).toBe('Без названия');
    expect(desc[0].props.map((p) => p.id)).toEqual(['title', 'body', 'day']);
    expect(desc[0].props[2].display).toBe('2027-01-03');

    expect(feedItems(rows, columns, { order: 'asc' }).map((i) => i.id)).toEqual([
      'r1',
      'r3',
      'r2',
      'r4',
    ]);
    expect(feedItems(rows, columns, { limit: 2 }).map((i) => i.id)).toEqual(['r2', 'r3']);
    expect(feedItems([], columns)).toEqual([]);
  });
});

describe('сохраняемые view и .base', () => {
  const views: DbViewConfig[] = [
    {
      id: 'v1',
      name: 'Все',
      type: 'table',
      filter: { query: 'план', mode: 'and', conds: [{ col: 'status', op: 'equals', value: 'В работе' }] },
      sorts: [{ col: 'date', dir: 'desc' }],
      hidden: ['done'],
      statistics: { date: 'count' },
    },
    { id: 'v2', name: 'Лента', type: 'feed' },
    { id: 'v3', name: 'Форма', type: 'form', titleProp: 'title' },
  ];

  it('serializeViews/parseViews переживают круг и битые данные', () => {
    const text = serializeViews(views);
    expect(parseViews(text)).toEqual(views);
    expect(parseViews('не json')).toEqual([]);
    expect(parseViews('{"a":1}')).toEqual([]);
    expect(parseViews('')).toEqual([]);
    const mixed = JSON.stringify([
      { id: 'ok', name: 'Ок', type: 'list', sorts: [{ col: 'a', dir: 'неверно' }, { nope: 1 }], hidden: ['x', 1, ''] },
      { id: '', name: 'Без id', type: 'table' },
      { id: 'bad', name: 'Плохой тип', type: 'unknown' },
      null,
    ]);
    const parsed = parseViews(mixed);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      id: 'ok',
      name: 'Ок',
      type: 'list',
      sorts: [{ col: 'a', dir: 'asc' }],
      hidden: ['x'],
    });
  });

  it('upsertView/removeView не мутируют исходный список', () => {
    const added = upsertView(views, { id: 'v4', name: 'Доска', type: 'board', groupBy: 'status' });
    expect(added).toHaveLength(4);
    expect(views).toHaveLength(3);
    expect(added[3].groupBy).toBe('status');

    const replaced = upsertView(views, { id: 'v2', name: 'Новая лента', type: 'feed', limit: 5 } as DbViewConfig);
    expect(replaced).toHaveLength(3);
    expect(replaced[1].name).toBe('Новая лента');
    expect(views[1].name).toBe('Лента');

    const removed = removeView(views, 'v2');
    expect(removed.map((v) => v.id)).toEqual(['v1', 'v3']);
    expect(views).toHaveLength(3);
    expect(removeView(views, 'нет')).toHaveLength(3);
  });

  it('serializeBaseFile/parseBaseFile работают как sidecar-файл .base', () => {
    const json = serializeBaseFile(views, { name: 'Проекты' });
    const parsed = parseBaseFile(json);
    expect(parsed).not.toBeNull();
    expect(parsed?.format).toBe('itsnotes-base');
    expect(parsed?.version).toBe(1);
    expect(parsed?.name).toBe('Проекты');
    expect(parsed?.views).toEqual(views);
    expect(parseBaseFile(serializeBaseFile(views))?.name).toBeUndefined();

    // Терпимость к массиву и одиночному view.
    expect(parseBaseFile(JSON.stringify(views))?.views).toHaveLength(3);
    expect(parseBaseFile(JSON.stringify({ id: 'one', name: 'Один', type: 'form' }))?.views).toHaveLength(1);
    expect(parseBaseFile('{битый')).toBeNull();
    expect(parseBaseFile('')).toBeNull();
    expect(parseBaseFile('42')).toBeNull();
    const partial = parseBaseFile(
      JSON.stringify({ format: 'itsnotes-base', version: 1, views: [{ id: 'a', name: 'A', type: 'feed' }, { id: 'b', type: 'nope' }] }),
    );
    expect(partial?.views.map((v) => v.id)).toEqual(['a']);
  });

  it('formatBaseEmbed/parseBaseEmbed поддерживают #View и устойчивы к мусору', () => {
    expect(formatBaseEmbed('Проекты')).toBe('![[Проекты.base]]');
    expect(formatBaseEmbed('Проекты', 'Задачи')).toBe('![[Проекты.base#Задачи]]');
    expect(formatBaseEmbed('Проекты.base', 'Задачи')).toBe('![[Проекты.base#Задачи]]');
    expect(formatBaseEmbed('  Моя   база  ', '  Все  ')).toBe('![[Моя база.base#Все]]');
    expect(formatBaseEmbed('')).toBe('');
    expect(formatBaseEmbed('Имя', '')).toBe('![[Имя.base]]');

    expect(parseBaseEmbed('![[Проекты.base#Задачи]]')).toEqual({ name: 'Проекты', view: 'Задачи' });
    expect(parseBaseEmbed('![[Проекты.base]]')).toEqual({ name: 'Проекты' });
    expect(parseBaseEmbed('Проекты.base#Задачи')).toEqual({ name: 'Проекты', view: 'Задачи' });
    expect(parseBaseEmbed('![[Проекты.base#Задачи|алиас]]')).toEqual({ name: 'Проекты', view: 'Задачи' });
    expect(parseBaseEmbed('![[Проекты#Задачи]]')).toBeNull();
    expect(parseBaseEmbed('![[.base]]')).toBeNull();
    expect(parseBaseEmbed('обычный текст')).toBeNull();
    expect(parseBaseEmbed('')).toBeNull();

    for (const v of views) {
      const ref = formatBaseEmbed('База', v.name);
      expect(parseBaseEmbed(ref)).toEqual({ name: 'База', view: v.name });
    }
  });
});

describe('формулы', () => {
  it('арифметика, приоритеты, строки и тернарный оператор', () => {
    expect(evaluateFormula('1 + 2 * 3')).toBe(7);
    expect(evaluateFormula('(1 + 2) * 3')).toBe(9);
    expect(evaluateFormula('10 / 4')).toBe(2.5);
    expect(evaluateFormula('10 % 3')).toBe(1);
    expect(evaluateFormula('-2 * -3')).toBe(6);
    expect(evaluateFormula('0.1 + 0.2')).toBe(0.3);
    expect(evaluateFormula('"a" + "b"')).toBe('ab');
    expect(evaluateFormula("'Привет, ' + note.title", { note: { title: 'мир' } })).toBe(
      'Привет, мир',
    );
    expect(evaluateFormula('1 / 0')).toBeNull();
    expect(evaluateFormula('10 % 0')).toBeNull();
    expect(evaluateFormula('1 +')).toBeNull();
    expect(evaluateFormula('(1 + 2')).toBeNull();
    expect(evaluateFormula('')).toBeNull();
  });

  it('сравнения, логика и функции', () => {
    expect(evaluateFormula('2 > 1')).toBe(true);
    expect(evaluateFormula('2 >= 2')).toBe(true);
    expect(evaluateFormula('"a" < "b"')).toBe(true);
    expect(evaluateFormula('1 == 1')).toBe(true);
    expect(evaluateFormula('1 = 1')).toBe(true);
    expect(evaluateFormula('1 != 2')).toBe(true);
    expect(evaluateFormula('1 == "1"')).toBe(true);
    expect(evaluateFormula('true && !false')).toBe(true);
    expect(evaluateFormula('false || true')).toBe(true);
    expect(evaluateFormula('not false')).toBe(true);
    expect(evaluateFormula('1 > 2 ? "да" : "нет"')).toBe('нет');
    expect(evaluateFormula('1 < 2 ? "да" : "нет"')).toBe('да');

    expect(evaluateFormula('if(note.score >= 60, "зачёт", "пересдача")', { note: { score: 75 } })).toBe(
      'зачёт',
    );
    expect(evaluateFormula('round(2.345, 2)')).toBe(2.35);
    expect(evaluateFormula('sum(1, 2, "3")')).toBe(6);
    expect(evaluateFormula('min(5, 2, 9)')).toBe(2);
    expect(evaluateFormula('max(5, 2, 9)')).toBe(9);
    expect(evaluateFormula('number("12,5")')).toBe(12.5);
    expect(evaluateFormula('number("abc")')).toBeNull();
    expect(evaluateFormula('date("2027-01-05T10:00:00Z")')).toBe('2027-01-05');
    expect(evaluateFormula('date(0)')).toBe('1970-01-01');
    expect(evaluateFormula('length("Привет")')).toBe(6);
    expect(evaluateFormula('lower("ПРИВЕТ")')).toBe('привет');
    expect(evaluateFormula('upper("привет")')).toBe('ПРИВЕТ');
    expect(evaluateFormula('contains("Живые блоки", "блок")')).toBe(true);
    expect(evaluateFormula('contains("Живые блоки", "нет")')).toBe(false);
    expect(evaluateFormula('abs(-3) + floor(2.9) + ceil(2.1)')).toBe(8);
    expect(evaluateFormula('неизвестная(1)')).toBeNull();
    expect(evaluateFormula('alert(1)')).toBeNull();
    expect(formatFormulaResult(true)).toBe('Да');
    expect(formatFormulaResult(null)).toBe('');
    expect(formatFormulaResult(42.5)).toBe('42.5');
  });

  it('контексты note/file/formula и защита от циклов', () => {
    const ctx = {
      note: { title: 'Задача', price: 10, qty: 3, tags: ['a', 'b'] },
      file: { name: 'задача-1.md', folder: 'Проекты' },
      formula: {
        total: 'note.price * note.qty',
        withVat: 'formula.total * 1.2',
        literal: '"готово"',
        wrapped: { value: 'строка' },
        broken: '1 +',
        self: 'formula.self',
        a: 'formula.b + 1',
        b: 'formula.a + 1',
      },
    };
    expect(evaluateFormula('note.title', ctx)).toBe('Задача');
    expect(evaluateFormula('length(note.tags)', ctx)).toBe(4);
    expect(evaluateFormula('file.name', ctx)).toBe('задача-1.md');
    expect(evaluateFormula('file.name + " (" + file.folder + ")"', ctx)).toBe(
      'задача-1.md (Проекты)',
    );
    expect(evaluateFormula('formula.total', ctx)).toBe(30);
    expect(evaluateFormula('formula.withVat', ctx)).toBe(36);
    expect(evaluateFormula('formula.literal', ctx)).toBe('готово');
    expect(evaluateFormula('formula.wrapped', ctx)).toBe('строка');
    expect(evaluateFormula('formula.broken', ctx)).toBeNull();
    expect(evaluateFormula('formula.self', ctx)).toBeNull();
    expect(evaluateFormula('formula.a', ctx)).toBeNull();
    expect(evaluateFormula('formula.нет', ctx)).toBeNull();
    expect(evaluateFormula('note.нет', ctx)).toBeNull();
    expect(evaluateFormula('note.missing + "!"', ctx)).toBe('!');
    expect(evaluateFormula('file.name', undefined)).toBeNull();
    // Попытка выйти за пределы безопасного вычислителя.
    expect(evaluateFormula('globalThis.process.exit()')).toBeNull();
    expect(evaluateFormula('note.constructor', { note: { constructor: 'secret' } })).toBe('secret');
  });

  it('formulaSuggestions фильтрует статический справочник по префиксу', () => {
    const all = formulaSuggestions();
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(all.every((s) => s.description.length > 0)).toBe(true);

    const su = formulaSuggestions('su');
    expect(su.some((s) => s.text === 'sum(')).toBe(true);
    expect(su.some((s) => s.text === 'min(')).toBe(false);

    expect(formulaSuggestions('IF').map((s) => s.text)).toContain('if(');
    expect(formulaSuggestions('note.').every((s) => s.kind === 'note')).toBe(true);
    expect(formulaSuggestions('note.t').map((s) => s.text)).toContain('note.title');
    expect(formulaSuggestions('file.').map((s) => s.text)).toContain('file.name');
    expect(formulaSuggestions('formula.').map((s) => s.text)).toContain('formula.<имя>');
    expect(formulaSuggestions('совсем-нет')).toEqual([]);
  });
});

describe('relation и lookup', () => {
  const people = [
    row('p1', { name: 'Анна', hours: 8, tags: ['a', 'b'] }),
    row('p2', { name: 'Борис', hours: 12 }),
    row('p3', { name: 'Вера', hours: '' }),
  ];

  it('parseRelationIds и resolveRelation сохраняют порядок id и пропускают неизвестные', () => {
    expect(parseRelationIds('p1, p2,p1')).toEqual(['p1', 'p2']);
    expect(parseRelationIds(['p2', ' p3 '])).toEqual(['p2', 'p3']);
    expect(parseRelationIds('')).toEqual([]);
    expect(parseRelationIds(null)).toEqual([]);

    const rec = row('t1', { links: 'p2, p9, p1' });
    expect(resolveRelation(rec, 'links', people).map((r) => r.id)).toEqual(['p2', 'p1']);
    expect(resolveRelation(rec, col('links', 'relation'), people).map((r) => r.id)).toEqual([
      'p2',
      'p1',
    ]);
    expect(resolveRelation(null, 'links', people)).toEqual([]);
    expect(resolveRelation(rec, 'other', people)).toEqual([]);
    const byName = col('links', 'relation', { relatedField: 'name' });
    const recName = row('t2', { links: 'Вера, Анна' });
    expect(resolveRelation(recName, byName, people).map((r) => r.id)).toEqual(['p3', 'p1']);
  });

  it('computeLookup считает first/sum/count/list', () => {
    const rec = row('t1', { links: 'p1, p2' });
    expect(computeLookup(people, rec.cells.links, 'name')).toBe('Анна');
    expect(computeLookup(people, 'p3, p2', 'name')).toBe('Вера');
    expect(computeLookup(people, 'p1, p2', 'hours', 'sum')).toBe('20');
    expect(computeLookup(people, 'p1, p3', 'hours', 'sum')).toBe('8');
    expect(computeLookup(people, 'p3', 'hours', 'sum')).toBe('');
    expect(computeLookup(people, 'p1, p2, p9', 'name', 'count')).toBe('2');
    expect(computeLookup(people, 'p1, p2', 'tags', 'list')).toBe('a, b');
    expect(computeLookup(people, 'p1, p2', 'hours', 'list')).toBe('8, 12');
    expect(computeLookup([], 'p1', 'name')).toBe('');
  });
});

describe('шаблоны записей', () => {
  it('createRecordFromTemplate подставляет date/time/title/переменные и не мутирует шаблон', () => {
    const template = {
      name: 'Задача',
      cells: {
        title: '{{title}}: {{date}} {{time}}',
        note: 'Проект {{project}} — {{missing}}',
        files: ['{{project}}/a.txt', '{{project}}/b.txt'],
        priority: 2,
        done: false,
      },
    };
    const snapshot = JSON.stringify(template);
    const rec = createRecordFromTemplate(template, {
      now: new Date('2027-01-01T09:05:00Z'),
      date: '2027-01-01',
      time: '09:05',
      title: 'Релиз',
      project: 'v0.8',
    });
    expect(rec.id).toBeTruthy();
    expect(rec.cells.title).toBe('Релиз: 2027-01-01 09:05');
    expect(rec.cells.note).toBe('Проект v0.8 — {{missing}}');
    expect(rec.cells.files).toEqual(['v0.8/a.txt', 'v0.8/b.txt']);
    expect(rec.cells.priority).toBe(2);
    expect(rec.cells.done).toBe(false);
    expect(rec.createdAt).toBe('2027-01-01T09:05:00.000Z');
    expect(rec.updatedAt).toBe(rec.createdAt);
    expect(JSON.stringify(template)).toBe(snapshot);

    const rec2 = createRecordFromTemplate(template, {
      now: new Date(2027, 1, 3, 4, 5, 6),
      project: 'X',
    });
    expect(rec2.cells.title).toBe('Задача: 2027-02-03 04:05');
    expect(rec2.id).not.toBe(rec.id);

    const flat = createRecordFromTemplate({ title: '{{title}}', count: 1 }, { title: 'Плоский' });
    expect(flat.cells.title).toBe('Плоский');
    expect(flat.cells.count).toBe(1);
    expect(createRecordFromTemplate(null).cells).toEqual({});
  });
});

describe('CSV', () => {
  it('parseCsv понимает кавычки, запятые, переводы строк, "" и CRLF', () => {
    const csv = 'a,b,c\n"x, y"," Он сказал ""привет""","строка\nв две строки"\r\n1,2,3\n';
    expect(parseCsv(csv)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', ' Он сказал "привет"', 'строка\nв две строки'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a;b\n1;2', ';')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('\uFEFFa,b\n')).toEqual([['a', 'b']]);
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv(',')).toEqual([['', '']]);
    expect(parseCsv('"незакрытая,1')).toEqual([['незакрытая,1']]);
  });

  it('csvImportToTable выводит типы number/date/checkbox/text и строки', () => {
    const csv = [
      'Название,Цена,Дата,Готово,Ссылка',
      'Товар A,"1 200,50",01.02.2027,да,https://a.ru',
      'Товар B,300,2027-02-03,нет,',
    ].join('\n');
    const result = csvImportToTable(csv);
    expect(result.header).toEqual(['Название', 'Цена', 'Дата', 'Готово', 'Ссылка']);
    expect(result.types).toEqual(['text', 'number', 'date', 'checkbox', 'text']);
    expect(result.columns.map((c) => c.id)).toEqual(['col1', 'col2', 'col3', 'col4', 'col5']);
    expect(result.columns.map((c) => c.type)).toEqual(result.types);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].cells).toEqual({
      col1: 'Товар A',
      col2: 1200.5,
      col3: '2027-02-01',
      col4: true,
      col5: 'https://a.ru',
    });
    expect(result.rows[1].cells).toEqual({
      col1: 'Товар B',
      col2: 300,
      col3: '2027-02-03',
      col4: false,
      col5: '',
    });

    const noHeader = csvImportToTable('1,2\ntrue,3', { hasHeader: false });
    expect(noHeader.header).toEqual(['Колонка 1', 'Колонка 2']);
    expect(noHeader.types).toEqual(['checkbox', 'number']);
    expect(noHeader.rows).toHaveLength(2);

    expect(csvImportToTable('')).toEqual({ columns: [], rows: [], types: [], header: [] });
    const dup = csvImportToTable('A,A\n1,2');
    expect(dup.header).toEqual(['A', 'A (2)']);
  });

  it('tableToCsv экранирует кавычки/разделители и учитывает hidden/visible', () => {
    const columns = [
      col('title', 'text', { name: 'Название' }),
      col('note', 'text', { name: 'Заметка' }),
      col('tags', 'multi', { name: 'Теги' }),
      col('done', 'checkbox', { name: 'Готово' }),
    ];
    const rows = [
      row('r1', {
        title: 'Товар "А"',
        note: 'строка, с запятой\nи переводом',
        tags: ['a', 'b'],
        done: true,
      }),
      row('r2', { title: 'Обычный', note: '', tags: [], done: false }),
    ];
    const csv = tableToCsv(columns, rows);
    expect(csv.split('\n')[0]).toBe('Название,Заметка,Теги,Готово');
    expect(csv).toContain('"Товар ""А"""');
    expect(csv).toContain('"строка, с запятой\nи переводом"');
    expect(csv).toContain('"a, b"');
    expect(csv).toContain(',true');
    expect(csv).toContain(',false');
    // Круг: parseCsv должен вернуть исходные строки.
    const parsed = parseCsv(csv);
    expect(parsed).toHaveLength(3);
    expect(parsed[1][0]).toBe('Товар "А"');
    expect(parsed[1][1]).toBe('строка, с запятой\nи переводом');
    expect(parsed[2][3]).toBe('false');

    expect(tableToCsv(columns, rows, { hidden: ['note', 'tags'] })).toBe(
      'Название,Готово\n"Товар ""А""",true\nОбычный,false',
    );
    expect(tableToCsv(columns, rows, { visible: ['done', 'title'], includeHeader: false })).toBe(
      'true,"Товар ""А"""\nfalse,Обычный',
    );
    expect(tableToCsv(columns, rows, { delimiter: ';' })).toContain('Название;Заметка;');
    expect(tableToCsv([], rows)).toBe('');
  });
});
