import { tr } from './i18n';
import {
  parseTable,
  splitTableRow,
  type TableAlign,
  type TableColType,
  type TableMeta,
  type TableModel,
  type TableSummary,
} from './render';

export const WIDTH_MIN = 48;
export const WIDTH_MAX = 800;

const COL_TYPES: TableColType[] = ['text', 'number', 'date', 'checkbox'];
const SUMS: TableSummary[] = ['', 'sum', 'avg', 'min', 'max', 'count'];

export const TYPE_OPTIONS: { value: TableColType; label: string }[] = [
  { value: 'text', label: tr("Текст") },
  { value: 'number', label: tr("Число") },
  { value: 'date', label: tr("Дата") },
  { value: 'checkbox', label: tr("Флажок") },
];

export const SUMMARY_OPTIONS: { value: TableSummary; label: string }[] = [
  { value: '', label: tr("Нет") },
  { value: 'sum', label: tr("Сумма") },
  { value: 'avg', label: tr("Среднее") },
  { value: 'min', label: tr("Минимум") },
  { value: 'max', label: tr("Максимум") },
  { value: 'count', label: tr("Кол-во") },
];

export type FilterOp =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEquals'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'empty'
  | 'notEmpty';

export const FILTER_OPS: { op: FilterOp; label: string }[] = [
  { op: 'contains', label: tr("содержит") },
  { op: 'notContains', label: tr("не содержит") },
  { op: 'equals', label: '=' },
  { op: 'notEquals', label: '≠' },
  { op: 'gt', label: '>' },
  { op: 'gte', label: '≥' },
  { op: 'lt', label: '<' },
  { op: 'lte', label: '≤' },
  { op: 'empty', label: tr("пусто") },
  { op: 'notEmpty', label: tr("не пусто") },
];

export interface FilterCond {
  col: number;
  op: FilterOp;
  value: string;
}

export type FilterMode = 'and' | 'or';

export interface CellPos {
  row: number;
  col: number;
}

/** Прямоугольный диапазон ячеек (включительно, нормализованный). */
export interface CellRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export const DEFAULT_TABLE: TableModel = {
  header: [tr("Заголовок"), tr("Заголовок")],
  rows: [['', '']],
  align: ['', ''],
  meta: { widths: [0, 0], types: ['text', 'text'], summary: ['', ''] },
};

/** Приводит метаданные таблицы к длине колонок и допустимым значениям. */
export function normalizeMeta(raw: TableMeta | undefined, cols: number): Required<TableMeta> {
  const widths = Array.from({ length: cols }, (_, i) => {
    const w = Number(raw?.widths?.[i] ?? 0);
    return Number.isFinite(w) && w > 0
      ? Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, Math.round(w)))
      : 0;
  });
  const types = Array.from({ length: cols }, (_, i) => {
    const t = raw?.types?.[i];
    return t && COL_TYPES.includes(t) ? t : 'text';
  });
  const summary = Array.from({ length: cols }, (_, i) => {
    const s = raw?.summary?.[i];
    return s && SUMS.includes(s) ? s : '';
  });
  return { widths, types, summary };
}

const clone = (m: TableModel): TableModel => ({
  header: [...m.header],
  rows: m.rows.map((r) => [...r]),
  align: [...m.align],
  meta: normalizeMeta(m.meta, m.header.length),
});

const META_RE = /^<!--\s*itsnotes-table\s+(\{[\s\S]*\})\s*-->$/m;

/** Метаданные таблицы из служебного комментария в тексте блока. */
export function parseTableMeta(text: string): TableMeta | undefined {
  const m = META_RE.exec(text ?? '');
  if (!m) return undefined;
  try {
    const raw = JSON.parse(m[1]) as TableMeta;
    return raw && typeof raw === 'object' ? raw : undefined;
  } catch {
    return undefined;
  }
}

/** Модель таблицы из markdown-текста блока (с нормализацией длин строк, выравниваний и метаданных). */
export function tableModel(text: string): TableModel {
  const parsed = parseTable(text);
  if (!parsed) return clone(DEFAULT_TABLE);
  const cols = Math.max(1, parsed.header.length);
  return {
    header: Array.from({ length: cols }, (_, i) => parsed.header[i] ?? ''),
    rows: parsed.rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? '')),
    align: Array.from({ length: cols }, (_, i) => parsed.align[i] ?? ''),
    meta: normalizeMeta(parseTableMeta(text), cols),
  };
}

