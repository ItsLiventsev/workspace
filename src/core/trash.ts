import { tr } from './i18n';
import type { Page } from './types';
import { parsePage } from './md';

/**
 * P1-06: корзина и бэкапы.
 *
 * Модуль даёт чистые функции для «мягкого» удаления страниц (запись в корзину),
 * восстановления, фильтрации, чистки по возрасту и построения манифеста бэкапов
 * с ротацией (keep N + maxAge). Все функции не мутируют входные данные:
 * наружу возвращаются новые объекты и массивы.
 */

/** Версия формата записи корзины (входит в payload и в сериализованный файл). */
export const TRASH_VERSION = 1;

/** Срок хранения корзины по умолчанию — 30 суток. */
export const DEFAULT_TRASH_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Сколько последних бэкапов хранить по умолчанию. */
export const DEFAULT_BACKUP_KEEP = 10;

/** Имя файла манифеста бэкапов по умолчанию. */
export const DEFAULT_MANIFEST_NAME = 'backup-manifest.json';

/** Запись корзины: удалённая страница целиком в payload. */
export interface TrashEntry {
  /** Уникальный идентификатор записи (детерминирован по page.id и времени удаления). */
  id: string;
  /** Стабильный ключ страницы: имя .md-файла или id страницы. */
  pageKey: string;
  /** Заголовок страницы на момент удаления (для списка корзины). */
  title: string;
  /** Момент удаления, ISO 8601. */
  deletedAt: string;
  /** Сериализованное содержимое страницы (JSON-конверт `{ v, page }`). */
  payload: string;
}

type DateInput = Date | string | number;

/** Приводит дату к ISO 8601; бросает ошибку на некорректное значение. */
export function toIsoDate(now: DateInput = new Date()): string {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) throw new Error(tr("Некорректная дата"));
  return d.toISOString();
}

function toMillis(now: DateInput): number {
  const d = now instanceof Date ? now : new Date(now);
  const t = d.getTime();
  if (!Number.isFinite(t)) throw new Error(tr("Некорректная дата"));
  return t;
}

/**
 * «Мягко» удаляет страницу: создаёт запись корзины с полной копией страницы.
 * Страница в payload сохраняется как JSON-конверт, поэтому восстановление
 * не теряет ни id, ни fileName, ни комментарии/свойства.
 */
export function softDelete(page: Page, now: DateInput = new Date()): TrashEntry {
  if (!page || typeof page !== 'object') throw new Error(tr("Нужна страница для удаления"));
  const deletedAt = toIsoDate(now);
  const pageKey = (page.fileName ?? '').trim() || page.id;
  const baseId = page.id || pageKey;
  return {
    id: `t_${baseId}_${Date.parse(deletedAt).toString(36)}`,
    pageKey,
    title: page.title ?? '',
    deletedAt,
    payload: JSON.stringify({ v: TRASH_VERSION, page }),
  };
}

/**
 * Восстанавливает страницу из записи корзины.
 * Поддерживает текущий JSON-конверт и (как резерв) markdown-пейлоад `serializePage`.
 * Возвращает глубокую копию, не связанную с записью.
 */
export function restore(entry: TrashEntry): Page {
  if (!entry || typeof entry.payload !== 'string' || !entry.payload) {
    throw new Error(tr("Повреждённая запись корзины"));
  }
  let page: Page | null = null;
  try {
    const data = JSON.parse(entry.payload) as unknown;
    const candidate =
      data && typeof data === 'object' && 'page' in data
        ? (data as { page: unknown }).page
        : data;
    if (
      candidate &&
      typeof candidate === 'object' &&
      Array.isArray((candidate as Page).blocks)
    ) {
      page = candidate as Page;
    }
  } catch {
    page = null;
  }
  if (!page) {
    // Похоже на JSON, но это не конверт со страницей, — считаем запись повреждённой.
    const trimmed = entry.payload.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      throw new Error(tr("Повреждённая запись корзины"));
    }
    // Резерв: старый/ручной markdown-пейлоад.
    try {
      const parsed = parsePage(entry.payload, entry.pageKey);
      page = {
        ...parsed,
        ...(entry.pageKey && /\.md$/i.test(entry.pageKey) ? { fileName: entry.pageKey } : {}),
      };
    } catch {
      throw new Error(tr("Повреждённая запись корзины"));
    }
  }
  return JSON.parse(JSON.stringify(page)) as Page;
}

/** Параметры просмотра корзины. */
export interface ListTrashOptions {
  /** Только записи этой страницы (pageKey). */
  pageKey?: string;
  /** Поиск по заголовку и ключу страницы (без учёта регистра). */
  query?: string;
  /** Порядок: `newest` (по умолчанию) — сначала свежие, `oldest` — наоборот. */
  sort?: 'newest' | 'oldest';
}

/**
 * Возвращает отфильтрованный и отсортированный список корзины.
 * Вход не изменяется: элементы копируются, сортируется новый массив.
 */
