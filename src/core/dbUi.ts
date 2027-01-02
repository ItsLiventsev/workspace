import { tr } from './i18n';
/**
 * Adapter-слой между старым форматом блока `itsnotes-db` (core/db: Database с
 * properties/rows/views) и ядром БД v2 (core/dbModel: колонки/строки/сохраняемые view).
 *
 * Формат блока остаётся прежним JSON: `Database` (id, name, properties, rows,
 * views, activeView). Расширенная схема (типы relation/lookup/formula/rating/
 * progress/file/created/updated, фильтры/сортировки/скрытие/статистика view,
 * шаблоны записей, createdAt/updatedAt строк) хранится в служебном свойстве
 * `__itsnotes_db2` (тип text, JSON в options) — его переживает старый
 * `parseDatabase` из core/db, поэтому данные не теряются при перечитывании
 * блока. Если расширенных данных нет, служебное свойство не добавляется и
 * JSON остаётся полностью прежним.
 */

import { newId } from './ids';
import { parseDatabase, serializeDatabase } from './db';
import type {
  Database,
  DbCellValue,
  DbPropType,
  DbProperty,
  DbRow,
  DbView,
  DbViewType,
} from './db';
import {
  DB2_VIEW_LABELS,
  buildFormFields,
  computeLookup,
  createRecordFromTemplate,
  csvImportToTable,
  evaluateFormula,
  feedItems,
  formatDbValue,
  formatFormulaResult,
  isDb2PropType,
  normalizeCellValue,
  normalizeDate,
  normalizeFile,
  normalizeProgress,
  normalizeRating,
  normalizeTimestamp,
  normalizeViewConfig,
  parseRelationIds,
  removeView,
  tableToCsv,
  upsertView,
} from './dbModel';
import type {
  Db2CellValue,
  Db2Column,
  Db2FilterCond,
  Db2PropType,
  Db2Row,
  Db2Sort,
  DbViewConfig,
  DbViewFilter,
  Db2ViewType,
  FormulaEntry,
  LookupAggregate,
  RecordTemplate,
  TemplateVars,
} from './dbModel';

/* ------------------------------------------------------------------ */
/* Модель UI                                                           */
/* ------------------------------------------------------------------ */

/** Шаблон записи с идентификатором (для списка шаблонов в UI). */
export interface Db2UiTemplate extends RecordTemplate {
  id: string;
  name: string;
  cells: Record<string, Db2CellValue>;
}

/** Модель базы для UI: структуры dbModel + шаблоны записей. */
export interface Db2UiModel {
  id: string;
  name: string;
  columns: Db2Column[];
  rows: Db2Row[];
  views: DbViewConfig[];
  activeView: string;
  templates: Db2UiTemplate[];
}

/** Связанная таблица для вычисления lookup (например, другая база). */
export interface Db2RelatedTable {
  rows: Db2Row[];
  columns?: Db2Column[];
}

/** Контекст вычисления formula/lookup. */
export interface Db2ComputeOptions {
  /** Связанные таблицы по имени/идентификатору relatedBase. */
  related?: Record<string, Db2RelatedTable>;
  /** Идентификатор и имя текущей базы (для self-связей). */
  self?: { id?: string; name?: string };
  /** Контекст file.* для формул. */
  file?: Record<string, unknown>;
  now?: string | Date;
}

/** Группа строк для представлений «Доска», «Список», «Диаграмма». */
export interface DbUiGroup {
  id: string;
  label: string;
  rows: Db2Row[];
}

/** Описание оператора фильтра для UI. */
export interface FilterOpOption {
  value: string;
  label: string;
}

