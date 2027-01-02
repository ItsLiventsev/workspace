import { tr } from './i18n';
/**
 * P2-19 (core): наблюдатель за внешними изменениями файлов.
 *
 * Чистые функции без реальных обращений к FS и без таймеров:
 * - `buildSnapshot` / `diffSnapshots` — снимки файлов и различия между ними
 *   (added/changed/deleted/unchanged/renamed с эвристикой по hash и размеру);
 * - `isIgnoredPath` — встроенные и glob-подобные правила игнорирования;
 * - `normalizeEvent`, `coalesceEvents` — нормализация и объединение событий;
 * - `createChangeCoalescer` — планировщик коалесценции с внедряемыми
 *   `now`/`schedule` (в тестах — без реальных таймеров).
 */

export type FileChangeType = 'created' | 'changed' | 'deleted';

/** Событие изменения файла (путь относительный, через «/»). */
export interface FileChangeEvent {
  path: string;
  type: FileChangeType;
  /** Время события, мс Unix epoch. */
  at: number;
}

/** Сырое событие: допускает алиасы типа и отсутствие времени. */
export interface RawFileChangeEvent {
  path?: string;
  type?: string;
  /** Псевдоним `type` (например, `kind: 'add'`). */
  kind?: string;
  at?: number;
}

/** Снимок файла для сравнения. */
export interface FileSnapshot {
  path: string;
  size: number;
  mtimeMs: number;
  hash?: string;
}

export interface FileSnapshotInput {
  path: string;
  size?: number;
  mtimeMs?: number;
  hash?: string;
}

export interface IgnoreOptions {
  /** Дополнительные glob-подобные паттерны (`*`, `**`, `?`). */
  patterns?: string[];
  /** Встроенные правила: скрытые, node_modules, .git. По умолчанию true. */
  defaults?: boolean;
  /** Учитывать скрытые файлы/папки (по умолчанию false). */
  includeHidden?: boolean;
}

export interface SnapshotOptions extends IgnoreOptions {
  /** Максимум файлов в снимке (детерминированно оставляются первые по пути). */
  maxFiles?: number;
}

export interface DiffOptions extends IgnoreOptions {
  /** Искать переименования (по умолчанию true). */
  detectRenames?: boolean;
}

export interface RenamedFile {
  from: FileSnapshot;
  to: FileSnapshot;
}

export interface SnapshotDiff {
  added: FileSnapshot[];
  changed: FileSnapshot[];
  deleted: FileSnapshot[];
  unchanged: FileSnapshot[];
  renamed: RenamedFile[];
}

export const DEFAULT_MAX_SNAPSHOT_FILES = 100_000;
export const DEFAULT_MAX_PENDING_PATHS = 10_000;

function comparePath(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Нормализует путь наблюдения: прямые слеши, без `./`, ведущих и двойных
 * слешей. Недопустимые пути (пустые, с `..` или управляющими символами)
 * дают `''`.
 */
export function normalizeWatchPath(path: unknown): string {
  if (typeof path !== 'string') return '';
  let p = path.trim().replace(/\\/g, '/');
  if (!p) return '';
  if (/[\u0000-\u001f\u007f]/.test(p)) return '';
  p = p.replace(/^\/+/, '');
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return '';
    parts.push(seg);
  }
  return parts.join('/');
}

function globToRegExp(pattern: string): RegExp {
  let out = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] ?? '';
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      continue;
    }
    out += '\\^$+.()|{}[]'.includes(ch) ? `\\${ch}` : ch;
  }
  out += '$';
  return new RegExp(out, 'i');
}

function matchesPattern(path: string, pattern: string): boolean {
  const rawPattern = (pattern ?? '').trim();
  if (!rawPattern) return false;
  const lowerPath = path.toLowerCase();
  let p = rawPattern.replace(/\\/g, '/').toLowerCase().replace(/^\.\/+/, '');
  const dirOnly = p.endsWith('/');
  p = p.replace(/\/+$/, '');
  if (!p) return false;
  if (!p.includes('/')) {
    const re = globToRegExp(p);
    const segments = lowerPath.split('/');
    if (dirOnly) return segments.includes(p) || segments.some((s) => re.test(s));
    return segments.some((s) => re.test(s));
  }
  if (dirOnly && (lowerPath === p || lowerPath.startsWith(`${p}/`))) return true;
  const re = globToRegExp(p);
  if (re.test(lowerPath)) return true;
  return false;
}

