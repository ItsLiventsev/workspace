import { tr } from './i18n';
/**
 * Ядро БД v2: расширенные свойства (связи, формулы, рейтинг, прогресс, файлы,
 * created/updated), представления «Форма» и «Лента», сохраняемые view и
 * sidecar-файлы `.base`, безопасные формулы, шаблоны записей и CSV.
 *
 * Модуль состоит только из чистых функций: без DOM, localStorage и сети.
 */

import { newId } from './ids';

export type Db2BasePropType =
  | 'text'
  | 'number'
  | 'select'
  | 'multi'
  | 'date'
  | 'checkbox'
  | 'url';

/** Тип свойства (колонки) БД v2. */
export type Db2PropType =
  | Db2BasePropType
  | 'relation'
  | 'lookup'
  | 'formula'
  | 'rating'
  | 'progress'
  | 'file'
  | 'created'
  | 'updated';

/** Опция выбора типа свойства с русской подписью. */
export interface Db2PropTypeOption {
  value: Db2PropType;
  label: string;
}

/** Все типы свойств БД v2 с русскими подписями. */
export const DB_PROP_TYPES: Db2PropTypeOption[] = [
  { value: 'text', label: tr("Текст") },
  { value: 'number', label: tr("Число") },
  { value: 'select', label: tr("Выбор") },
  { value: 'multi', label: tr("Мультивыбор") },
  { value: 'date', label: tr("Дата") },
  { value: 'checkbox', label: tr("Флажок") },
  { value: 'url', label: tr("Ссылка") },
  { value: 'relation', label: tr("Связь") },
  { value: 'lookup', label: tr("Поиск по связи") },
  { value: 'formula', label: tr("Формула") },
  { value: 'rating', label: tr("Рейтинг") },
  { value: 'progress', label: tr("Прогресс") },
  { value: 'file', label: tr("Файл") },
  { value: 'created', label: tr("Создано") },
  { value: 'updated', label: tr("Изменено") },
];

const PROP_TYPE_VALUES = new Set<string>(DB_PROP_TYPES.map((p) => p.value));

export function isDb2PropType(x: unknown): x is Db2PropType {
  return typeof x === 'string' && PROP_TYPE_VALUES.has(x);
}

/** Агрегат для свойства типа lookup. */
export type LookupAggregate = 'first' | 'sum' | 'count' | 'list';

/** Значение ячейки строки БД v2. */
export type Db2CellValue = string | number | boolean | string[] | null | undefined;

/** Колонка (свойство) БД v2. */
export interface Db2Column {
  id: string;
  name: string;
  type: Db2PropType;
  /** Допустимые значения для select/multi. */
  options?: string[];
  /** Для relation: имя связанной базы. */
  relatedBase?: string;
  /** Для relation: поле связанной записи (по умолчанию id). */
  relatedField?: string;
  /** Для lookup: колонка-связь, откуда берутся id. */
  relationColumn?: string;
  /** Для lookup: колонка связанной записи. */
  targetField?: string;
  /** Для lookup: агрегат. */
  aggregate?: LookupAggregate;
  /** Для formula: выражение. */
  formula?: string;
  /** Для rating/progress: максимум шкалы. */
  max?: number;
  /** Для rating: шаг (0.5 или 1). */
  step?: number;
  /** Обязательность поля в форме. */
  required?: boolean;
  /** Подсказка/описание поля. */
  description?: string;
}

/** Строка (запись) БД v2. */
export interface Db2Row {
  id: string;
  cells: Record<string, Db2CellValue>;
  /** ISO-время создания записи. */
  createdAt?: string;
  /** ISO-время последнего изменения. */
  updatedAt?: string;
}

/** Псевдоним для интеграции: запись БД v2. */
export type Db2Record = Db2Row;

const clamp = (n: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, n));

const roundTo = (n: number, digits: number): number => {
  const k = 10 ** digits;
  const r = Math.round(n * k) / k;
  return Object.is(r, -0) ? 0 : r;
};

/** Число из произвольного значения (поддерживает пробелы и запятую как разделитель). */
function parseLooseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().replace(/\s/g, '');
  if (raw === '') return null;
  const normalized = /^[+-]?\d+(?:[.,]\d+)?$/.test(raw) ? raw.replace(',', '.') : raw;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Прогресс: число 0..100 (или 0..max), строка «42%» тоже понимается. */
export function normalizeProgress(value: unknown, max = 100): number {
  const limit = Number.isFinite(max) && max > 0 ? max : 100;
  let n: number | null;
  if (typeof value === 'string') {
    n = parseLooseNumber(value.replace(/%/g, ''));
  } else {
    n = parseLooseNumber(value);
  }
  if (n === null) return 0;
  return roundTo(clamp(n, 0, limit), 2);
}

/** Рейтинг: 0..5 (или 0..max), шаг 0.5 или целый. */
export function normalizeRating(
  value: unknown,
  opts: { max?: number; step?: number } = {},
): number {
  const max = Number.isFinite(opts.max) && (opts.max as number) > 0 ? (opts.max as number) : 5;
  const stepRaw = opts.step;
  const step =
    typeof stepRaw === 'number' && Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 0.5;
  const n = parseLooseNumber(value);
  if (n === null) return 0;
  const snapped = Math.round(clamp(n, 0, max) / step) * step;
  return roundTo(clamp(snapped, 0, max), 2);
}

/** Файлы: строка (пути через запятую/перевод строки) или список → массив строк. */
export function normalizeFile(value: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (item: unknown): void => {
    if (item === null || item === undefined) return;
    if (typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const candidate = rec.path ?? rec.url ?? rec.name;
      if (typeof candidate === 'string') push(candidate);
      return;
    }
    const text = String(item);
    const parts = text.split(/[\r\n,]+/);
    for (const part of parts) {
      const p = part.trim();
      if (!p || seen.has(p)) continue;
      seen.add(p);
      out.push(p);
    }
  };
  if (Array.isArray(value)) {
    for (const item of value) push(item);
  } else {
    push(value);
  }
  return out;
}

/** ISO-строка из timestamp (мс, numeric-строка, Date или дата-строка). */
export function normalizeTimestamp(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = Number.isNaN(value.getTime()) ? null : value;
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    // Небольшие значения похожи на секунды Unix — переводим в миллисекунды.
    const ms = Math.abs(value) > 0 && Math.abs(value) < 1e11 ? value * 1000 : value;
    date = new Date(ms);
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      const ms = num < 1e11 ? num * 1000 : num;
      date = new Date(ms);
    } else {
      const parsed = Date.parse(trimmed);
      if (!Number.isNaN(parsed)) date = new Date(parsed);
    }
  }
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

/** Нормализует дату к виду 'YYYY-MM-DD' (понимает ISO и 'DD.MM.YYYY'). */
export function normalizeDate(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim();
  if (!raw) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const ru = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(raw);
  if (ru) return `${ru[3]}-${ru[2]}-${ru[1]}`;
  return raw;
}