function alignSep(a: TableAlign): string {
  return a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---';
}

const cleanCell = (v: string): string => (v ?? '').replace(/\r?\n/g, ' ').trim();

/** Компактная запись метаданных (только не-умолчания) или null. */
function serializeMeta(meta: TableMeta | undefined, cols: number): string | null {
  const m = normalizeMeta(meta, cols);
  const hasWidths = m.widths.some((w) => w > 0);
  const hasTypes = m.types.some((t) => t !== 'text');
  const hasSummary = m.summary.some((s) => s !== '');
  if (!hasWidths && !hasTypes && !hasSummary) return null;
  const compact: TableMeta = {};
  if (hasWidths) compact.widths = m.widths;
  if (hasTypes) compact.types = m.types;
  if (hasSummary) compact.summary = m.summary;
  return `<!-- itsnotes-table ${JSON.stringify(compact)} -->`;
}

/** Таблица → markdown (шапка, выравнивания, строки, служебные метаданные). */
export function serializeTable(model: TableModel): string {
  const cols = model.header.length;
  const line = (cells: string[]) =>
    '| ' + Array.from({ length: cols }, (_, i) => cleanCell(cells[i] ?? '')).join(' | ') + ' |';
  const out = [
    line(model.header),
    '| ' + Array.from({ length: cols }, (_, i) => alignSep(model.align[i] ?? '')).join(' | ') + ' |',
  ];
  for (const r of model.rows) out.push(line(r));
  const meta = serializeMeta(model.meta, cols);
  if (meta) out.push(meta);
  return out.join('\n');
}

/** Устанавливает значение ячейки; row = -1 — шапка. */
export function setCell(model: TableModel, row: number, col: number, value: string): TableModel {
  const next = clone(model);
  if (col < 0 || col >= next.header.length) return model;
  if (row < 0) next.header[col] = value;
  else if (row < next.rows.length) next.rows[row][col] = value;
  return next;
}

export function addRow(model: TableModel, at?: number): TableModel {
  const next = clone(model);
  const blank = Array.from({ length: next.header.length }, () => '');
  const idx = at === undefined || at < 0 || at > next.rows.length ? next.rows.length : at;
  next.rows.splice(idx, 0, blank);
  return next;
}

export function removeRow(model: TableModel, row: number): TableModel {
  if (row < 0 || row >= model.rows.length) return model;
  const next = clone(model);
  next.rows.splice(row, 1);
  return next;
}

export function addColumn(model: TableModel, at?: number): TableModel {
  const next = clone(model);
  const idx = at === undefined || at < 0 || at > next.header.length ? next.header.length : at;
  next.header.splice(idx, 0, tr("Столбец {0}", next.header.length + 1));
  next.rows = next.rows.map((r) => {
    const row = [...r];
    row.splice(idx, 0, '');
    return row;
  });
  next.align.splice(idx, 0, '');
  const meta = normalizeMeta(next.meta, model.header.length);
  meta.widths.splice(idx, 0, 0);
  meta.types.splice(idx, 0, 'text');
  meta.summary.splice(idx, 0, '');
  next.meta = normalizeMeta(meta, next.header.length);
  return next;
}

export function removeColumn(model: TableModel, col: number): TableModel {
  if (col < 0 || col >= model.header.length || model.header.length <= 1) return model;
  const next = clone(model);
  next.header.splice(col, 1);
  next.rows = next.rows.map((r) => {
    const row = [...r];
    row.splice(col, 1);
    return row;
  });
  next.align.splice(col, 1);
  const meta = normalizeMeta(next.meta, model.header.length);
  meta.widths.splice(col, 1);
  meta.types.splice(col, 1);
  meta.summary.splice(col, 1);
  next.meta = normalizeMeta(meta, next.header.length);
  return next;
}

export function cycleAlign(a: TableAlign): TableAlign {
  return a === '' ? 'left' : a === 'left' ? 'center' : a === 'center' ? 'right' : '';
}

export function alignLabel(a: TableAlign): string {
  return a === 'left' ? '←' : a === 'center' ? '↔' : a === 'right' ? '→' : '·';
}