export function listTrash(
  entries: TrashEntry[] | null | undefined,
  opts: ListTrashOptions = {},
): TrashEntry[] {
  const query = (opts.query ?? '').trim().toLowerCase();
  const out = (entries ?? [])
    .filter((e): e is TrashEntry => !!e && typeof e === 'object')
    .filter((e) => !opts.pageKey || e.pageKey === opts.pageKey)
    .filter((e) => {
      if (!query) return true;
      const title = (e.title ?? '').toLowerCase();
      const key = (e.pageKey ?? '').toLowerCase();
      return title.includes(query) || key.includes(query);
    })
    .map((e) => ({ ...e }));
  const dir = opts.sort === 'oldest' ? 1 : -1;
  out.sort((a, b) => {
    const ta = Date.parse(a.deletedAt);
    const tb = Date.parse(b.deletedAt);
    const da = Number.isFinite(ta) ? ta : 0;
    const db = Number.isFinite(tb) ? tb : 0;
    const diff = (da - db) * dir;
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
  return out;
}

/**
 * Оставляет записи корзины не старше `maxAgeMs` относительно `now`.
 * Записи старше порога и записи с битой датой отбрасываются; возвращается
 * новый массив (вход не мутирует). Граница `age === maxAgeMs` ещё сохраняется.
 */
export function purgeOlderThan(
  entries: TrashEntry[] | null | undefined,
  now: DateInput = new Date(),
  maxAgeMs: number = DEFAULT_TRASH_MAX_AGE_MS,
): TrashEntry[] {
  const nowMs = toMillis(now);
  const age = Number(maxAgeMs);
  if (!Number.isFinite(age) || age < 0) throw new Error(tr("Некорректный срок хранения"));
  const cutoff = nowMs - age;
  return (entries ?? [])
    .filter((e): e is TrashEntry => !!e && typeof e === 'object')
    .filter((e) => {
      const t = Date.parse(e.deletedAt);
      return Number.isFinite(t) && t >= cutoff;
    })
    .map((e) => ({ ...e }));
}

// ——— Бэкапы и манифест ———

/** Файл бэкапа в манифесте. */
export interface BackupFile {
  /** Имя файла бэкапа (например, `backup-2025-01-01.zip`). */
  name: string;
  /** Момент создания, ISO 8601. */
  createdAt: string;
  /** Размер в байтах, если известен. */
  size?: number;
}

/** Значение файла при передаче бэкапов словарём `{ имя: дата | описание }`. */
export type BackupFileValue =
  | string
  | number
  | Date
  | { createdAt?: DateInput; deletedAt?: DateInput; size?: number };

/** Элемент входного списка бэкапов (или запись корзины как источник даты). */
export interface BackupSourceItem {
  name?: string;
  id?: string;
  pageKey?: string;
  createdAt?: DateInput;
  deletedAt?: DateInput;
  size?: number;
}

/** Вход для манифеста: список файлов/записей или словарь `{ имя: значение }`. */
export type BackupInput = BackupSourceItem[] | Record<string, BackupFileValue>;

/** Параметры ротации бэкапов. */
export interface BackupManifestOptions {
  /** Сколько последних бэкапов оставить (по умолчанию 10). */
  keep?: number;
  /** Максимальный возраст бэкапа в мс; null/undefined — без ограничения по возрасту. */
  maxAgeMs?: number | null;
  /** Имя файла манифеста (по умолчанию `backup-manifest.json`). */
  manifestName?: string;
}

/** Манифест бэкапов после ротации. */
export interface BackupManifest {
  version: 1;
  /** Момент построения манифеста, ISO 8601. */
  createdAt: string;
  /** Сколько последних бэкапов разрешено хранить. */
  keep: number;
  /** Максимальный возраст в мс или null (без ограничения). */
  maxAgeMs: number | null;
  manifestName: string;
  /** Оставленные бэкапы, сначала новые. */
  kept: BackupFile[];
  /** Выбывшие по ротации (старые/сверх лимита), сначала новые. */
  removed: BackupFile[];
  /** Имя самого свежего оставленного бэкапа или null. */
  latest: string | null;
}

function normalizeBackupInput(
  input: BackupInput | null | undefined,
): Array<{ name: string; createdAt: string; size?: number }> {
  const rawItems: Array<{ name: string; date: unknown; size?: number }> = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      if (!item || typeof item !== 'object') continue;
      const name = String(item.name ?? item.id ?? item.pageKey ?? '').trim();
      const date = item.createdAt ?? item.deletedAt;
      rawItems.push({ name, date, ...(item.size !== undefined ? { size: item.size } : {}) });
    }
  } else if (input && typeof input === 'object') {
    for (const [name, value] of Object.entries(input)) {
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        rawItems.push({
          name,
          date: value.createdAt ?? value.deletedAt,
          ...(value.size !== undefined ? { size: value.size } : {}),
        });
      } else {
        rawItems.push({ name, date: value });
      }
    }
  }
  const out: Array<{ name: string; createdAt: string; size?: number }> = [];
  for (const item of rawItems) {
    if (!item.name) continue;
    let iso: string;
    try {
      if (item.date === undefined || item.date === null) continue;
      iso = toIsoDate(item.date as DateInput);
    } catch {
      continue;
    }
    const size =
      typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0
        ? item.size
        : undefined;
    out.push({ name: item.name, createdAt: iso, ...(size !== undefined ? { size } : {}) });
  }
  return out;
}

