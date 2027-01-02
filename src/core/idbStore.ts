import { tr } from './i18n';
/**
 * Абстракция асинхронного хранилища (AsyncStore) поверх IndexedDB с откатом
 * на in-memory Map. Совместима по духу с Store из store.ts: методы возвращают
 * Promise, значения — строки (pages/files сохраняются как JSON).
 *
 * Внешних зависимостей нет; для тестов предусмотрен makeIdbBackend(fakeIDB).
 */

/* ------------------------------------------------------------------ */
/* Ошибки                                                              */
/* ------------------------------------------------------------------ */

/** Превышена квота хранилища (QuotaExceededError и аналоги). */
export class StorageQuotaError extends Error {
  readonly code = 'QUOTA_EXCEEDED';
  readonly original?: unknown;

  constructor(message = tr("Превышена квота хранилища"), original?: unknown) {
    super(message);
    this.name = 'StorageQuotaError';
    this.original = original;
  }
}

/** IndexedDB недоступна или не открылась (можно откатиться на память). */
export class StorageUnavailableError extends Error {
  readonly code = 'UNAVAILABLE';
  readonly original?: unknown;

  constructor(message = tr("IndexedDB недоступна"), original?: unknown) {
    super(message);
    this.name = 'StorageUnavailableError';
    this.original = original;
  }
}

/** Распознаёт ошибку квоты по name/code/message. */
export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown };
  if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (e.code === 22 || e.code === 1014) return true;
  return typeof e.message === 'string' && /quota/i.test(e.message);
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return tr("неизвестная ошибка");
}

function mapOpenError(err: unknown, dbName: string): StorageQuotaError | StorageUnavailableError {
  if (err instanceof StorageQuotaError || err instanceof StorageUnavailableError) return err;
  if (isQuotaError(err)) return new StorageQuotaError(tr("IndexedDB «{0}»: превышена квота", dbName), err);
  return new StorageUnavailableError(tr("IndexedDB «{0}» недоступна: {1}", dbName, errorMessage(err)), err);
}

/* ------------------------------------------------------------------ */
/* Минимальные структурные типы IndexedDB (для подмены в тестах)       */
/* ------------------------------------------------------------------ */

export interface IdbRequestLike<T = unknown> {
  result?: T;
  error?: unknown;
  onsuccess: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface IdbOpenRequestLike extends IdbRequestLike<IdbDatabaseLike> {
  onupgradeneeded: ((event: unknown) => void) | null;
  onblocked: ((event: unknown) => void) | null;
}

export interface IdbObjectStoreLike {
  get(key: string): IdbRequestLike<unknown>;
  put(value: unknown, key: string): IdbRequestLike<unknown>;
  delete(key: string): IdbRequestLike<unknown>;
  clear(): IdbRequestLike<unknown>;
  getAllKeys(): IdbRequestLike<unknown[]>;
}

export interface IdbTransactionLike {
  objectStore(name: string): IdbObjectStoreLike;
  error?: unknown;
  oncomplete: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onabort: ((event: unknown) => void) | null;
}

export interface IdbDatabaseLike {
  objectStoreNames?: { contains(name: string): boolean };
  createObjectStore(name: string): IdbObjectStoreLike;
  transaction(storeNames: string | string[], mode?: 'readonly' | 'readwrite'): IdbTransactionLike;
  close?(): void;
}

export interface IdbFactoryLike {
  open(name: string, version?: number): IdbOpenRequestLike;
}

/* ------------------------------------------------------------------ */
/* Интерфейс хранилища                                                 */
/* ------------------------------------------------------------------ */

export interface AsyncStore {
  readonly kind: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Все ключи (отсортированы). */
  keys(): Promise<string[]>;
  clear(): Promise<void>;
}

export type AsyncBackend = AsyncStore;

function checkKey(key: unknown): string {
  if (typeof key !== 'string' || key === '') {
    throw new TypeError(tr("Ключ хранилища должен быть непустой строкой"));
  }
  return key;
}

function checkValue(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TypeError(tr("Значение хранилища должно быть строкой (для объектов используйте setJson)"));
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Память                                                              */
/* ------------------------------------------------------------------ */

export class MemoryBackend implements AsyncStore {
  readonly kind = 'memory';
  private readonly map = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    const k = checkKey(key);
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }

  async set(key: string, value: string): Promise<void> {
    this.map.set(checkKey(key), checkValue(value));
  }

  async delete(key: string): Promise<void> {
    this.map.delete(checkKey(key));
  }

  async keys(): Promise<string[]> {
    return [...this.map.keys()].sort();
  }

  async clear(): Promise<void> {
    this.map.clear();
  }
}

export function createMemoryStore(): AsyncStore {
  return new MemoryBackend();
}

/* ------------------------------------------------------------------ */
/* IndexedDB-бэкенд                                                    */
/* ------------------------------------------------------------------ */

export interface IdbBackendOptions {
  dbName?: string;
  storeName?: string;
  version?: number;
}

const DEFAULT_DB_NAME = 'itsnotes';
const DEFAULT_STORE_NAME = 'kv';
const DEFAULT_VERSION = 1;

function isUnavailableLike(err: unknown): boolean {
  if (err instanceof StorageUnavailableError) return true;
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return (
    name === 'InvalidStateError' ||
    name === 'NotFoundError' ||
    name === 'VersionError' ||
    name === 'UnknownError' ||
    name === 'SecurityError'
  );
}

class IdbBackend implements AsyncStore {
  readonly kind = 'idb';
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly version: number;
  private dbPromise: Promise<IdbDatabaseLike> | null = null;