/** Нормализует значение ячейки по типу свойства. */
export function normalizeCellValue(type: Db2PropType, raw: unknown, max?: number): Db2CellValue {
  switch (type) {
    case 'progress':
      return normalizeProgress(raw, max);
    case 'rating':
      return normalizeRating(raw, { max });
    case 'file':
      return normalizeFile(raw);
    case 'created':
    case 'updated':
      return normalizeTimestamp(raw);
    case 'date':
      return normalizeDate(raw);
    case 'checkbox': {
      if (typeof raw === 'boolean') return raw;
      if (typeof raw === 'number') return raw !== 0;
      const v = String(raw ?? '').trim().toLowerCase();
      return v === 'true' || v === '1' || v === "да" /* i18n-keep */ || v === 'yes' || v === '☑';
    }
    case 'number': {
      const n = parseLooseNumber(raw);
      return n === null ? '' : n;
    }
    case 'multi': {
      if (Array.isArray(raw)) {
        return raw.map((x) => String(x).trim()).filter((x) => x !== '');
      }
      return String(raw ?? '')
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter((x) => x !== '');
    }
    case 'relation': {
      if (Array.isArray(raw)) {
        return raw.map((x) => String(x).trim()).filter((x) => x !== '').join(', ');
      }
      return String(raw ?? '').trim();
    }
    case 'text':
      return String(raw ?? '');
    default:
      return String(raw ?? '').trim();
  }
}

/** Текстовое представление значения ячейки (без HTML-экранирования). */
export function formatDbValue(
  type: Db2PropType,
  value: Db2CellValue,
  opts: { max?: number } = {},
): string {
  if (value === null || value === undefined) return '';
  const max = opts.max;
  switch (type) {
    case 'checkbox':
      return value ? '☑' : '☐';
    case 'progress':
      return `${normalizeProgress(value, max)}%`;
    case 'rating':
      return String(normalizeRating(value, { max }));
    case 'file':
    case 'multi':
      return Array.isArray(value) ? value.join(', ') : String(value);
    case 'created':
    case 'updated':
      return normalizeTimestamp(value);
    case 'number': {
      if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
      return String(value);
    }
    default:
      return Array.isArray(value) ? value.join(', ') : String(value);
  }
}

/** Поле формы, подготовленное для представления «Форма». */
export interface FormField {
  id: string;
  name: string;
  type: Db2PropType;
  value: Db2CellValue;
  display: string;
  required: boolean;
  readonly: boolean;
  options?: string[];
  description?: string;
  max?: number;
  step?: number;
  placeholder?: string;
}

const READONLY_FORM_TYPES = new Set<Db2PropType>(['formula', 'lookup', 'created', 'updated']);

/** Значение формы по умолчанию для типа свойства. */
function defaultValueForType(type: Db2PropType): Db2CellValue {
  switch (type) {
    case 'checkbox':
      return false;
    case 'progress':
    case 'rating':
    case 'number':
      return 0;
    case 'file':
    case 'multi':
      return [];
    default:
      return '';
  }
}

/** Готовит поля формы по колонкам и (необязательно) существующей записи. */
export function buildFormFields(
  columns: Db2Column[],
  record?: Pick<Db2Row, 'id' | 'cells' | 'createdAt' | 'updatedAt'> | null,
): FormField[] {
  const cells = record?.cells ?? {};
  return (columns ?? []).map((col) => {
    let raw: unknown = cells[col.id];
    if (raw === undefined || raw === null || raw === '') {
      if (col.type === 'created' && record?.createdAt) raw = record.createdAt;
      else if (col.type === 'updated' && record?.updatedAt) raw = record.updatedAt;
      else raw = cells[col.id] ?? defaultValueForType(col.type);
    }
    const value = normalizeCellValue(col.type, raw, col.max);
    const isReadonly = READONLY_FORM_TYPES.has(col.type);
    const field: FormField = {
      id: col.id,
      name: col.name,
      type: col.type,
      value,
      display: formatDbValue(col.type, value, { max: col.max }),
      required: Boolean(col.required) && !isReadonly,
      readonly: isReadonly,
    };
    if (col.options) field.options = [...col.options];
    if (col.description) field.description = col.description;
    if (col.max !== undefined) field.max = col.max;
    if (col.type === 'rating') field.step = col.step ?? 0.5;
    if (col.type === 'progress') field.step = col.step ?? 1;
    if (col.type === 'text') field.placeholder = '';
    return field;
  });
}

/** Элемент ленты (представление «Лента»). */
export interface FeedItem {
  id: string;
  title: string;
  text: string;
  timestamp: string;
  props: Array<{
    id: string;
    name: string;
    type: Db2PropType;
    value: Db2CellValue;
    display: string;
  }>;
}

/** Параметры представления «Лента». */
export interface FeedOptions {
  titleCol?: string;
  textCol?: string;
  dateCol?: string;
  limit?: number;
  order?: 'asc' | 'desc';
}

/** Готовит элементы ленты из строк и колонок (сортировка по дате, лимит). */
export function feedItems(
  rows: Db2Row[],
  columns: Db2Column[],
  opts: FeedOptions = {},
): FeedItem[] {
  const cols = columns ?? [];
  const textCols = cols.filter((c) => c.type === 'text' || c.type === 'select');
  const titleCol =
    (opts.titleCol && cols.find((c) => c.id === opts.titleCol)) || textCols[0] || cols[0];
  const dateCol =
    (opts.dateCol && cols.find((c) => c.id === opts.dateCol)) ||
    cols.find((c) => c.type === 'date' || c.type === 'created' || c.type === 'updated');
  const bodyCol =
    (opts.textCol && cols.find((c) => c.id === opts.textCol)) ||
    textCols.find((c) => c.id !== titleCol?.id);

  const items: FeedItem[] = (rows ?? []).map((row) => {
    const title = titleCol
      ? formatDbValue(titleCol.type, row.cells?.[titleCol.id], { max: titleCol.max })
      : '';
    const text = bodyCol
      ? formatDbValue(bodyCol.type, row.cells?.[bodyCol.id], { max: bodyCol.max })
      : '';
    let timestamp = '';
    if (dateCol) {
      const raw = row.cells?.[dateCol.id];
      if (dateCol.type === 'created' || dateCol.type === 'updated') {
        timestamp = normalizeTimestamp(raw || (dateCol.type === 'created' ? row.createdAt : row.updatedAt));
      } else {
        timestamp = String(raw ?? '').trim();
      }
    }
    if (!timestamp) timestamp = row.updatedAt || row.createdAt || '';
    return {
      id: row.id,
      title: title || tr("Без названия"),
      text,
      timestamp,
      props: cols.map((col) => {
        const value = normalizeCellValue(col.type, row.cells?.[col.id], col.max);
        return {
          id: col.id,
          name: col.name,
          type: col.type,
          value,
          display: formatDbValue(col.type, value, { max: col.max }),
        };
      }),
    };
  });

  const order = opts.order ?? 'desc';
  const sorted = items.slice().sort((a, b) => {
    if (!a.timestamp && !b.timestamp) return 0;
    if (!a.timestamp) return 1;
    if (!b.timestamp) return -1;
    const cmp = a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0;
    return order === 'asc' ? cmp : -cmp;
  });
  const limit = opts.limit;
  if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
    return sorted.slice(0, Math.floor(limit));
  }
  return sorted;
}

/** Представляет значение ячейки строкой для CSV/шаблонов. */
function cellToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map((x) => String(x)).join(', ');
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

/* ------------------------------------------------------------------ */
/* Представления и сохраняемые view                                    */
/* ------------------------------------------------------------------ */