/**
 * Проверяет, игнорируется ли путь: скрытые сегменты, node_modules, .git
 * (если `defaults !== false`) и пользовательские glob-паттерны.
 * Пустой/недопустимый путь считается игнорируемым.
 */
export function isIgnoredPath(path: string, opts: IgnoreOptions = {}): boolean {
  const norm = normalizeWatchPath(path);
  if (!norm) return true;
  const segments = norm.split('/');
  if (opts.defaults !== false) {
    if (opts.includeHidden !== true && segments.some((s) => s.startsWith('.'))) return true;
    if (segments.some((s) => s.toLowerCase() === 'node_modules')) return true;
    if (segments.some((s) => s.toLowerCase() === '.git')) return true;
  }
  for (const pattern of opts.patterns ?? []) {
    if (typeof pattern === 'string' && matchesPattern(norm, pattern)) return true;
  }
  return false;
}

function normalizeSnapshotList(
  files: readonly FileSnapshotInput[] | null | undefined,
  opts: IgnoreOptions,
): FileSnapshot[] {
  const map = new Map<string, FileSnapshot>();
  for (const f of files ?? []) {
    if (!f || typeof f !== 'object') continue;
    const path = normalizeWatchPath(f.path);
    if (!path) continue;
    if (isIgnoredPath(path, opts)) continue;
    const size =
      typeof f.size === 'number' && Number.isFinite(f.size) && f.size >= 0 ? f.size : 0;
    const mtimeMs =
      typeof f.mtimeMs === 'number' && Number.isFinite(f.mtimeMs) ? f.mtimeMs : 0;
    const hash = typeof f.hash === 'string' && f.hash.trim() ? f.hash.trim() : undefined;
    const snap: FileSnapshot = { path, size, mtimeMs, ...(hash ? { hash } : {}) };
    map.set(path, snap);
  }
  return [...map.values()].sort((a, b) => comparePath(a.path, b.path));
}

/**
 * Строит детерминированный снимок: нормализует пути, применяет ignore,
 * убирает дубли (последняя запись побеждает) и сортирует по пути.
 */
export function buildSnapshot(
  files: readonly FileSnapshotInput[] | null | undefined,
  opts: SnapshotOptions = {},
): FileSnapshot[] {
  const maxFiles =
    opts.maxFiles === undefined ? DEFAULT_MAX_SNAPSHOT_FILES : opts.maxFiles;
  if (typeof maxFiles !== 'number' || !Number.isFinite(maxFiles) || maxFiles < 0) {
    throw new RangeError(tr("maxFiles должен быть неотрицательным числом"));
  }
  const list = normalizeSnapshotList(files, opts);
  return list.slice(0, Math.floor(maxFiles));
}

function isSameSnapshot(a: FileSnapshot, b: FileSnapshot): boolean {
  if (a.hash && b.hash) return a.hash === b.hash && a.size === b.size;
  return a.size === b.size && a.mtimeMs === b.mtimeMs;
}

function detectRenames(
  deletedIn: FileSnapshot[],
  addedIn: FileSnapshot[],
  out: RenamedFile[],
): { deleted: FileSnapshot[]; added: FileSnapshot[] } {
  const deleted = [...deletedIn];
  const added = [...addedIn];

  // 1. Одинаковый hash у обеих сторон.
  for (let i = 0; i < deleted.length; ) {
    const d = deleted[i]!;
    if (!d.hash) {
      i += 1;
      continue;
    }
    const j = added.findIndex((a) => Boolean(a.hash) && a.hash === d.hash);
    if (j >= 0) {
      const a = added[j]!;
      out.push({ from: d, to: a });
      added.splice(j, 1);
      deleted.splice(i, 1);
    } else {
      i += 1;
    }
  }

  // 2. Одинаковый размер, если хотя бы у одной стороны нет hash и размер
  //    уникален среди оставшихся кандидатов с обеих сторон.
  const delBySize = new Map<number, number[]>();
  deleted.forEach((d, idx) => {
    const list = delBySize.get(d.size) ?? [];
    list.push(idx);
    delBySize.set(d.size, list);
  });
  const addBySize = new Map<number, number[]>();
  added.forEach((a, idx) => {
    const list = addBySize.get(a.size) ?? [];
    list.push(idx);
    addBySize.set(a.size, list);
  });
  const pairedDel = new Set<number>();
  const pairedAdd = new Set<number>();
  for (const size of [...delBySize.keys()].sort((a, b) => a - b)) {
    const dIdx = delBySize.get(size) ?? [];
    const aIdx = addBySize.get(size) ?? [];
    if (dIdx.length !== 1 || aIdx.length !== 1) continue;
    const d = deleted[dIdx[0]!]!;
    const a = added[aIdx[0]!]!;
    if (d.hash && a.hash) continue;
    out.push({ from: d, to: a });
    pairedDel.add(dIdx[0]!);
    pairedAdd.add(aIdx[0]!);
  }

  return {
    deleted: deleted.filter((_, idx) => !pairedDel.has(idx)),
    added: added.filter((_, idx) => !pairedAdd.has(idx)),
  };
}

