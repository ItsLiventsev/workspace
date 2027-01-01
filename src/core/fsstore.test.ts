import { afterEach, describe, expect, it } from 'vitest';
import { createPage } from './blocks';
import {
  FolderStore,
  SECRET_KEYS,
  desktopApi,
  normalizeSecretKey,
  normalizeVaultEvent,
  normalizeVaultRootPath,
  secretStoreApi,
  type ItsnotesDesktopApi,
  type ItsnotesSecretStore,
} from './fsstore';

/** Файловый API в памяти: только обязательные методы, как в старых сборках Electron. */
function memoryApi(): ItsnotesDesktopApi {
  const files = new Map<string, string>();
  const listDir = async (dirPath: string) => {
    const prefix = `${dirPath.replace(/[\\/]+$/, '')}/`;
    const entries = new Map<string, { name: string; isDir: boolean; mtime: number }>();
    for (const key of files.keys()) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      if (!rest) continue;
      const slash = rest.indexOf('/');
      if (slash < 0) entries.set(rest, { name: rest, isDir: false, mtime: 1 });
      else {
        const name = rest.slice(0, slash);
        if (!entries.has(name)) entries.set(name, { name, isDir: true, mtime: 1 });
      }
    }
    return Array.from(entries.values());
  };
  return {
    chooseFolder: async () => 'C:/vault',
    readFile: async (filePath) =>
      files.has(filePath) ? (files.get(filePath) as string) : null,
    writeFile: async (filePath, content) => {
      files.set(filePath, content);
      return true;
    },
    listDir,
    removeFile: async (filePath) => files.delete(filePath),
  };
}

describe('fsstore: desktopApi и обратная совместимость', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('в web-режиме (без window.itsnotes) возвращает null', () => {
    expect(desktopApi()).toBeNull();
    (globalThis as { window?: unknown }).window = {};
    expect(desktopApi()).toBeNull();
  });

  it('возвращает window.itsnotes с прежними методами и опциональными новыми', () => {
    const secretStore: ItsnotesSecretStore = {
      get: async () => null,
      set: async () => true,
      delete: async () => true,
    };
    const api: ItsnotesDesktopApi = {
      ...memoryApi(),
      secretStore,
      watchVault: async () => true,
      onVaultChanged: () => () => {},
      onMenuAction: () => () => {},
      getVaultRoot: async () => 'C:/vault',
    };
    (globalThis as { window?: { itsnotes?: ItsnotesDesktopApi } }).window = { itsnotes: api };
    expect(desktopApi()).toBe(api);
    expect(desktopApi()?.readFile).toBeTypeOf('function');
    expect(secretStoreApi()).toBe(secretStore);
    expect(secretStoreApi(null)).toBeNull();
  });

  it('FolderStore работает со старым API без secretStore/watchVault', async () => {
    const api = memoryApi();
    const store = new FolderStore('C:/vault', api);
    const page = createPage('Моя заметка');
    const saved = await store.savePage(page);
    expect(saved.fileName).toBe('Моя заметка.md');
    expect(await api.readFile('C:/vault/pages/Моя заметка.md')).toContain('Моя заметка');

    const pages = await store.listPages();
    expect(pages).toHaveLength(1);
    expect(pages[0].title).toBe('Моя заметка');

    await store.writeFile('extra/file.txt', 'ok');
    expect(await api.readFile('C:/vault/extra/file.txt')).toBe('ok');
    expect(Object.keys(await store.dump())).toEqual(['pages/Моя заметка.md']);

    await store.deletePage(saved);
    expect(await store.listPages()).toHaveLength(0);
  });
});