/** Тип представления БД v2 (к базовым добавлены «Форма» и «Лента»). */
export type Db2ViewType =
  | 'table'
  | 'board'
  | 'list'
  | 'gallery'
  | 'calendar'
  | 'chart'
  | 'form'
  | 'feed';

/** Русские подписи представлений. */
export const DB2_VIEW_LABELS: Record<Db2ViewType, string> = {
  table: tr("Таблица"),
  board: tr("Доска"),
  list: tr("Список"),
  gallery: tr("Галерея"),
  calendar: tr("Календарь"),
  chart: tr("Диаграмма"),
  form: tr("Форма"),
  feed: tr("Лента"),
};

/** Список представлений с подписями для меню выбора типа. */
export const DB2_VIEW_TYPES: Array<{ value: Db2ViewType; label: string }> = (
  Object.keys(DB2_VIEW_LABELS) as Db2ViewType[]
).map((value) => ({ value, label: DB2_VIEW_LABELS[value] }));

const VIEW_TYPE_VALUES = new Set<string>(Object.keys(DB2_VIEW_LABELS));

/** Направление сортировки в конфигурации view. */
export interface Db2Sort {
  col: string;
  dir: 'asc' | 'desc';
}

/** Условие фильтрации в конфигурации view. */
export interface Db2FilterCond {
  col: string;
  op: string;
  value?: string;
}

/** Фильтр представления: строка поиска и/или условия по колонкам. */
export interface DbViewFilter {
  query?: string;
  mode?: 'and' | 'or';
  conds?: Db2FilterCond[];
}

/** Сохраняемая конфигурация представления. */
export interface DbViewConfig {
  id: string;
  name: string;
  type: Db2ViewType;
  filter?: DbViewFilter;
  sorts?: Db2Sort[];
  hidden?: string[];
  statistics?: Record<string, string>;
  /** Доп. поля представлений (группировка, дата, заголовок). */
  groupBy?: string;
  dateProp?: string;
  titleProp?: string;
}

/** Проверка, что значение — обычный объект. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeFilter(raw: unknown): DbViewFilter | undefined {
  if (typeof raw === 'string') {
    const q = raw.trim();
    return q ? { query: q } : undefined;
  }
  if (!isPlainObject(raw)) return undefined;
  const filter: DbViewFilter = {};
  if (typeof raw.query === 'string' && raw.query.trim() !== '') {
    filter.query = raw.query.trim();
  }
  if (raw.mode === 'and' || raw.mode === 'or') filter.mode = raw.mode;
  if (Array.isArray(raw.conds)) {
    const conds: Db2FilterCond[] = [];
    for (const item of raw.conds) {
      if (!isPlainObject(item)) continue;
      if (typeof item.col !== 'string' || !item.col.trim()) continue;
      if (typeof item.op !== 'string' || !item.op.trim()) continue;
      const cond: Db2FilterCond = { col: item.col, op: item.op };
      if (typeof item.value === 'string') cond.value = item.value;
      else if (typeof item.value === 'number' || typeof item.value === 'boolean') {
        cond.value = String(item.value);
      }
      conds.push(cond);
    }
    if (conds.length) filter.conds = conds;
  }
  return filter.query !== undefined || filter.mode !== undefined || filter.conds !== undefined
    ? filter
    : undefined;
}

/** Приводит произвольные данные к DbViewConfig; null — если структура непригодна. */
export function normalizeViewConfig(raw: unknown): DbViewConfig | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.type !== 'string' || !VIEW_TYPE_VALUES.has(raw.type)) return null;
  const type = raw.type as Db2ViewType;
  const view: DbViewConfig = {
    id: raw.id.trim(),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : DB2_VIEW_LABELS[type],
    type,
  };
  const filter = normalizeFilter(raw.filter);
  if (filter) view.filter = filter;
  if (Array.isArray(raw.sorts)) {
    const sorts: Db2Sort[] = [];
    for (const item of raw.sorts) {
      if (!isPlainObject(item)) continue;
      if (typeof item.col !== 'string' || !item.col.trim()) continue;
      const dir: 'asc' | 'desc' = item.dir === 'desc' ? 'desc' : 'asc';
      sorts.push({ col: item.col, dir });
    }
    if (sorts.length) view.sorts = sorts;
  }
  if (Array.isArray(raw.hidden)) {
    const hidden = raw.hidden.filter((x): x is string => typeof x === 'string' && x !== '');
    if (hidden.length) view.hidden = hidden;
  }
  if (isPlainObject(raw.statistics)) {
    const stats: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw.statistics)) {
      if (typeof value === 'string') stats[key] = value;
      else if (typeof value === 'number' || typeof value === 'boolean') stats[key] = String(value);
    }
    if (Object.keys(stats).length) view.statistics = stats;
  }
  for (const key of ['groupBy', 'dateProp', 'titleProp'] as const) {
    const value = raw[key];
    if (typeof value === 'string' && value.trim()) view[key] = value.trim();
  }
  return view;
}

/** Сериализует список view в JSON (некорректные элементы отбрасываются). */
export function serializeViews(views: DbViewConfig[]): string {
  const normalized = (views ?? [])
    .map((v) => normalizeViewConfig(v))
    .filter((v): v is DbViewConfig => v !== null);
  return JSON.stringify(normalized);
}

/** Разбирает JSON со списком view; устойчив к битым данным и возвращает []. */
export function parseViews(text: string): DbViewConfig[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  let list: unknown;
  if (Array.isArray(raw)) list = raw;
  else if (isPlainObject(raw) && Array.isArray(raw.views)) list = raw.views;
  else return [];
  const out: DbViewConfig[] = [];
  for (const item of list as unknown[]) {
    const view = normalizeViewConfig(item);
    if (view) out.push(view);
  }
  return out;
}

/** Добавляет view или заменяет существующее с тем же id (без мутации исходного массива). */
export function upsertView(views: DbViewConfig[], view: DbViewConfig): DbViewConfig[] {
  const normalized = normalizeViewConfig(view);
  const list = (views ?? []).slice();
  if (!normalized) return list;
  const idx = list.findIndex((v) => v.id === normalized.id);
  if (idx === -1) list.push(normalized);
  else list[idx] = normalized;
  return list;
}

/** Удаляет view по id (без мутации исходного массива). */
export function removeView(views: DbViewConfig[], id: string): DbViewConfig[] {
  return (views ?? []).filter((v) => v.id !== id);
}

/* ------------------------------------------------------------------ */
/* Sidecar-файлы .base и ссылки-встраивания                            */
/* ------------------------------------------------------------------ */

/** Формат данных sidecar-файла `.base`. */
export interface BaseFileData {
  format: 'itsnotes-base';
  version: 1;
  name?: string;
  views: DbViewConfig[];
}

/** Сериализует view в содержимое sidecar-файла `.base` (JSON). */
export function serializeBaseFile(
  views: DbViewConfig[],
  opts: { name?: string } = {},
): string {
  const data: BaseFileData = {
    format: 'itsnotes-base',
    version: 1,
    views: (views ?? [])
      .map((v) => normalizeViewConfig(v))
      .filter((v): v is DbViewConfig => v !== null),
  };
  if (typeof opts.name === 'string' && opts.name.trim()) data.name = opts.name.trim();
  return JSON.stringify(data, null, 2);
}