/** Операторы фильтрации, поддерживаемые адаптером. */
export const FILTER_OPS: FilterOpOption[] = [
  { value: 'contains', label: tr("содержит") },
  { value: 'not_contains', label: tr("не содержит") },
  { value: 'equals', label: '=' },
  { value: 'not_equals', label: '≠' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
  { value: 'empty', label: tr("пусто") },
  { value: 'not_empty', label: tr("не пусто") },
];

/** Варианты итоговой статистики колонки для UI. */
export const STAT_OPTIONS: FilterOpOption[] = [
  { value: '', label: tr("Нет") },
  { value: 'sum', label: tr("Сумма") },
  { value: 'avg', label: tr("Среднее") },
  { value: 'min', label: tr("Минимум") },
  { value: 'max', label: tr("Максимум") },
  { value: 'count', label: tr("Количество") },
];

/* ------------------------------------------------------------------ */
/* Служебное свойство с метаданными                                    */
/* ------------------------------------------------------------------ */

/** id служебного свойства, в котором хранится расширенная схема. */
export const DB2_META_PROP_ID = '__itsnotes_db2';
/** Префикс строки с JSON в options служебного свойства. */
export const DB2_META_MARKER = '__itsnotes_db2__:';

interface Db2MetaBlob {
  version?: number;
  columns?: unknown;
  views?: unknown;
  templates?: unknown;
  rowTimes?: unknown;
}

interface RowTime {
  createdAt?: string;
  updatedAt?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneColumn(col: Db2Column): Db2Column {
  const out: Db2Column = { ...col };
  if (col.options) out.options = [...col.options];
  return out;
}

function cloneView(view: DbViewConfig): DbViewConfig {
  const out: DbViewConfig = { ...view };
  if (view.filter) {
    out.filter = { ...view.filter };
    if (view.filter.conds) out.filter.conds = view.filter.conds.map((c) => ({ ...c }));
  }
  if (view.sorts) out.sorts = view.sorts.map((s) => ({ ...s }));
  if (view.hidden) out.hidden = [...view.hidden];
  if (view.statistics) out.statistics = { ...view.statistics };
  return out;
}

function cloneCellValue(value: Db2CellValue): Db2CellValue {
  return Array.isArray(value) ? [...value] : value;
}

/** Приводит колонку к безопасному виду (отбрасывает мусор, чинит типы). */
export function sanitizeColumn(raw: unknown): Db2Column | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  const type: Db2PropType = isDb2PropType(raw.type) ? raw.type : 'text';
  const col: Db2Column = {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : raw.id,
    type,
  };
  if (Array.isArray(raw.options)) {
    col.options = raw.options.filter((x): x is string => typeof x === 'string');
  }
  if (typeof raw.relatedBase === 'string' && raw.relatedBase.trim()) {
    col.relatedBase = raw.relatedBase;
  }
  if (typeof raw.relatedField === 'string' && raw.relatedField.trim()) {
    col.relatedField = raw.relatedField;
  }
  if (typeof raw.relationColumn === 'string' && raw.relationColumn.trim()) {
    col.relationColumn = raw.relationColumn;
  }
  if (typeof raw.targetField === 'string' && raw.targetField.trim()) {
    col.targetField = raw.targetField;
  }
  const agg = raw.aggregate;
  if (agg === 'first' || agg === 'sum' || agg === 'count' || agg === 'list') {
    col.aggregate = agg;
  }
  if (typeof raw.formula === 'string') col.formula = raw.formula;
  if (typeof raw.max === 'number' && Number.isFinite(raw.max) && raw.max > 0) {
    col.max = raw.max;
  }
  if (typeof raw.step === 'number' && Number.isFinite(raw.step) && raw.step > 0) {
    col.step = raw.step;
  }
  if (typeof raw.required === 'boolean') col.required = raw.required;
  if (typeof raw.description === 'string' && raw.description !== '') {
    col.description = raw.description;
  }
  return col;
}

function sanitizeTemplate(raw: unknown): Db2UiTemplate | null {
  if (!isPlainObject(raw)) return null;
  const cells: Record<string, Db2CellValue> = {};
  if (isPlainObject(raw.cells)) {
    for (const [key, value] of Object.entries(raw.cells)) {
      if (
        value === null ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        cells[key] = value;
      } else if (Array.isArray(value) && value.every((x) => typeof x === 'string')) {
        cells[key] = [...(value as string[])];
      }
    }
  }
  const tpl: Db2UiTemplate = {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : newId('t'),
    name:
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : typeof raw.title === 'string' && raw.title.trim()
          ? raw.title.trim()
          : tr("Шаблон"),
    cells,
  };
  if (typeof raw.createdAt === 'string' && raw.createdAt) tpl.createdAt = raw.createdAt;
  if (typeof raw.updatedAt === 'string' && raw.updatedAt) tpl.updatedAt = raw.updatedAt;
  return tpl;
}

function sanitizeRowTimes(raw: unknown): Record<string, RowTime> {
  const out: Record<string, RowTime> = {};
  if (!isPlainObject(raw)) return out;
  for (const [id, value] of Object.entries(raw)) {
    if (!isPlainObject(value)) continue;
    const entry: RowTime = {};
    if (typeof value.createdAt === 'string' && value.createdAt) entry.createdAt = value.createdAt;
    if (typeof value.updatedAt === 'string' && value.updatedAt) entry.updatedAt = value.updatedAt;
    if (entry.createdAt || entry.updatedAt) out[id] = entry;
  }
  return out;
}

function readMetaFromDb(db: Database): Db2MetaBlob | null {
  const prop = db.properties.find((p) => p.id === DB2_META_PROP_ID);
  if (!prop || !Array.isArray(prop.options)) return null;
  const option = prop.options.find(
    (o) => typeof o === 'string' && o.startsWith(DB2_META_MARKER),
  );
  if (!option) return null;
  try {
    const parsed: unknown = JSON.parse(option.slice(DB2_META_MARKER.length));
    return isPlainObject(parsed) ? (parsed as Db2MetaBlob) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Старый формат <-> dbModel                                           */
/* ------------------------------------------------------------------ */

const OLD_BASE_TYPES = new Set<string>([
  'text',
  'number',
  'select',
  'multi',
  'date',
  'checkbox',
  'url',
]);

const OLD_VIEW_TYPES = new Set<string>([
  'table',
  'board',
  'list',
  'gallery',
  'calendar',
  'chart',
]);

const DB2_VIEW_TYPE_SET = new Set<string>([
  'table',
  'board',
  'list',
  'gallery',
  'calendar',
  'chart',
  'form',
  'feed',
]);

/** Базовый (старый) тип свойства, в который отображается тип dbModel. */
export function basePropType(type: Db2PropType): DbPropType {
  switch (type) {
    case 'rating':
    case 'progress':
      return 'number';
    case 'file':
      return 'multi';
    case 'created':
    case 'updated':
      return 'date';
    case 'select':
      return 'select';
    case 'multi':
      return 'multi';
    case 'checkbox':
      return 'checkbox';
    case 'date':
      return 'date';
    case 'url':
      return 'url';
    case 'relation':
    case 'lookup':
    case 'formula':
    case 'text':
    default:
      return 'text';
  }
}

/** Старое свойство -> колонка dbModel (для базовых типов). */
export function columnFromLegacyProp(prop: DbProperty): Db2Column {
  const col: Db2Column = { id: prop.id, name: prop.name, type: prop.type };
  if (prop.options) col.options = [...prop.options];
  return col;
}

/** Старое представление -> конфигурация view dbModel. */
export function viewFromLegacy(view: DbView): DbViewConfig | null {
  const raw: Record<string, unknown> = {
    id: view.id,
    name: view.name,
    type: view.type,
  };
  if (view.groupBy) raw.groupBy = view.groupBy;
  if (view.dateProp) raw.dateProp = view.dateProp;
  if (view.titleProp) raw.titleProp = view.titleProp;
  if (view.sortProp) {
    raw.sorts = [{ col: view.sortProp, dir: view.sortDir ?? 'asc' }];
  }
  return normalizeViewConfig(raw);
}

/** Конфигурация view dbModel -> старое представление (с потерей расширенных полей). */
export function viewToLegacy(view: DbViewConfig): DbView {
  const legacyType: DbViewType = OLD_VIEW_TYPES.has(view.type)
    ? (view.type as DbViewType)
    : 'list';
  const out: DbView = {
    id: view.id,
    name: view.name || DB2_VIEW_LABELS[view.type] || tr("Таблица"),
    type: legacyType,
  };
  if (view.groupBy) out.groupBy = view.groupBy;
  if (view.dateProp) out.dateProp = view.dateProp;
  if (view.titleProp) out.titleProp = view.titleProp;
  const firstSort = view.sorts?.[0];
  if (firstSort) {
    out.sortProp = firstSort.col;
    out.sortDir = firstSort.dir === 'desc' ? 'desc' : 'asc';
  }
  return out;
}

function toLegacyCell(value: Db2CellValue | unknown): DbCellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'string' ? item : String(item ?? '')));
  }
  return String(value);
}

function isColumnMetaNeeded(col: Db2Column): boolean {
  if (!OLD_BASE_TYPES.has(col.type)) return true;
  return (
    col.relatedBase !== undefined ||
    col.relatedField !== undefined ||
    col.relationColumn !== undefined ||
    col.targetField !== undefined ||
    col.aggregate !== undefined ||
    col.formula !== undefined ||
    col.max !== undefined ||
    col.step !== undefined ||
    col.required !== undefined ||
    col.description !== undefined
  );
}

function isViewMetaNeeded(view: DbViewConfig): boolean {
  if (!OLD_VIEW_TYPES.has(view.type)) return true;
  if (view.filter) {
    if (view.filter.query || view.filter.mode || (view.filter.conds && view.filter.conds.length)) {
      return true;
    }
  }
  if (view.hidden && view.hidden.length) return true;
  if (view.statistics && Object.keys(view.statistics).length) return true;
  if (view.sorts && view.sorts.length > 1) return true;
  return false;
}

function isModelMetaNeeded(model: Db2UiModel): boolean {
  if (model.columns.some(isColumnMetaNeeded)) return true;
  if (model.views.some(isViewMetaNeeded)) return true;
  if (model.templates.length > 0) return true;
  if (model.rows.some((row) => Boolean(row.createdAt || row.updatedAt))) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* Вычисление formula/lookup                                           */
/* ------------------------------------------------------------------ */

function looseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().replace(/\s/g, '');
  if (raw === '') return null;
  const normalized = /^[+-]?\d+(?:[.,]\d+)?$/.test(raw) ? raw.replace(',', '.') : raw;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function roundTo(n: number, digits: number): number {
  const k = 10 ** digits;
  const r = Math.round(n * k) / k;
  return Object.is(r, -0) ? 0 : r;
}

/** Нормализует значение ячейки по расширенному типу колонки. */
export function normalizeTypedValue(col: Db2Column, raw: unknown): Db2CellValue {
  switch (col.type) {
    case 'rating':
      return normalizeRating(raw, { max: col.max, step: col.step });
    case 'progress':
      return normalizeProgress(raw, col.max);
    case 'file':
      return normalizeFile(raw);
    case 'created':
    case 'updated':
      return normalizeTimestamp(raw);
    case 'formula':
    case 'lookup':
      return raw === null || raw === undefined ? '' : String(raw);
    case 'relation':
      return normalizeCellValue('relation', raw, col.max);
    default:
      return normalizeCellValue(col.type, raw, col.max);
  }
}

/** Значение ячейки строки с учётом createdAt/updatedAt для типов created/updated. */
export function effectiveCellValue(row: Db2Row, col: Db2Column): Db2CellValue {
  const raw = row?.cells?.[col.id];
  if ((raw === undefined || raw === null || raw === '') && col.type === 'created') {
    return row?.createdAt ?? raw;
  }
  if ((raw === undefined || raw === null || raw === '') && col.type === 'updated') {
    return row?.updatedAt ?? raw;
  }
  return raw;
}

function isoToRuDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}

