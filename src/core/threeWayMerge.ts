import { newId } from './ids';

/** Операция построчного diff. */
export interface DiffOp {
  type: 'equal' | 'delete' | 'insert';
  line: string;
  /** Индекс строки в старом тексте (для equal/delete). */
  a?: number;
  /** Индекс строки в новом тексте (для equal/insert). */
  b?: number;
}

/** Замена диапазона строк [start, end) новым набором строк. */
export interface Hunk {
  start: number;
  end: number;
  lines: string[];
}

/** Изменённый диапазон строк нового текста. */
export interface ChangedRange {
  start: number;
  end: number;
  lines: string[];
}

/** Патч: минимальные изменения относительно базового текста. */
export interface TextPatch {
  baseLines: string[];
  hunks: Hunk[];
}

export interface MergeConflict {
  /** Начальная строка кластера в базовом тексте. */
  start: number;
  /** Конечная строка кластера (не включительно) в базовом тексте. */
  end: number;
  local: string;
  remote: string;
}

export interface MergeResult {
  text: string;
  conflicts: MergeConflict[];
  clean: boolean;
}

function splitLines(text: string): string[] {
  const t = text ?? '';
  if (t === '') return [];
  return t.replace(/\r\n?/g, '\n').split('\n');
}

/** Минимальный LCS-дифф строк. */
export function diffLines(aText: string, bText: string): DiffOp[] {
  const a = splitLines(aText);
  const b = splitLines(bText);
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'equal', line: a[i], a: i, b: j });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'delete', line: a[i], a: i });
      i++;
    } else {
      ops.push({ type: 'insert', line: b[j], b: j });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: 'delete', line: a[i], a: i });
    i++;
  }
  while (j < m) {
    ops.push({ type: 'insert', line: b[j], b: j });
    j++;
  }
  return ops;
}

/** Превращает diff в список замен (hunk'ов) относительно базового текста. */
export function diffToHunks(ops: DiffOp[]): Hunk[] {
  const hunks: Hunk[] = [];
  let cur: Hunk | null = null;
  let pos = 0;
  const flush = () => {
    if (cur) {
      hunks.push(cur);
      cur = null;
    }
  };
  for (const op of ops) {
    if (op.type === 'equal') {
      flush();
      pos += 1;
    } else if (op.type === 'delete') {
      if (!cur) cur = { start: pos, end: pos, lines: [] };
      cur.end = pos + 1;
      pos += 1;
    } else {
      if (!cur) cur = { start: pos, end: pos, lines: [] };
      cur.lines.push(op.line);
    }
  }
  flush();
  return hunks;
}

/** Минимальные изменённые диапазоны (в координатах нового текста). */
export function changedRanges(aText: string, bText: string): ChangedRange[] {
  const ops = diffLines(aText, bText);
  const out: ChangedRange[] = [];
  let cur: ChangedRange | null = null;
  let bPos = 0;
  const flush = () => {
    if (cur) {
      out.push(cur);
      cur = null;
    }
  };
  for (const op of ops) {
    if (op.type === 'equal') {
      flush();
      bPos += 1;
    } else if (op.type === 'insert') {
      if (!cur) cur = { start: bPos, end: bPos, lines: [] };
      cur.lines.push(op.line);
      cur.end = bPos + 1;
      bPos += 1;
    } else {
      // delete: диапазон в новом тексте нулевой длины на текущей позиции.
      if (!cur) cur = { start: bPos, end: bPos, lines: [] };
    }
  }
  flush();
  return out;
}

/** Строит патч (только изменённые диапазоны) из base в next. */
export function generatePatch(baseText: string, nextText: string): TextPatch {
  const baseLines = splitLines(baseText);
  const ops = diffLines(baseText, nextText);
  return { baseLines, hunks: diffToHunks(ops) };
}

