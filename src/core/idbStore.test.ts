import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FILES_STORE_KEY,
  MemoryBackend,
  PAGES_STORE_KEY,
  StorageQuotaError,
  StorageUnavailableError,
  createIdbStore,
  createMemoryStore,
  getJson,
  isQuotaError,
  loadFiles,
  loadPages,
  makeIdbBackend,
  saveFiles,
  savePages,
  setJson,
  type IdbDatabaseLike,
  type IdbFactoryLike,
  type IdbObjectStoreLike,
  type IdbOpenRequestLike,
  type IdbRequestLike,
  type IdbTransactionLike,
} from './idbStore';

/* ------------------------------------------------------------------ */
/* Мок IndexedDB для тестов                                            */
/* ------------------------------------------------------------------ */

interface FakeOptions {
  /** Ошибка открытия базы (onerror). */
  openError?: unknown;
  /** Синхронный выброс из factory.open. */
  throwOnOpen?: unknown;
  /** Ошибка квоты при put. */
  quotaOnPut?: boolean;
}

function makeFakeFactory(opts: FakeOptions = {}): IdbFactoryLike & { data: Map<string, string> } {
  // Общая карта данных для всех имён баз в рамках одной фабрики — удобно для проверок.
  const data = new Map<string, string>();
  const opened = new Set<string>();

  const factory: IdbFactoryLike = {
    open(name: string): IdbOpenRequestLike {
      if (opts.throwOnOpen) throw opts.throwOnOpen;
      const req: IdbOpenRequestLike = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
        result: undefined,
        error: undefined,
      };
      queueMicrotask(() => {
        if (opts.openError) {
          req.error = opts.openError;
          req.onerror?.(opts.openError);
          return;
        }
        const isNew = !opened.has(name);
        opened.add(name);
        const db: IdbDatabaseLike = {
          objectStoreNames: { contains: () => !isNew },
          createObjectStore: () => makeObjectStore(data, opts),
          transaction: (): IdbTransactionLike => {
            let tx: IdbTransactionLike;
            const store = makeObjectStore(data, opts, () => tx);
            tx = {
              objectStore: () => store,
              error: undefined,
              oncomplete: null,
              onerror: null,
              onabort: null,
            };
            return tx;
          },
        };
        req.result = db;
        if (isNew) req.onupgradeneeded?.({});
        req.onsuccess?.({});
      });
      return req;
    },
  };
  return Object.assign(factory, { data });
}

