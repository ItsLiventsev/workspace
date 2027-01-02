import { tr } from './i18n';
import { newId } from './ids';

/** Тип свойства (колонки) базы данных. */
export type DbPropType = 'text' | 'number' | 'select' | 'multi' | 'date' | 'checkbox' | 'url';

/** Значение ячейки строки. */
export type DbCellValue = string | number | boolean | string[] | null | undefined;

/** Свойство (колонка) базы данных. */
export interface DbProperty {
  /** Идентификатор свойства. */
  id: string;
  /** Название свойства. */
  name: string;
  /** Тип свойства. */
  type: DbPropType;
  /** Допустимые значения для типов 'select' и 'multi'. */
  options?: string[];
}

/** Строка (запись) базы данных: значения ячеек по id свойств. */
export interface DbRow {
  /** Идентификатор строки. */
  id: string;
  /** Значения ячеек: ключ — id свойства. */
  cells: Record<string, DbCellValue>;
}

/** Тип представления базы данных. */
export type DbViewType = 'table' | 'board' | 'list' | 'gallery' | 'calendar' | 'chart';

/** Представление (способ показа) базы данных. */
export interface DbView {
  /** Идентификатор представления. */
  id: string;
  /** Название представления. */
  name: string;
  /** Тип представления. */
  type: DbViewType;
  /** Свойство для группировки (доска, диаграмма). */
  groupBy?: string;
  /** Свойство с датой (календарь). */
  dateProp?: string;
  /** Свойство с заголовком карточки (доска, список, галерея, календарь). */
  titleProp?: string;
  /** Свойство для сортировки. */
  sortProp?: string;
  /** Направление сортировки. */
  sortDir?: 'asc' | 'desc';
}

/** Многомерная база данных: свойства, строки и представления. */
export interface Database {
  /** Идентификатор базы. */
  id: string;
  /** Название базы. */
  name: string;
  /** Свойства (колонки). */
  properties: DbProperty[];
  /** Строки (записи). */
  rows: DbRow[];
  /** Представления. */
  views: DbView[];
  /** Идентификатор активного представления. */
  activeView: string;
}

/** Группа строк (колонка доски или секция списка). */
export type DbGroup = { id: string; label: string; rows: DbRow[] };

/** Названия представлений для интерфейса. */
export const DB_VIEW_LABELS: Record<DbViewType, string> = {
  table: tr("Таблица"),
  board: tr("Доска"),
  list: tr("Список"),
  gallery: tr("Галерея"),
  calendar: tr("Календарь"),
  chart: tr("Диаграмма"),
};

const PROP_TYPES: readonly DbPropType[] = [
  'text',
  'number',
  'select',
  'multi',
  'date',
  'checkbox',
  'url',
];

const VIEW_TYPES: readonly DbViewType[] = [
  'table',
  'board',
  'list',
  'gallery',
  'calendar',
  'chart',
];

/** Подпись группы для пустых и не подходящих ни к одной опции значений. */
const EMPTY_GROUP_LABEL = '—';
/** Идентификатор группы пустых значений. */
const EMPTY_GROUP_ID = '__empty';

