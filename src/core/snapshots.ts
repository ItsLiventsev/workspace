import { newId } from './ids';

export interface Snapshot {
  id: string;
  fileName: string;
  time: string;
  md: string;
}

const KEY = 'itsnotes.snapshots';

/** Снапшоты делаются не чаще раза в 15 минут на страницу. */
export const SNAPSHOT_INTERVAL_MS = 15 * 60 * 1000;

/** На страницу держим не больше 5 последних версий, старые удаляются. */
export const SNAPSHOT_PER_PAGE = 5;

export function loadSnapshots(): Snapshot[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as Snapshot[]) : [];
  } catch {
    return [];
  }
}

function saveAll(list: Snapshot[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* переполнение localStorage — молча игнорируем */
  }
}

/** Возвращает новый снапшот, если он нужен (прошло 15 минут и текст изменился). */
export function maybeSnapshot(fileName: string, md: string, now = Date.now()): Snapshot | null {
  const all = loadSnapshots();
  const forPage = all.filter((s) => s.fileName === fileName);
  const last = forPage.reduce<Snapshot | null>(
    (m, s) => (!m || s.time > m.time ? s : m),
    null,
  );

  if (last) {
    const t = Date.parse(last.time);
    if (!Number.isNaN(t) && now - t < SNAPSHOT_INTERVAL_MS) return null;
    if (last.md === md) return null;
  }

  const snap: Snapshot = {
    id: newId('s'),
    fileName,
    time: new Date(now).toISOString(),
    md,
  };

  const keep = [...forPage, snap]
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
    .slice(-SNAPSHOT_PER_PAGE);
  const others = all.filter((s) => s.fileName !== fileName);
  saveAll([...others, ...keep].sort((a, b) => (a.time < b.time ? -1 : 1)));
  return snap;
}

/** Версии страницы, новые сверху. */
export function snapshotsFor(fileName: string): Snapshot[] {
  return loadSnapshots()
    .filter((s) => s.fileName === fileName)
    .sort((a, b) => (a.time < b.time ? 1 : -1));
}

export function deleteSnapshot(id: string): void {
  saveAll(loadSnapshots().filter((s) => s.id !== id));
}

export function conflictFileName(fileName: string, date = new Date()): string {
  const base = fileName.replace(/\.md$/i, '');
  const stamp = date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${base}.conflict-${stamp}.md`;
}