/**
 * Сравнивает два снимка. Переименования ищутся по одинаковому hash
 * (приоритет) или по уникальному размеру, когда hash хотя бы у одной
 * стороны отсутствует. Все списки стабильно отсортированы по пути.
 */
export function diffSnapshots(
  prev: readonly FileSnapshotInput[] | null | undefined,
  next: readonly FileSnapshotInput[] | null | undefined,
  opts: DiffOptions = {},
): SnapshotDiff {
  const prevList = normalizeSnapshotList(prev, opts);
  const nextList = normalizeSnapshotList(next, opts);
  const prevMap = new Map(prevList.map((f) => [f.path, f]));
  const nextMap = new Map(nextList.map((f) => [f.path, f]));

  const added: FileSnapshot[] = [];
  const changed: FileSnapshot[] = [];
  const deleted: FileSnapshot[] = [];
  const unchanged: FileSnapshot[] = [];
  const renamed: RenamedFile[] = [];

  for (const p of prevList) {
    const n = nextMap.get(p.path);
    if (!n) {
      deleted.push(p);
      continue;
    }
    if (isSameSnapshot(p, n)) unchanged.push(n);
    else changed.push(n);
  }
  for (const n of nextList) {
    if (!prevMap.has(n.path)) added.push(n);
  }

  let restDeleted = deleted;
  let restAdded = added;
  if (opts.detectRenames !== false && deleted.length > 0 && added.length > 0) {
    const res = detectRenames(deleted, added, renamed);
    restDeleted = res.deleted;
    restAdded = res.added;
  }

  renamed.sort(
    (a, b) => comparePath(a.from.path, b.from.path) || comparePath(a.to.path, b.to.path),
  );
  return {
    added: restAdded.sort((a, b) => comparePath(a.path, b.path)),
    changed: changed.sort((a, b) => comparePath(a.path, b.path)),
    deleted: restDeleted.sort((a, b) => comparePath(a.path, b.path)),
    unchanged: unchanged.sort((a, b) => comparePath(a.path, b.path)),
    renamed,
  };
}

// ——— Нормализация и коалесценция событий ———

const TYPE_ALIASES: Record<string, FileChangeType> = {
  add: 'created',
  added: 'created',
  create: 'created',
  created: 'created',
  new: 'created',
  change: 'changed',
  changed: 'changed',
  modify: 'changed',
  modified: 'changed',
  update: 'changed',
  updated: 'changed',
  rename: 'changed',
  renamed: 'changed',
  write: 'changed',
  written: 'changed',
  delete: 'deleted',
  deleted: 'deleted',
  remove: 'deleted',
  removed: 'deleted',
  unlink: 'deleted',
  unlinked: 'deleted',
};

const TYPE_PRIORITY: Record<FileChangeType, number> = {
  deleted: 3,
  changed: 2,
  created: 1,
};

function mergeType(a: FileChangeType, b: FileChangeType): FileChangeType {
  return TYPE_PRIORITY[b] > TYPE_PRIORITY[a] ? b : a;
}

export interface NormalizeEventOptions {
  /** Время по умолчанию, если в событии нет `at`. */
  now?: number;
  /** Тип по умолчанию, если в событии нет `type`/`kind`. */
  defaultType?: FileChangeType;
}

/**
 * Приводит сырое событие к FileChangeEvent: нормализует путь, понимает
 * алиасы типа (`add`/`create`/`change`/`delete`/…). Некорректные события
 * дают `null`.
 */