/**
 * Строит манифест бэкапов с ротацией: оставляет не более `keep` самых свежих
 * файлов и только не старше `maxAgeMs` (если задан). Вход не мутируется.
 * Битые элементы (без имени или с некорректной датой) пропускаются.
 */
export function buildBackupManifest(
  input: BackupInput | null | undefined,
  now: DateInput = new Date(),
  opts: BackupManifestOptions = {},
): BackupManifest {
  const nowMs = toMillis(now);
  const keepRaw = opts.keep === undefined ? DEFAULT_BACKUP_KEEP : Number(opts.keep);
  if (!Number.isFinite(keepRaw) || keepRaw < 0) throw new Error(tr("Некорректный лимит бэкапов keep"));
  const keep = Math.floor(keepRaw);
  let maxAgeMs: number | null = null;
  if (opts.maxAgeMs !== undefined && opts.maxAgeMs !== null) {
    const age = Number(opts.maxAgeMs);
    if (!Number.isFinite(age) || age < 0) throw new Error(tr("Некорректный срок хранения бэкапов"));
    maxAgeMs = age;
  }
  const manifestName = (opts.manifestName ?? '').trim() || DEFAULT_MANIFEST_NAME;

  const normalized = normalizeBackupInput(input).sort((a, b) => {
    const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });

  const kept: BackupFile[] = [];
  const removed: BackupFile[] = [];
  for (const item of normalized) {
    const file: BackupFile = {
      name: item.name,
      createdAt: item.createdAt,
      ...(item.size !== undefined ? { size: item.size } : {}),
    };
    const age = nowMs - Date.parse(item.createdAt);
    const tooOld = maxAgeMs !== null && age > maxAgeMs;
    if (tooOld || kept.length >= keep) removed.push(file);
    else kept.push(file);
  }

  return {
    version: 1,
    createdAt: toIsoDate(nowMs),
    keep,
    maxAgeMs,
    manifestName,
    kept,
    removed,
    latest: kept.length ? kept[0].name : null,
  };
}

// ——— Сериализация ———

/** Сериализует запись корзины в JSON-строку. */
export function serializeTrashEntry(entry: TrashEntry): string {
  if (!entry || typeof entry !== 'object') throw new Error(tr("Некорректная запись корзины"));
  return JSON.stringify(entry);
}

function isValidTrashEntry(value: unknown): value is TrashEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<TrashEntry>;
  return (
    typeof e.id === 'string' &&
    e.id.length > 0 &&
    typeof e.pageKey === 'string' &&
    typeof e.title === 'string' &&
    typeof e.deletedAt === 'string' &&
    Number.isFinite(Date.parse(e.deletedAt)) &&
    typeof e.payload === 'string'
  );
}

/** Разбирает JSON-строку записи корзины; бросает ошибку на повреждённые данные. */
export function parseTrashEntry(json: string): TrashEntry {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(tr("Повреждённая запись корзины"));
  }
  if (!isValidTrashEntry(data)) throw new Error(tr("Повреждённая запись корзины"));
  return {
    id: data.id,
    pageKey: data.pageKey,
    title: data.title,
    deletedAt: data.deletedAt,
    payload: data.payload,
  };
}

/** Сериализует список корзины в JSON. */
export function serializeTrash(entries: TrashEntry[] | null | undefined): string {
  const list = (entries ?? []).filter((e) => !!e && typeof e === 'object');
  return JSON.stringify({ v: TRASH_VERSION, entries: list });
}

/**
 * Разбирает JSON корзины (формат `{ v, entries }` или просто массив записей).
 * Повреждённые элементы пропускаются; если это не массив — ошибка.
 */
export function parseTrash(json: string): TrashEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(tr("Повреждённый файл корзины"));
  }
  const raw = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { entries?: unknown }).entries)
      ? (data as { entries: unknown[] }).entries
      : null;
  if (!raw) throw new Error(tr("Повреждённый файл корзины"));
  const out: TrashEntry[] = [];
  for (const item of raw) {
    if (!isValidTrashEntry(item)) continue;
    out.push({
      id: item.id,
      pageKey: item.pageKey,
      title: item.title,
      deletedAt: item.deletedAt,
      payload: item.payload,
    });
  }
  return out;
}