/** Создаёт базу данных с набором свойств и шестью представлениями. */
export function createDatabase(name?: string): Database {
  const properties: DbProperty[] = [
    { id: 'title', name: tr("Название"), type: 'text' },
    {
      id: 'status',
      name: tr("Статус"),
      type: 'select',
      options: [tr("Не начато"), tr("В работе"), tr("Готово")],
    },
    { id: 'date', name: tr("Дата"), type: 'date' },
    { id: 'done', name: tr("Готово"), type: 'checkbox' },
  ];

  const rows: DbRow[] = [
    {
      id: newId('r'),
      cells: {
        title: tr("Подготовить план"),
        status: tr("В работе"),
        date: '2027-01-12',
        done: false,
      },
    },
    {
      id: newId('r'),
      cells: {
        title: tr("Собрать материалы"),
        status: tr("Готово"),
        date: '2027-01-05',
        done: true,
      },
    },
  ];

  const table: DbView = { id: newId('v'), name: DB_VIEW_LABELS.table, type: 'table' };
  const board: DbView = {
    id: newId('v'),
    name: DB_VIEW_LABELS.board,
    type: 'board',
    groupBy: 'status',
    titleProp: 'title',
  };
  const list: DbView = {
    id: newId('v'),
    name: DB_VIEW_LABELS.list,
    type: 'list',
    titleProp: 'title',
  };
  const gallery: DbView = {
    id: newId('v'),
    name: DB_VIEW_LABELS.gallery,
    type: 'gallery',
    titleProp: 'title',
  };
  const calendar: DbView = {
    id: newId('v'),
    name: DB_VIEW_LABELS.calendar,
    type: 'calendar',
    dateProp: 'date',
    titleProp: 'title',
  };
  const chart: DbView = {
    id: newId('v'),
    name: DB_VIEW_LABELS.chart,
    type: 'chart',
    groupBy: 'status',
  };

  return {
    id: newId('d'),
    name: name && name.trim() ? name.trim() : tr("Новая база"),
    properties,
    rows,
    views: [table, board, list, gallery, calendar, chart],
    activeView: table.id,
  };
}

/**
 * Возвращает свойство-заголовок строки:
 * view.titleProp → первое текстовое свойство → первое свойство.
 * Если представление не передано, берётся активное представление базы.
 */
export function titlePropOf(db: Database, view?: DbView): DbProperty {
  const v = view ?? db.views.find((item) => item.id === db.activeView);
  if (v?.titleProp) {
    const byId = db.properties.find((p) => p.id === v.titleProp);
    if (byId) return byId;
  }
  return (
    db.properties.find((p) => p.type === 'text') ??
    db.properties[0] ?? { id: 'title', name: tr("Название"), type: 'text' }
  );
}

/** Переводит ISO-дату 'YYYY-MM-DD' в 'DD.MM.YYYY'; нераспознанное значение возвращает как есть. */
function isoToRuDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}

/** Форматирует значение ячейки для показа. null и undefined дают пустую строку. */
export function formatCell(prop: DbProperty, value: DbCellValue): string {
  if (value === null || value === undefined) return '';
  switch (prop.type) {
    case 'checkbox':
      return value ? '☑' : '☐';
    case 'multi':
      return Array.isArray(value) ? value.join(', ') : String(value);
    case 'date':
      return typeof value === 'string' ? isoToRuDate(value) : String(value);
    default:
      return String(value);
  }
}

/** Проверяет, пуста ли ячейка (для сортировки и группировки). */
function isCellEmpty(prop: DbProperty, value: DbCellValue): boolean {
  if (value === null || value === undefined) return true;
  switch (prop.type) {
    case 'checkbox':
      // false — это значение, а не пустота; пустой считается только незаполненная строка.
      return typeof value === 'string' && value.trim() === '';
    case 'multi':
      return (
        !Array.isArray(value) || value.filter((item) => String(item).trim() !== '').length === 0
      );
    case 'number': {
      if (typeof value === 'string' && value.trim() === '') return true;
      return typeof value === 'number' ? Number.isNaN(value) : Number.isNaN(Number(value));
    }
    case 'date':
    case 'text':
    case 'select':
    case 'url':
    default:
      return String(value).trim() === '';
  }
}