export function normalizeEvent(
  raw: unknown,
  opts: NormalizeEventOptions = {},
): FileChangeEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const path = normalizeWatchPath(obj.path);
  if (!path) return null;
  const rawType =
    typeof obj.type === 'string'
      ? obj.type
      : typeof obj.kind === 'string'
        ? obj.kind
        : '';
  const lowered = rawType.trim().toLowerCase();
  const type = lowered ? TYPE_ALIASES[lowered] : opts.defaultType;
  if (!type) return null;
  let at = 0;
  if (typeof obj.at === 'number' && Number.isFinite(obj.at) && obj.at >= 0) {
    at = obj.at;
  } else if (typeof opts.now === 'number' && Number.isFinite(opts.now) && opts.now >= 0) {
    at = opts.now;
  }
  return { path, type, at };
}

/**
 * Чистая коалесценция событий: разбивает временную шкалу на окна шириной
 * `windowMs` от самого раннего события, внутри окна объединяет повторы по
 * пути с приоритетом `deleted > changed > created`, время объединённого
 * события — максимальное. Результат отсортирован по времени окна и пути.
 */
export function coalesceEvents(events: readonly unknown[], windowMs: number): FileChangeEvent[] {
  if (typeof windowMs !== 'number' || !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError(tr("windowMs должен быть положительным конечным числом"));
  }
  const normalized: FileChangeEvent[] = [];
  for (const raw of Array.isArray(events) ? events : []) {
    const ev = normalizeEvent(raw);
    if (ev) normalized.push(ev);
  }
  if (normalized.length === 0) return [];
  normalized.sort((a, b) => a.at - b.at || comparePath(a.path, b.path));
  const start = normalized[0]!.at;
  const buckets = new Map<number, Map<string, FileChangeEvent>>();
  for (const ev of normalized) {
    const idx = Math.floor((ev.at - start) / windowMs);
    let bucket = buckets.get(idx);
    if (!bucket) {
      bucket = new Map<string, FileChangeEvent>();
      buckets.set(idx, bucket);
    }
    const existing = bucket.get(ev.path);
    if (!existing) {
      bucket.set(ev.path, { ...ev });
    } else {
      existing.type = mergeType(existing.type, ev.type);
      existing.at = Math.max(existing.at, ev.at);
    }
  }
  const out: FileChangeEvent[] = [];
  const multiWindow = buckets.size > 1;
  for (const idx of [...buckets.keys()].sort((a, b) => a - b)) {
    const bucket = buckets.get(idx);
    if (!bucket) continue;
    const items = [...bucket.values()];
    if (multiWindow) {
      items.sort((a, b) => a.at - b.at || comparePath(a.path, b.path));
    } else {
      items.sort((a, b) => comparePath(a.path, b.path));
    }
    for (const ev of items) out.push({ ...ev });
  }
  return out;
}

// ——— Планировщик коалесценции ———

export interface ChangeCoalescerOptions {
  /** Задержка тишины после последнего события, мс. */
  debounceMs: number;
  /** Максимальная задержка от первого события пакета, мс (по умолчанию без ограничения). */
  maxWaitMs?: number;
  /** Вызывается с объединёнными событиями (отсортированными по пути). */
  onFlush: (events: FileChangeEvent[]) => void;
  /** Внедряемые часы (мс). */
  now?: () => number;
  /** Внедряемый планировщик: возвращает функцию отмены. */
  schedule?: (callback: () => void, delayMs: number) => () => void;
  ignore?: IgnoreOptions;
  /** Максимум различных путей в пакете (по умолчанию 10 000). */
  maxPendingPaths?: number;
}

export interface ChangeCoalescer {
  /** Добавляет событие; возвращает объединённое состояние или null, если событие отброшено. */
  push(event: RawFileChangeEvent | FileChangeEvent): FileChangeEvent | null;
  pushMany(events: readonly (RawFileChangeEvent | FileChangeEvent)[]): void;
  /** Принудительно сбрасывает пакет; возвращает отправленные события. */
  flush(): FileChangeEvent[];
  /** Текущие ожидающие события без сброса (сортировка по пути). */
  pending(): FileChangeEvent[];
  /** Число ожидающих путей. */
  size(): number;
  /** Отменяет таймер и сбрасывает пакет без вызова onFlush. */
  dispose(): void;
}

function defaultSchedule(callback: () => void, delayMs: number): () => void {
  const id: ReturnType<typeof setTimeout> = setTimeout(callback, Math.max(0, delayMs));
  return () => clearTimeout(id);
}

interface PendingEntry {
  type: FileChangeType;
  at: number;
}

/**
 * Создаёт планировщик коалесценции: повторные события по одному пути
 * объединяются (приоритет `deleted > changed > created`), сброс происходит
 * после `debounceMs` тишины, но не позже `maxWaitMs` от первого события
 * пакета. В тестах передаются внедряемые `now` и `schedule` — реальные
 * таймеры не нужны.
 */