/** Строка для показа значения ячейки (с русским форматом даты). */
export function formatCellValue(col: Db2Column, value: Db2CellValue): string {
  const text = formatDbValue(col.type, value, { max: col.max });
  if (col.type === 'date') return isoToRuDate(text);
  return text;
}

function buildNoteContext(
  columns: Db2Column[],
  cells: Record<string, Db2CellValue>,
  row: Db2Row,
): Record<string, unknown> {
  const note: Record<string, unknown> = {};
  for (const col of columns) {
    let value = cells[col.id];
    if ((value === undefined || value === null || value === '') && col.type === 'created') {
      value = row.createdAt;
    } else if ((value === undefined || value === null || value === '') && col.type === 'updated') {
      value = row.updatedAt;
    }
    if (col.id) note[col.id] = value;
    if (col.name) note[col.name] = value;
  }
  if (row.createdAt && note.createdAt === undefined) note.createdAt = row.createdAt;
  if (row.updatedAt && note.updatedAt === undefined) note.updatedAt = row.updatedAt;
  return note;
}

function resolveLookupTarget(cols: Db2Column[] | undefined, field: string | undefined): string {
  const f = (field ?? '').trim();
  if (cols && cols.length > 0) {
    if (f) {
      const byId = cols.find((c) => c.id === f);
      if (byId) return byId.id;
      const byName = cols.find((c) => c.name === f);
      if (byName) return byName.id;
      return f;
    }
    const fallback = cols.find((c) => c.type === 'text') ?? cols[0];
    return fallback ? fallback.id : '';
  }
  return f;
}

function pickRelatedTable(
  col: Db2Column,
  columns: Db2Column[],
  rows: Db2Row[],
  opts: Db2ComputeOptions,
): Db2RelatedTable | null {
  const base = (col.relatedBase ?? '').trim();
  if (!base) return { rows, columns };
  const related = opts.related;
  if (related) {
    let table: Db2RelatedTable | undefined = Object.prototype.hasOwnProperty.call(related, base)
      ? related[base]
      : undefined;
    if (!table) {
      const needle = base.toLowerCase();
      const key = Object.keys(related).find(
        (k) => k.trim().toLowerCase() === needle || k.trim().toLowerCase().replace(/\.base$/i, '') === needle.replace(/\.base$/i, ''),
      );
      if (key) table = related[key];
    }
    if (table) return { rows: table.rows ?? [], columns: table.columns };
  }
  if (opts.self) {
    const needle = base.toLowerCase();
    const selfId = String(opts.self.id ?? '').trim().toLowerCase();
    const selfName = String(opts.self.name ?? '').trim().toLowerCase();
    if ((selfId && needle === selfId) || (selfName && needle === selfName)) {
      return { rows, columns };
    }
  }
  return null;
}

function mapRelationIds(
  value: Db2CellValue,
  relCol: Db2Column,
  relatedRows: Db2Row[],
): string[] {
  const ids = parseRelationIds(value);
  const field = (relCol.relatedField ?? '').trim();
  if (!field || field === 'id') return ids;
  const byKey = new Map<string, string>();
  for (const row of relatedRows) {
    const key = String(row.cells?.[field] ?? '').trim();
    if (key && !byKey.has(key)) byKey.set(key, row.id);
  }
  return ids.map((id) => byKey.get(id) ?? id);
}

/**
 * Вычисляет formula/lookup-колонки по строкам. Возвращает новые строки,
 * исходные не изменяются. Если данных для lookup недостаточно (нет колонки-
 * связи, связанной таблицы или целевого поля), ячейка остаётся как была.
 */
export function computeDerivedRows(
  columns: Db2Column[],
  rows: Db2Row[],
  opts: Db2ComputeOptions = {},
): Db2Row[] {
  const cols = columns ?? [];
  const source = rows ?? [];
  const working = source.map((row) => ({
    ...row,
    cells: { ...(row.cells ?? {}) },
  }));
  if (!cols.some((c) => c.type === 'formula' || c.type === 'lookup') || working.length === 0) {
    return working;
  }

  const lookupCols = cols.filter((c) => c.type === 'lookup');
  for (const col of lookupCols) {
    if (!col.relationColumn) continue;
    const relCol =
      cols.find((c) => c.id === col.relationColumn) ??
      cols.find((c) => c.name === col.relationColumn);
    if (!relCol) continue;
    const table = pickRelatedTable(col, cols, working, opts);
    if (!table) continue;
    const target = resolveLookupTarget(table.columns, col.targetField);
    if (!target) continue;
    const aggregate: LookupAggregate = col.aggregate ?? 'first';
    for (const row of working) {
      const ids = mapRelationIds(row.cells[relCol.id], relCol, table.rows);
      row.cells[col.id] = computeLookup(table.rows, ids.join(', '), target, aggregate);
    }
  }

  const formulaMap: Record<string, FormulaEntry> = {};
  const formulaCols = cols.filter((c) => c.type === 'formula');
  for (const col of formulaCols) {
    if (col.name) formulaMap[col.name] = col.formula ?? '';
    formulaMap[col.id] = col.formula ?? '';
  }
  // Два прохода: формулы могут ссылаться друг на друга через note.<имя>.
  for (let pass = 0; pass < 2; pass++) {
    for (const col of formulaCols) {
      const expr = (col.formula ?? '').trim();
      for (const row of working) {
        if (!expr) {
          row.cells[col.id] = '';
          continue;
        }
        const note = buildNoteContext(cols, row.cells, row);
        const ctx: { note: Record<string, unknown>; formula: Record<string, FormulaEntry>; file?: Record<string, unknown> } = {
          note,
          formula: formulaMap,
        };
        if (opts.file) ctx.file = opts.file;
        row.cells[col.id] = formatFormulaResult(evaluateFormula(expr, ctx));
      }
    }
  }
  return working;
}

function withDerived(model: Db2UiModel, opts?: Db2ComputeOptions): Db2UiModel {
  const computeOpts: Db2ComputeOptions = {
    self: { id: model.id, name: model.name },
    ...(opts ?? {}),
  };
  return {
    ...model,
    rows: computeDerivedRows(model.columns, model.rows, computeOpts),
  };
}

/* ------------------------------------------------------------------ */
/* Преобразование Database <-> Db2UiModel                              */
/* ------------------------------------------------------------------ */

