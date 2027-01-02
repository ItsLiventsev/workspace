import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_BASE_CHARS,
  MAX_BASES_TOTAL_CHARS,
  SYNC_BASE_KEY,
  loadSyncBases,
  mergeSyncContents,
  pruneSyncBases,
  saveSyncBases,
  setSyncBase,
  type SyncBases,
} from './syncMerge';

let store: Map<string, string>;
let quota: number | null;
let failAllWrites: boolean;
let failReads: boolean;

function fakeStorage(): Storage {
  return {
    getItem: (k: string) => {
      if (failReads) throw new Error('storage denied');
      return store.has(k) ? (store.get(k) as string) : null;
    },
    setItem: (k: string, v: string) => {
      if (failAllWrites) throw new Error('quota');
      if (quota !== null && String(v).length > quota) throw new Error('QuotaExceededError');
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

beforeEach(() => {
  store = new Map();
  quota = null;
  failAllWrites = false;
  failReads = false;
  vi.stubGlobal('localStorage', fakeStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('syncMerge: loadSyncBases', () => {
  it('без записи или с битым JSON возвращает пустой объект', () => {
    expect(loadSyncBases()).toEqual({});
    for (const raw of ['{bad', '', 'null', '42', '"str"', 'true', '[]']) {
      store.set(SYNC_BASE_KEY, raw);
      expect(loadSyncBases(), raw).toEqual({});
    }
  });

  it('оставляет только строковые значения', () => {
    store.set(
      SYNC_BASE_KEY,
      JSON.stringify({ a: 'text', b: 2, c: null, d: {}, e: ['x'], f: 'more' }),
    );
    expect(loadSyncBases()).toEqual({ a: 'text', f: 'more' });
  });

  it('ошибка чтения localStorage даёт пустой объект', () => {
    failReads = true;
    expect(loadSyncBases()).toEqual({});
  });
});

describe('syncMerge: setSyncBase', () => {
  it('добавляет снимок и обновляет существующий', () => {
    const bases: SyncBases = {};
    setSyncBase(bases, 'a.md', 'one');
    setSyncBase(bases, 'b.md', 'two');
    expect(bases).toEqual({ 'a.md': 'one', 'b.md': 'two' });

    setSyncBase(bases, 'a.md', 'updated');
    expect(bases).toEqual({ 'a.md': 'updated', 'b.md': 'two' });
  });

  it('обновление снимка переносит ключ в конец очереди (свежесть)', () => {
    const bases: SyncBases = {};
    setSyncBase(bases, 'a.md', 'one');
    setSyncBase(bases, 'b.md', 'two');
    setSyncBase(bases, 'a.md', 'three');
    expect(Object.keys(bases)).toEqual(['b.md', 'a.md']);
  });

  it('слишком большой файл не кэшируется и удаляет старый снимок', () => {
    const bases: SyncBases = {};
    setSyncBase(bases, 'big.md', 'small');
    setSyncBase(bases, 'big.md', 'x'.repeat(MAX_BASE_CHARS + 1));
    expect('big.md' in bases).toBe(false);
    expect(bases).toEqual({});
  });

  it('файл ровно предельного размера сохраняется', () => {
    const bases: SyncBases = {};
    const exact = 'x'.repeat(MAX_BASE_CHARS);
    setSyncBase(bases, 'exact.md', exact);
    expect(bases['exact.md']).toBe(exact);
  });
});

describe('syncMerge: pruneSyncBases', () => {
  it('с keepPaths удаляет пути, которых нет в наборе', () => {
    const bases: SyncBases = { 'a.md': '1', 'b.md': '2', 'c.md': '3' };
    const result = pruneSyncBases(bases, new Set(['a.md', 'c.md']));
    expect(result).toBe(bases);
    expect(result).toEqual({ 'a.md': '1', 'c.md': '3' });
  });

  it('пустой keepPaths очищает все снимки', () => {
    const bases: SyncBases = { 'a.md': '1' };
    expect(pruneSyncBases(bases, new Set())).toEqual({});
  });

  it('без keepPaths не удаляет ключи, если объём в пределах лимита', () => {
    const bases: SyncBases = { 'a.md': '1', 'b.md': '2' };
    expect(pruneSyncBases(bases)).toEqual({ 'a.md': '1', 'b.md': '2' });
  });

  it('суммарный размер ровно в лимит сохраняется', () => {
    const bases: SyncBases = { 'a.md': 'x'.repeat(MAX_BASES_TOTAL_CHARS) };
    expect(pruneSyncBases(bases)).toEqual(bases);
  });

  it('при превышении лимита удаляет самые старые снимки по порядку вставки', () => {
    const bases: SyncBases = {
      'first.md': 'a'.repeat(1_000_000),
      'second.md': 'b'.repeat(1_000_000),
      'third.md': 'c',
    };
    const result = pruneSyncBases(bases);
    expect(Object.keys(result)).toEqual(['second.md', 'third.md']);
    expect(result['first.md']).toBeUndefined();
    expect(result['second.md'].length + result['third.md'].length).toBeLessThanOrEqual(
      MAX_BASES_TOTAL_CHARS,
    );
  });
});

describe('syncMerge: saveSyncBases', () => {
  it('сохраняет снимки в localStorage под ключом SYNC_BASE_KEY', () => {
    saveSyncBases({ 'a.md': 'one', 'b.md': 'two' });
    expect(JSON.parse(store.get(SYNC_BASE_KEY) as string)).toEqual({ 'a.md': 'one', 'b.md': 'two' });
  });

  it('отбрасывает слишком большие и нестроковые записи перед сохранением', () => {
    const bases = {
      ok: 'text',
      big: 'x'.repeat(MAX_BASE_CHARS + 1),
      bad: 123,
    } as unknown as SyncBases;
    saveSyncBases(bases);
    expect(JSON.parse(store.get(SYNC_BASE_KEY) as string)).toEqual({ ok: 'text' });
  });

  it('не мутирует переданный объект', () => {
    const bases: SyncBases = { 'a.md': 'one' };
    saveSyncBases(bases);
    expect(bases).toEqual({ 'a.md': 'one' });

    const basesWithBig: SyncBases = {
      ok: 'text',
      big: 'x'.repeat(MAX_BASE_CHARS + 1),
    };
    saveSyncBases(basesWithBig);
    expect(Object.keys(basesWithBig)).toEqual(['ok', 'big']);
  });

  it('при переполнении квоты отбрасывает самые старые снимки и повторяет запись', () => {
    const a = 'a'.repeat(100);
    const b = 'b'.repeat(100);
    const c = 'c'.repeat(100);
    // Разрешаем объём, достаточный для двух последних снимков, но не для всех трёх.
    quota = JSON.stringify({ b, c }).length;
    saveSyncBases({ a, b, c });
    expect(JSON.parse(store.get(SYNC_BASE_KEY) as string)).toEqual({ b, c });
  });

  it('если запись не удаётся совсем, функция не бросает исключение', () => {
    failAllWrites = true;
    expect(() => saveSyncBases({ 'a.md': 'one' })).not.toThrow();
    expect(store.has(SYNC_BASE_KEY)).toBe(false);
  });
});

describe('syncMerge: mergeSyncContents', () => {
  it('без base возвращает no-base с локальным текстом', () => {
    const outcome = mergeSyncContents({ local: 'local text', remote: 'remote text' });
    expect(outcome).toEqual({
      status: 'no-base',
      text: 'local text',
      conflicts: [],
      clean: false,
    });
    expect(mergeSyncContents({ base: undefined, local: 'L', remote: 'R' }).status).toBe('no-base');
    expect(
      mergeSyncContents({ base: null as unknown as string, local: 'L', remote: 'R' }).status,
    ).toBe('no-base');
  });

  it('пустой base считается существующим снимком', () => {
    const outcome = mergeSyncContents({ base: '', local: 'same', remote: 'same' });
    expect(outcome).toEqual({ status: 'merged', text: 'same', conflicts: [], clean: true });
  });

  it('изменения только на одной стороне сливаются чисто', () => {
    const base = 'line1\nline2\nline3';
    const localChanged = mergeSyncContents({
      base,
      local: 'LINE1\nline2\nline3',
      remote: base,
    });
    expect(localChanged.status).toBe('merged');
    expect(localChanged.clean).toBe(true);
    expect(localChanged.text).toBe('LINE1\nline2\nline3');
    expect(localChanged.conflicts).toEqual([]);

    const remoteChanged = mergeSyncContents({
      base,
      local: base,
      remote: 'line1\nline2\nLINE3',
    });
    expect(remoteChanged.status).toBe('merged');
    expect(remoteChanged.text).toBe('line1\nline2\nLINE3');
  });

  it('разные строки с обеих сторон объединяются без конфликта', () => {
    const outcome = mergeSyncContents({
      base: 'a\nb\nc',
      local: 'A\nb\nc',
      remote: 'a\nb\nC',
    });
    expect(outcome.status).toBe('merged');
    expect(outcome.clean).toBe(true);
    expect(outcome.text).toBe('A\nb\nC');
    expect(outcome.conflicts).toEqual([]);
    expect(outcome.text).not.toContain('<<<<<<<');
  });

  it('одинаковые правки с обеих сторон не считаются конфликтом', () => {
    const outcome = mergeSyncContents({
      base: 'a\nb',
      local: 'a\nsame',
      remote: 'a\nsame',
    });
    expect(outcome.status).toBe('merged');
    expect(outcome.clean).toBe(true);
    expect(outcome.text).toBe('a\nsame');
  });

  it('пересекающиеся правки дают конфликт с маркерами', () => {
    const outcome = mergeSyncContents({
      base: 'a\nb',
      local: 'a\nlocal',
      remote: 'a\nremote',
    });
    expect(outcome.status).toBe('conflict');
    expect(outcome.clean).toBe(false);
    expect(outcome.conflicts).toHaveLength(1);
    expect(outcome.conflicts[0]).toMatchObject({ local: 'local', remote: 'remote' });
    expect(outcome.text).toContain('<<<<<<< local');
    expect(outcome.text).toContain('=======');
    expect(outcome.text).toContain('>>>>>>> remote');
    expect(outcome.text).toContain('local');
    expect(outcome.text).toContain('remote');
  });

  it('без изменений возвращает исходный base', () => {
    const base = 'one\ntwo';
    const outcome = mergeSyncContents({ base, local: base, remote: base });
    expect(outcome).toEqual({ status: 'merged', text: base, conflicts: [], clean: true });
  });

  it('CRDT-слой: непересекающиеся правки в нескольких местах дают merged и корректный текст', () => {
    const base = 'l1\nl2\nl3\nl4\nl5';
    const outcome = mergeSyncContents({
      base,
      local: 'L1\nl2\nl3\nl4\nL5',
      remote: 'l1\nl2\nR3\nl4\nl5',
    });
    expect(outcome.status).toBe('merged');
    expect(outcome.clean).toBe(true);
    expect(outcome.conflicts).toEqual([]);
    expect(outcome.text).toBe('L1\nl2\nR3\nl4\nL5');
    expect(outcome.text).not.toContain('<<<<<<<');
  });

  it('CRDT-слой: непересекающиеся вставка и удаление строк', () => {
    const outcome = mergeSyncContents({
      base: 'a\nb\nc\nd',
      local: 'a\nc\nd',
      remote: 'new\na\nb\nc\nd',
    });
    expect(outcome.status).toBe('merged');
    expect(outcome.text).toBe('new\na\nc\nd');
  });

  it('CRDT-слой: CRLF сохраняется при чистых правках с обеих сторон', () => {
    const outcome = mergeSyncContents({
      base: 'a\r\nb\r\nc',
      local: 'A\r\nb\r\nc',
      remote: 'a\r\nb\r\nC',
    });
    expect(outcome.status).toBe('merged');
    expect(outcome.text).toBe('A\r\nb\r\nC');
  });

  it('пересечение на границе вставки даёт conflict с маркерами', () => {
    const outcome = mergeSyncContents({
      base: 'a\nb\nc',
      local: 'a\nb\nc\nextra',
      remote: 'a\nb\nC',
    });
    expect(outcome.status).toBe('conflict');
    expect(outcome.clean).toBe(false);
    expect(outcome.text).toContain('<<<<<<< local');
    expect(outcome.text).toContain('>>>>>>> remote');
  });
});