export function createChangeCoalescer(options: ChangeCoalescerOptions): ChangeCoalescer {
  if (!options || typeof options !== 'object') {
    throw new TypeError(tr("Не переданы параметры коалесцера"));
  }
  const debounceMs = options.debounceMs;
  if (typeof debounceMs !== 'number' || !Number.isFinite(debounceMs) || debounceMs < 0) {
    throw new RangeError(tr("debounceMs должен быть неотрицательным конечным числом"));
  }
  const maxWaitMs =
    options.maxWaitMs === undefined ? Number.POSITIVE_INFINITY : options.maxWaitMs;
  if (typeof maxWaitMs !== 'number' || Number.isNaN(maxWaitMs) || maxWaitMs < 0) {
    throw new RangeError(tr("maxWaitMs должен быть неотрицательным числом"));
  }
  if (Number.isFinite(maxWaitMs) && maxWaitMs < debounceMs) {
    throw new RangeError(tr("maxWaitMs не может быть меньше debounceMs"));
  }
  if (typeof options.onFlush !== 'function') {
    throw new TypeError(tr("onFlush должен быть функцией"));
  }
  const maxPendingPaths =
    options.maxPendingPaths === undefined
      ? DEFAULT_MAX_PENDING_PATHS
      : options.maxPendingPaths;
  if (!Number.isInteger(maxPendingPaths) || maxPendingPaths <= 0) {
    throw new RangeError(tr("maxPendingPaths должен быть положительным целым числом"));
  }
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const scheduleFn = typeof options.schedule === 'function' ? options.schedule : defaultSchedule;
  const ignore = options.ignore;
  const onFlush = options.onFlush;

  const pending = new Map<string, PendingEntry>();
  let batchStartedAt: number | null = null;
  let cancelTimer: (() => void) | null = null;

  function cancelPendingTimer(): void {
    if (!cancelTimer) return;
    const cancel = cancelTimer;
    cancelTimer = null;
    try {
      cancel();
    } catch {
      /* отмена таймера не должна ронять планировщик */
    }
  }

  function collectPending(): FileChangeEvent[] {
    const events: FileChangeEvent[] = [];
    for (const path of [...pending.keys()].sort(comparePath)) {
      const entry = pending.get(path);
      if (entry) events.push({ path, type: entry.type, at: entry.at });
    }
    return events;
  }

  function armTimer(nowMs: number): void {
    cancelPendingTimer();
    const first = batchStartedAt ?? nowMs;
    const deadline = maxWaitMs === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : first + maxWaitMs;
    const delay = Math.max(0, Math.min(debounceMs, deadline - nowMs));
    const cancel = scheduleFn(() => {
      cancelTimer = null;
      flushInternal();
    }, delay);
    cancelTimer = typeof cancel === 'function' ? cancel : null;
  }

  function flushInternal(): FileChangeEvent[] {
    cancelPendingTimer();
    if (pending.size === 0) {
      batchStartedAt = null;
      return [];
    }
    const events = collectPending();
    pending.clear();
    batchStartedAt = null;
    onFlush(events);
    return events;
  }

  return {
    push(raw: RawFileChangeEvent | FileChangeEvent): FileChangeEvent | null {
      const t = nowFn();
      const ev = normalizeEvent(raw, { now: t });
      if (!ev) return null;
      if (ignore && isIgnoredPath(ev.path, ignore)) return null;
      const existing = pending.get(ev.path);
      if (!existing) {
        if (pending.size >= maxPendingPaths) return null;
        pending.set(ev.path, { type: ev.type, at: ev.at });
        if (batchStartedAt === null) batchStartedAt = t;
      } else {
        existing.type = mergeType(existing.type, ev.type);
        existing.at = Math.max(existing.at, ev.at);
      }
      armTimer(t);
      const merged = pending.get(ev.path);
      return merged ? { path: ev.path, type: merged.type, at: merged.at } : null;
    },

    pushMany(events: readonly (RawFileChangeEvent | FileChangeEvent)[]): void {
      for (const raw of events ?? []) this.push(raw);
    },

    flush(): FileChangeEvent[] {
      return flushInternal();
    },

    pending(): FileChangeEvent[] {
      return collectPending();
    },

    size(): number {
      return pending.size;
    },

    dispose(): void {
      cancelPendingTimer();
      pending.clear();
      batchStartedAt = null;
    },
  };
}
