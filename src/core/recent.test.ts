import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFrecency, loadRecent, pushRecent, recordVisit } from './recent';

const RECENT_KEY = 'itsnotes.recent';
const FREC_KEY = 'itsnotes.frecency';

let store: Map<string, string>;
let failSetItem: boolean;
let failGetItem: boolean;

function fakeStorage(): Storage {
  return {
    getItem: (k: string) => {
      if (failGetItem) throw new Error('storage denied');
      return store.has(k) ? (store.get(k) as string) : null;
    },
    setItem: (k: string, v: string) => {
      if (failSetItem) throw new Error('quota');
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
  failSetItem = false;
  failGetItem = false;
  vi.stubGlobal('localStorage', fakeStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('recent: loadRecent', () => {
  it('без записи и при пустом значении возвращает пустой список', () => {
    expect(loadRecent()).toEqual([]);
    store.set(RECENT_KEY, '');
    expect(loadRecent()).toEqual([]);
  });

  it('битый JSON и не-массив дают пустой список', () => {
    for (const raw of ['{bad', '{"a":1}', '42', '"text"', 'null', 'true']) {
      store.set(RECENT_KEY, raw);
      expect(loadRecent(), raw).toEqual([]);
    }
  });

  it('отфильтровывает нестроковые элементы массива', () => {
    store.set(RECENT_KEY, JSON.stringify(['a', 1, null, 'b', { x: 1 }, true, ['c']]));
    expect(loadRecent()).toEqual(['a', 'b']);
  });

  it('сохраняет порядок валидного списка', () => {
    store.set(RECENT_KEY, JSON.stringify(['c', 'a', 'b']));
    expect(loadRecent()).toEqual(['c', 'a', 'b']);
  });

  it('ошибка чтения localStorage не роняет функцию', () => {
    failGetItem = true;
    expect(loadRecent()).toEqual([]);
  });
});

describe('recent: pushRecent', () => {
  it('добавляет id в начало и сохраняет в localStorage', () => {
    expect(pushRecent('p1')).toEqual(['p1']);
    expect(JSON.parse(store.get(RECENT_KEY) as string)).toEqual(['p1']);
  });

  it('перемещает повторно открытый id в начало без дубликатов', () => {
    pushRecent('a');
    pushRecent('b');
    pushRecent('c');
    expect(pushRecent('a')).toEqual(['a', 'c', 'b']);
    expect(JSON.parse(store.get(RECENT_KEY) as string)).toEqual(['a', 'c', 'b']);
  });

  it('ограничивает список восемью последними элементами', () => {
    for (let i = 0; i < 12; i += 1) pushRecent(`p${i}`);
    const list = loadRecent();
    expect(list).toHaveLength(8);
    expect(list).toEqual(['p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p5', 'p4']);
  });

  it('при ошибке записи возвращает новый список и не бросает исключение', () => {
    failSetItem = true;
    expect(() => pushRecent('x')).not.toThrow();
    expect(pushRecent('x')).toEqual(['x']);
  });

  it('повреждённое хранилище перед добавлением не мешает', () => {
    store.set(RECENT_KEY, '{broken');
    expect(pushRecent('ok')).toEqual(['ok']);
  });
});

describe('recent: loadFrecency', () => {
  it('без записи и при битом JSON возвращает пустой объект', () => {
    expect(loadFrecency()).toEqual({});
    for (const raw of ['{bad', '42', '"text"', 'true', 'null', '']) {
      store.set(FREC_KEY, raw);
      expect(loadFrecency(), raw).toEqual({});
    }
  });

  it('оставляет только валидные записи с числовыми count и last', () => {
    store.set(
      FREC_KEY,
      JSON.stringify({
        good: { count: 2, last: 1000 },
        badCount: { count: '2', last: 1000 },
        badLast: { count: 2, last: '1000' },
        missing: { count: 1 },
        nothing: null,
        alsoGood: { count: 0, last: 0 },
      }),
    );
    expect(loadFrecency()).toEqual({
      good: { count: 2, last: 1000 },
      alsoGood: { count: 0, last: 0 },
    });
  });

  it('отбрасывает нечисловые/бесконечные значения', () => {
    store.set(FREC_KEY, '{"inf":{"count":1e999,"last":1},"ok":{"count":1,"last":2}}');
    expect(loadFrecency()).toEqual({ ok: { count: 1, last: 2 } });
  });

  it('ошибка чтения localStorage даёт пустой объект', () => {
    failGetItem = true;
    expect(loadFrecency()).toEqual({});
  });
});

describe('recent: recordVisit', () => {
  it('новый ключ получает count=1 и указанное время и сохраняется', () => {
    const map = recordVisit('page-a', 5000);
    expect(map).toEqual({ 'page-a': { count: 1, last: 5000 } });
    expect(JSON.parse(store.get(FREC_KEY) as string)).toEqual({
      'page-a': { count: 1, last: 5000 },
    });
  });

  it('повторное открытие увеличивает count и обновляет last', () => {
    recordVisit('page-a', 1000);
    const map = recordVisit('page-a', 2000);
    expect(map['page-a']).toEqual({ count: 2, last: 2000 });
    expect(loadFrecency()['page-a']).toEqual({ count: 2, last: 2000 });
  });

  it('сохраняет другие ключи и не теряет их', () => {
    recordVisit('a', 1000);
    recordVisit('b', 2000);
    const map = recordVisit('a', 3000);
    expect(map).toEqual({
      a: { count: 2, last: 3000 },
      b: { count: 1, last: 2000 },
    });
  });

  it('по умолчанию использует Date.now', () => {
    vi.spyOn(Date, 'now').mockReturnValue(123456);
    const map = recordVisit('fresh');
    expect(map.fresh).toEqual({ count: 1, last: 123456 });
  });

  it('обрезает словарь до 300 самых свежих записей', () => {
    const seeded: Record<string, { count: number; last: number }> = {};
    for (let i = 1; i <= 300; i += 1) seeded[`k${i}`] = { count: 1, last: i };
    store.set(FREC_KEY, JSON.stringify(seeded));

    const map = recordVisit('fresh', 10_000);
    const keys = Object.keys(map);
    expect(keys).toHaveLength(300);
    expect(keys).toContain('fresh');
    expect(keys).not.toContain('k1');
    expect(keys).toContain('k2');
    expect(map.fresh).toEqual({ count: 1, last: 10_000 });
    expect(JSON.parse(store.get(FREC_KEY) as string)).toEqual(map);
  });

  it('ошибка записи не мешает вернуть обновлённую карту', () => {
    failSetItem = true;
    expect(() => recordVisit('x', 100)).not.toThrow();
    expect(recordVisit('x', 100)).toEqual({ x: { count: 1, last: 100 } });
  });
});