export function setAlign(model: TableModel, col: number, align: TableAlign): TableModel {
  if (col < 0 || col >= model.header.length) return model;
  const next = clone(model);
  next.align[col] = align;
  return next;
}

/** Ширина колонки в px (0 — авто). */
export function setColWidth(model: TableModel, col: number, px: number): TableModel {
  if (col < 0 || col >= model.header.length) return model;
  const next = clone(model);
  const meta = normalizeMeta(next.meta, next.header.length);
  const w = Number.isFinite(px) ? Math.round(px) : 0;
  meta.widths[col] = w > 0 ? Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, w)) : 0;
  next.meta = meta;
  return next;
}

/** Тип данных колонки. */
export function setColType(model: TableModel, col: number, type: TableColType): TableModel {
  if (col < 0 || col >= model.header.length) return model;
  const next = clone(model);
  const meta = normalizeMeta(next.meta, next.header.length);
  meta.types[col] = COL_TYPES.includes(type) ? type : 'text';
  next.meta = meta;
  return next;
}

/** Итоговая функция колонки. */
export function setSummary(model: TableModel, col: number, fn: TableSummary): TableModel {
  if (col < 0 || col >= model.header.length) return model;
  const next = clone(model);
  const meta = normalizeMeta(next.meta, next.header.length);
  meta.summary[col] = SUMS.includes(fn) ? fn : '';
  next.meta = meta;
  return next;
}