  constructor(
    private readonly factory: IdbFactoryLike,
    opts: IdbBackendOptions = {},
  ) {
    this.dbName = (opts.dbName ?? DEFAULT_DB_NAME).trim() || DEFAULT_DB_NAME;
    this.storeName = (opts.storeName ?? DEFAULT_STORE_NAME).trim() || DEFAULT_STORE_NAME;
    this.version = opts.version ?? DEFAULT_VERSION;
  }

  private openDb(): Promise<IdbDatabaseLike> {
    if (this.dbPromise) return this.dbPromise;
    const factory = this.factory;
    const storeName = this.storeName;
    const dbName = this.dbName;
    const version = this.version;

    const promise = new Promise<IdbDatabaseLike>((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(mapOpenError(err, dbName));
      };

      let req: IdbOpenRequestLike;
      try {
        req = factory.open(dbName, version);
      } catch (err) {
        fail(err);
        return;
      }

      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db) return;
          const exists =
            db.objectStoreNames && typeof db.objectStoreNames.contains === 'function'
              ? db.objectStoreNames.contains(storeName)
              : false;
          if (!exists) db.createObjectStore(storeName);
        } catch (err) {
          fail(err);
        }
      };
      req.onsuccess = () => {
        if (settled) return;
        settled = true;
        if (!req.result) {
          reject(new StorageUnavailableError(tr("IndexedDB «{0}» не вернула базу", dbName)));
          return;
        }
        resolve(req.result);
      };
      req.onerror = () => fail(req.error ?? new Error(tr("ошибка открытия")));
      req.onblocked = () => fail(new Error(tr("открытие заблокировано")));
    });

    this.dbPromise = promise;
    // Не кэшируем неудачное открытие: следующий вызов попробует снова.
    void promise.catch(() => {
      if (this.dbPromise === promise) this.dbPromise = null;
    });
    return promise;
  }

  private async runRequest<T>(
    mode: 'readonly' | 'readwrite',
    makeRequest: (store: IdbObjectStoreLike) => IdbRequestLike<T>,
  ): Promise<T> {
    const db = await this.openDb();
    return new Promise<T>((resolve, reject) => {
      let tx: IdbTransactionLike;
      let req: IdbRequestLike<T>;
      try {
        tx = db.transaction(this.storeName, mode);
        const store = tx.objectStore(this.storeName);
        req = makeRequest(store);
      } catch (err) {
        if (isQuotaError(err)) reject(new StorageQuotaError(tr("Превышена квота хранилища"), err));
        else if (isUnavailableLike(err)) reject(new StorageUnavailableError(errorMessage(err), err));
        else reject(err instanceof Error ? err : new Error(errorMessage(err)));
        return;
      }

      let settled = false;
      const succeed = (value: T) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        if (err instanceof StorageQuotaError || err instanceof StorageUnavailableError) {
          reject(err);
        } else if (isQuotaError(err)) {
          reject(new StorageQuotaError(tr("Превышена квота хранилища"), err));
        } else if (isUnavailableLike(err)) {
          reject(new StorageUnavailableError(errorMessage(err), err));
        } else {
          reject(err instanceof Error ? err : new Error(errorMessage(err)));
        }
      };

      req.onerror = () => fail(req.error ?? tx.error ?? new Error(tr("Ошибка запроса IndexedDB")));
      tx.onerror = () => fail(tx.error ?? req.error ?? new Error(tr("Ошибка транзакции IndexedDB")));
      tx.onabort = () => fail(tx.error ?? req.error ?? new Error(tr("Транзакция IndexedDB прервана")));

      if (mode === 'readwrite') {
        // Для записи ждём завершения транзакции: квота может проявиться только на commit.
        req.onsuccess = () => {
          /* результат будет по oncomplete */
        };
        tx.oncomplete = () => succeed(req.result as T);
      } else {
        req.onsuccess = () => succeed(req.result as T);
        tx.oncomplete = () => {
          if (!settled) succeed(req.result as T);
        };
      }
    });
  }

  async get(key: string): Promise<string | null> {
    const k = checkKey(key);
    const raw = await this.runRequest<unknown>('readonly', (s) => s.get(k));
    if (raw === null || raw === undefined) return null;
    return typeof raw === 'string' ? raw : String(raw);
  }

  async set(key: string, value: string): Promise<void> {
    const k = checkKey(key);
    const v = checkValue(value);
    await this.runRequest<unknown>('readwrite', (s) => s.put(v, k));
  }

  async delete(key: string): Promise<void> {
    const k = checkKey(key);
    await this.runRequest<unknown>('readwrite', (s) => s.delete(k));
  }

  async keys(): Promise<string[]> {
    const raw = await this.runRequest<unknown>('readonly', (s) => s.getAllKeys());
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((k): k is string => typeof k === 'string')
      .sort();
  }

  async clear(): Promise<void> {
    await this.runRequest<unknown>('readwrite', (s) => s.clear());
  }
}

