import * as Y from 'yjs';
import { diffLines, diffToHunks, type Hunk } from './threeWayMerge';

/**
 * CRDT-слой слияния текста (Wave 3): Yjs-документ как слой слияния при
 * WebDAV-синхронизации, результат снова сериализуется в обычный текст/.md.
 *
 * Как это работает:
 * 1. Из base (нормализованного к LF) строится базовый Y.Doc с Y.Text 'content'
 *    (clientID = BASE_CLIENT_ID).
 * 2. Для local и remote создаются форки базового состояния с фиксированными
 *    clientID (CRDT_LOCAL_CLIENT_ID / CRDT_REMOTE_CLIENT_ID); правки base→local и
 *    base→remote вычисляются построчными diff-хелперами threeWayMerge.ts
 *    (diffLines/diffToHunks, координаты строк базового текста) и применяются
 *    как операции Y.Text (delete/insert).
 * 3. В общий документ применяются дельта-апдейты обеих сторон относительно
 *    state vector базы (encodeStateAsUpdate(doc, baseSV)); Yjs детерминированно
 *    сводит конкурентные операции, после чего текст извлекается из Y.Text.
 *
 * Детерминизм и порядок конкурентных вставок:
 * - clientID зафиксированы: base = 0, local = 1, remote = 2. Для одинакового
 *   входа результат всегда одинаков (нет случайных clientID от Y.Doc).
 * - Yjs упорядочивает конкурентные вставки с одним и тем же origin по
 *   clientID (меньший clientID идёт раньше). Поэтому при вставке local и remote
 *   в одну и ту же позицию local (1) оказывается ПЕРЕД remote (2); при
 *   симметричном вызове с переставленными сторонами текст тоже симметрично
 *   переставляется. Конфликтные области не зависят от этого порядка: слой
 *   синхронизации (syncMerge) в них возвращает статус 'conflict' и маркеры.
 * - Идентичные правки обеих сторон в одном кластере применяются один раз
 *   (hunk'и remote в таком кластере отбрасываются), иначе Yjs сохранил бы обе
 *   конкурентные вставки и текст удвоился бы.
 *
 * Переводы строк: вход приводится к LF для слияния; если все непустые входы
 * использовали CRLF, результат переводится обратно в CRLF. Смешанные переводы
 * строк дают LF.
 */

export interface CrdtMergeResult {
  text: string;
  /** true, если итоговый текст отличается от base. */
  changed: boolean;
  /** true, если в одной области base обе стороны внесли разные правки. */
  overlap: boolean;
}

/** Фиксированные clientID (детерминизм результата). */
export const CRDT_BASE_CLIENT_ID = 0;
export const CRDT_LOCAL_CLIENT_ID = 1;
export const CRDT_REMOTE_CLIENT_ID = 2;

const TEXT_KEY = 'content';

function normalizeNewlines(text: string): string {
  return (text ?? '').replace(/\r\n?/g, '\n');
}

/** Определяет стиль переводов строк по всем входам: CRLF только если он везде. */
function detectNewline(sourceBase: string, sourceLocal: string, sourceRemote: string): '\n' | '\r\n' {
  let sawCrlf = false;
  for (const raw of [sourceBase ?? '', sourceLocal ?? '', sourceRemote ?? '']) {
    if (raw.includes('\r\n')) sawCrlf = true;
    const withoutCrlf = raw.replace(/\r\n/g, '');
    if (withoutCrlf.includes('\n') || withoutCrlf.includes('\r')) return '\n';
  }
  return sawCrlf ? '\r\n' : '\n';
}

function splitLf(text: string): string[] {
  return text === '' ? [] : text.split('\n');
}

function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function hunkOverlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  const aZero = a.start === a.end;
  const bZero = b.start === b.end;
  if (aZero && bZero) return a.start === b.start;
  if (aZero) return a.start >= b.start && a.start <= b.end;
  if (bZero) return b.start >= a.start && b.start <= a.end;
  return a.start < b.end && b.start < a.end;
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

interface MergeAnalysis {
  /** Hunk'и local (в координатах строк base). */
  local: Hunk[];
  /** Hunk'и remote без дублей идентичных правок (в координатах строк base). */
  remote: Hunk[];
  /** Есть конфликтующая область: обе стороны изменили её по-разному. */
  conflict: boolean;
}