function makeObjectStore(
  data: Map<string, string>,
  opts: FakeOptions,
  getTx?: () => IdbTransactionLike,
): IdbObjectStoreLike {
  const tx = (): IdbTransactionLike | undefined => getTx?.();
  const newReq = <T,>(): IdbRequestLike<T> => ({
    onsuccess: null,
    onerror: null,
    result: undefined,
    error: undefined,
  });

  return {
    get(key: string): IdbRequestLike<unknown> {
      const req = newReq<unknown>();
      queueMicrotask(() => {
        req.result = data.has(key) ? data.get(key) : undefined;
        req.onsuccess?.({});
        tx()?.oncomplete?.({});
      });
      return req;
    },
    put(value: unknown, key: string): IdbRequestLike<unknown> {
      const req = newReq<unknown>();
      queueMicrotask(() => {
        if (opts.quotaOnPut) {
          const err = Object.assign(new Error('quota exceeded'), {
            name: 'QuotaExceededError',
            code: 22,
          });
          req.error = err;
          const t = tx();
          if (t) t.error = err;
          req.onerror?.({});
          t?.onerror?.({});
          t?.onabort?.({});
          return;
        }
        data.set(key, String(value));
        req.result = key;
        req.onsuccess?.({});
        tx()?.oncomplete?.({});
      });
      return req;
    },
    delete(key: string): IdbRequestLike<unknown> {
      const req = newReq<unknown>();
      queueMicrotask(() => {
        data.delete(key);
        req.onsuccess?.({});
        tx()?.oncomplete?.({});
      });
      return req;
    },
    clear(): IdbRequestLike<unknown> {
      const req = newReq<unknown>();
      queueMicrotask(() => {
        data.clear();
        req.onsuccess?.({});
        tx()?.oncomplete?.({});
      });
      return req;
    },
    getAllKeys(): IdbRequestLike<unknown[]> {
      const req = newReq<unknown[]>();
      queueMicrotask(() => {
        req.result = [...data.keys()];
        req.onsuccess?.({});
        tx()?.oncomplete?.({});
      });
      return req;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* Память                                                              */
/* ------------------------------------------------------------------ */

describe('idbStore: MemoryBackend', () => {
  it('set/get/delete/keys/clear работают через Promise', async () => {
    const store = new MemoryBackend();
    expect(store.kind).toBe('memory');
    expect(await store.get('нет')).toBeNull();
    await store.set('b', '2');
    await store.set('a', '1');
    expect(await store.get('a')).toBe('1');
    expect(await store.keys()).toEqual(['a', 'b']);
    await store.delete('a');
    expect(await store.get('a')).toBeNull();
    expect(await store.keys()).toEqual(['b']);
    await store.clear();
    expect(await store.keys()).toEqual([]);
  });

  it('проверяет типы ключа и значения', async () => {
    const store = createMemoryStore();
    await expect(store.set('', 'x')).rejects.toThrow(TypeError);
    await expect(store.get(null as never)).rejects.toThrow(TypeError);
    await expect(store.set('k', 123 as never)).rejects.toThrow(TypeError);
    await expect(store.delete('')).rejects.toThrow(TypeError);
  });
});

/* ------------------------------------------------------------------ */
/* IndexedDB-бэкенд                                                    */
/* ------------------------------------------------------------------ */

describe('idbStore: makeIdbBackend', () => {
  it('выполняет CRUD, сортирует ключи и очищает хранилище', async () => {
    const fake = makeFakeFactory();
    const store = makeIdbBackend(fake, { dbName: 'test-crud' });
    expect(store.kind).toBe('idb');
    expect(await store.get('нет')).toBeNull();
    await store.set('b', 'два');
    await store.set('a', 'один');
    expect(await store.get('a')).toBe('один');
    expect(await store.keys()).toEqual(['a', 'b']);
    await store.delete('a');
    expect(await store.get('a')).toBeNull();
    expect(await store.keys()).toEqual(['b']);
    await store.clear();
    expect(await store.keys()).toEqual([]);
    expect(fake.data.size).toBe(0);
  });

  it('данные сохраняются между экземплярами с одним именем базы', async () => {
    const fake = makeFakeFactory();
    const first = makeIdbBackend(fake, { dbName: 'persist' });
    await first.set('k', 'v');
    const second = makeIdbBackend(fake, { dbName: 'persist' });
    expect(await second.get('k')).toBe('v');
  });

  it('ошибка квоты при записи → StorageQuotaError', async () => {
    const fake = makeFakeFactory({ quotaOnPut: true });
    const store = makeIdbBackend(fake, { dbName: 'quota' });
    await expect(store.set('k', 'v')).rejects.toBeInstanceOf(StorageQuotaError);
    await expect(store.set('k', 'v')).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('ошибка открытия → StorageUnavailableError', async () => {
    const fake = makeFakeFactory({ openError: new Error('запрещено') });
    const store = makeIdbBackend(fake, { dbName: 'broken' });
    await expect(store.get('k')).rejects.toBeInstanceOf(StorageUnavailableError);
  });

  it('синхронный выброс factory.open тоже даёт StorageUnavailableError', async () => {
    const fake = makeFakeFactory({ throwOnOpen: new Error('SecurityError') });
    const store = makeIdbBackend(fake, { dbName: 'sync-throw' });
    await expect(store.set('k', 'v')).rejects.toBeInstanceOf(StorageUnavailableError);
  });

  it('проверяет аргументы makeIdbBackend', () => {
    expect(() => makeIdbBackend(null as never)).toThrow(TypeError);
  });
});

/* ------------------------------------------------------------------ */
/* createIdbStore                                                      */
/* ------------------------------------------------------------------ */

describe('idbStore: createIdbStore и откат на память', () => {
  it('без IndexedDB (factory=null) работает как память', async () => {
    const store = createIdbStore('no-idb', null);
    expect(store.kind).toBe('memory');
    expect(store.fallbackReason).toBeTruthy();
    await store.set('a', '1');
    expect(await store.get('a')).toBe('1');
    expect(await store.keys()).toEqual(['a']);
  });

  it('при отсутствии globalThis.indexedDB выбирает память', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const store = createIdbStore('absent');
    expect(store.kind).toBe('memory');
    await store.set('x', 'y');
    expect(await store.get('x')).toBe('y');
  });

  it('использует IndexedDB, если фабрика доступна', async () => {
    const fake = makeFakeFactory();
    const store = createIdbStore('notes', fake);
    expect(store.kind).toBe('idb');
    expect(store.fallbackReason).toBeNull();
    await store.set('b', '2');
    await store.set('a', '1');
    expect(await store.get('a')).toBe('1');
    expect(await store.keys()).toEqual(['a', 'b']);
    expect(fake.data.get('a')).toBe('1');
    await store.clear();
    expect(await store.keys()).toEqual([]);
  });

  it('берёт globalThis.indexedDB автоматически', async () => {
    const fake = makeFakeFactory();
    vi.stubGlobal('indexedDB', fake);
    const store = createIdbStore('auto-global');
    expect(store.kind).toBe('idb');
    await store.set('k', 'v');
    expect(await store.get('k')).toBe('v');
  });

  it('при ошибке открытия откатывается на память и выполняет операцию', async () => {
    const fake = makeFakeFactory({ openError: new Error('заблокировано') });
    const store = createIdbStore('fallback-open', fake);
    expect(store.kind).toBe('idb');
    await store.set('k', 'v');
    expect(store.kind).toBe('memory');
    expect(store.fallbackReason).toContain('недоступна');
    expect(await store.get('k')).toBe('v');
    expect(await store.keys()).toEqual(['k']);
  });

  it('при синхронном выбросе открытия тоже откатывается на память', async () => {
    const fake = makeFakeFactory({ throwOnOpen: new Error('SecurityError') });
    const store = createIdbStore('fallback-throw', fake);
    await store.set('x', '1');
    expect(store.kind).toBe('memory');
    expect(await store.get('x')).toBe('1');
  });

  it('ошибка квоты не приводит к молчаливому откату — пробрасывается StorageQuotaError', async () => {
    const fake = makeFakeFactory({ quotaOnPut: true });
    const store = createIdbStore('quota-store', fake);
    await expect(store.set('k', 'v')).rejects.toBeInstanceOf(StorageQuotaError);
    expect(store.kind).toBe('idb');
    expect(store.fallbackReason).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* JSON и pages/files                                                  */
/* ------------------------------------------------------------------ */

describe('idbStore: JSON-сериализация pages/files', () => {
  it('getJson/setJson сохраняют и читают объекты, битый JSON → fallback', async () => {
    const store = createMemoryStore();
    await setJson(store, 'obj', { a: 1, list: [true, 'x'] });
    expect(await store.get('obj')).toBe('{"a":1,"list":[true,"x"]}');
    expect(await getJson(store, 'obj', null)).toEqual({ a: 1, list: [true, 'x'] });
    expect(await getJson(store, 'missing', { def: true })).toEqual({ def: true });
    await store.set('broken', '{не json');
    expect(await getJson(store, 'broken', 'fallback')).toBe('fallback');
    await expect(setJson(store, 'undef', undefined)).rejects.toThrow(TypeError);
  });

  it('savePages/loadPages сохраняют pages как JSON и фильтруют битые записи', async () => {
    const store = createMemoryStore();
    const pages = [
      { fileName: 'План.md', md: '---\ntitle: "План"\n---\n\n# План\n' },
      { fileName: 'Идеи.md', md: '# Идеи' },
    ];
    await savePages(store, pages);
    const raw = await store.get(PAGES_STORE_KEY);
    expect(raw).toBe(JSON.stringify(pages));
    expect(await loadPages(store)).toEqual(pages);

    // Повреждённые/неполные записи пропускаются.
    await store.set(
      PAGES_STORE_KEY,
      JSON.stringify([
        { fileName: 'ok.md', md: '# ok' },
        { fileName: 123, md: 'x' },
        null,
        { fileName: 'no-md.md' },
      ]),
    );
    expect(await loadPages(store)).toEqual([{ fileName: 'ok.md', md: '# ok' }]);

    await store.set(PAGES_STORE_KEY, '{битый');
    expect(await loadPages(store)).toEqual([]);
    await store.set(PAGES_STORE_KEY, JSON.stringify({ not: 'array' }));
    expect(await loadPages(store)).toEqual([]);
    expect(await loadPages(createMemoryStore())).toEqual([]);
  });

  it('saveFiles/loadFiles сохраняют файлы как JSON и фильтруют нестроковые значения', async () => {
    const store = createMemoryStore();
    await saveFiles(store, { 'sketches/a.json': '{"x":1}', 'pages/b.md': '# B', bad: 5 as never });
    expect(await store.get(FILES_STORE_KEY)).toBe(
      JSON.stringify({ 'sketches/a.json': '{"x":1}', 'pages/b.md': '# B' }),
    );
    expect(await loadFiles(store)).toEqual({
      'sketches/a.json': '{"x":1}',
      'pages/b.md': '# B',
    });

    await store.set(FILES_STORE_KEY, JSON.stringify({ a: '1', b: 2, c: null }));
    expect(await loadFiles(store)).toEqual({ a: '1' });
    await store.set(FILES_STORE_KEY, '[]');
    expect(await loadFiles(store)).toEqual({});
    expect(await loadFiles(createMemoryStore())).toEqual({});
  });

  it('pages/files работают поверх IndexedDB-бэкенда', async () => {
    const fake = makeFakeFactory();
    const store = makeIdbBackend(fake, { dbName: 'json-idb' });
    await savePages(store, [{ fileName: 'Встреча.md', md: '# Встреча' }]);
    await saveFiles(store, { 'sketches/1.json': '{"shapes":[]}' });
    expect(await loadPages(store)).toEqual([{ fileName: 'Встреча.md', md: '# Встреча' }]);
    expect(await loadFiles(store)).toEqual({ 'sketches/1.json': '{"shapes":[]}' });
  });

  it('isQuotaError распознаёт типовые ошибки квоты', () => {
    expect(isQuotaError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError(new Error('quota exceeded'))).toBe(true);
    expect(isQuotaError(new Error('другое'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });
});