/** Создаёт IndexedDB-бэкенд поверх переданной фабрики (в тестах — мок). */
export function makeIdbBackend(factory: IdbFactoryLike, opts: IdbBackendOptions = {}): AsyncStore {
  if (!factory || typeof factory.open !== 'function') {
    throw new TypeError(tr("makeIdbBackend: требуются объект с методом open(name, version)"));
  }
  return new IdbBackend(factory, opts);
}

/* ------------------------------------------------------------------ */
/* createIdbStore: IndexedDB или память                                */
/* ------------------------------------------------------------------ */

function detectIndexedDb(): IdbFactoryLike | null {
  try {
    const g = globalThis as { indexedDB?: unknown };
    const f = g.indexedDB;
    if (f && typeof (f as { open?: unknown }).open === 'function') return f as IdbFactoryLike;
  } catch {
    /* доступ к indexedDB запрещён (приватный режим и т.п.) */
  }
  return null;
}

export class IdbStore implements AsyncStore {
  private readonly memory = new MemoryBackend();
  private readonly idb: IdbBackend | null;
  private memoryActive: boolean;
  private reason: string | null = null;

  constructor(dbName: string = DEFAULT_DB_NAME, factory?: IdbFactoryLike | null) {
    const name = (dbName || DEFAULT_DB_NAME).trim() || DEFAULT_DB_NAME;
    const resolved = factory === undefined ? detectIndexedDb() : factory;
    if (!resolved) {
      this.idb = null;
      this.memoryActive = true;
      this.reason = tr("IndexedDB недоступна в этом окружении");
    } else {
      this.idb = new IdbBackend(resolved, { dbName: name });
      this.memoryActive = false;
    }
  }

  /** Текущий режим: 'memory' после отката или при отсутствии IndexedDB. */
  get kind(): string {
    return this.memoryActive || !this.idb ? 'memory' : 'idb';
  }