/** Старый Database (из JSON блока) -> модель dbModel для UI. */
export function dbToUi(db: Database, opts: Db2ComputeOptions = {}): Db2UiModel {
  const meta = readMetaFromDb(db);
  const legacyProps = db.properties.filter((p) => p.id !== DB2_META_PROP_ID);

  let columns: Db2Column[];
  if (meta && Array.isArray(meta.columns)) {
    columns = [];
    const seen = new Set<string>();
    for (const raw of meta.columns as unknown[]) {
      const col = sanitizeColumn(raw);
      if (!col || seen.has(col.id)) continue;
      seen.add(col.id);
      columns.push(col);
    }
    for (const prop of legacyProps) {
      if (seen.has(prop.id)) continue;
      seen.add(prop.id);
      columns.push(columnFromLegacyProp(prop));
    }
  } else {
    columns = legacyProps.map(columnFromLegacyProp);
  }

  const rowTimes = meta ? sanitizeRowTimes(meta.rowTimes) : {};
  const rows: Db2Row[] = db.rows.map((row) => {
    const out: Db2Row = {
      id: row.id,
      cells: { ...row.cells },
    };
    const times = rowTimes[row.id];
    if (times?.createdAt) out.createdAt = times.createdAt;
    if (times?.updatedAt) out.updatedAt = times.updatedAt;
    return out;
  });

  let views: DbViewConfig[] = [];
  if (meta && Array.isArray(meta.views)) {
    for (const raw of meta.views as unknown[]) {
      const view = normalizeViewConfig(raw);
      if (view) views.push(view);
    }
  } else {
    for (const view of db.views) {
      const converted = viewFromLegacy(view);
      if (converted) views.push(converted);
    }
  }

  const templates: Db2UiTemplate[] = [];
  if (meta && Array.isArray(meta.templates)) {
    for (const raw of meta.templates as unknown[]) {
      const tpl = sanitizeTemplate(raw);
      if (tpl) templates.push(tpl);
    }
  }

  const activeView = views.some((v) => v.id === db.activeView)
    ? db.activeView
    : views[0]?.id ?? db.activeView;

  const model: Db2UiModel = {
    id: db.id,
    name: db.name,
    columns,
    rows,
    views,
    activeView,
    templates,
  };
  return withDerived(model, { ...opts, self: opts.self ?? { id: db.id, name: db.name } });
}

/** Модель dbModel -> старый Database для сохранения в JSON блока. */
export function uiToDb(model: Db2UiModel): Database {
  const id = typeof model.id === 'string' && model.id ? model.id : newId('d');
  const name = typeof model.name === 'string' ? model.name : '';

  const columns: Db2Column[] = [];
  const seenCols = new Set<string>();
  for (const raw of model.columns ?? []) {
    const col = sanitizeColumn(raw);
    if (!col || seenCols.has(col.id)) continue;
    seenCols.add(col.id);
    columns.push(col);
  }

  const properties: DbProperty[] = columns.map((col) => {
    const prop: DbProperty = {
      id: col.id,
      name: col.name,
      type: basePropType(col.type),
    };
    if ((col.type === 'select' || col.type === 'multi') && col.options) {
      prop.options = [...col.options];
    }
    return prop;
  });

  const rows: DbRow[] = (model.rows ?? []).map((row) => {
    const cells: Record<string, DbCellValue> = {};
    for (const [key, value] of Object.entries(row.cells ?? {})) {
      cells[key] = toLegacyCell(value);
    }
    return { id: row.id, cells };
  });

  const views: DbViewConfig[] = [];
  const seenViews = new Set<string>();
  for (const raw of model.views ?? []) {
    const normalized = normalizeViewConfig(raw);
    if (!normalized || seenViews.has(normalized.id)) continue;
    seenViews.add(normalized.id);
    views.push(normalized);
  }
  const legacyViews = views.map(viewToLegacy);

  const activeView =
    views.some((v) => v.id === model.activeView) && model.activeView
      ? model.activeView
      : legacyViews[0]?.id ?? (typeof model.activeView === 'string' && model.activeView ? model.activeView : 'v');

  const rowTimes: Record<string, RowTime> = {};
  for (const row of model.rows ?? []) {
    const entry: RowTime = {};
    if (row.createdAt) entry.createdAt = row.createdAt;
    if (row.updatedAt) entry.updatedAt = row.updatedAt;
    if (entry.createdAt || entry.updatedAt) rowTimes[row.id] = entry;
  }

  const templates: Db2UiTemplate[] = [];
  for (const raw of model.templates ?? []) {
    const tpl = sanitizeTemplate(raw);
    if (tpl) templates.push(tpl);
  }

  const normalizedModel: Db2UiModel = {
    id,
    name,
    columns,
    rows: model.rows ?? [],
    views,
    activeView,
    templates,
  };

  if (isModelMetaNeeded(normalizedModel)) {
    const blob: Db2MetaBlob = {
      version: 1,
      columns: columns.map(cloneColumn),
      views: views.map(cloneView),
    };
    if (templates.length > 0) blob.templates = templates;
    if (Object.keys(rowTimes).length > 0) blob.rowTimes = rowTimes;
    properties.push({
      id: DB2_META_PROP_ID,
      name: 'itsnotes-db2',
      type: 'text',
      options: [DB2_META_MARKER + JSON.stringify(blob)],
    });
  }

  return {
    id,
    name,
    properties,
    rows,
    views: legacyViews,
    activeView,
  };
}

/** Разбирает JSON блока `itsnotes-db` в модель dbModel (null — если JSON невалиден). */
export function parseDbUi(json: string, opts: Db2ComputeOptions = {}): Db2UiModel | null {
  const db = parseDatabase(json);
  if (!db) return null;
  return dbToUi(db, opts);
}

/** Сериализует модель в прежний JSON блока `itsnotes-db`. */
export function serializeDbUi(model: Db2UiModel): string {
  return serializeDatabase(uiToDb(model));
}

/* ------------------------------------------------------------------ */
/* Правки модели (чистые функции)                                      */
/* ------------------------------------------------------------------ */

function nextColumnName(columns: Db2Column[]): string {
  const names = new Set(columns.map((c) => c.name));
  if (!names.has(tr("Свойство"))) return tr("Свойство");
  let n = 2;
  while (names.has(tr("Свойство {0}", n))) n++;
  return tr("Свойство {0}", n);
}

export function updateModelName(model: Db2UiModel, name: string): Db2UiModel {
  return { ...model, name };
}

export function setActiveView(model: Db2UiModel, viewId: string): Db2UiModel {
  if (!model.views.some((v) => v.id === viewId)) return model;
  return { ...model, activeView: viewId };
}

/** Добавляет колонку указанного типа. */
export function addColumn(model: Db2UiModel, type: Db2PropType, name?: string): Db2UiModel {
  const colType: Db2PropType = isDb2PropType(type) ? type : 'text';
  const col: Db2Column = {
    id: newId('p'),
    name: (name ?? '').trim() || nextColumnName(model.columns),
    type: colType,
  };
  if (colType === 'select' || colType === 'multi') col.options = [];
  if (colType === 'rating') {
    col.max = 5;
    col.step = 0.5;
  }
  if (colType === 'progress') col.max = 100;
  return { ...model, columns: [...model.columns, col] };
}

