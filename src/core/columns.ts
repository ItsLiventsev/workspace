export interface ColumnsModel {
  cells: string[];
}

export const COLUMNS_MIN = 2;
export const COLUMNS_MAX = 4;

function clampCount(count: number): number {
  const n = Math.round(Number(count));
  if (!Number.isFinite(n)) return COLUMNS_MIN;
  return Math.max(COLUMNS_MIN, Math.min(COLUMNS_MAX, n));
}

/** Новая модель колонок (2–4) с пустыми ячейками. */
export function createColumnsModel(count = 2): ColumnsModel {
  const n = clampCount(count);
  return { cells: Array.from({ length: n }, () => '') };
}

/** Модель колонок из markdown-текста блока; при повреждённых данных — 2 пустые колонки. */
export function parseColumns(text: string): ColumnsModel {
  try {
    const data = JSON.parse(text || '') as { columns?: unknown };
    if (Array.isArray(data.columns) && data.columns.length >= COLUMNS_MIN) {
      const cells = data.columns.slice(0, COLUMNS_MAX).map((c) => String(c ?? ''));
      while (cells.length < COLUMNS_MIN) cells.push('');
      return { cells };
    }
  } catch {
    /* некорректный JSON — падаем на модель по умолчанию */
  }
  return createColumnsModel(2);
}

export function serializeColumns(model: ColumnsModel): string {
  return JSON.stringify({ columns: model.cells });
}

export function setColumnText(model: ColumnsModel, index: number, value: string): ColumnsModel {
  if (index < 0 || index >= model.cells.length) return model;
  const cells = [...model.cells];
  cells[index] = value;
  return { cells };
}

export function addColumn(model: ColumnsModel): ColumnsModel {
  if (model.cells.length >= COLUMNS_MAX) return model;
  return { cells: [...model.cells, ''] };
}

export function removeColumn(model: ColumnsModel): ColumnsModel {
  if (model.cells.length <= COLUMNS_MIN) return model;
  return { cells: model.cells.slice(0, -1) };
}

export function setColumnsCount(model: ColumnsModel, count: number): ColumnsModel {
  const n = clampCount(count);
  if (n === model.cells.length) return model;
  const cells = [...model.cells];
  while (cells.length < n) cells.push('');
  return { cells: cells.slice(0, n) };
}