/** Применяет патч к базовому тексту. */
export function applyPatch(baseText: string, patch: TextPatch): string {
  const lines = splitLines(baseText);
  const sorted = [...patch.hunks].sort((x, y) => x.start - y.start || x.end - y.end);
  const out: string[] = [];
  let pos = 0;
  for (const h of sorted) {
    const start = Math.max(0, Math.min(h.start, lines.length));
    const end = Math.max(start, Math.min(h.end, lines.length));
    while (pos < start) {
      out.push(lines[pos]);
      pos += 1;
    }
    out.push(...h.lines);
    pos = Math.max(pos, end);
  }
  while (pos < lines.length) {
    out.push(lines[pos]);
    pos += 1;
  }
  return out.join('\n');
}

/** Размеры изменений: добавленные и удалённые строки. */
export function diffStats(baseText: string, nextText: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const op of diffLines(baseText, nextText)) {
    if (op.type === 'insert') added += 1;
    else if (op.type === 'delete') removed += 1;
  }
  return { added, removed };
}

function isHunkOverlappingGroup(h: Hunk, gs: number, ge: number): boolean {
  const zero = h.start === h.end;
  const groupZero = gs === ge;
  if (zero && groupZero) return h.start === gs;
  if (zero) return h.start >= gs && h.start <= ge;
  if (groupZero) return gs >= h.start && gs <= h.end;
  return h.start < ge && gs < h.end;
}

/** Применяет hunk'и одной стороны к срезу base [cStart, cEnd). */
function applyHunksToSlice(
  baseLines: string[],
  cStart: number,
  cEnd: number,
  hunks: Hunk[],
): string[] {
  const out: string[] = [];
  let pos = cStart;
  for (const h of [...hunks].sort((x, y) => x.start - y.start || x.end - y.end)) {
    while (pos < h.start) {
      out.push(baseLines[pos] ?? '');
      pos += 1;
    }
    out.push(...h.lines);
    pos = Math.max(pos, h.end);
  }
  while (pos < cEnd) {
    out.push(baseLines[pos] ?? '');
    pos += 1;
  }
  return out;
}

const sameLines = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Трёхстороннее слияние с LCA: общий предок (base) + локальная и удалённая версии.
 * Непересекающиеся правки сливаются автоматически; пересекающиеся дают конфликт.
 */
export function threeWayMerge(baseText: string, localText: string, remoteText: string): MergeResult {
  const baseLines = splitLines(baseText);
  const localHunks = diffToHunks(diffLines(baseText, localText));
  const remoteHunks = diffToHunks(diffLines(baseText, remoteText));

  type Tagged = Hunk & { side: 'local' | 'remote' };
  const all: Tagged[] = [
    ...localHunks.map((h) => ({ ...h, side: 'local' as const })),
    ...remoteHunks.map((h) => ({ ...h, side: 'remote' as const })),
  ].sort((a, b) => a.start - b.start || a.end - b.end);

  const groups: { start: number; end: number; items: Tagged[] }[] = [];
  for (const h of all) {
    const last = groups[groups.length - 1];
    if (last && isHunkOverlappingGroup(h, last.start, last.end)) {
      last.items.push(h);
      last.end = Math.max(last.end, h.end);
    } else {
      groups.push({ start: h.start, end: h.end, items: [h] });
    }
  }

  const out: string[] = [];
  const conflicts: MergeConflict[] = [];
  let pos = 0;
  for (const g of groups) {
    const cStart = Math.max(pos, g.start);
    const cEnd = Math.max(cStart, g.end);
    while (pos < cStart) {
      out.push(baseLines[pos]);
      pos += 1;
    }
    const baseSlice = baseLines.slice(cStart, cEnd);
    const lHunks = g.items.filter((h) => h.side === 'local');
    const rHunks = g.items.filter((h) => h.side === 'remote');
    const localSlice = lHunks.length ? applyHunksToSlice(baseLines, cStart, cEnd, lHunks) : baseSlice;
    const remoteSlice = rHunks.length
      ? applyHunksToSlice(baseLines, cStart, cEnd, rHunks)
      : baseSlice;

    const localChanged = !sameLines(localSlice, baseSlice);
    const remoteChanged = !sameLines(remoteSlice, baseSlice);
    if (!localChanged && !remoteChanged) {
      out.push(...baseSlice);
    } else if (!localChanged) {
      out.push(...remoteSlice);
    } else if (!remoteChanged) {
      out.push(...localSlice);
    } else if (sameLines(localSlice, remoteSlice)) {
      out.push(...localSlice);
    } else {
      conflicts.push({
        start: cStart,
        end: cEnd,
        local: localSlice.join('\n'),
        remote: remoteSlice.join('\n'),
      });
      out.push('<<<<<<< local', ...localSlice, '=======', ...remoteSlice, '>>>>>>> remote');
    }
    pos = cEnd;
  }
  while (pos < baseLines.length) {
    out.push(baseLines[pos]);
    pos += 1;
  }
  const text = out.join('\n');
  return { text, conflicts, clean: conflicts.length === 0 };
}