function parseNum(v: string): number | null {
  const raw = (v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Значение итоговой строки для колонки (с учётом фильтра — переданных индексов строк). */
export function summaryValue(
  model: TableModel,
  col: number,
  fn: TableSummary,
  rowIndices?: number[],
): string {
  if (!fn || col < 0 || col >= model.header.length) return '';
  const idx = rowIndices ?? model.rows.map((_, i) => i);
  const vals = idx.map((i) => model.rows[i]?.[col] ?? '');
  if (fn === 'count') return String(vals.filter((v) => v.trim() !== '').length);
  const nums = vals.map(parseNum).filter((n): n is number => n !== null);
  if (nums.length === 0) return '';
  let res: number;
  if (fn === 'sum') res = nums.reduce((a, b) => a + b, 0);
  else if (fn === 'avg') res = nums.reduce((a, b) => a + b, 0) / nums.length;
  else if (fn === 'min') res = Math.min(...nums);
  else if (fn === 'max') res = Math.max(...nums);
  else return '';
  const rounded = Math.round(res * 100) / 100;
  return rounded.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}

function matchCond(cell: string, cond: FilterCond): boolean {
  const v = (cell ?? '').trim();
  const q = (cond.value ?? '').trim();
  const low = v.toLowerCase();
  const ql = q.toLowerCase();
  switch (cond.op) {
    case 'empty':
      return v === '';
    case 'notEmpty':
      return v !== '';
    case 'contains':
      return low.includes(ql);
    case 'notContains':
      return !low.includes(ql);
    case 'equals':
      return low === ql;
    case 'notEquals':
      return low !== ql;
    default: {
      const a = parseNum(v);
      const b = parseNum(q);
      const cmp =
        a !== null && b !== null
          ? a - b
          : v.localeCompare(q, 'ru', { numeric: true, sensitivity: 'base' });
      if (cond.op === 'gt') return cmp > 0;
      if (cond.op === 'gte') return cmp >= 0;
      if (cond.op === 'lt') return cmp < 0;
      return cmp <= 0;
    }
  }
}

/** Условия, которые реально участвуют в фильтрации (непустое значение или пусто/не пусто). */
export function activeConds(conds: FilterCond[]): FilterCond[] {
  return (conds ?? []).filter(
    (c) =>
      c &&
      c.col >= 0 &&
      (c.op === 'empty' || c.op === 'notEmpty' || (c.value ?? '').trim() !== ''),
  );
}

/** Индексы строк, прошедших фильтры по столбцам (подстрока, без учёта регистра). */
export function filterRowIndices(model: TableModel, filters: Record<number, string>): number[] {
  const active = Object.keys(filters)
    .map(Number)
    .filter((c) => (filters[c] ?? '').trim() !== '');
  return model.rows
    .map((_, i) => i)
    .filter((i) =>
      active.every((c) =>
        (model.rows[i][c] ?? '').toLowerCase().includes((filters[c] ?? '').trim().toLowerCase()),
      ),
    );
}

/** Расширенные фильтры: операторы сравнения и режим «И/ИЛИ». */
export function filterRows(
  model: TableModel,
  conds: FilterCond[],
  mode: FilterMode = 'and',
): number[] {
  const active = activeConds(conds);
  const all = model.rows.map((_, i) => i);
  if (active.length === 0) return all;
  return all.filter((i) => {
    const test = (c: FilterCond) => matchCond(model.rows[i][c.col] ?? '', c);
    return mode === 'or' ? active.some(test) : active.every(test);
  });
}

function compareCells(a: string, b: string): number {
  const na = Number(a.replace(/\s/g, '').replace(',', '.'));
  const nb = Number(b.replace(/\s/g, '').replace(',', '.'));
  const aNum = a.trim() !== '' && Number.isFinite(na);
  const bNum = b.trim() !== '' && Number.isFinite(nb);
  if (aNum && bNum) return na - nb;
  return a.localeCompare(b, 'ru', { numeric: true });
}

/** Индексы строк, отсортированные по столбцу (числа — как числа, текст — по алфавиту). */
export function sortRowIndices(
  model: TableModel,
  col: number,
  dir: 'asc' | 'desc',
): number[] {
  const idx = model.rows.map((_, i) => i);
  idx.sort((a, b) => {
    const c = compareCells(model.rows[a][col] ?? '', model.rows[b][col] ?? '');
    return dir === 'asc' ? c : -c;
  });
  return idx;
}

/** Итоговый порядок строк: фильтры + сортировка. */
export function visibleRowIndices(
  model: TableModel,
  filters: Record<number, string>,
  sort: { col: number; dir: 'asc' | 'desc' } | null,
): number[] {
  const idx = filterRowIndices(model, filters);
  if (!sort) return idx;
  const filtered = new Set(idx);
  return sortRowIndices(model, sort.col, sort.dir).filter((i) => filtered.has(i));
}

/** Итоговый порядок строк для расширенных фильтров: условия (И/ИЛИ) + сортировка. */
export function visibleRows(
  model: TableModel,
  conds: FilterCond[],
  mode: FilterMode,
  sort: { col: number; dir: 'asc' | 'desc' } | null,
): number[] {
  const idx = filterRows(model, conds, mode);
  if (!sort) return idx;
  const filtered = new Set(idx);
  return sortRowIndices(model, sort.col, sort.dir).filter((i) => filtered.has(i));
}

// ——— Выделение диапазона и буфер обмена ———

export function normalizeRange(a: CellPos, b: CellPos): CellRange {
  return {
    r1: Math.min(a.row, b.row),
    c1: Math.min(a.col, b.col),
    r2: Math.max(a.row, b.row),
    c2: Math.max(a.col, b.col),
  };
}

export function rangeCells(range: CellRange): CellPos[] {
  const out: CellPos[] = [];
  for (let r = range.r1; r <= range.r2; r++) {
    for (let c = range.c1; c <= range.c2; c++) out.push({ row: r, col: c });
  }
  return out;
}

export function inRange(range: CellRange, row: number, col: number): boolean {
  return row >= range.r1 && row <= range.r2 && col >= range.c1 && col <= range.c2;
}

/** Копирует диапазон ячеек: TSV (для таблиц/Excel) или Markdown-таблицу. */
export function copyRange(
  model: TableModel,
  range: CellRange,
  format: 'tsv' | 'markdown' = 'tsv',
): string {
  const r1 = Math.max(0, range.r1);
  const r2 = Math.min(model.rows.length - 1, range.r2);
  const c1 = Math.max(0, range.c1);
  const c2 = Math.min(model.header.length - 1, range.c2);
  if (r2 < r1 || c2 < c1) return '';
  if (format === 'markdown') {
    const cols = c2 - c1 + 1;
    const line = (r: number) =>
      '| ' + Array.from({ length: cols }, (_, i) => cleanCell(model.rows[r][c1 + i] ?? '')).join(' | ') + ' |';
    const align = Array.from({ length: cols }, (_, i) => model.align[c1 + i] ?? '');
    const out = [line(r1), '| ' + align.map(alignSep).join(' | ') + ' |'];
    for (let r = r1 + 1; r <= r2; r++) out.push(line(r));
    return out.join('\n');
  }
  const lines: string[] = [];
  for (let r = r1; r <= r2; r++) {
    const cells: string[] = [];
    for (let c = c1; c <= c2; c++) cells.push((model.rows[r][c] ?? '').replace(/\r?\n/g, ' '));
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

function normalizeMatrix(rows: string[][]): string[][] {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (width === 0) return [];
  return rows.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()));
}

/** Разбирает текст из буфера: Markdown-таблицу или TSV (табуляции/строки). */
export function parseClipboardTable(raw: string): string[][] {
  const text = (raw ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!text.trim()) return [];
  const lines = text.split('\n');
  const looksMd =
    lines.length >= 2 &&
    lines.some((l) => l.includes('|')) &&
    lines.some((l, i) => i > 0 && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l));
  if (looksMd) {
    const rows: string[][] = [];
    for (const l of lines) {
      if (!l.includes('|')) continue;
      const cells = splitTableRow(l);
      if (cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      rows.push(cells);
    }
    return normalizeMatrix(rows);
  }
  const rows = lines.map((l) => (l.includes('\t') ? l.split('\t') : [l]));
  return normalizeMatrix(rows);
}

/** Вставляет матрицу в таблицу с позиции start, при необходимости добавляя строки и столбцы. */
export function pasteMatrix(model: TableModel, start: CellPos, matrix: string[][]): TableModel {
  if (!matrix.length || !matrix[0].length) return model;
  let next = clone(model);
  const needCols = Math.max(0, start.col + matrix[0].length - next.header.length);
  for (let k = 0; k < needCols; k++) next = addColumn(next);
  const needRows = Math.max(0, start.row + matrix.length - next.rows.length);
  for (let k = 0; k < needRows; k++) next = addRow(next);
  for (let r = 0; r < matrix.length; r++) {
    const tr = start.row + r;
    if (tr < 0 || tr >= next.rows.length) continue;
    for (let c = 0; c < matrix[r].length; c++) {
      const tc = start.col + c;
      if (tc < 0 || tc >= next.header.length) continue;
      next.rows[tr][tc] = matrix[r][c] ?? '';
    }
  }
  return next;
}

/** Очищает ячейки диапазона (пустая строка). */
export function clearRange(model: TableModel, range: CellRange): TableModel {
  const r1 = Math.max(0, range.r1);
  const r2 = Math.min(model.rows.length - 1, range.r2);
  const c1 = Math.max(0, range.c1);
  const c2 = Math.min(model.header.length - 1, range.c2);
  if (r2 < r1 || c2 < c1) return model;
  const next = clone(model);
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) next.rows[r][c] = '';
  }
  return next;
}

