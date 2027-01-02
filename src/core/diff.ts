import { tr } from './i18n';
/**
 * Построчный diff на основе LCS для истории версий и разрешения конфликтов.
 * Не зависит от DOM и сторонних библиотек.
 */

/** Тип операции над строкой: без изменений, добавлена, удалена. */
export type DiffOp = 'same' | 'add' | 'del';

/** Одна строка результата сравнения. */
export interface DiffLine {
  /** Операция, применённая к строке. */
  op: DiffOp;
  /** Текст строки без завершающего перевода строки. */
  text: string;
}

/** Сводная статистика по результату сравнения. */
export interface DiffStats {
  /** Количество добавленных строк. */
  added: number;
  /** Количество удалённых строк. */
  removed: number;
  /** Количество неизменённых строк. */
  same: number;
}

/** Блок подряд идущих строк с одной операцией. */
export interface DiffChunk {
  /** Операция блока. */
  op: DiffOp;
  /** Строки блока без завершающих переводов строки. */
  lines: string[];
}

/** Максимальная длина обеих частей, при которой считается полная матрица LCS. */
const MAX_DP_LINES = 1500;

/**
 * Разбивает текст на строки по `\r?\n` и отбрасывает завершающую пустую строку.
 * Пустая строка на входе даёт пустой массив.
 */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Быстрая замена целого блока после обрезки общего префикса и суффикса. */
function diffLargeBlock(before: string[], after: string[]): DiffLine[] {
  const result: DiffLine[] = [];
  const minLen = Math.min(before.length, after.length);

  let start = 0;
  while (start < minLen && before[start] === after[start]) start++;

  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }

  for (let i = 0; i < start; i++) result.push({ op: 'same', text: before[i] });
  for (let i = start; i < endBefore; i++) result.push({ op: 'del', text: before[i] });
  for (let j = start; j < endAfter; j++) result.push({ op: 'add', text: after[j] });
  for (let i = endBefore; i < before.length; i++) result.push({ op: 'same', text: before[i] });
  return result;
}

/**
 * Сравнивает два текста построчно классическим LCS DP.
 * Для больших входов (обе части длиннее 1500 строк) вместо матрицы LCS
 * используется обрезка общего префикса и суффикса с заменой среднего блока.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);

  if (a.length > MAX_DP_LINES && b.length > MAX_DP_LINES) {
    return diffLargeBlock(a, b);
  }

  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const dp = new Int32Array((n + 1) * width);

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * width + j] = dp[(i + 1) * width + j + 1] + 1;
      } else {
        const down = dp[(i + 1) * width + j];
        const right = dp[i * width + j + 1];
        dp[i * width + j] = down >= right ? down : right;
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ op: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      result.push({ op: 'del', text: a[i] });
      i++;
    } else {
      result.push({ op: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) result.push({ op: 'del', text: a[i++] });
  while (j < m) result.push({ op: 'add', text: b[j++] });
  return result;
}

/** Подсчитывает количество добавленных, удалённых и неизменённых строк. */
export function diffStats(diff: DiffLine[]): DiffStats {
  const stats: DiffStats = { added: 0, removed: 0, same: 0 };
  for (const line of diff) {
    if (line.op === 'add') stats.added++;
    else if (line.op === 'del') stats.removed++;
    else stats.same++;
  }
  return stats;
}

/** Группирует подряд идущие строки с одинаковой операцией в блоки. */
export function diffChunks(diff: DiffLine[]): DiffChunk[] {
  const chunks: DiffChunk[] = [];
  for (const line of diff) {
    const last = chunks[chunks.length - 1];
    if (last && last.op === line.op) {
      last.lines.push(line.text);
    } else {
      chunks.push({ op: line.op, lines: [line.text] });
    }
  }
  return chunks;
}

/** Экранирует спецсимволы HTML: `&`, `<`, `>`, `"`. */
export function escapeDiffHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Символ-маркер строки для отображения в интерфейсе. */
function signFor(op: DiffOp): string {
  if (op === 'add') return '+';
  if (op === 'del') return '\u2212';
  return ' ';
}

/**
 * Рендерит diff в безопасную HTML-разметку.
 * Каждая строка — `<div class="diff__line diff__line--<op>">` с маркером и экранированным текстом.
 * Пустые строки отображаются через `&nbsp;`, чтобы оставаться видимыми.
 */
export function renderDiffHtml(diff: DiffLine[]): string {
  return diff
    .map((line) => {
      const text = line.text === '' ? '&nbsp;' : escapeDiffHtml(line.text);
      return (
        `<div class="diff__line diff__line--${line.op}">` +
        `<span class="diff__sign">${signFor(line.op)}</span>` +
        `<span class="diff__text">${text}</span>` +
        `</div>`
      );
    })
    .join('\n');
}

/** Возвращает краткую сводку изменений на русском языке. */
export function diffSummary(diff: DiffLine[]): string {
  const stats = diffStats(diff);
  if (stats.added === 0 && stats.removed === 0) return tr("Без изменений");
  return tr("Добавлено: {0}, удалено: {1}", stats.added, stats.removed);
}