/**
 * Анализ правок обеих сторон в координатах base: группирует пересекающиеся
 * hunk'и в кластеры; в кластере, где обе стороны дали одинаковый результат,
 * правка remote отбрасывается (дедупликация), а где разный — фиксируется конфликт.
 */
/**
 * Разбивает hunk'и замены «строка за строкой» (одинаковое число старых и новых
 * строк) на построчные hunk'и. Это делает анализ пересечений и дедупликацию
 * идентичных правок точнее: соседние изменения разных строк не сливаются в
 * один грубый hunk.
 */
function refineHunks(baseLines: string[], hunks: Hunk[]): Hunk[] {
  const out: Hunk[] = [];
  for (const h of hunks) {
    const oldCount = h.end - h.start;
    if (oldCount === h.lines.length && oldCount > 1) {
      for (let i = 0; i < oldCount; i++) {
        const line = h.lines[i];
        if (baseLines[h.start + i] !== line) {
          out.push({ start: h.start + i, end: h.start + i + 1, lines: [line] });
        }
      }
    } else {
      out.push(h);
    }
  }
  return out;
}

function analyze(baseLf: string, localLf: string, remoteLf: string): MergeAnalysis {
  const baseLines = splitLf(baseLf);
  const localHunks = refineHunks(baseLines, diffToHunks(diffLines(baseLf, localLf)));
  const remoteHunks = refineHunks(baseLines, diffToHunks(diffLines(baseLf, remoteLf)));

  type Tagged = Hunk & { side: 'local' | 'remote'; idx: number };
  const all: Tagged[] = [
    ...localHunks.map((h, idx) => ({ ...h, side: 'local' as const, idx })),
    ...remoteHunks.map((h, idx) => ({ ...h, side: 'remote' as const, idx })),
  ].sort((a, b) => a.start - b.start || a.end - b.end);

  const groups: { start: number; end: number; items: Tagged[] }[] = [];
  for (const h of all) {
    const last = groups[groups.length - 1];
    if (last && hunkOverlaps(h, last)) {
      last.items.push(h);
      last.end = Math.max(last.end, h.end);
    } else {
      groups.push({ start: h.start, end: h.end, items: [h] });
    }
  }

  const remoteToDrop = new Set<number>();
  let conflict = false;
  for (const g of groups) {
    const lHunks = g.items.filter((h) => h.side === 'local');
    const rHunks = g.items.filter((h) => h.side === 'remote');
    if (!lHunks.length || !rHunks.length) continue;
    const cStart = g.start;
    const cEnd = g.end;
    const baseSlice = baseLines.slice(cStart, cEnd);
    const localSlice = applyHunksToSlice(baseLines, cStart, cEnd, lHunks);
    const remoteSlice = applyHunksToSlice(baseLines, cStart, cEnd, rHunks);
    if (sameLines(localSlice, remoteSlice)) {
      // Обе стороны внесли одинаковую правку — оставляем только локальную.
      for (const h of rHunks) remoteToDrop.add(h.idx);
    } else if (!sameLines(localSlice, baseSlice) && !sameLines(remoteSlice, baseSlice)) {
      conflict = true;
    }
  }

  return {
    local: localHunks,
    remote: remoteHunks.filter((_h, idx) => !remoteToDrop.has(idx)),
    conflict,
  };
}

/**
 * Обнаруживает ли пересечение правок: обе стороны изменили одну и ту же
 * область base по-разному. Используются hunk'и diffToHunks (координаты base),
 * т.к. changedRanges() возвращает диапазоны в координатах нового текста и
 * непригоден для сравнения сторон между собой.
 */
export function hasConcurrentOverlap(base: string, local: string, remote: string): boolean {
  const b = normalizeNewlines(base);
  const l = normalizeNewlines(local);
  const r = normalizeNewlines(remote);
  if (l === b || r === b || l === r) return false;
  return analyze(b, l, r).conflict;
}

/**
 * Применяет к Y.Text правки-хунки (в координатах строк base).
 * Hunk'и применяются в обратном порядке (от конца текста), чтобы смещения
 * символов в base оставались актуальными; правки одной стороны не пересекаются.
 */