/**
 * Drag-to-fill: заполняет целевую область значениями исходного диапазона (с повтором
 * шаблона и при необходимости добавляя строки). Ячейки исходного диапазона не меняются.
 */
export function fillRange(model: TableModel, source: CellRange, target: CellRange): TableModel {
  const s: CellRange = {
    r1: Math.max(0, source.r1),
    c1: Math.max(0, source.c1),
    r2: Math.min(model.rows.length - 1, source.r2),
    c2: Math.min(model.header.length - 1, source.c2),
  };
  if (s.r2 < s.r1 || s.c2 < s.c1) return model;
  let next = clone(model);
  const wantR2 = Math.min(target.r2, 5000);
  const needRows = Math.max(0, wantR2 - (next.rows.length - 1));
  for (let k = 0; k < needRows; k++) next = addRow(next);
  const tR1 = Math.max(0, target.r1);
  const tR2 = Math.min(wantR2, next.rows.length - 1);
  const tC1 = Math.max(0, target.c1);
  const tC2 = Math.min(target.c2, next.header.length - 1);
  const h = s.r2 - s.r1 + 1;
  const w = s.c2 - s.c1 + 1;
  for (let r = tR1; r <= tR2; r++) {
    for (let c = tC1; c <= tC2; c++) {
      if (r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2) continue;
      const sr = s.r1 + ((((r - s.r1) % h) + h) % h);
      const sc = s.c1 + ((((c - s.c1) % w) + w) % w);
      next.rows[r][c] = next.rows[sr][sc] ?? '';
    }
  }
  return next;
}