describe('fsstore: нормализация секретов', () => {
  it('normalizeSecretKey обрезает пробелы и принимает допустимые ключи', () => {
    expect(normalizeSecretKey(' ai.apiKey ')).toBe('ai.apiKey');
    expect(normalizeSecretKey('webdav.password')).toBe('webdav.password');
    expect(normalizeSecretKey('Key_1:a-b.c')).toBe('Key_1:a-b.c');
    expect(normalizeSecretKey('a'.repeat(128))).toBe('a'.repeat(128));
  });

  it('normalizeSecretKey отклоняет опасные и некорректные ключи', () => {
    expect(normalizeSecretKey('')).toBe('');
    expect(normalizeSecretKey('   ')).toBe('');
    expect(normalizeSecretKey('__proto__')).toBe('');
    expect(normalizeSecretKey('constructor')).toBe('');
    expect(normalizeSecretKey('prototype')).toBe('');
    expect(normalizeSecretKey('ключ')).toBe('');
    expect(normalizeSecretKey('a b')).toBe('');
    expect(normalizeSecretKey('-abc')).toBe('');
    expect(normalizeSecretKey('a'.repeat(129))).toBe('');
    expect(normalizeSecretKey(null)).toBe('');
    expect(normalizeSecretKey(42)).toBe('');
    expect(normalizeSecretKey({ key: 'x' })).toBe('');
  });

  it('SECRET_KEYS состоятельны и проходят нормализацию', () => {
    const keys = Object.values(SECRET_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(normalizeSecretKey(key)).toBe(key);
  });

  it('secretStoreApi возвращает null для старого и неполного API', () => {
    const api = memoryApi();
    expect(secretStoreApi(api)).toBeNull();
    expect(
      secretStoreApi({
        ...api,
        secretStore: { get: async () => null } as unknown as ItsnotesSecretStore,
      }),
    ).toBeNull();
  });
});

describe('fsstore: нормализация путей vault', () => {
  it('normalizeVaultRootPath убирает пробелы и завершающие слеши', () => {
    expect(normalizeVaultRootPath(' C:\\Users\\me\\vault\\ ')).toBe('C:\\Users\\me\\vault');
    expect(normalizeVaultRootPath('C:/vault///')).toBe('C:/vault');
    expect(normalizeVaultRootPath('/home/me/vault/')).toBe('/home/me/vault');
  });

  it('normalizeVaultRootPath сохраняет корень диска и отбрасывает пустые значения', () => {
    expect(normalizeVaultRootPath('C:\\')).toBe('C:\\');
    expect(normalizeVaultRootPath('D:/')).toBe('D:/');
    expect(normalizeVaultRootPath('')).toBe('');
    expect(normalizeVaultRootPath('   ')).toBe('');
    expect(normalizeVaultRootPath(null)).toBe('');
    expect(normalizeVaultRootPath(123)).toBe('');
  });
});

describe('fsstore: нормализация событий watcher', () => {
  it('приводит слеши, убирает дубли и пустые пути, сортирует', () => {
    const event = normalizeVaultEvent(
      {
        files: ['pages\\b.md', './pages/a.md', 'pages/b.md', '', 42, 'sketches/x.json'],
        at: 123,
      },
      999,
    );
    expect(event).toEqual({
      files: ['pages/a.md', 'pages/b.md', 'sketches/x.json'],
      at: 123,
    });
  });

  it('подставляет время и пустой список для битого входа', () => {
    expect(normalizeVaultEvent(null, 500)).toEqual({ files: [], at: 500 });
    expect(normalizeVaultEvent({ files: 'не массив', at: 'вчера' }, 700)).toEqual({
      files: [],
      at: 700,
    });
    expect(normalizeVaultEvent({ files: [], at: Number.NaN }, 800)).toEqual({ files: [], at: 800 });
  });

  it('сохраняет только булев флаг unknown', () => {
    expect(normalizeVaultEvent({ files: [], at: 1, unknown: true })).toEqual({
      files: [],
      at: 1,
      unknown: true,
    });
    expect(normalizeVaultEvent({ files: [], at: 1, unknown: 'да' })).toEqual({ files: [], at: 1 });
  });

  it('ограничивает список изменённых файлов', () => {
    const files = Array.from({ length: 600 }, (_, i) => `pages/${String(i).padStart(3, '0')}.md`);
    const event = normalizeVaultEvent({ files, at: 1 });
    expect(event.files).toHaveLength(500);
    expect(new Set(event.files).size).toBe(500);
  });
});