// ——— Ревью-ветки draft → diff → approve для .md ———

export type ReviewStatus = 'draft' | 'approved' | 'rejected';

export interface ReviewDraft {
  id: string;
  fileName: string;
  baseMd: string;
  proposedMd: string;
  status: ReviewStatus;
  createdAt: string;
  decidedAt?: string;
  stats: { added: number; removed: number };
}

export interface ApprovedReview extends ReviewDraft {
  status: 'approved';
  decidedAt: string;
  md: string;
}

/** Создаёт черновик ревью (draft) для файла .md. */
export function createReviewDraft(
  fileName: string,
  baseMd: string,
  proposedMd: string,
  now: Date = new Date(),
): ReviewDraft {
  return {
    id: newId('rv'),
    fileName,
    baseMd,
    proposedMd,
    status: 'draft',
    createdAt: now.toISOString(),
    stats: diffStats(baseMd, proposedMd),
  };
}

/** Diff-строки черновика (unified-подобный вид: «- удалено», «+ добавлено»). */
export function reviewDiff(draft: ReviewDraft): string[] {
  const out: string[] = [];
  for (const op of diffLines(draft.baseMd, draft.proposedMd)) {
    if (op.type === 'equal') out.push(`  ${op.line}`);
    else if (op.type === 'delete') out.push(`- ${op.line}`);
    else out.push(`+ ${op.line}`);
  }
  return out;
}

/** Утверждает черновик: результирующий markdown — предложенная версия. */
export function approveReview(draft: ReviewDraft, now: Date = new Date()): ApprovedReview {
  const decidedAt = now.toISOString();
  return { ...draft, status: 'approved', decidedAt, md: draft.proposedMd };
}

/** Отклоняет черновик ревью. */
export function rejectReview(draft: ReviewDraft, now: Date = new Date()): ReviewDraft {
  return { ...draft, status: 'rejected', decidedAt: now.toISOString() };
}

export function listReviewDrafts(drafts: ReviewDraft[]): ReviewDraft[] {
  return (drafts ?? []).filter((d) => d && d.status === 'draft');
}

export function serializeDrafts(drafts: ReviewDraft[]): string {
  return JSON.stringify(drafts ?? []);
}

/** Разбирает сохранённые черновики; битые записи пропускаются. */
export function parseDrafts(json: string): ReviewDraft[] {
  try {
    const raw = JSON.parse(json) as unknown;
    if (!Array.isArray(raw)) return [];
    const out: ReviewDraft[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== 'string' || typeof o.fileName !== 'string') continue;
      if (typeof o.baseMd !== 'string' || typeof o.proposedMd !== 'string') continue;
      const status = o.status === 'approved' || o.status === 'rejected' ? o.status : 'draft';
      const stats =
        o.stats && typeof o.stats === 'object'
          ? {
              added: Number((o.stats as Record<string, unknown>).added) || 0,
              removed: Number((o.stats as Record<string, unknown>).removed) || 0,
            }
          : { added: 0, removed: 0 };
      out.push({
        id: o.id,
        fileName: o.fileName,
        baseMd: o.baseMd,
        proposedMd: o.proposedMd,
        status,
        createdAt: typeof o.createdAt === 'string' ? o.createdAt : '',
        ...(typeof o.decidedAt === 'string' ? { decidedAt: o.decidedAt } : {}),
        stats,
      });
    }
    return out;
  } catch {
    return [];
  }
}
