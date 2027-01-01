import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPage } from './blocks';
import { LocalStore } from './store';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

describe('store: сохранение новых страниц без перезаписи', () => {
  let prev: unknown;

  beforeEach(() => {
    prev = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
  });

  afterEach(() => {
    if (prev === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else (globalThis as { localStorage?: Storage }).localStorage = prev as Storage;
  });

  it('две новые страницы «Без названия» получают разные файлы и не перезаписывают друг друга', async () => {
    const store = new LocalStore();
    const a = createPage();
    const b = createPage();
    const savedA = await store.savePage(a);
    const savedB = await store.savePage(b);
    expect(savedA.fileName).toBe('Без названия.md');
    expect(savedB.fileName).not.toBe(savedA.fileName);
    expect(savedB.fileName).toBe('Без названия 2.md');
    const list = await store.listPages();
    expect(list).toHaveLength(2);
    expect(list.map((p) => p.fileName).sort()).toEqual(['Без названия 2.md', 'Без названия.md']);
  });

  it('повторное сохранение той же новой страницы без fileName не плодит дубли', async () => {
    const store = new LocalStore();
    const a = createPage();
    const first = await store.savePage(a);
    // Тот же объект с тем же id, но ещё без fileName (гонка сохранений).
    const again = await store.savePage({ ...a, fileName: undefined });
    expect(again.fileName).toBe(first.fileName);
    expect(await store.listPages()).toHaveLength(1);
  });

  it('новые страницы с одинаковым пользовательским названием не перезаписывают друг друга', async () => {
    const store = new LocalStore();
    const first = await store.savePage(createPage('Встреча'));
    const second = await store.savePage(createPage('Встреча'));
    expect(first.fileName).toBe('Встреча.md');
    expect(second.fileName).toBe('Встреча 2.md');
    expect(await store.listPages()).toHaveLength(2);
  });

  it('переименование сохраняет прежний fileName и не создаёт новый файл', async () => {
    const store = new LocalStore();
    const saved = await store.savePage(createPage('Черновик'));
    const renamed = await store.savePage({ ...saved, title: 'Новое имя' });
    expect(renamed.fileName).toBe('Черновик.md');
    expect(await store.listPages()).toHaveLength(1);
  });

  it('после удаления страницы имя файла может быть использовано снова', async () => {
    const store = new LocalStore();
    const saved = await store.savePage(createPage('Заметка'));
    await store.deletePage(saved);
    expect(await store.listPages()).toHaveLength(0);
    const again = await store.savePage(createPage('Заметка'));
    expect(again.fileName).toBe('Заметка.md');
  });
});