  /** Причина отката на память (или null). */
  get fallbackReason(): string | null {
    return this.memoryActive ? this.reason : null;
  }

  private async exec<T>(op: (backend: AsyncStore) => Promise<T>): Promise<T> {
    if (this.memoryActive || !this.idb) return op(this.memory);
    try {
      return await op(this.idb);
    } catch (err) {
      if (err instanceof StorageQuotaError) throw err;
      if (err instanceof StorageUnavailableError) {
        // IndexedDB не открылась/сломалась — переключаемся на память и повторяем операцию.
        this.memoryActive = true;
        this.reason = err.message;
        return op(this.memory);
      }
      throw err;
    }
  }

  get(key: string): Promise<string | null> {
    return this.exec((b) => b.get(key));
  }

  set(key: string, value: string): Promise<void> {
    return this.exec((b) => b.set(key, value));
  }

  delete(key: string): Promise<void> {
    return this.exec((b) => b.delete(key));
  }

  keys(): Promise<string[]> {
    return this.exec((b) => b.keys());
  }

  clear(): Promise<void> {
    return this.exec((b) => b.clear());
  }
}

/**
 * Создаёт хранилище: IndexedDB (если доступна фабрика) с откатом на in-memory Map.
 * @param dbName имя базы (по умолчанию 'itsnotes')
 * @param factory фабрика IndexedDB; undefined — взять globalThis.indexedDB, null — только память
 */
export function createIdbStore(
  dbName: string = DEFAULT_DB_NAME,
  factory?: IdbFactoryLike | null,
): IdbStore {
  return new IdbStore(dbName, factory);
}

/* ------------------------------------------------------------------ */
/* JSON-хелперы и сохранение pages/files                               */
/* ------------------------------------------------------------------ */

/** Читает JSON-значение; при отсутствии или битом JSON возвращает fallback. */
export async function getJson<T>(store: AsyncStore, key: string, fallback: T): Promise<T> {
  const raw = await store.get(key);
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Сериализует значение в JSON и сохраняет строкой. */
export async function setJson(store: AsyncStore, key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  if (raw === undefined) throw new TypeError(tr("Значение не сериализуется в JSON"));
  await store.set(key, raw);
}

/** Запись страницы в хранилище (аналог StoredPage из store.ts). */
export interface PageRecord {
  fileName: string;
  md: string;
}

export const PAGES_STORE_KEY = 'itsnotes.pages';
export const FILES_STORE_KEY = 'itsnotes.files';

/** Сохраняет массив страниц как JSON (pages/*.md-содержимое). */
export async function savePages(
  store: AsyncStore,
  pages: readonly PageRecord[],
  key: string = PAGES_STORE_KEY,
): Promise<void> {
  const clean: PageRecord[] = [];
  for (const p of pages) {
    if (!p || typeof p.fileName !== 'string' || typeof p.md !== 'string') continue;
    clean.push({ fileName: p.fileName, md: p.md });
  }
  await setJson(store, key, clean);
}

/** Загружает страницы из JSON; битые записи пропускаются. */
export async function loadPages(
  store: AsyncStore,
  key: string = PAGES_STORE_KEY,
): Promise<PageRecord[]> {
  const raw = await getJson<unknown>(store, key, []);
  if (!Array.isArray(raw)) return [];
  const out: PageRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { fileName?: unknown; md?: unknown };
    if (typeof rec.fileName === 'string' && typeof rec.md === 'string') {
      out.push({ fileName: rec.fileName, md: rec.md });
    }
  }
  return out;
}

/** Сохраняет файлы сторежки (sketches/*.json и пр.) как JSON-объект. */
export async function saveFiles(
  store: AsyncStore,
  files: Readonly<Record<string, string>>,
  key: string = FILES_STORE_KEY,
): Promise<void> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(files)) {
    if (typeof v === 'string') clean[k] = v;
  }
  await setJson(store, key, clean);
}

/** Загружает файлы сторежки из JSON; нестроковые значения пропускаются. */
export async function loadFiles(
  store: AsyncStore,
  key: string = FILES_STORE_KEY,
): Promise<Record<string, string>> {
  const raw = await getJson<unknown>(store, key, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}