/** Сравнивает два непустых значения с учётом типа свойства; возвращает <0, 0 или >0. */
function compareValues(prop: DbProperty, a: DbCellValue, b: DbCellValue): number {
  switch (prop.type) {
    case 'number':
      return Number(a) - Number(b);
    case 'date': {
      const sa = String(a);
      const sb = String(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    }
    case 'checkbox':
      return Number(Boolean(a)) - Number(Boolean(b));
    case 'multi': {
      const sa = Array.isArray(a) ? a.join(', ') : String(a);
      const sb = Array.isArray(b) ? b.join(', ') : String(b);
      return sa.localeCompare(sb, 'ru');
    }
    default:
      return String(a).localeCompare(String(b), 'ru');
  }
}

/**
 * Сортирует строки по свойству, не изменяя исходный массив.
 * Числа сравниваются численно, даты — как ISO-строки, флажки false < true,
 * текст — через localeCompare('ru'). Пустые значения всегда идут последними,
 * независимо от направления сортировки.
 */
export function sortRows(rows: DbRow[], prop: DbProperty, dir: 'asc' | 'desc'): DbRow[] {
  const mul = dir === 'desc' ? -1 : 1;
  const out = rows.slice();
  out.sort((ra, rb) => {
    const va = ra.cells[prop.id];
    const vb = rb.cells[prop.id];
    const ea = isCellEmpty(prop, va);
    const eb = isCellEmpty(prop, vb);
    if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1;
    return compareValues(prop, va, vb) * mul;
  });
  return out;
}

/**
 * Фильтрует строки по подстроке без учёта регистра: поиск идёт по
 * форматированным значениям всех свойств. Пустой запрос возвращает копию всех строк.
 */
export function filterRows(db: Database, query: string): DbRow[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return db.rows.slice();
  return db.rows.filter((row) =>
    db.properties.some((prop) =>
      formatCell(prop, row.cells[prop.id]).toLowerCase().includes(q),
    ),
  );
}

/** Создаёт поверхностную копию строки с отдельной копией ячеек. */
function copyRow(row: DbRow): DbRow {
  return { ...row, cells: { ...row.cells } };
}

/**
 * Группирует строки по свойству, не изменяя исходные строки (в группы кладутся копии).
 * - select: по группе на каждую опцию в порядке options (включая пустые) плюс группа '—'
 *   для пустых и не подходящих ни к одной опции значений (только если такие строки есть);
 * - checkbox: всегда две группы '☑ Да' и '☐ Нет';
 * - остальные типы: группа на каждое встретившееся форматированное значение в порядке появления,
 *   пустые значения попадают в группу '—'.
 * Если свойство не найдено, все строки попадают в одну группу '—'.
 */
export function groupRows(db: Database, propId: string): DbGroup[] {
  const prop = db.properties.find((p) => p.id === propId);
  if (!prop) {
    return db.rows.length
      ? [{ id: EMPTY_GROUP_ID, label: EMPTY_GROUP_LABEL, rows: db.rows.map(copyRow) }]
      : [];
  }

  if (prop.type === 'checkbox') {
    const yes: DbRow[] = [];
    const no: DbRow[] = [];
    for (const row of db.rows) {
      (row.cells[prop.id] ? yes : no).push(copyRow(row));
    }
    return [
      { id: 'true', label: tr("☑ Да"), rows: yes },
      { id: 'false', label: tr("☐ Нет"), rows: no },
    ];
  }

  if (prop.type === 'select') {
    const options = prop.options ?? [];
    const order = new Map<string, DbGroup>();
    for (const option of options) {
      if (!order.has(option)) order.set(option, { id: option, label: option, rows: [] });
    }
    const other: DbRow[] = [];
    for (const row of db.rows) {
      const label = formatCell(prop, row.cells[prop.id]);
      const group = label !== '' ? order.get(label) : undefined;
      if (group) group.rows.push(copyRow(row));
      else other.push(copyRow(row));
    }
    const result = [...order.values()];
    if (other.length > 0) {
      result.push({ id: EMPTY_GROUP_ID, label: EMPTY_GROUP_LABEL, rows: other });
    }
    return result;
  }

  const groups = new Map<string, DbGroup>();
  for (const row of db.rows) {
    const formatted = formatCell(prop, row.cells[prop.id]);
    const key = formatted === '' ? EMPTY_GROUP_LABEL : formatted;
    let group = groups.get(key);
    if (!group) {
      group = { id: formatted === '' ? EMPTY_GROUP_ID : key, label: key, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(copyRow(row));
  }
  return [...groups.values()];
}

/** Двузначное число со ведущим нулём. */
function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Строит сетку месяца: 6 недель по 7 дней, неделя начинается с понедельника.
 * В ячейках — ISO-даты 'YYYY-MM-DD' или null для дней вне месяца.
 * Даты считаются в UTC и форматируются вручную, поэтому результат не зависит от часового пояса.
 */
export function monthMatrix(year: number, monthIndex: number): Array<Array<string | null>> {
  const firstDow = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay(); // 0 — воскресенье
  const lead = (firstDow + 6) % 7; // сколько пустых ячеек до понедельника
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const cells: Array<string | null> = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(Date.UTC(year, monthIndex, day));
    const y = String(d.getUTCFullYear()).padStart(4, '0');
    cells.push(`${y}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`);
  }
  while (cells.length < 42) cells.push(null);

  const weeks: Array<Array<string | null>> = [];
  for (let w = 0; w < 6; w++) {
    weeks.push(cells.slice(w * 7, w * 7 + 7));
  }
  return weeks;
}

/** Приводит значение ячейки-даты к ключу 'YYYY-MM-DD'; пустое значение даёт null. */
function isoDateKey(value: DbCellValue): string | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  return m ? m[1] : raw;
}

/**
 * Раскладывает строки по датам: ключ — ISO-дата 'YYYY-MM-DD', значение — строки в порядке rowIds.
 * Строки с пустой датой, неизвестные id и строки с id свойства-даты не включаются.
 * Если свойство-дата не найдено, возвращается пустой объект.
 */
export function rowsByDate(
  db: Database,
  rowIds: string[],
  datePropId: string,
): Record<string, DbRow[]> {
  const out: Record<string, DbRow[]> = {};
  const prop = db.properties.find((p) => p.id === datePropId);
  if (!prop) return out;

  const byId = new Map<string, DbRow>();
  for (const row of db.rows) byId.set(row.id, row);

  const seen = new Set<string>();
  for (const id of rowIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = byId.get(id);
    if (!row) continue;
    const key = isoDateKey(row.cells[datePropId]);
    if (!key) continue;
    (out[key] ??= []).push(copyRow(row));
  }
  return out;
}

/** Возвращает новую базу с добавленной пустой строкой. Исходная база не меняется. */
export function addRow(db: Database): Database {
  const row: DbRow = { id: newId('r'), cells: {} };
  return { ...db, rows: [...db.rows, row] };
}

/**
 * Возвращает новую базу, в которой у строки rowId установлено значение свойства propId.
 * Исходная база и исходная строка не изменяются; остальные строки переиспользуются.
 */
export function updateCell(
  db: Database,
  rowId: string,
  propId: string,
  value: DbCellValue,
): Database {
  return {
    ...db,
    rows: db.rows.map((row) =>
      row.id === rowId ? { ...row, cells: { ...row.cells, [propId]: value } } : row,
    ),
  };
}

/**
 * Возвращает новую базу с добавленным свойством. Для типов 'select' и 'multi'
 * создаётся пустой список options. Исходная база не изменяется.
 */
export function addProperty(db: Database, name: string, type: DbPropType): Database {
  const prop: DbProperty = {
    id: newId('p'),
    name: (name ?? '').trim() || tr("Свойство"),
    type,
  };
  if (type === 'select' || type === 'multi') prop.options = [];
  return { ...db, properties: [...db.properties, prop] };
}

/** Возвращает новую базу без строки rowId. Исходная база не изменяется. */
export function deleteRow(db: Database, rowId: string): Database {
  return { ...db, rows: db.rows.filter((row) => row.id !== rowId) };
}

/** Сериализует базу данных в JSON. */
export function serializeDatabase(db: Database): string {
  return JSON.stringify(db);
}

/** Проверяет, что значение — обычный объект (не массив и не null). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Разбирает и проверяет свойство; возвращает null при некорректных данных. */
function parseProperty(raw: unknown): DbProperty | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.name !== 'string') return null;
  if (typeof raw.type !== 'string' || !PROP_TYPES.includes(raw.type as DbPropType)) return null;
  const prop: DbProperty = { id: raw.id, name: raw.name, type: raw.type as DbPropType };
  if (raw.options !== undefined) {
    if (
      !Array.isArray(raw.options) ||
      !raw.options.every((option) => typeof option === 'string')
    ) {
      return null;
    }
    prop.options = [...(raw.options as string[])];
  }
  return prop;
}

