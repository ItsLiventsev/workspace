import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IdbLocalStore, createIdbLocalStore } from './idbLocalStore';
import { createMemoryStore, saveFiles, savePages } from './idbStore';
import type { Page } from './types';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  } as Storage;
}

function page(id: string, title: string): Page {
  return {
    id,
    title,
    tags: [],
    blocks: [{ id: `${id}-b`, type: 'p', text: 'Текст' }],
    created: '2027-01-02T00:00:00.000Z',
    edited: '2027-01-02T00:00:00.000Z',
  };
}

describe('IdbLocalStore', () => {
  let prev: Storage | undefined;

  beforeEach(() => {
    prev = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
  });

  afterEach(() => {
    if (prev === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else (globalThis as { localStorage?: Storage }).localStorage = prev;
  });

  it('сохраняет, читает, удаляет страницы и файлы через AsyncStore', async () => {
    const backend = createMemoryStore();
    const store = new IdbLocalStore(backend);
    const saved = await store.savePage(page('p1', 'Первая'));
    expect(saved.fileName).toBe('Первая.md');

    const second = await store.savePage(page('p2', 'Вторая'));
    expect(second.fileName).toBe('Вторая.md');

    const list = await store.listPages();
    expect(list.map((p) => p.title)).toEqual(['Первая', 'Вторая']);

    const dump = await store.dump();
    expect(dump['pages/Первая.md']).toContain('title: "Первая"');

    await store.writeFile('sketches/s1.json', '{"version":1}');
    expect((await store.dump())['sketches/s1.json']).toBe('{"version":1}');

    await store.writeFile('pages/Третья.md', '---\ntitle: "Третья"\n---\n\nТекст\n');
    expect((await store.listPages()).some((p) => p.title === 'Третья')).toBe(true);

    await store.deletePage(saved);
    const rest = await store.listPages();
    expect(rest.some((p) => p.title === 'Первая')).toBe(false);
    expect(rest.some((p) => p.title === 'Вторая')).toBe(true);
  });

  it('подставляет скетч канваса из файлов при чтении', async () => {
    const backend = createMemoryStore();
    const store = new IdbLocalStore(backend);
    await store.writeFile('sketches/c1.json', '{"version":1,"elements":[]}');
    await store.writeFile(
      'pages/Доска.md',
      '---\ntitle: "Доска"\n---\n\n<!-- itsnotes:canvas sketches/c1.json -->\n',
    );
    const loaded = await store.listPages();
    expect(loaded[0].title).toBe('Доска');
    expect(loaded[0].blocks[0].type).toBe('canvas');
    expect(loaded[0].blocks[0].sketch).toEqual({ version: 1, elements: [] });
  });

  it('переносит старые данные из localStorage один раз и не перезаписывает IndexedDB', async () => {
    const backend = createMemoryStore();
    localStorage.setItem(
      'itsnotes.pages',
      JSON.stringify([
        { fileName: 'Старая.md', md: '---\ntitle: "Старая"\n---\n\nПривет\n' },
      ]),
    );
    localStorage.setItem('itsnotes.files', JSON.stringify({ 'sketches/a.json': '{}' }));

    const store = new IdbLocalStore(backend);
    const pages = await store.listPages();
    expect(pages.map((p) => p.title)).toEqual(['Старая']);
    expect((await store.dump())['sketches/a.json']).toBe('{}');
    expect(localStorage.getItem('itsnotes.pages')).toBeNull();
    expect(localStorage.getItem('itsnotes.idbMigrated')).toBe('1');

    // Повторный запуск с новыми данными в IndexedDB не должен импортировать legacy заново.
    localStorage.setItem('itsnotes.idbMigrated', '0');
    localStorage.setItem(
      'itsnotes.pages',
      JSON.stringify([{ fileName: 'Чужая.md', md: '---\ntitle: "Чужая"\n---\n\nx\n' }]),
    );
    const store2 = new IdbLocalStore(backend);
    const again = await store2.listPages();
    expect(again.some((p) => p.title === 'Чужая')).toBe(false);
    expect(again.some((p) => p.title === 'Старая')).toBe(true);
  });

  it('не затирает существующие страницы IndexedDB пустым legacy', async () => {
    const backend = createMemoryStore();
    await savePages(backend, [{ fileName: 'A.md', md: '---\ntitle: "A"\n---\n\nx\n' }]);
    await saveFiles(backend, {});
    const store = new IdbLocalStore(backend);
    expect((await store.listPages()).map((p) => p.title)).toEqual(['A']);
  });

  it('createIdbLocalStore без indexedDB возвращает LocalStore', () => {
    const store = createIdbLocalStore();
    expect(store.kind).toBe('local');
  });
});