/** Изменяет колонку (имя, тип, настройки). Исходная модель не меняется. */
export function updateColumn(
  model: Db2UiModel,
  colId: string,
  patch: Partial<Db2Column>,
): Db2UiModel {
  const idx = model.columns.findIndex((c) => c.id === colId);
  if (idx === -1) return model;
  const prev = model.columns[idx];
  const next = sanitizeColumn({ ...prev, ...patch, id: prev.id });
  if (!next) return model;
  if (next.type !== 'select' && next.type !== 'multi') {
    delete next.options;
  } else if (!next.options) {
    next.options = [];
  }
  let rows = model.rows;
  if (next.type !== prev.type) {
    const derived = next.type === 'formula' || next.type === 'lookup' ||
      next.type === 'created' || next.type === 'updated';
    rows = rows.map((row) => {
      const cells = { ...row.cells };
      if (derived) {
        if (next.type === 'formula' || next.type === 'lookup') cells[next.id] = '';
      } else {
        cells[next.id] = normalizeTypedValue(next, row.cells[next.id]);
      }
      return { ...row, cells };
    });
  }
  const columns = model.columns.map((c, i) => (i === idx ? next : c));
  return withDerived({ ...model, columns, rows });
}

/** Удаляет колонку и чистит ссылки на неё в строках и view. */
export function removeColumn(model: Db2UiModel, colId: string): Db2UiModel {
  if (!model.columns.some((c) => c.id === colId)) return model;
  const columns = model.columns.filter((c) => c.id !== colId);
  const rows = model.rows.map((row) => {
    const cells = { ...row.cells };
    delete cells[colId];
    return { ...row, cells };
  });
  const views = model.views.map((view) => {
    const next = cloneView(view);
    if (next.filter?.conds?.some((c) => c.col === colId)) {
      const conds = next.filter.conds.filter((c) => c.col !== colId);
      const filter: DbViewFilter = { ...next.filter };
      if (conds.length > 0) filter.conds = conds;
      else delete filter.conds;
      if (filter.query || filter.mode || (filter.conds && filter.conds.length > 0)) {
        next.filter = filter;
      } else {
        delete next.filter;
      }
    }
    if (next.sorts?.some((s) => s.col === colId)) {
      const sorts = next.sorts.filter((s) => s.col !== colId);
      if (sorts.length > 0) next.sorts = sorts;
      else delete next.sorts;
    }
    if (next.hidden?.includes(colId)) {
      const hidden = next.hidden.filter((id) => id !== colId);
      if (hidden.length > 0) next.hidden = hidden;
      else delete next.hidden;
    }
    if (next.statistics && Object.prototype.hasOwnProperty.call(next.statistics, colId)) {
      const stats = { ...next.statistics };
      delete stats[colId];
      if (Object.keys(stats).length > 0) next.statistics = stats;
      else delete next.statistics;
    }
    if (next.groupBy === colId) delete next.groupBy;
    if (next.dateProp === colId) delete next.dateProp;
    if (next.titleProp === colId) delete next.titleProp;
    return next;
  });
  return withDerived({ ...model, columns, rows, views });
}

function filterTemplateCells(
  cells: Record<string, Db2CellValue> | undefined,
  columns: Db2Column[],
): Record<string, Db2CellValue> {
  const out: Record<string, Db2CellValue> = {};
  if (!cells) return out;
  const ids = new Set(columns.map((c) => c.id));
  for (const [key, value] of Object.entries(cells)) {
    if (!ids.has(key)) continue;
    out[key] = cloneCellValue(value);
  }
  return out;
}

/** Создаёт новую строку (пустую или по шаблону) без добавления в модель. */
export function createUiRow(
  model: Db2UiModel,
  template?: RecordTemplate | null,
  opts: { now?: Date; vars?: TemplateVars } = {},
): Db2Row {
  const now = opts.now ?? new Date();
  const tpl: RecordTemplate = template
    ? { ...template, cells: filterTemplateCells(template.cells, model.columns) }
    : {};
  const vars: TemplateVars = { now, ...(opts.vars ?? {}) };
  const row = createRecordFromTemplate(tpl, vars);
  for (const col of model.columns) {
    if (
      col.type === 'formula' ||
      col.type === 'lookup' ||
      col.type === 'created' ||
      col.type === 'updated'
    ) {
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(row.cells, col.id)) {
      row.cells[col.id] = normalizeTypedValue(col, row.cells[col.id]);
    }
  }
  return row;
}

/** Добавляет строку (пустую или из шаблона). */
export function addRow(
  model: Db2UiModel,
  template?: RecordTemplate | null,
  opts?: { now?: Date; vars?: TemplateVars },
): Db2UiModel {
  const row = createUiRow(model, template, opts);
  return withDerived({ ...model, rows: [...model.rows, row] });
}

/** Меняет значение ячейки с нормализацией по типу колонки. */
export function updateCell(
  model: Db2UiModel,
  rowId: string,
  colId: string,
  value: unknown,
  now: Date = new Date(),
): Db2UiModel {
  const col = model.columns.find((c) => c.id === colId);
  if (!col) return model;
  if (
    col.type === 'formula' ||
    col.type === 'lookup' ||
    col.type === 'created' ||
    col.type === 'updated'
  ) {
    return model;
  }
  if (!model.rows.some((r) => r.id === rowId)) return model;
  const normalized = normalizeTypedValue(col, value);
  const iso = now.toISOString();
  const rows = model.rows.map((row) =>
    row.id === rowId
      ? { ...row, cells: { ...row.cells, [colId]: normalized }, updatedAt: iso }
      : row,
  );
  return withDerived({ ...model, rows });
}

/** Удаляет строку по id. */
export function deleteRow(model: Db2UiModel, rowId: string): Db2UiModel {
  if (!model.rows.some((r) => r.id === rowId)) return model;
  return withDerived({ ...model, rows: model.rows.filter((r) => r.id !== rowId) });
}

/**
 * Сохраняет значения формы: обновляет существующую строку или создаёт новую.
 * derived-колонки (formula/lookup/created/updated) пропускаются.
 */
export function saveRowValues(
  model: Db2UiModel,
  rowId: string | null,
  values: Record<string, unknown>,
  now: Date = new Date(),
): { model: Db2UiModel; rowId: string } {
  const iso = now.toISOString();
  const existing = rowId ? model.rows.find((r) => r.id === rowId) : undefined;
  const cells: Record<string, Db2CellValue> = existing ? { ...existing.cells } : {};
  for (const col of model.columns) {
    if (
      col.type === 'formula' ||
      col.type === 'lookup' ||
      col.type === 'created' ||
      col.type === 'updated'
    ) {
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(values, col.id)) {
      cells[col.id] = normalizeTypedValue(col, values[col.id]);
    }
  }
  if (existing) {
    const rows = model.rows.map((row) =>
      row.id === existing.id ? { ...row, cells, updatedAt: iso } : row,
    );
    return { model: withDerived({ ...model, rows }), rowId: existing.id };
  }
  const id = newId('r');
  const row: Db2Row = { id, cells, createdAt: iso, updatedAt: iso };
  return { model: withDerived({ ...model, rows: [...model.rows, row] }), rowId: id };
}

/* ------------------------------------------------------------------ */
/* Шаблоны записей                                                     */
/* ------------------------------------------------------------------ */

