import { threeWayMerge, type MergeConflict } from './threeWayMerge';
import { crdtMergeText, hasConcurrentOverlap } from './crdtMerge';
import { readJsonStorage, writeJsonStorage } from './jsonStorage';

/**
 * Вспомогательный модуль WebDAV-синхронизации: хранение базовых снимков
 * (общего предка для 3-way merge) и обёртка над threeWayMerge.
 *
 * Базовый снимок — содержимое файла после последней успешной синхронизации
 * (upload/download/разрешение конфликта). Хранится в localStorage отдельно от
 * SyncState, чтобы не ломать существующий формат состояния и его миграцию:
 * если снимка нет (старая версия, переполнение квоты, большой файл), синхронизация
 * откатывается к прежнему поведению «локально / сервер».
 */

export const SYNC_BASE_KEY = 'itsnotes.webdav.base';
/** Максимальный размер одного снимка (символов): большие файлы не кэшируем. */
export const MAX_BASE_CHARS = 200_000;
/** Максимальный суммарный размер всех снимков (символов). */
export const MAX_BASES_TOTAL_CHARS = 2_000_000;

export type SyncBases = Record<string, string>;

export interface SyncMergeInput {
  /** Общий предок (содержимое после прошлой синхронизации). */
  base?: string;
  local: string;
  remote: string;
}

export type SyncMergeStatus = 'merged' | 'conflict' | 'no-base';

export interface SyncMergeOutcome {
  /** merged — чистый авторезультат; conflict — есть пересечения; no-base — снимка нет. */
  status: SyncMergeStatus;
  /** Итоговый текст: для conflict содержит маркеры <<<<<<< / ======= / >>>>>>>. */
  text: string;
  /** Пересекающиеся фрагменты (пусто при чистом слиянии и без base). */
  conflicts: MergeConflict[];
  clean: boolean;
}

/** Загружает сохранённые базовые снимки; битые данные игнорируются. */
export function loadSyncBases(): SyncBases {
  const parsed = readJsonStorage(SYNC_BASE_KEY);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: SyncBases = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

/** Удаляет снимки путей, которых больше нет в состоянии синхронизации, и лишние по объёму. */
export function pruneSyncBases(bases: SyncBases, keepPaths?: Set<string>): SyncBases {
  for (const k of Object.keys(bases)) {
    if (keepPaths && !keepPaths.has(k)) delete bases[k];
  }
  let total = 0;
  for (const v of Object.values(bases)) total += v.length;
  // Объект хранит порядок вставки: первыми удаляем самые «старые» снимки.
  for (const k of Object.keys(bases)) {
    if (total <= MAX_BASES_TOTAL_CHARS) break;
    total -= bases[k].length;
    delete bases[k];
  }
  return bases;
}

/**
 * Запоминает базовый снимок пути (обновляя его «свежесть» — в конец очереди).
 * Слишком большой файл не кэшируем: старая запись удаляется, чтобы не было
 * ложного merge от устаревшего предка.
 */
export function setSyncBase(bases: SyncBases, path: string, content: string): void {
  if (content.length > MAX_BASE_CHARS) {
    delete bases[path];
    return;
  }
  delete bases[path];
  bases[path] = content;
}

/** Сохраняет снимки в localStorage; при переполнении квоты отбрасывает самые старые. */
export function saveSyncBases(bases: SyncBases): void {
  const data: SyncBases = {};
  for (const [k, v] of Object.entries(bases)) {
    if (typeof v === 'string' && v.length <= MAX_BASE_CHARS) data[k] = v;
  }
  pruneSyncBases(data);
  const keys = Object.keys(data);
  for (let drop = 0; drop <= keys.length; drop++) {
    if (drop > 0) delete data[keys[drop - 1]];
    // Переполнение localStorage — пробуем без самого старого снимка.
    if (writeJsonStorage(SYNC_BASE_KEY, data)) return;
  }
}

/**
 * Трёхстороннее слияние для синхронизации:
 * - base есть, правки не пересекаются: CRDT-слой (crdtMergeText на Yjs) → 'merged'
 *   с CRDT-текстом; при ошибке CRDT — fallback на threeWayMerge;
 * - base есть, правки пересекаются: threeWayMerge → 'conflict' с маркерами;
 * - base нет: 'no-base' (нужен выбор пользователя, как раньше).
 */
export function mergeSyncContents(input: SyncMergeInput): SyncMergeOutcome {
  if (input.base === undefined || input.base === null) {
    return { status: 'no-base', text: input.local, conflicts: [], clean: false };
  }
  try {
    if (!hasConcurrentOverlap(input.base, input.local, input.remote)) {
      const merged = crdtMergeText(input.base, input.local, input.remote);
      return { status: 'merged', text: merged.text, conflicts: [], clean: true };
    }
  } catch {
    // Ошибка CRDT-слоя — откатываемся на прежний threeWayMerge.
  }
  const res = threeWayMerge(input.base, input.local, input.remote);
  if (res.clean) {
    return { status: 'merged', text: res.text, conflicts: [], clean: true };
  }
  return { status: 'conflict', text: res.text, conflicts: res.conflicts, clean: false };
}