/** Разбирает sidecar-файл `.base`; при полной поломке возвращает null. */
export function parseBaseFile(text: string): BaseFileData | null {
  if (typeof text !== 'string' || !text.trim()) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  let list: unknown;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (isPlainObject(raw) && Array.isArray(raw.views)) {
    list = raw.views;
  } else if (isPlainObject(raw) && typeof raw.id === 'string' && typeof raw.type === 'string') {
    // Терпимость к файлу с единственным view без обёртки.
    list = [raw];
  } else {
    return null;
  }
  const views: DbViewConfig[] = [];
  for (const item of list as unknown[]) {
    const view = normalizeViewConfig(item);
    if (view) views.push(view);
  }
  const data: BaseFileData = { format: 'itsnotes-base', version: 1, views };
  if (isPlainObject(raw) && typeof raw.name === 'string' && raw.name.trim()) {
    data.name = raw.name.trim();
  }
  return data;
}

/** Представление ссылки-встраивания `![[Имя.base#View]]`. */
export interface BaseEmbed {
  name: string;
  view?: string;
}

/** Форматирует ссылку-встраивание в духе Obsidian. */
export function formatBaseEmbed(name: string, view?: string): string {
  let clean = String(name ?? '').trim();
  if (clean.startsWith('![[') && clean.endsWith(']]')) clean = clean.slice(3, -2).trim();
  else if (clean.startsWith('[[') && clean.endsWith(']]')) clean = clean.slice(2, -2).trim();
  clean = clean.replace(/\.base$/i, '').replace(/[#|^\[\]\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const v = String(view ?? '')
    .replace(/[#|^\[\]\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return v ? `![[${clean}.base#${v}]]` : `![[${clean}.base]]`;
}

/** Разбирает ссылку `![[Имя.base#View]]` (или без обёртки); неверное — null. */
export function parseBaseEmbed(ref: string): BaseEmbed | null {
  if (typeof ref !== 'string') return null;
  let s = ref.trim();
  if (!s) return null;
  if (s.startsWith('![[') && s.endsWith(']]')) s = s.slice(3, -2).trim();
  else if (s.startsWith('[[') && s.endsWith(']]')) s = s.slice(2, -2).trim();
  else if (s.includes('[[') || s.includes(']]')) return null;
  const pipe = s.indexOf('|');
  if (pipe !== -1) s = s.slice(0, pipe).trim();
  const hash = s.indexOf('#');
  const filePart = (hash === -1 ? s : s.slice(0, hash)).trim();
  const viewPart = hash === -1 ? '' : s.slice(hash + 1).trim();
  if (!/\.base$/i.test(filePart)) return null;
  const name = filePart.replace(/\.base$/i, '').trim();
  if (!name) return null;
  return viewPart ? { name, view: viewPart } : { name };
}

/* ------------------------------------------------------------------ */
/* Формулы в духе Obsidian Bases                                       */
/* ------------------------------------------------------------------ */

/** Скалярное значение формулы. */
export type FormulaValue = number | string | boolean | null;

/** Запись формулы в контексте: строка — выражение, объект — выражение или готовое значение. */
export type FormulaEntry =
  | string
  | number
  | boolean
  | null
  | undefined
  | { expr: string }
  | { value: FormulaValue };

/** Контекст вычисления формулы. */
export interface FormulaContext {
  note?: Record<string, unknown>;
  file?: Record<string, unknown>;
  formula?: Record<string, FormulaEntry>;
}

const FORMULA_MAX_LENGTH = 2000;
const FORMULA_MAX_TOKENS = 600;
const FORMULA_MAX_DEPTH = 24;
const FORMULA_MAX_ARGS = 64;

/** Приводит значение контекста к скаляру формулы. */
function toFormulaValue(value: unknown): FormulaValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) return value.map((x) => String(x)).join(', ');
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const candidate = rec.name ?? rec.title ?? rec.value;
    if (typeof candidate === 'string') return candidate;
    return null;
  }
  return null;
}

/** Число из значения формулы (поддерживает запятую и пробелы). */
function formulaNumber(v: FormulaValue): number | null {
  if (v === null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const raw = v.trim().replace(/\s/g, '');
  if (!raw) return null;
  const norm = /^[+-]?\d+(?:[.,]\d+)?$/.test(raw) ? raw.replace(',', '.') : raw;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

/** Истинность значения в условиях и логике. */
function formulaTruthy(v: FormulaValue): boolean {
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0;
  const s = v.trim().toLowerCase();
  return s !== '' && s !== 'false' && s !== '0';
}

/** Токен выражения. */
interface FormulaToken {
  kind: 'num' | 'str' | 'ident' | 'op' | 'eof';
  value: string;
  pos: number;
}

const TWO_CHAR_OPS = ['==', '!=', '<=', '>=', '&&', '||'];
const ONE_CHAR_OPS = '+-*/%<>!?:()=,.';

/** Разбивает выражение на токены; null — при недопустимом символе или незакрытой строке. */
function tokenizeFormula(src: string): FormulaToken[] | null {
  const tokens: FormulaToken[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (tokens.length >= FORMULA_MAX_TOKENS) return null;
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let str = '';
      let closed = false;
      while (j < n) {
        const c = src[j];
        if (c === '\\') {
          const next = src[j + 1];
          if (next === undefined) return null;
          if (next === 'n') str += '\n';
          else if (next === 't') str += '\t';
          else str += next;
          j += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          j++;
          break;
        }
        str += c;
        j++;
      }
      if (!closed) return null;
      tokens.push({ kind: 'str', value: str, pos: i });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      let seenDot = false;
      while (j < n) {
        const c = src[j];
        if (/[0-9]/.test(c)) {
          j++;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          j++;
        } else {
          break;
        }
      }
      tokens.push({ kind: 'num', value: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    if (/[\p{L}_]/u.test(ch)) {
      let j = i + 1;
      while (j < n && /[\p{L}\p{N}_]/u.test(src[j])) j++;
      tokens.push({ kind: 'ident', value: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      tokens.push({ kind: 'op', value: two, pos: i });
      i += 2;
      continue;
    }
    if (ONE_CHAR_OPS.includes(ch)) {
      tokens.push({ kind: 'op', value: ch, pos: i });
      i++;
      continue;
    }
    return null;
  }
  tokens.push({ kind: 'eof', value: '', pos: n });
  return tokens;
}

interface FormulaState {
  ctx: FormulaContext;
  visiting: Set<string>;
  depth: number;
}

/** Подставляет значение из контекста note/file или вычисляет ссылку formula.<имя>. */
function resolveFormulaMember(root: string, prop: string, state: FormulaState): FormulaValue {
  const r = root.toLowerCase();
  const readField = (map: Record<string, unknown> | undefined): FormulaValue =>
    map && Object.prototype.hasOwnProperty.call(map, prop) ? toFormulaValue(map[prop]) : null;
  if (r === 'note') return readField(state.ctx.note);
  if (r === 'file') return readField(state.ctx.file);
  if (r === 'formula') return resolveFormulaRef(prop, state);
  return null;
}

/** Вычисляет другую формулу по имени с защитой от циклов и бесконечной вложенности. */
function resolveFormulaRef(name: string, state: FormulaState): FormulaValue {
  const map = state.ctx.formula;
  if (!map || !Object.prototype.hasOwnProperty.call(map, name)) return null;
  if (state.visiting.has(name)) return null;
  if (state.depth >= FORMULA_MAX_DEPTH) return null;
  const raw = map[name];
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return raw;
  let expr: string | null = null;
  let literal: FormulaValue | undefined;
  if (typeof raw === 'string') {
    expr = raw;
  } else if (raw && typeof raw === 'object') {
    if ('expr' in raw && typeof raw.expr === 'string') expr = raw.expr;
    else if ('value' in raw) {
      literal = toFormulaValue(raw.value);
    }
  }
  if (expr !== null) {
    state.visiting.add(name);
    state.depth++;
    try {
      return evalFormulaWithState(expr, state);
    } finally {
      state.depth--;
      state.visiting.delete(name);
    }
  }
  return literal ?? null;
}

/** Встроенные функции формул. */
function evalFormulaFunction(name: string, args: FormulaValue[]): FormulaValue {
  const fn = name.toLowerCase();
  switch (fn) {
    case 'if':
      return formulaTruthy(args[0] ?? null) ? (args[1] ?? null) : (args[2] ?? null);
    case 'round': {
      const x = formulaNumber(args[0] ?? null);
      if (x === null) return null;
      const digitsRaw = args.length > 1 ? formulaNumber(args[1] ?? null) : 0;
      const digits = digitsRaw === null ? 0 : clamp(Math.round(digitsRaw), 0, 10);
      return roundTo(x, digits);
    }
    case 'floor': {
      const x = formulaNumber(args[0] ?? null);
      return x === null ? null : Math.floor(x);
    }
    case 'ceil': {
      const x = formulaNumber(args[0] ?? null);
      return x === null ? null : Math.ceil(x);
    }
    case 'abs': {
      const x = formulaNumber(args[0] ?? null);
      return x === null ? null : Math.abs(x);
    }
    case 'sum':
    case 'min':
    case 'max': {
      const nums: number[] = [];
      for (const arg of args) {
        const x = formulaNumber(arg);
        if (x !== null) nums.push(x);
      }
      if (fn === 'sum') return roundTo(nums.reduce((a, b) => a + b, 0), 6);
      if (nums.length === 0) return null;
      return fn === 'min' ? Math.min(...nums) : Math.max(...nums);
    }
    case 'number':
      return formulaNumber(args[0] ?? null);
    case 'date': {
      const v = args[0] ?? null;
      if (v === null) return null;
      let ms: number;
      if (typeof v === 'number') ms = v;
      else {
        const parsed = Date.parse(String(v));
        if (Number.isNaN(parsed)) return null;
        ms = parsed;
      }
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return null;
      return d.toISOString().slice(0, 10);
    }
    case 'length': {
      const v = args[0];
      if (v === null || v === undefined) return 0;
      if (typeof v === 'number') return String(v).length;
      if (typeof v === 'boolean') return v ? 4 : 5;
      return v.length;
    }
    case 'lower': {
      const v = args[0];
      return v === null || v === undefined ? '' : String(v).toLowerCase();
    }
    case 'upper': {
      const v = args[0];
      return v === null || v === undefined ? '' : String(v).toUpperCase();
    }
    case 'contains': {
      const hay = args[0];
      const needle = args[1];
      if (hay === null || hay === undefined || needle === null || needle === undefined) return false;
      return String(hay).toLowerCase().includes(String(needle).toLowerCase());
    }
    default:
      return null;
  }
}

/** Сравнение значений для == / !=. */
function formulaEquals(a: FormulaValue, b: FormulaValue): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    return formulaTruthy(a) === formulaTruthy(b);
  }
  const na = formulaNumber(a);
  const nb = formulaNumber(b);
  if (na !== null && nb !== null && (typeof a === 'number' || typeof b === 'number')) {
    return na === nb;
  }
  return String(a) === String(b);
}

/** Сравнение для < <= > >=; null — если значения несравнимы. */
function formulaCompare(a: FormulaValue, b: FormulaValue): number | null {
  if (a === null || b === null) return null;
  if (typeof a === 'string' && typeof b === 'string') {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  const na = formulaNumber(a);
  const nb = formulaNumber(b);
  if (na === null || nb === null) return null;
  return na < nb ? -1 : na > nb ? 1 : 0;
}

/** Рекурсивный разбор и вычисление выражения. */
class FormulaParser {
  private tokens: FormulaToken[];
  private pos = 0;
  private failed = false;

  constructor(
    tokens: FormulaToken[],
    private readonly state: FormulaState,
  ) {
    this.tokens = tokens;
  }

  private peek(): FormulaToken {
    return this.tokens[this.pos] ?? { kind: 'eof', value: '', pos: 0 };
  }

  private next(): FormulaToken {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return tok;
  }

  private isOp(value: string): boolean {
    const tok = this.peek();
    return tok.kind === 'op' && tok.value === value;
  }

  private isWord(word: string): boolean {
    const tok = this.peek();
    return tok.kind === 'ident' && tok.value.toLowerCase() === word;
  }

  private matchOp(value: string): boolean {
    if (!this.isOp(value)) return false;
    this.next();
    return true;
  }

  private expectOp(value: string): boolean {
    if (!this.isOp(value)) {
      this.failed = true;
      return false;
    }
    this.next();
    return true;
  }

  private atEnd(): boolean {
    return this.peek().kind === 'eof';
  }

  run(): FormulaValue {
    const value = this.parseTernary();
    if (this.failed || !this.atEnd()) return null;
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    return value;
  }

  private parseTernary(): FormulaValue {
    const cond = this.parseOr();
    if (this.isOp('?')) {
      this.next();
      const yes = this.parseTernary();
      if (!this.expectOp(':')) return null;
      const no = this.parseTernary();
      return formulaTruthy(cond) ? yes : no;
    }
    return cond;
  }

  private parseOr(): FormulaValue {
    let left = this.parseAnd();
    while (this.isOp('||') || this.isWord('or')) {
      this.next();
      const right = this.parseAnd();
      left = formulaTruthy(left) || formulaTruthy(right);
    }
    return left;
  }

  private parseAnd(): FormulaValue {
    let left = this.parseEquality();
    while (this.isOp('&&') || this.isWord('and')) {
      this.next();
      const right = this.parseEquality();
      left = formulaTruthy(left) && formulaTruthy(right);
    }
    return left;
  }

  private parseEquality(): FormulaValue {
    let left = this.parseComparison();
    for (;;) {
      if (this.isOp('==') || this.isOp('=') || this.isOp('!=')) {
        const op = this.next().value;
        const right = this.parseComparison();
        const eq = formulaEquals(left, right);
        left = op === '!=' ? !eq : eq;
      } else {
        break;
      }
    }
    return left;
  }

  private parseComparison(): FormulaValue {
    let left = this.parseAdditive();
    for (;;) {
      if (this.isOp('<') || this.isOp('<=') || this.isOp('>') || this.isOp('>=')) {
        const op = this.next().value;
        const right = this.parseAdditive();
        const cmp = formulaCompare(left, right);
        if (cmp === null) left = false;
        else if (op === '<') left = cmp < 0;
        else if (op === '<=') left = cmp <= 0;
        else if (op === '>') left = cmp > 0;
        else left = cmp >= 0;
      } else {
        break;
      }
    }
    return left;
  }

  private parseAdditive(): FormulaValue {
    let left = this.parseMultiplicative();
    for (;;) {
      if (this.isOp('+') || this.isOp('-')) {
        const op = this.next().value;
        const right = this.parseMultiplicative();
        if (op === '+') {
          if (typeof left === 'string' || typeof right === 'string') {
            left = `${left === null ? '' : String(left)}${right === null ? '' : String(right)}`;
          } else {
            const a = formulaNumber(left);
            const b = formulaNumber(right);
            left = a === null || b === null ? null : a + b;
          }
        } else {
          const a = formulaNumber(left);
          const b = formulaNumber(right);
          left = a === null || b === null ? null : a - b;
        }
      } else {
        break;
      }
    }
    return roundFormulaFloat(left);
  }

  private parseMultiplicative(): FormulaValue {
    let left = this.parseUnary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
        const op = this.next().value;
        const right = this.parseUnary();
        const a = formulaNumber(left);
        const b = formulaNumber(right);
        if (a === null || b === null) {
          left = null;
        } else if (op === '*') {
          left = a * b;
        } else if (b === 0) {
          left = null;
        } else if (op === '/') {
          left = a / b;
        } else {
          left = a % b;
        }
      } else {
        break;
      }
    }
    return roundFormulaFloat(left);
  }

  private parseUnary(): FormulaValue {
    if (this.isOp('!') || this.isWord('not')) {
      this.next();
      return !formulaTruthy(this.parseUnary());
    }
    if (this.isOp('-')) {
      this.next();
      const v = this.parseUnary();
      const n = formulaNumber(v);
      return n === null ? null : -n;
    }
    if (this.isOp('+')) {
      this.next();
      const v = this.parseUnary();
      return formulaNumber(v);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): FormulaValue {
    const tok = this.peek();
    if (tok.kind === 'num') {
      this.next();
      const n = Number(tok.value);
      return Number.isFinite(n) ? n : null;
    }
    if (tok.kind === 'str') {
      this.next();
      return tok.value;
    }
    if (tok.kind === 'ident') {
      this.next();
      const lower = tok.value.toLowerCase();
      if (this.isOp('(')) {
        this.next();
        const args = this.parseArgs();
        return evalFormulaFunction(tok.value, args);
      }
      if (this.isOp('.')) {
        this.next();
        const propTok = this.peek();
        if (propTok.kind !== 'ident') {
          this.failed = true;
          return null;
        }
        this.next();
        return resolveFormulaMember(tok.value, propTok.value, this.state);
      }
      if (lower === 'true') return true;
      if (lower === 'false') return false;
      if (lower === 'null' || lower === 'undefined') return null;
      // Неизвестный идентификатор без контекста — безопасный null.
      return null;
    }
    if (tok.kind === 'op' && tok.value === '(') {
      this.next();
      const value = this.parseTernary();
      if (!this.expectOp(')')) return null;
      return value;
    }
    this.failed = true;
    return null;
  }

  private parseArgs(): FormulaValue[] {
    const args: FormulaValue[] = [];
    if (this.matchOp(')')) return args;
    for (;;) {
      if (args.length >= FORMULA_MAX_ARGS) {
        this.failed = true;
        return args;
      }
      args.push(this.parseTernary());
      if (this.matchOp(',')) continue;
      if (!this.expectOp(')')) return args;
      return args;
    }
  }
}

/** Убирает шум плавающей точки (например, 0.1 + 0.2 → 0.3). */
function roundFormulaFloat(v: FormulaValue): FormulaValue {
  if (typeof v !== 'number' || !Number.isFinite(v)) return v;
  const r = Math.round(v * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
}

function evalFormulaWithState(expr: string, state: FormulaState): FormulaValue {
  if (typeof expr !== 'string') return null;
  const src = expr.trim();
  if (!src || src.length > FORMULA_MAX_LENGTH) return null;
  const tokens = tokenizeFormula(src);
  if (!tokens) return null;
  const parser = new FormulaParser(tokens, state);
  return parser.run();
}

/** Безопасно вычисляет формулу (без eval/new Function); при ошибке возвращает null. */
export function evaluateFormula(expr: string, ctx: FormulaContext = {}): FormulaValue {
  const state: FormulaState = {
    ctx: ctx ?? {},
    visiting: new Set<string>(),
    depth: 0,
  };
  return evalFormulaWithState(expr, state);
}

/** Результат формулы в виде строки для показа. */
export function formatFormulaResult(value: FormulaValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? tr("Да") : tr("Нет");
  if (typeof value === 'number') return String(roundTo(value, 6));
  return value;
}

/** Вид подсказки формулы. */
export type FormulaSuggestionKind = 'note' | 'file' | 'formula' | 'function' | 'operator';

/** Элемент справочника/автодополнения формул. */
export interface FormulaSuggestion {
  text: string;
  description: string;
  kind: FormulaSuggestionKind;
}

/** Статический справочник формул для автодополнения. */
export const FORMULA_SUGGESTIONS: readonly FormulaSuggestion[] = [
  { text: 'note.title', description: tr("Заголовок записи"), kind: 'note' },
  { text: 'note.id', description: tr("Идентификатор записи"), kind: 'note' },
  { text: 'note.status', description: tr("Значение свойства «Статус» (пример)"), kind: 'note' },
  { text: 'note.date', description: tr("Значение свойства-даты (пример)"), kind: 'note' },
  { text: tr("note.<поле>"), description: tr("Любое свойство записи по имени"), kind: 'note' },
  { text: 'file.name', description: tr("Имя файла заметки"), kind: 'file' },
  { text: 'file.path', description: tr("Путь к файлу заметки"), kind: 'file' },
  { text: 'file.ext', description: tr("Расширение файла"), kind: 'file' },
  { text: 'file.folder', description: tr("Папка заметки"), kind: 'file' },
  { text: 'file.mtime', description: tr("Время изменения файла"), kind: 'file' },
  {
    text: tr("formula.<имя>"),
    description: tr("Значение другой формулы (циклы безопасно дают null)"),
    kind: 'formula',
  },
  { text: 'if(', description: tr("if(условие, да, нет) — условный выбор"), kind: 'function' },
  { text: 'round(', description: tr("round(число, знаков) — округление"), kind: 'function' },
  { text: 'sum(', description: tr("sum(a, b, ...) — сумма чисел"), kind: 'function' },
  { text: 'min(', description: tr("min(a, b, ...) — минимум"), kind: 'function' },
  { text: 'max(', description: tr("max(a, b, ...) — максимум"), kind: 'function' },
  { text: 'number(', description: tr("number(x) — приведение к числу"), kind: 'function' },
  { text: 'date(', description: tr("date(x) — дата в формате YYYY-MM-DD"), kind: 'function' },
  { text: 'length(', description: tr("length(x) — длина строки/списка"), kind: 'function' },
  { text: 'lower(', description: tr("lower(x) — нижний регистр"), kind: 'function' },
  { text: 'upper(', description: tr("upper(x) — верхний регистр"), kind: 'function' },
  { text: 'contains(', description: tr("contains(a, b) — содержит ли a подстроку b"), kind: 'function' },
  { text: 'abs(', description: tr("abs(x) — модуль числа"), kind: 'function' },
  { text: 'floor(', description: tr("floor(x) — округление вниз"), kind: 'function' },
  { text: 'ceil(', description: tr("ceil(x) — округление вверх"), kind: 'function' },
  { text: '?:', description: tr("тернарный оператор: условие ? да : нет"), kind: 'operator' },
  { text: '&&', description: tr("логическое И"), kind: 'operator' },
  { text: '||', description: tr("логическое ИЛИ"), kind: 'operator' },
];

/** Автодополнение по префиксу: возвращает подсказки, начинающиеся с prefix. */
export function formulaSuggestions(prefix = ''): FormulaSuggestion[] {
  const p = String(prefix ?? '').trim().toLowerCase();
  return FORMULA_SUGGESTIONS.filter(
    (s) => p === '' || s.text.toLowerCase().startsWith(p),
  ).map((s) => ({ ...s }));
}

/* ------------------------------------------------------------------ */
/* Связи и lookup                                                      */
/* ------------------------------------------------------------------ */

/** Разбирает значение relation (id, список id через запятую или массив) в массив id. */
export function parseRelationIds(value: Db2CellValue): string[] {
  if (value === null || value === undefined) return [];
  const source: unknown[] = Array.isArray(value) ? value : String(value).split(/[,;]/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of source) {
    const id = String(item ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Находит связанные записи по значению колонки relation.
 * Порядок — как в значении связи; неизвестные id пропускаются.
 */
export function resolveRelation(
  record: Pick<Db2Row, 'cells'> | null | undefined,
  column: string | Pick<Db2Column, 'id'> & { relatedField?: string },
  relatedRecords: Db2Row[],
): Db2Row[] {
  if (!record || !relatedRecords) return [];
  const colId = typeof column === 'string' ? column : column.id;
  const field = typeof column === 'string' ? 'id' : column.relatedField || 'id';
  const ids = parseRelationIds(record.cells?.[colId]);
  if (!ids.length) return [];
  const byKey = new Map<string, Db2Row>();
  for (const row of relatedRecords) {
    const key = field === 'id' ? row.id : cellToText(row.cells?.[field]);
    if (key && !byKey.has(key)) byKey.set(key, row);
  }
  const out: Db2Row[] = [];
  for (const id of ids) {
    const found = byKey.get(id);
    if (found) out.push(found);
  }
  return out;
}

/**
 * Вычисляет значение lookup по связанным записям.
 * Всегда возвращает строку для показа: first — первое непустое значение,
 * sum — сумма чисел, count — число найденных записей, list — список через запятую.
 */
export function computeLookup(
  relatedRecords: Db2Row[],
  relationValue: Db2CellValue,
  targetField: string,
  aggregate: LookupAggregate = 'first',
): string {
  const ids = parseRelationIds(relationValue);
  const byId = new Map<string, Db2Row>();
  for (const row of relatedRecords ?? []) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  const matched = ids
    .map((id) => byId.get(id))
    .filter((row): row is Db2Row => row !== undefined);
  const values = matched.map((row) => row.cells?.[targetField]);

  if (aggregate === 'count') return String(matched.length);
  if (aggregate === 'list') {
    return values
      .map((v) => cellToText(v))
      .filter((t) => t !== '')
      .join(', ');
  }
  if (aggregate === 'sum') {
    let sum = 0;
    let any = false;
    for (const value of values) {
      const items: unknown[] = Array.isArray(value) ? value : [value];
      for (const item of items) {
        const n = parseLooseNumber(item);
        if (n !== null) {
          sum += n;
          any = true;
        }
      }
    }
    if (!any) return '';
    return String(roundTo(sum, 6));
  }
  for (const value of values) {
    const text = cellToText(value);
    if (text !== '') return text;
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* Шаблоны записей                                                     */
/* ------------------------------------------------------------------ */

/** Шаблон записи БД: ячейки с плейсхолдерами {{date}}, {{time}}, {{title}}, {{ключ}}. */
export interface RecordTemplate {
  name?: string;
  title?: string;
  cells?: Record<string, Db2CellValue>;
  createdAt?: string;
  updatedAt?: string;
}

/** Переменные шаблона: встроенные date/time/title/now и произвольные ключи. */
export type TemplateVars = Record<string, string | number | boolean | null | undefined | Date>;

const TEMPLATE_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

const pad2 = (n: number): string => String(n).padStart(2, '0');

function localIsoDate(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function localTime(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Подстановка плейсхолдеров шаблона в строку. */
function renderTemplateText(text: string, vars: TemplateVars, now: Date, title: string): string {
  return text.replace(TEMPLATE_RE, (match, rawKey: string) => {
    const key = rawKey.trim();
    const lower = key.toLowerCase();
    if (lower === 'date') {
      const v = vars.date;
      return v !== undefined && v !== null && String(v) !== '' ? String(v) : localIsoDate(now);
    }
    if (lower === 'time') {
      const v = vars.time;
      return v !== undefined && v !== null && String(v) !== '' ? String(v) : localTime(now);
    }
    if (lower === 'title') {
      if (vars.title !== undefined && vars.title !== null) return String(vars.title);
      return title;
    }
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      const v = vars[key];
      return v === undefined || v === null ? match : String(v);
    }
    const lowerKey = Object.keys(vars).find((k) => k.toLowerCase() === lower);
    if (lowerKey !== undefined) {
      const v = vars[lowerKey];
      return v === undefined || v === null ? match : String(v);
    }
    return match;
  });
}

function resolveTemplateNow(vars: TemplateVars): Date {
  const raw = vars.now;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return new Date(raw);
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return new Date();
}

/**
 * Создаёт запись из шаблона: подставляет {{date}}/{{time}}/{{title}}/{{ключ}}
 * в строковые ячейки (и элементы списков). Исходный шаблон не изменяется.
 */
export function createRecordFromTemplate(
  template: RecordTemplate | Record<string, Db2CellValue> | null | undefined,
  vars: TemplateVars = {},
): Db2Row {
  const tpl = (isPlainObject(template) ? template : {}) as Record<string, unknown>;
  const cellsSource: Record<string, Db2CellValue> = isPlainObject(tpl.cells)
    ? (tpl.cells as Record<string, Db2CellValue>)
    : (tpl as Record<string, Db2CellValue>);
  const safeVars: TemplateVars = isPlainObject(vars) ? vars : {};
  const now = resolveTemplateNow(safeVars);
  const fallbackTitle =
    typeof tpl.title === 'string' ? tpl.title : typeof tpl.name === 'string' ? tpl.name : '';
  const title =
    safeVars.title !== undefined && safeVars.title !== null
      ? String(safeVars.title)
      : renderTemplateText(fallbackTitle, safeVars, now, '');

  const cells: Record<string, Db2CellValue> = {};
  for (const [key, value] of Object.entries(cellsSource)) {
    if (key === 'cells' || key === 'name' || key === 'createdAt' || key === 'updatedAt') continue;
    if (typeof value === 'string') {
      cells[key] = renderTemplateText(value, safeVars, now, title);
    } else if (Array.isArray(value)) {
      cells[key] = value.map((item) =>
        typeof item === 'string' ? renderTemplateText(item, safeVars, now, title) : item,
      );
    } else {
      cells[key] = value;
    }
  }

  const createdAt =
    normalizeTimestamp(tpl.createdAt) || normalizeTimestamp(now) || now.toISOString();
  const updatedAt = normalizeTimestamp(tpl.updatedAt) || createdAt;
  return {
    id: newId('r'),
    cells,
    createdAt,
    updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* CSV: разбор, импорт с типами и экспорт                              */
/* ------------------------------------------------------------------ */

/**
 * Разбирает CSV-текст в матрицу строк. Понимает кавычки, удвоенные кавычки,
 * разделители и переводы строк внутри кавычек, CRLF и BOM.
 */
export function parseCsv(text: string, delimiter = ','): string[][] {
  if (typeof text !== 'string' || text === '') return [];
  const src = text.replace(/^\uFEFF/, '');
  const delim = typeof delimiter === 'string' && delimiter.length > 0 ? delimiter[0] : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let started = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      inQuotes = true;
      started = true;
      continue;
    }
    if (ch === delim) {
      row.push(cell);
      cell = '';
      started = true;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
      started = false;
      continue;
    }
    cell += ch;
    started = true;
  }
  if (cell !== '' || row.length > 0 || started) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Тип колонки, выводимый при импорте CSV. */
export type CsvColType = 'number' | 'date' | 'checkbox' | 'text';

/** Параметры импорта CSV в таблицу. */
export interface CsvImportOptions {
  delimiter?: string;
  hasHeader?: boolean;
}

/** Результат импорта CSV: колонки с типами и строки с нормализованными ячейками. */
export interface CsvImportResult {
  columns: Db2Column[];
  rows: Db2Row[];
  types: CsvColType[];
  header: string[];
}

const CHECKBOX_TRUE = new Set(['true', '1', "да" /* i18n-keep */, 'yes', '☑']);
const CHECKBOX_FALSE = new Set(['false', '0', "нет" /* i18n-keep */, 'no', '☐']);
const CHECKBOX_ALL = new Set([...CHECKBOX_TRUE, ...CHECKBOX_FALSE]);

function looksLikeNumber(v: string): boolean {
  const s = v.trim().replace(/\s/g, '');
  if (!s) return false;
  if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(s)) return false;
  return Number.isFinite(Number(s.replace(',', '.')));
}

function looksLikeDate(v: string): boolean {
  const s = v.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{2}\.\d{2}\.\d{4}$/.test(s);
}

/** Определяет тип колонки по набору непустых значений. */
export function inferCsvColumnType(values: string[]): CsvColType {
  const nonEmpty = values.map((v) => (v ?? '').trim()).filter((v) => v !== '');
  if (nonEmpty.length === 0) return 'text';
  if (nonEmpty.every((v) => CHECKBOX_ALL.has(v.toLowerCase()))) return 'checkbox';
  if (nonEmpty.every(looksLikeNumber)) return 'number';
  if (nonEmpty.every(looksLikeDate)) return 'date';
  return 'text';
}

/**
 * Импортирует CSV в модель БД v2: первая строка — заголовки (по умолчанию),
 * типы колонок выводятся по значениям (number/date/checkbox/text).
 */
export function csvImportToTable(csv: string, opts: CsvImportOptions = {}): CsvImportResult {
  const rawRows = parseCsv(csv, opts.delimiter ?? ',');
  const rows = rawRows.filter((r) => r.some((c) => (c ?? '').trim() !== ''));
  if (rows.length === 0) return { columns: [], rows: [], types: [], header: [] };
  const hasHeader = opts.hasHeader !== false;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (width === 0) return { columns: [], rows: [], types: [], header: [] };

  const headerRaw = hasHeader ? rows[0] : [];
  const header: string[] = Array.from({ length: width }, (_, i) => {
    const name = (headerRaw[i] ?? '').trim();
    return name || tr("Колонка {0}", i + 1);
  });
  // Делаем имена колонок уникальными.
  const used = new Map<string, number>();
  const uniqueHeader = header.map((name) => {
    const lower = name.toLowerCase();
    const count = used.get(lower) ?? 0;
    used.set(lower, count + 1);
    return count === 0 ? name : `${name} (${count + 1})`;
  });

  const columnsValues: string[][] = Array.from({ length: width }, () => []);
  for (const r of dataRows) {
    for (let c = 0; c < width; c++) columnsValues[c].push(r[c] ?? '');
  }
  const types: CsvColType[] = columnsValues.map((vals) => inferCsvColumnType(vals));
  const columns: Db2Column[] = uniqueHeader.map((name, i) => ({
    id: `col${i + 1}`,
    name,
    type: types[i],
  }));

  const resultRows: Db2Row[] = dataRows.map((r) => {
    const cells: Record<string, Db2CellValue> = {};
    for (let c = 0; c < width; c++) {
      const col = columns[c];
      const raw = (r[c] ?? '').trim();
      if (raw === '') {
        cells[col.id] = col.type === 'checkbox' ? false : '';
        continue;
      }
      if (col.type === 'number') {
        const n = parseLooseNumber(raw);
        cells[col.id] = n === null ? '' : n;
      } else if (col.type === 'checkbox') {
        cells[col.id] = CHECKBOX_TRUE.has(raw.toLowerCase());
      } else if (col.type === 'date') {
        cells[col.id] = normalizeDate(raw);
      } else {
        cells[col.id] = raw;
      }
    }
    return { id: newId('r'), cells };
  });

  return { columns, rows: resultRows, types, header: uniqueHeader };
}

/** Параметры экспорта таблицы в CSV (с учётом текущего view). */
export interface CsvExportOptions {
  delimiter?: string;
  includeHeader?: boolean;
  hidden?: string[];
  visible?: string[];
  eol?: string;
  bom?: boolean;
}

function csvEscape(value: string, delimiter: string): string {
  if (
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r') ||
    value.includes(delimiter)
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Экранирует значение и превращает его в строку CSV. */
export function csvEscapeValue(value: unknown, delimiter = ','): string {
  const text = cellToText(value);
  return csvEscape(text, delimiter || ',');
}

/** Экспортирует колонки и строки в CSV; учитывает скрытые колонки и порядок visible. */
export function tableToCsv(
  columns: Db2Column[],
  rows: Db2Row[],
  opts: CsvExportOptions = {},
): string {
  const delimiter =
    typeof opts.delimiter === 'string' && opts.delimiter.length > 0 ? opts.delimiter[0] : ',';
  const eol = typeof opts.eol === 'string' && opts.eol.length > 0 ? opts.eol : '\n';
  const hiddenIds = new Set(opts.hidden ?? []);
  let cols = (columns ?? []).slice();
  if (Array.isArray(opts.visible)) {
    const byId = new Map(cols.map((c) => [c.id, c]));
    cols = opts.visible
      .map((id) => byId.get(id))
      .filter((c): c is Db2Column => c !== undefined && !hiddenIds.has(c.id));
  } else {
    cols = cols.filter((c) => !hiddenIds.has(c.id));
  }
  if (cols.length === 0) return '';
  const lines: string[] = [];
  if (opts.includeHeader !== false) {
    lines.push(cols.map((c) => csvEscape(c.name, delimiter)).join(delimiter));
  }
  for (const row of rows ?? []) {
    lines.push(
      cols
        .map((c) => csvEscape(cellToText(row.cells?.[c.id]), delimiter))
        .join(delimiter),
    );
  }
  const body = lines.join(eol);
  return opts.bom ? `\uFEFF${body}` : body;
}