export function addTemplate(
  model: Db2UiModel,
  template: { id?: string; name?: string; title?: string; cells?: Record<string, Db2CellValue> },
): Db2UiModel {
  const id =
    template.id && !model.templates.some((t) => t.id === template.id)
      ? template.id
      : newId('t');
  const cells = filterTemplateCells(template.cells, model.columns);
  const tpl: Db2UiTemplate = {
    id,
    name:
      (template.name ?? template.title ?? '').trim() ||
      tr("Шаблон {0}", model.templates.length + 1),
    cells,
  };
  return { ...model, templates: [...model.templates, tpl] };
}

export function removeTemplate(model: Db2UiModel, templateId: string): Db2UiModel {
  if (!model.templates.some((t) => t.id === templateId)) return model;
  return { ...model, templates: model.templates.filter((t) => t.id !== templateId) };
}

/** Сохраняет редактируемые ячейки строки как шаблон записи. */
export function templateFromRow(model: Db2UiModel, rowId: string, name?: string): Db2UiModel {
  const row = model.rows.find((r) => r.id === rowId);
  if (!row) return model;
  const cells: Record<string, Db2CellValue> = {};
  for (const col of model.columns) {
    if (
      col.type === 'formula' ||
      col.type === 'lookup' ||
      col.type === 'created' ||
      col.type === 'updated'
    ) {
      continue;
    }
    const value = row.cells?.[col.id];
    if (value !== undefined) cells[col.id] = cloneCellValue(value);
  }
  return addTemplate(model, {
    name: (name ?? '').trim() || tr("Шаблон {0}", model.templates.length + 1),
    cells,
  });
}

/* ------------------------------------------------------------------ */
/* Сохраняемые представления                                           */
/* ------------------------------------------------------------------ */

/** Активное представление (или первое, если activeView не найден). */
export function currentView(model: Db2UiModel): DbViewConfig | undefined {
  return model.views.find((v) => v.id === model.activeView) ?? model.views[0];
}

/** Создаёт конфигурацию нового представления с разумными полями по умолчанию. */
export function createViewConfig(
  type: Db2ViewType,
  columns: Db2Column[],
  opts: { id?: string; name?: string } = {},
): DbViewConfig {
  const t: Db2ViewType = DB2_VIEW_TYPE_SET.has(type) ? type : 'table';
  const id = opts.id && opts.id.trim() ? opts.id.trim() : newId('v');
  const view: DbViewConfig = {
    id,
    name: (opts.name ?? '').trim() || DB2_VIEW_LABELS[t] || tr("Таблица"),
    type: t,
  };
  const cols = columns ?? [];
  const firstOf = (pred: (c: Db2Column) => boolean): string | undefined =>
    cols.find(pred)?.id;
  if (t === 'board' || t === 'chart') {
    const group = firstOf((c) => c.type === 'select' || c.type === 'checkbox') ?? cols[0]?.id;
    if (group) view.groupBy = group;
  }
  if (t === 'calendar') {
    const date =
      firstOf((c) => c.type === 'date' || c.type === 'created' || c.type === 'updated') ??
      cols[0]?.id;
    if (date) view.dateProp = date;
  }
  if (
    t === 'list' ||
    t === 'gallery' ||
    t === 'board' ||
    t === 'calendar' ||
    t === 'form' ||
    t === 'feed'
  ) {
    const title = firstOf((c) => c.type === 'text') ?? cols[0]?.id;
    if (title) view.titleProp = title;
  }
  if (t === 'feed' && !view.dateProp) {
    const date = firstOf(
      (c) => c.type === 'date' || c.type === 'created' || c.type === 'updated',
    );
    if (date) view.dateProp = date;
  }
  return view;
}

/** Добавляет представление и делает его активным. */
export function addView(
  model: Db2UiModel,
  type: Db2ViewType,
  opts: { id?: string; name?: string } = {},
): Db2UiModel {
  if (!DB2_VIEW_TYPE_SET.has(type)) return model;
  const view = createViewConfig(type, model.columns, opts);
  if (model.views.some((v) => v.id === view.id)) return model;
  return {
    ...model,
    views: upsertView(model.views, view),
    activeView: view.id,
  };
}

/** Удаляет представление (последнее удалить нельзя). */
export function removeViewFromModel(model: Db2UiModel, viewId: string): Db2UiModel {
  if (model.views.length <= 1) return model;
  if (!model.views.some((v) => v.id === viewId)) return model;
  const views = removeView(model.views, viewId);
  const activeView = views.some((v) => v.id === model.activeView)
    ? model.activeView
    : views[0]?.id ?? model.activeView;
  return { ...model, views, activeView };
}

/** Обновляет представление (частичный патч), нормализуя конфигурацию. */
export function updateView(
  model: Db2UiModel,
  viewId: string,
  patch: Partial<DbViewConfig>,
): Db2UiModel {
  const existing = model.views.find((v) => v.id === viewId);
  if (!existing) return model;
  const merged = { ...existing, ...patch, id: existing.id };
  const normalized = normalizeViewConfig(merged);
  if (!normalized) return model;
  return { ...model, views: upsertView(model.views, normalized) };
}

/** Устанавливает строку поиска в фильтре представления (пустую — убирает). */
export function updateViewFilterQuery(
  model: Db2UiModel,
  viewId: string,
  query: string,
): Db2UiModel {
  const view = model.views.find((v) => v.id === viewId);
  if (!view) return model;
  const filter: DbViewFilter = { ...(view.filter ?? {}) };
  if (query.trim() !== '') filter.query = query;
  else delete filter.query;
  const has =
    filter.query !== undefined ||
    filter.mode !== undefined ||
    (filter.conds !== undefined && filter.conds.length > 0);
  return updateView(model, viewId, { filter: has ? filter : undefined });
}

/** Скрытые колонки представления (Set id). */
export function hiddenColumnSet(view?: DbViewConfig | null): Set<string> {
  return new Set(view?.hidden ?? []);
}

/** Видимые колонки представления (с учётом hidden). */
export function visibleColumns(model: Db2UiModel, view?: DbViewConfig | null): Db2Column[] {
  const hidden = hiddenColumnSet(view);
  if (hidden.size === 0) return model.columns.slice();
  return model.columns.filter((c) => !hidden.has(c.id));
}

/* ------------------------------------------------------------------ */
/* Фильтрация, сортировка, статистика                                  */
/* ------------------------------------------------------------------ */

function isEmptyCell(col: Db2Column, value: Db2CellValue): boolean {
  if (value === null || value === undefined) return true;
  switch (col.type) {
    case 'checkbox':
      return typeof value === 'string' && value.trim() === '';
    case 'multi':
    case 'file':
      if (Array.isArray(value)) return value.length === 0;
      return String(value).trim() === '';
    case 'number':
    case 'rating':
    case 'progress':
      if (typeof value === 'string' && value.trim() === '') return true;
      return looseNumber(value) === null;
    default:
      return String(value).trim() === '';
  }
}

function compareCells(col: Db2Column, a: Db2CellValue, b: Db2CellValue): number {
  switch (col.type) {
    case 'number':
    case 'rating':
    case 'progress':
      return (looseNumber(a) ?? 0) - (looseNumber(b) ?? 0);
    case 'checkbox':
      return Number(Boolean(a)) - Number(Boolean(b));
    case 'multi':
    case 'file': {
      const sa = Array.isArray(a) ? a.join(', ') : String(a ?? '');
      const sb = Array.isArray(b) ? b.join(', ') : String(b ?? '');
      return sa.localeCompare(sb, 'ru');
    }
    default:
      return String(a ?? '').localeCompare(String(b ?? ''), 'ru');
  }
}