/** Результат разбора значения ячейки. */
type ParsedCell = { ok: true; value: DbCellValue } | { ok: false };

/** Разбирает значение ячейки; объекты и вложенные массивы не допускаются. */
function parseCellValue(raw: unknown): ParsedCell {
  if (raw === null || raw === undefined) return { ok: true, value: raw };
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return { ok: true, value: raw };
  }
  if (Array.isArray(raw) && raw.every((item) => typeof item === 'string')) {
    return { ok: true, value: [...(raw as string[])] };
  }
  return { ok: false };
}

/** Разбирает и проверяет строку таблицы; возвращает null при некорректных данных. */
function parseRow(raw: unknown): DbRow | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (!isRecord(raw.cells)) return null;
  const cells: Record<string, DbCellValue> = {};
  for (const [key, value] of Object.entries(raw.cells)) {
    const parsed = parseCellValue(value);
    if (!parsed.ok) return null;
    cells[key] = parsed.value;
  }
  return { id: raw.id, cells };
}

/** Разбирает и проверяет представление; возвращает null при некорректных данных. */
function parseView(raw: unknown): DbView | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.name !== 'string') return null;
  if (typeof raw.type !== 'string' || !VIEW_TYPES.includes(raw.type as DbViewType)) return null;
  const view: DbView = { id: raw.id, name: raw.name, type: raw.type as DbViewType };
  if (raw.groupBy !== undefined) {
    if (typeof raw.groupBy !== 'string') return null;
    view.groupBy = raw.groupBy;
  }
  if (raw.dateProp !== undefined) {
    if (typeof raw.dateProp !== 'string') return null;
    view.dateProp = raw.dateProp;
  }
  if (raw.titleProp !== undefined) {
    if (typeof raw.titleProp !== 'string') return null;
    view.titleProp = raw.titleProp;
  }
  if (raw.sortProp !== undefined) {
    if (typeof raw.sortProp !== 'string') return null;
    view.sortProp = raw.sortProp;
  }
  if (raw.sortDir !== undefined) {
    if (raw.sortDir !== 'asc' && raw.sortDir !== 'desc') return null;
    view.sortDir = raw.sortDir;
  }
  return view;
}

/**
 * Восстанавливает базу данных из JSON с проверкой структуры.
 * При ошибке разбора или отсутствии обязательных полей возвращает null.
 * Лишние поля отбрасываются; при успехе parseDatabase(serializeDatabase(db)) равен db.
 */
export function parseDatabase(json: string): Database | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.name !== 'string') return null;
  if (typeof raw.activeView !== 'string' || !raw.activeView) return null;
  if (!Array.isArray(raw.properties) || !Array.isArray(raw.rows) || !Array.isArray(raw.views)) {
    return null;
  }

  const properties: DbProperty[] = [];
  for (const item of raw.properties) {
    const prop = parseProperty(item);
    if (!prop) return null;
    properties.push(prop);
  }

  const rows: DbRow[] = [];
  for (const item of raw.rows) {
    const row = parseRow(item);
    if (!row) return null;
    rows.push(row);
  }

  const views: DbView[] = [];
  for (const item of raw.views) {
    const view = parseView(item);
    if (!view) return null;
    views.push(view);
  }

  return {
    id: raw.id,
    name: raw.name,
    properties,
    rows,
    views,
    activeView: raw.activeView,
  };
}