function applyHunksYText(ytext: Y.Text, baseLf: string, hunks: Hunk[]): void {
  const lines = splitLf(baseLf);
  const n = lines.length;
  // off[i] — индекс символа начала строки i (для i < n); off[n] не используется.
  const off: number[] = [0];
  for (let i = 0; i < n; i++) off.push(off[i] + lines[i].length + 1);

  const sorted = [...hunks].sort((a, b) => b.start - a.start || b.end - a.end);
  for (const h of sorted) {
    const start = Math.max(0, Math.min(h.start, n));
    const end = Math.max(start, Math.min(h.end, n));
    const joined = h.lines.join('\n');
    let delStart: number;
    let delLen: number;
    let insert: string;

    if (start === end) {
      if (start >= n) {
        // Вставка в конец текста: нужен разделитель после последней строки.
        delStart = baseLf.length;
        delLen = 0;
        insert = n === 0 ? joined : '\n' + joined;
      } else {
        // Вставка перед строкой start: вставляем строки с завершающим '\n'.
        delStart = off[start];
        delLen = 0;
        insert = joined + '\n';
      }
    } else {
      const s = off[start];
      const e = end >= n ? baseLf.length : off[end];
      delStart = s;
      delLen = e - s;
      // Чистое удаление не вставляет разделитель; при замене не до конца
      // текста сохраняем разделитель после блока.
      insert = h.lines.length === 0 ? '' : joined + (end < n ? '\n' : '');
    }

    if (delLen > 0) ytext.delete(delStart, delLen);
    if (insert.length > 0) ytext.insert(delStart, insert);
  }
}

function createForkDoc(baseUpdate: Uint8Array, clientID: number): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  Y.applyUpdate(doc, baseUpdate);
  return doc;
}

/**
 * Слияние текста через Yjs CRDT.
 * Правки base→local и base→remote вычисляются построчными diff'ами и
 * применяются к форкам базового Y.Text; затем дельты обеих сторон сливаются
 * в общий документ. При пересекающихся разных правках возвращается
 * детерминированный Yjs-результат без маркеров (overlap = true), а статус
 * 'conflict' определяет hasConcurrentOverlap / syncMerge.
 */
export function crdtMergeText(base: string, local: string, remote: string): CrdtMergeResult {
  const baseSrc = base ?? '';
  const localSrc = local ?? '';
  const remoteSrc = remote ?? '';
  const eol = detectNewline(baseSrc, localSrc, remoteSrc);
  const baseLf = normalizeNewlines(baseSrc);
  const localLf = normalizeNewlines(localSrc);
  const remoteLf = normalizeNewlines(remoteSrc);

  const analysis = analyze(baseLf, localLf, remoteLf);

  // Быстрые пути (совпадают с результатом полного CRDT-слияния, но дешевле).
  let mergedLf: string;
  if (localLf === baseLf) {
    mergedLf = remoteLf;
  } else if (remoteLf === baseLf) {
    mergedLf = localLf;
  } else if (localLf === remoteLf) {
    mergedLf = localLf;
  } else {
    const baseDoc = new Y.Doc();
    baseDoc.clientID = CRDT_BASE_CLIENT_ID;
    const baseText = baseDoc.getText(TEXT_KEY);
    if (baseLf.length > 0) baseText.insert(0, baseLf);
    const baseUpdate = Y.encodeStateAsUpdate(baseDoc);
    const baseSV = Y.encodeStateVector(baseDoc);

    const localDoc = createForkDoc(baseUpdate, CRDT_LOCAL_CLIENT_ID);
    localDoc.transact(() => {
      applyHunksYText(localDoc.getText(TEXT_KEY), baseLf, analysis.local);
    });
    const localDelta = Y.encodeStateAsUpdate(localDoc, baseSV);

    const remoteDoc = createForkDoc(baseUpdate, CRDT_REMOTE_CLIENT_ID);
    remoteDoc.transact(() => {
      applyHunksYText(remoteDoc.getText(TEXT_KEY), baseLf, analysis.remote);
    });
    const remoteDelta = Y.encodeStateAsUpdate(remoteDoc, baseSV);

    const mergedDoc = new Y.Doc();
    Y.applyUpdate(mergedDoc, baseUpdate);
    Y.applyUpdate(mergedDoc, localDelta);
    Y.applyUpdate(mergedDoc, remoteDelta);
    mergedLf = mergedDoc.getText(TEXT_KEY).toString();

    baseDoc.destroy();
    localDoc.destroy();
    remoteDoc.destroy();
    mergedDoc.destroy();
  }

  const text = eol === '\r\n' ? mergedLf.replace(/\n/g, '\r\n') : mergedLf;
  return { text, changed: text !== baseSrc, overlap: analysis.conflict };
}
