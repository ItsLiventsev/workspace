import { parseTable, type TableAlign, type TableModel } from './render';

export const DEFAULT_TABLE: TableModel = {
  header: ['Заголовок', 'Заголовок'],
  rows: [['', '']],
  align: ['', ''],
};

const clone = (m: TableModel): TableModel => ({
  header: [...m.header],
  rows: m.rows.map((r) => [...r]),
  align: [...m.align],
});

/** Модель таблицы из markdown-текста блока (с нормализацией длин строк и выравниваний). */
export function tableModel(text: string): TableModel {
  const m = parseTable(text);
  if (!m) return clone(DEFAULT_TABLE);
  const cols = Math.max(1, m.header.length);
  return {
    header: Array.from({ length: cols }, (_, i) => m.header[i] ?? ''),
    rows: m.rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? '')),
    align: Array.from({ length: cols }, (_, i) => m.align[i] ?? ''),
  };
}

function alignSep(a: TableAlign): string {
  return a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---';
}

const cleanCell = (v: string): string => (v ?? '').replace(/\r?\n/g, ' ').trim();

/** Таблица → markdown (шапка, выравнивания, строки). */
export function serializeTable(model: TableModel): string {
  const cols = model.header.length;
  const line = (cells: string[]) =>
    '| ' + Array.from({ length: cols }, (_, i) => cleanCell(cells[i] ?? '')).join(' | ') + ' |';
  const out = [
    line(model.header),
    '| ' + Array.from({ length: cols }, (_, i) => alignSep(model.align[i] ?? '')).join(' | ') + ' |',
  ];
  for (const r of model.rows) out.push(line(r));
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
  next.header.splice(idx, 0, `Столбец ${next.header.length + 1}`);
  next.rows = next.rows.map((r) => {
    const row = [...r];
    row.splice(idx, 0, '');
    return row;
  });
  next.align.splice(idx, 0, '');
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