function matchCondition(
  col: Db2Column,
  value: Db2CellValue,
  opRaw: string,
  targetRaw: string,
): boolean {
  const op = (opRaw ?? '').trim().toLowerCase();
  const target = (targetRaw ?? '').trim();
  const text = formatCellValue(col, value);
  const lowerText = text.toLowerCase();
  const lowerTarget = target.toLowerCase();
  const numeric = (): { a: number; b: number } | null => {
    const a = looseNumber(col.type === 'date' ? value : value);
    const b = looseNumber(target);
    if (a === null || b === null) return null;
    return { a, b };
  };
  switch (op) {
    case 'contains':
    case "содержит" /* i18n-keep */:
      return lowerText.includes(lowerTarget);
    case 'not_contains':
    case "не_содержит" /* i18n-keep */:
      return !lowerText.includes(lowerTarget);
    case 'starts_with':
    case "начинается_с" /* i18n-keep */:
      return lowerText.startsWith(lowerTarget);
    case 'equals':
    case 'eq':
    case '=':
    case "равно" /* i18n-keep */: {
      const num = numeric();
      if (
        num &&
        (col.type === 'number' || col.type === 'rating' || col.type === 'progress')
      ) {
        return num.a === num.b;
      }
      return lowerText === lowerTarget;
    }
    case 'not_equals':
    case 'ne':
    case '!=':
    case "не_равно" /* i18n-keep */: {
      const num = numeric();
      if (
        num &&
        (col.type === 'number' || col.type === 'rating' || col.type === 'progress')
      ) {
        return num.a !== num.b;
      }
      return lowerText !== lowerTarget;
    }
    case 'gt':
    case '>':
    case "больше" /* i18n-keep */: {
      if (col.type === 'checkbox') return Number(Boolean(value)) > Number(Boolean(target));
      const num = numeric();
      if (num && (col.type === 'number' || col.type === 'rating' || col.type === 'progress')) {
        return num.a > num.b;
      }
      return text.localeCompare(target, 'ru') > 0;
    }
    case 'gte':
    case '>=':
    case "больше_или_равно" /* i18n-keep */: {
      const num = numeric();
      if (num && (col.type === 'number' || col.type === 'rating' || col.type === 'progress')) {
        return num.a >= num.b;
      }
      return text.localeCompare(target, 'ru') >= 0;
    }
    case 'lt':
    case '<':
    case "меньше" /* i18n-keep */: {
      if (col.type === 'checkbox') return Number(Boolean(value)) < Number(Boolean(target));
      const num = numeric();
      if (num && (col.type === 'number' || col.type === 'rating' || col.type === 'progress')) {
        return num.a < num.b;
      }
      return text.localeCompare(target, 'ru') < 0;
    }
    case 'lte':
    case '<=':
    case "меньше_или_равно" /* i18n-keep */: {
      const num = numeric();
      if (num && (col.type === 'number' || col.type === 'rating' || col.type === 'progress')) {
        return num.a <= num.b;
      }
      return text.localeCompare(target, 'ru') <= 0;
    }
    case 'empty':
    case 'is_empty':
    case "пусто" /* i18n-keep */:
      return isEmptyCell(col, value);
    case 'not_empty':
    case 'filled':
    case "не_пусто" /* i18n-keep */:
      return !isEmptyCell(col, value);
    default:
      return lowerText.includes(lowerTarget);
  }
}

/** Применяет фильтр view (поисковая строка + условия с режимом и/или). */
export function applyViewFilter(
  rows: Db2Row[],
  columns: Db2Column[],
  filter?: DbViewFilter | null,
): Db2Row[] {
  const list = (rows ?? []).slice();
  if (!filter) return list;
  const query = (filter.query ?? '').trim().toLowerCase();
  const conds = filter.conds ?? [];
  if (!query && conds.length === 0) return list;
  const byId = new Map(columns.map((c) => [c.id, c]));
  const mode = filter.mode === 'or' ? 'or' : 'and';
  return list.filter((row) => {
    const queryOk =
      !query ||
      columns.some((col) =>
        formatCellValue(col, effectiveCellValue(row, col)).toLowerCase().includes(query),
      );
    if (!queryOk) return false;
    if (conds.length === 0) return true;
    const results = conds.map((cond) => {
      const col = byId.get(cond.col);
      if (!col) return false;
      return matchCondition(col, effectiveCellValue(row, col), cond.op, cond.value ?? '');
    });
    return mode === 'or' ? results.some(Boolean) : results.every(Boolean);
  });
}

/** Сортирует строки по списку sorts (пустые значения всегда в конце). */
export function applyViewSorts(
  rows: Db2Row[],
  columns: Db2Column[],
  sorts?: Db2Sort[] | null,
): Db2Row[] {
  const out = (rows ?? []).slice();
  if (!sorts || sorts.length === 0) return out;
  const byId = new Map(columns.map((c) => [c.id, c]));
  const active: Array<{ col: Db2Column; dir: 'asc' | 'desc' }> = [];
  for (const sort of sorts) {
    const col = byId.get(sort.col);
    if (!col) continue;
    active.push({ col, dir: sort.dir === 'desc' ? 'desc' : 'asc' });
  }
  if (active.length === 0) return out;
  out.sort((a, b) => {
    for (const { col, dir } of active) {
      const va = effectiveCellValue(a, col);
      const vb = effectiveCellValue(b, col);
      const ea = isEmptyCell(col, va);
      const eb = isEmptyCell(col, vb);
      if (ea || eb) {
        if (ea && eb) continue;
        return ea ? 1 : -1;
      }
      const cmp = compareCells(col, va, vb);
      if (cmp !== 0) return (dir === 'desc' ? -1 : 1) * cmp;
    }
    return 0;
  });
  return out;
}

/** Строки модели для представления: фильтр + сортировки. */
export function rowsForView(model: Db2UiModel, view?: DbViewConfig | null): Db2Row[] {
  const v = view === undefined ? currentView(model) : view;
  const filtered = applyViewFilter(model.rows, model.columns, v?.filter);
  return applyViewSorts(filtered, model.columns, v?.sorts);
}

