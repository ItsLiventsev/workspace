import { touchFrecency, type FrecencyEntry } from './ranking';

const KEY = 'itsnotes.recent';
const MAX = 8;
const FREC_KEY = 'itsnotes.frecency';
const FREC_MAX = 300;

export function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function pushRecent(id: string): string[] {
  const list = loadRecent().filter((x) => x !== id);
  list.unshift(id);
  const next = list.slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* игнорируем */
  }
  return next;
}

/** Карта frecency (частота и время последнего открытия) для Ctrl+P. */
export function loadFrecency(): Record<string, FrecencyEntry> {
  try {
    const raw = localStorage.getItem(FREC_KEY);
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    if (!data || typeof data !== 'object') return {};
    const out: Record<string, FrecencyEntry> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      const e = v as { count?: unknown; last?: unknown } | null;
      if (!e || typeof e.count !== 'number' || typeof e.last !== 'number') continue;
      if (!Number.isFinite(e.count) || !Number.isFinite(e.last)) continue;
      out[k] = { count: e.count, last: e.last };
    }
    return out;
  } catch {
    return {};
  }
}

/** Отмечает открытие страницы: обновляет frecency и сохраняет (не более FREC_MAX записей). */
export function recordVisit(key: string, now: number = Date.now()): Record<string, FrecencyEntry> {
  let map = touchFrecency(loadFrecency(), key, now);
  const keys = Object.keys(map);
  if (keys.length > FREC_MAX) {
    const keep = keys
      .sort((a, b) => (map[b]?.last ?? 0) - (map[a]?.last ?? 0))
      .slice(0, FREC_MAX);
    const trimmed: Record<string, FrecencyEntry> = {};
    for (const k of keep) trimmed[k] = map[k];
    map = trimmed;
  }
  try {
    localStorage.setItem(FREC_KEY, JSON.stringify(map));
  } catch {
    /* игнорируем */
  }
  return map;
}