/** Значение итоговой статистики колонки в виде строки. */
export function columnStatistics(rows: Db2Row[], col: Db2Column, stat: string): string {
  const key = String(stat ?? '').trim().toLowerCase();
  if (!key) return '';
  const list = rows ?? [];
  const values = list
    .map((r) => effectiveCellValue(r, col))
    .filter((v) => !isEmptyCell(col, v));
  switch (key) {
    case 'count':
      return String(values.length);
    case 'total':
    case 'rows':
      return String(list.length);
    case 'empty':
      return String(list.length - values.length);
    case 'unique':
      return String(new Set(values.map((v) => formatCellValue(col, v))).size);
    case 'sum': {
      const nums = values
        .map((v) => looseNumber(v))
        .filter((n): n is number => n !== null);
      if (nums.length === 0) return '';
      return String(roundTo(nums.reduce((a, b) => a + b, 0), 6));
    }
    case 'avg':
    case 'average': {
      const nums = values
        .map((v) => looseNumber(v))
        .filter((n): n is number => n !== null);
      if (nums.length === 0) return '';
      const sum = nums.reduce((a, b) => a + b, 0);
      return String(roundTo(sum / nums.length, 6));
    }
    case 'min':
    case 'max': {
      if (values.length === 0) return '';
      const nums = values
        .map((v) => looseNumber(v))
        .filter((n): n is number => n !== null);
      if (nums.length === values.length) {
        return String(key === 'min' ? Math.min(...nums) : Math.max(...nums));
      }
      const texts = values
        .map((v) => formatCellValue(col, v))
        .sort((a, b) => a.localeCompare(b, 'ru'));
      return key === 'min' ? texts[0] : texts[texts.length - 1];
    }
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ */
/* Группировка, календарь                                              */
/* ------------------------------------------------------------------ */

const EMPTY_GROUP_ID = '__empty';
const EMPTY_GROUP_LABEL = '—';

/** Группирует строки по колонке (select — по опциям, checkbox — да/нет и т.д.). */
export function groupModelRows(
  rows: Db2Row[],
  columns: Db2Column[],
  propId: string,
): DbUiGroup[] {
  const list = rows ?? [];
  const prop = columns.find((c) => c.id === propId);
  if (!prop) {
    return list.length > 0
      ? [{ id: EMPTY_GROUP_ID, label: EMPTY_GROUP_LABEL, rows: list.slice() }]
      : [];
  }
  if (prop.type === 'checkbox') {
    const yes: Db2Row[] = [];
    const no: Db2Row[] = [];
    for (const row of list) {
      (row.cells?.[prop.id] ? yes : no).push(row);
    }
    return [
      { id: 'true', label: tr("☑ Да"), rows: yes },
      { id: 'false', label: tr("☐ Нет"), rows: no },
    ];
  }
  if (prop.type === 'select') {
    const order = new Map<string, DbUiGroup>();
    for (const option of prop.options ?? []) {
      if (!order.has(option)) order.set(option, { id: option, label: option, rows: [] });
    }
    const other: Db2Row[] = [];
    for (const row of list) {
      const label = formatCellValue(prop, effectiveCellValue(row, prop)).trim();
      const group = label !== '' ? order.get(label) : undefined;
      if (group) group.rows.push(row);
      else other.push(row);
    }
    const result = [...order.values()];
    if (other.length > 0) {
      result.push({ id: EMPTY_GROUP_ID, label: EMPTY_GROUP_LABEL, rows: other });
    }
    return result;
  }
  const groups = new Map<string, DbUiGroup>();
  for (const row of list) {
    const formatted = formatCellValue(prop, effectiveCellValue(row, prop)).trim();
    const key = formatted === '' ? EMPTY_GROUP_LABEL : formatted;
    let group = groups.get(key);
    if (!group) {
      group = {
        id: formatted === '' ? EMPTY_GROUP_ID : key,
        label: key,
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Сетка месяца: 6 недель по 7 дней, неделя с понедельника.
 * В ячейках — ISO-даты 'YYYY-MM-DD' или null (дни вне месяца).
 */
export function monthGrid(year: number, monthIndex: number): Array<Array<string | null>> {
  const firstDow = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const lead = (firstDow + 6) % 7;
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

/** Раскладывает строки по ISO-датам колонки (пустые даты пропускаются). */
export function rowsByDateMap(
  rows: Db2Row[],
  dateColId: string,
  columns?: Db2Column[],
): Record<string, Db2Row[]> {
  const out: Record<string, Db2Row[]> = {};
  const col = columns?.find((c) => c.id === dateColId);
  for (const row of rows ?? []) {
    const raw = col ? effectiveCellValue(row, col) : row.cells?.[dateColId];
    if (raw === null || raw === undefined) continue;
    const key = normalizeDate(raw);
    if (!key) continue;
    (out[key] ??= []).push(row);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* CSV: импорт и экспорт текущего представления                        */
/* ------------------------------------------------------------------ */

/** Экспортирует текущее представление (с учётом фильтра/сортировки/скрытых колонок). */
export function exportViewCsv(model: Db2UiModel, view?: DbViewConfig | null): string {
  const v = view === undefined ? currentView(model) : view;
  const rows = rowsForView(model, v);
  const cols = visibleColumns(model, v);
  return tableToCsv(cols, rows, { hidden: v?.hidden });
}

/**
 * Импортирует CSV в модель: колонки с выведенными типами и строки добавляются
 * к существующим (id колонок/строк делаются уникальными).
 */
export function importCsvToModel(
  model: Db2UiModel,
  csv: string,
  opts: { delimiter?: string; hasHeader?: boolean } = {},
): Db2UiModel {
  const imported = csvImportToTable(csv, opts);
  if (imported.columns.length === 0 && imported.rows.length === 0) return model;

  const usedColIds = new Set(model.columns.map((c) => c.id));
  const usedRowIds = new Set(model.rows.map((r) => r.id));
  const idMap = new Map<string, string>();
  const newCols: Db2Column[] = imported.columns.map((col) => {
    let id = col.id;
    if (usedColIds.has(id)) id = newId('p');
    while (usedColIds.has(id)) id = newId('p');
    usedColIds.add(id);
    idMap.set(col.id, id);
    const out: Db2Column = { id, name: col.name, type: col.type };
    if (col.type === 'select' || col.type === 'multi') out.options = [];
    return out;
  });

  const iso = new Date().toISOString();
  const newRows: Db2Row[] = imported.rows.map((row) => {
    const cells: Record<string, Db2CellValue> = {};
    for (const [key, value] of Object.entries(row.cells ?? {})) {
      const mapped = idMap.get(key);
      if (mapped) cells[mapped] = cloneCellValue(value);
    }
    let id = row.id && !usedRowIds.has(row.id) ? row.id : newId('r');
    while (usedRowIds.has(id)) id = newId('r');
    usedRowIds.add(id);
    return { id, cells, createdAt: iso, updatedAt: iso };
  });

  let views = model.views;
  let activeView = model.activeView;
  if (views.length === 0) {
    const view = createViewConfig('table', [...model.columns, ...newCols].length > 0 ? [...model.columns, ...newCols] : []);
    views = [view];
    activeView = view.id;
  }

  const next: Db2UiModel = {
    ...model,
    columns: [...model.columns, ...newCols],
    rows: [...model.rows, ...newRows],
    views,
    activeView,
  };
  return withDerived(next);
}

/* ------------------------------------------------------------------ */
/* Фасад слоя БД: единая публичная поверхность для потребителей         */
/* ------------------------------------------------------------------ */

// Legacy-слой db (обёртки без коллизий с обёртками этого файла).
export { createDatabase, parseDatabase, serializeDatabase } from './db';
export type { Database } from './db';

// Из dbModel нужны потребителям; dbUi уже экспортирует DbViewConfig и другие
// типы/обёртки выше, поэтому здесь — только недостающее.
export {
  DB_PROP_TYPES,
  DB2_VIEW_TYPES,
  parseBaseEmbed,
  parseBaseFile,
  serializeBaseFile,
} from './dbModel';
export type { BaseEmbed, BaseFileData, FormField } from './dbModel';

export {
  DB2_VIEW_LABELS,
  buildFormFields,
  csvImportToTable,
  feedItems,
  formatDbValue,
  normalizeCellValue,
  normalizeDate,
  normalizeProgress,
  normalizeRating,
  normalizeTimestamp,
  parseRelationIds,
};
export type {
  Db2CellValue,
  Db2Column,
  Db2FilterCond,
  Db2PropType,
  Db2Row,
  Db2Sort,
  DbViewConfig,
  DbViewFilter,
  Db2ViewType,
  RecordTemplate,
};
