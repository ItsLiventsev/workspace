import { beforeEach, describe, expect, it } from 'vitest';
import {
  PLUGIN_PERMISSION_LABELS,
  PluginLoader,
  createPluginLoader,
  discoverPluginDirs,
  normalizePluginPath,
  readPluginFiles,
} from './pluginLoader';
import type { PluginVaultReader } from './pluginLoader';
import { PLUGIN_PERMISSIONS } from './pluginHost';

const TEST_FLAG = '__itsnotesPluginLoaderTest';

function flag(): unknown {
  return (globalThis as Record<string, unknown>)[TEST_FLAG];
}

function fullManifest(id = 'alpha', extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id,
    name: `Плагин ${id}`,
    version: '1.0.0',
    description: 'Описание',
    permissions: ['commands', 'slash', 'themes', 'blockTypes'],
    ...extra,
  });
}

function fullMain(id = 'alpha', flagKey = TEST_FLAG): string {
  return [
    `api.commands.add({ id: "${id}.cmd", title: "Команда", run: function () { exports.ran = true; } });`,
    `api.slashItems.add({ id: "${id}.slash", title: "Пункт", icon: "#" });`,
    `api.themes.add({ id: "${id}.theme", name: "Тема", vars: { "--ws-accent": "#123456" }, dark: true });`,
    `api.blockTypes.add({ type: "${id}-block", title: "Блок ${id}" });`,
    `globalThis["${flagKey}"] = (globalThis["${flagKey}"] || 0) + 1;`,
    `exports.ready = true;`,
  ].join('\n');
}

function makeFiles(id = 'alpha', dir = `plugins/${id}`): Record<string, string> {
  return {
    [`${dir}/manifest.json`]: fullManifest(id),
    [`${dir}/main.js`]: fullMain(id),
  };
}

beforeEach(() => {
  delete (globalThis as Record<string, unknown>)[TEST_FLAG];
});

describe('normalizePluginPath / discoverPluginDirs', () => {
  it('нормализует пути vault и находит папки с manifest.json', () => {
    expect(normalizePluginPath('.\\plugins\\alpha\\manifest.json')).toBe('plugins/alpha/manifest.json');
    expect(normalizePluginPath('/plugins//alpha/')).toBe('plugins/alpha');
    expect(normalizePluginPath('./manifest.json')).toBe('manifest.json');

    const dirs = discoverPluginDirs({
      'plugins\\beta\\manifest.json': '{}',
      'plugins/alpha/main.js': '',
      'plugins/alpha/manifest.json': '{}',
      'plugins/alpha/sub/manifest.json': '{}',
      'pages/note.md': '# Заметка',
      'manifest.json': '{}',
    });
    expect(dirs).toEqual(['', 'plugins/alpha', 'plugins/alpha/sub', 'plugins/beta']);
    expect(discoverPluginDirs({ 'pages/a.md': 'x' })).toEqual([]);
  });
});

describe('PluginLoader: загрузка из файлов', () => {
  it('загружает плагин, валидирует манифест и отдаёт вклады через pluginHost', () => {
    const files = {
      'plugins/alpha/manifest.json': fullManifest('alpha', {
        permissions: ['commands', 'slash', 'themes', 'blockTypes', 'unknown', 'slash'],
        author: 'кто-то',
      }),
      'plugins/alpha/main.js': fullMain('alpha'),
    };
    const loader = createPluginLoader();
    const list = loader.loadFiles(files);

    expect(list).toHaveLength(1);
    const info = list[0];
    expect(info.id).toBe('alpha');
    expect(info.dir).toBe('plugins/alpha');
    expect(info.status).toBe('loaded');
    expect(info.enabled).toBe(true);
    expect(info.loaded).toBe(true);
    expect(info.loadable).toBe(true);
    expect(info.error).toBeUndefined();
    // Неизвестные права отброшены, дубли убраны, лишние поля манифеста не попадают.
    expect(info.manifest).toEqual({
      id: 'alpha',
      name: 'Плагин alpha',
      version: '1.0.0',
      description: 'Описание',
      main: 'main.js',
      permissions: ['commands', 'slash', 'themes', 'blockTypes'],
    });
    expect(info.permissions).toEqual(['commands', 'slash', 'themes', 'blockTypes']);
    expect(info.contributions).toEqual({ commands: 1, slashItems: 1, themes: 1, blockTypes: 1 });

    expect(loader.commands().map((c) => [c.id, c.pluginId])).toEqual([['alpha.cmd', 'alpha']]);
    expect(loader.slashItems().map((s) => [s.id, s.pluginId, s.icon])).toEqual([
      ['alpha.slash', 'alpha', '#'],
    ]);
    expect(loader.themes().map((t) => [t.id, t.pluginId, t.dark])).toEqual([
      ['alpha.theme', 'alpha', true],
    ]);
    expect(loader.themes()[0].vars).toEqual({ '--ws-accent': '#123456' });
    expect(loader.blockTypes().map((b) => [b.type, b.pluginId])).toEqual([
      ['alpha-block', 'alpha'],
    ]);
    expect(loader.isEnabled('alpha')).toBe(true);
    expect(loader.get('alpha')?.manifest?.name).toBe('Плагин alpha');
    expect(loader.state.alpha).toBe(true);
    expect(flag()).toBe(1);
  });

  it('права манифеста ограничивают вклады: без прав плагин ничего не добавляет', () => {
    const loader = createPluginLoader();
    loader.loadFiles({
      'plugins/ro/manifest.json': JSON.stringify({
        id: 'ro',
        name: 'Только чтение',
        version: '1.0.0',
        permissions: ['vault.read'],
      }),
      'plugins/ro/main.js': fullMain('ro'),
    });
    const info = loader.list()[0];
    expect(info.status).toBe('loaded');
    expect(info.permissions).toEqual(['vault.read']);
    expect(info.contributions).toEqual({ commands: 0, slashItems: 0, themes: 0, blockTypes: 0 });
    expect(loader.slashItems()).toEqual([]);
    expect(loader.themes()).toEqual([]);
    expect(loader.commands()).toEqual([]);
    expect(loader.blockTypes()).toEqual([]);
  });

  it('загружает несколько плагинов из вложенных папок и с обратными слэшами', () => {
    const loader = createPluginLoader();
    const list = loader.loadFiles({
      'plugins\\one\\manifest.json': fullManifest('one', { permissions: ['slash'] }),
      'plugins\\one\\main.js': fullMain('one'),
      'plugins/two/manifest.json': fullManifest('two', {
        permissions: ['commands'],
        main: 'src/entry.js',
      }),
      'plugins/two/src/entry.js': 'api.commands.add({ id: "two.cmd", title: "T" });',
    });
    expect(list.map((p) => [p.id, p.dir, p.status])).toEqual([
      ['one', 'plugins/one', 'loaded'],
      ['two', 'plugins/two', 'loaded'],
    ]);
    expect(loader.slashItems().map((s) => s.id)).toEqual(['one.slash']);
    expect(loader.commands().map((c) => c.id)).toEqual(['two.cmd']);
  });

  it('поддерживает пользовательский main из манифеста', () => {
    const loader = createPluginLoader();
    loader.loadFiles({
      'plugins/custom/manifest.json': JSON.stringify({
        id: 'custom',
        name: 'Свой вход',
        version: '2.0.0',
        main: 'src/index.js',
        permissions: ['commands'],
      }),
      'plugins/custom/src/index.js':
        'api.commands.add({ id: "custom.cmd", title: "C" }); exports.ok = 42;',
    });
    const info = loader.list()[0];
    expect(info.status).toBe('loaded');
    expect(info.manifest?.main).toBe('src/index.js');
    expect(loader.commands().map((c) => c.id)).toEqual(['custom.cmd']);
  });

  it('пустой набор файлов и файлы без манифеста дают пустой список без ошибок', () => {
    const loader = createPluginLoader();
    expect(loader.loadFiles({})).toEqual([]);
    expect(loader.loadFiles({ 'pages/a.md': '# A' })).toEqual([]);
    expect(loader.slashItems()).toEqual([]);
    expect(loader.state).toEqual({});
  });
});

describe('PluginLoader: безопасная загрузка и ошибки', () => {
  it('битый манифест и ошибки валидации не мешают загрузке остальных плагинов', () => {
    const loader = createPluginLoader();
    const list = loader.loadFiles({
      'plugins/good/manifest.json': fullManifest('good'),
      'plugins/good/main.js': fullMain('good'),
      'plugins/broken-json/manifest.json': '{ не json',
      'plugins/broken-json/main.js': fullMain('broken-json'),
      'plugins/bad-main/manifest.json': JSON.stringify({
        id: 'bad-main',
        name: 'Плохой вход',
        version: '1.0.0',
        main: '../evil.js',
      }),
      'plugins/bad-main/main.js': fullMain('bad-main'),
      'plugins/no-name/manifest.json': JSON.stringify({ id: 'no-name', version: '1.0.0' }),
      'plugins/no-main/manifest.json': JSON.stringify({
        id: 'no-main',
        name: 'Без main',
        version: '1.0.0',
      }),
    });
    expect(list.map((p) => [p.id, p.status])).toEqual([
      ['bad-main', 'error'],
      ['broken-json', 'error'],
      ['good', 'loaded'],
      ['no-main', 'error'],
      ['no-name', 'error'],
    ]);

    const brokenJson = list.find((p) => p.dir === 'plugins/broken-json')!;
    expect(brokenJson.error).toMatch(/манифест/i);
    expect(brokenJson.manifest).toBeUndefined();
    expect(brokenJson.loadable).toBe(false);
    expect(brokenJson.loaded).toBe(false);

    const badMain = list.find((p) => p.dir === 'plugins/bad-main')!;
    expect(badMain.error).toMatch(/main/i);
    expect(badMain.manifest).toBeUndefined();

    const noName = list.find((p) => p.dir === 'plugins/no-name')!;
    expect(noName.error).toMatch(/название/i);

    const noMain = list.find((p) => p.id === 'no-main')!;
    expect(noMain.status).toBe('error');
    expect(noMain.error).toMatch(/main\.js/i);
    expect(noMain.manifest?.id).toBe('no-main');

    // Рабочий плагин загрузился и работает.
    expect(loader.slashItems().map((s) => s.pluginId)).toEqual(['good']);
    expect(loader.isEnabled('good')).toBe(true);
  });

  it('исключение или синтаксическая ошибка в main перехватываются и не ломают загрузчик', () => {
    const loader = createPluginLoader();
    const list = loader.loadFiles({
      'plugins/throw/manifest.json': JSON.stringify({
        id: 'throw',
        name: 'Падает',
        version: '1.0.0',
        permissions: ['commands'],
      }),
      'plugins/throw/main.js': 'api.commands.add({ id: "throw.cmd", title: "T" }); throw new Error("взрыв");',
      'plugins/syntax/manifest.json': JSON.stringify({
        id: 'syntax',
        name: 'Синтаксис',
        version: '1.0.0',
      }),
      'plugins/syntax/main.js': 'function (',
      'plugins/ok/manifest.json': fullManifest('ok'),
      'plugins/ok/main.js': fullMain('ok'),
    });
    const byId = new Map(list.map((p) => [p.id, p]));
    expect(byId.get('throw')?.status).toBe('error');
    expect(byId.get('throw')?.error).toMatch(/Ошибка выполнения плагина «throw»/);
    expect(byId.get('throw')?.error).toMatch(/взрыв/);
    expect(byId.get('throw')?.loaded).toBe(false);
    expect(byId.get('throw')?.contributions).toEqual({
      commands: 0,
      slashItems: 0,
      themes: 0,
      blockTypes: 0,
    });
    expect(byId.get('syntax')?.status).toBe('error');
    expect(byId.get('ok')?.status).toBe('loaded');
    // Упавший плагин ничего не отдаёт в объединённые списки.
    expect(loader.commands().map((c) => c.pluginId)).toEqual(['ok']);
  });

  it('находит дубли id плагинов: второй плагин не загружается и помечается ошибкой', () => {
    const loader = createPluginLoader();
    const list = loader.loadFiles({
      'plugins/a-one/manifest.json': fullManifest('dup', { permissions: ['slash'] }),
      'plugins/a-one/main.js': fullMain('dup'),
      'plugins/b-two/manifest.json': fullManifest('dup', { permissions: ['slash'] }),
      'plugins/b-two/main.js': fullMain('dup'),
    });
    expect(list.map((p) => [p.dir, p.id, p.status, p.loadable])).toEqual([
      ['plugins/a-one', 'dup', 'loaded', true],
      ['plugins/b-two', 'dup', 'error', false],
    ]);
    const second = list[1];
    expect(second.error).toMatch(/Дубликат идентификатора плагина «dup»/);
    expect(second.error).toContain('plugins/a-one');
    expect(loader.duplicates().plugins).toEqual(['dup']);
    // Вклад дубля не попал в списки: загружен только первый плагин.
    expect(loader.slashItems().map((s) => s.pluginId)).toEqual(['dup']);
    expect(flag()).toBe(1);
  });

  it('находит дубли id вкладов разных плагинов через findDuplicateIds', () => {
    const loader = createPluginLoader();
    const list = loader.loadFiles({
      'plugins/one/manifest.json': fullManifest('one'),
      'plugins/one/main.js': [
        'api.commands.add({ id: "shared.cmd", title: "O1" });',
        'api.slashItems.add({ id: "shared.slash", title: "S1" });',
        'api.themes.add({ id: "shared.theme", name: "T1", vars: {} });',
        'api.blockTypes.add({ type: "shared-block", title: "B1" });',
      ].join('\n'),
      'plugins/two/manifest.json': fullManifest('two'),
      'plugins/two/main.js': [
        'api.commands.add({ id: "shared.cmd", title: "O2" });',
        'api.slashItems.add({ id: "shared.slash", title: "S2" });',
        'api.themes.add({ id: "shared.theme", name: "T2", vars: {} });',
        'api.blockTypes.add({ type: "shared-block", title: "B2" });',
        'api.slashItems.add({ id: "two.only", title: "S3" });',
      ].join('\n'),
    });
    expect(list.every((p) => p.status === 'loaded')).toBe(true);
    expect(loader.slashItems()).toHaveLength(3);
    expect(loader.duplicates()).toEqual({
      plugins: [],
      slashItems: ['shared.slash'],
      commands: ['shared.cmd'],
      themes: ['shared.theme'],
      blockTypes: ['shared-block'],
    });
  });
});

describe('PluginLoader: включение, выключение и состояние', () => {
  it('выключенный в начальном состоянии плагин не исполняется до включения', () => {
    const loader = new PluginLoader({ state: { alpha: false } });
    const list = loader.loadFiles(makeFiles('alpha'));
    expect(list[0].status).toBe('disabled');
    expect(list[0].enabled).toBe(false);
    expect(list[0].loaded).toBe(false);
    expect(list[0].manifest?.id).toBe('alpha');
    expect(flag()).toBeUndefined();
    expect(loader.slashItems()).toEqual([]);
    expect(loader.state.alpha).toBe(false);

    // Включение исполняет main и возвращает вклады.
    expect(loader.setEnabled('alpha', true)).toBe(true);
    expect(flag()).toBe(1);
    expect(loader.list()[0].status).toBe('loaded');
    expect(loader.list()[0].contributions.slashItems).toBe(1);
    expect(loader.isEnabled('alpha')).toBe(true);
    expect(loader.state.alpha).toBe(true);
    expect(loader.slashItems().map((s) => s.id)).toEqual(['alpha.slash']);

    // Выключение отзывает host и скрывает вклады, описание остаётся в списке.
    expect(loader.setEnabled('alpha', false)).toBe(true);
    expect(loader.list()[0].status).toBe('disabled');
    expect(loader.isEnabled('alpha')).toBe(false);
    expect(loader.state.alpha).toBe(false);
    expect(loader.slashItems()).toEqual([]);
    expect(loader.themes()).toEqual([]);
    expect(loader.commands()).toEqual([]);
    expect(loader.blockTypes()).toEqual([]);

    // Повторное включение снова исполняет main.
    expect(loader.setEnabled('alpha', true)).toBe(true);
    expect(flag()).toBe(2);
    expect(loader.slashItems().map((s) => s.id)).toEqual(['alpha.slash']);
  });

  it('setEnabled возвращает false для неизвестного id и битого манифеста', () => {
    const loader = createPluginLoader();
    loader.loadFiles({
      'plugins/broken/manifest.json': '{битый',
      'plugins/alpha/manifest.json': fullManifest('alpha'),
      'plugins/alpha/main.js': fullMain('alpha', '__unusedFlag'),
    });
    delete (globalThis as Record<string, unknown>).__unusedFlag;

    expect(loader.setEnabled('nope', true)).toBe(false);
    expect(loader.setEnabled('nope', false)).toBe(false);
    expect(loader.setEnabled('broken', true)).toBe(false);
    expect(loader.get('broken')?.status).toBe('error');

    expect(loader.setEnabled('alpha', false)).toBe(true);
    expect(loader.state.alpha).toBe(false);
    expect(loader.setEnabled('alpha', true)).toBe(true);
    expect(loader.state.alpha).toBe(true);
  });

  it('неудачное включение оставляет плагин выключенным и сохраняет ошибку', () => {
    const loader = new PluginLoader();
    loader.loadFiles({
      'plugins/bad/manifest.json': JSON.stringify({
        id: 'bad',
        name: 'Плохой',
        version: '1.0.0',
      }),
      'plugins/bad/main.js': 'throw new Error("сбой main");',
    });
    const info = loader.list()[0];
    expect(info.status).toBe('error');
    expect(info.error).toMatch(/сбой main/);
    expect(loader.state.bad).toBe(false);
    expect(loader.setEnabled('bad', true)).toBe(false);
    expect(loader.list()[0].status).toBe('error');
    expect(loader.state.bad).toBe(false);
  });

  it('копирует начальное состояние и отдаёт своё через loader.state', () => {
    const initial = { alpha: false };
    const loader = createPluginLoader({ state: initial });
    loader.loadFiles(makeFiles('alpha'));
    loader.setEnabled('alpha', true);
    expect(loader.state).toEqual({ alpha: true });
    expect(initial).toEqual({ alpha: false });
  });

  it('перезагрузка перезапускает main и отзывает старые host', () => {
    const loader = createPluginLoader();
    loader.loadFiles(makeFiles('alpha'));
    expect(flag()).toBe(1);
    loader.reload();
    expect(flag()).toBe(2);
    expect(loader.list()[0].status).toBe('loaded');
    expect(loader.slashItems()).toHaveLength(1);

    // Новый набор файлов заменяет старый.
    loader.loadFiles({
      'plugins/beta/manifest.json': fullManifest('beta', { permissions: ['commands'] }),
      'plugins/beta/main.js': 'api.commands.add({ id: "beta.cmd", title: "B" });',
    });
    expect(loader.list().map((p) => p.id)).toEqual(['beta']);
    expect(loader.slashItems()).toEqual([]);
    expect(loader.commands().map((c) => c.id)).toEqual(['beta.cmd']);
  });

  it('remove удаляет запись (в том числе по папке при дублях id), dispose/clear очищают всё', () => {
    const loader = createPluginLoader();
    loader.loadFiles({
      'plugins/a-one/manifest.json': fullManifest('dup', { permissions: ['slash'] }),
      'plugins/a-one/main.js': fullMain('dup'),
      'plugins/b-two/manifest.json': fullManifest('dup', { permissions: ['slash'] }),
      'plugins/b-two/main.js': fullMain('dup'),
      'plugins/other/manifest.json': fullManifest('other', { permissions: ['slash'] }),
      'plugins/other/main.js': fullMain('other'),
    });
    expect(loader.list()).toHaveLength(3);

    // Удаление дубля по папке не затрагивает основной плагин.
    expect(loader.remove('dup', 'plugins/b-two')).toBe(true);
    expect(loader.list().map((p) => p.dir)).toEqual(['plugins/a-one', 'plugins/other']);
    expect(loader.slashItems().map((s) => s.pluginId).sort()).toEqual(['dup', 'other']);

    expect(loader.remove('dup')).toBe(true);
    expect(loader.list().map((p) => p.id)).toEqual(['other']);
    expect(loader.state.dup).toBeUndefined();
    expect(loader.slashItems().map((s) => s.pluginId)).toEqual(['other']);
    expect(loader.remove('missing')).toBe(false);

    loader.clear();
    expect(loader.list()).toEqual([]);
    expect(loader.slashItems()).toEqual([]);
    // state не сбрасывается при clear().
    expect(loader.state.other).toBe(true);
  });

  it('dispose отзывает host и делает список пустым', () => {
    const loader = createPluginLoader();
    loader.loadFiles(makeFiles('alpha'));
    const infoBefore = loader.get('alpha');
    expect(infoBefore?.loaded).toBe(true);
    loader.dispose();
    expect(loader.list()).toEqual([]);
    expect(loader.slashItems()).toEqual([]);
  });
});

describe('readPluginFiles и loadFromReader', () => {
  function makeReader(tree: Record<string, string | null>): PluginVaultReader & { calls: string[] } {
    // Дерево: путь → содержимое (null — ошибка чтения) или вложенный объект.
    const nested: Record<string, unknown> = {};
    for (const [path, content] of Object.entries(tree)) {
      const parts = path.split('/');
      let cur = nested;
      for (let i = 0; i < parts.length - 1; i += 1) {
        const part = parts[i];
        if (!cur[part] || typeof cur[part] !== 'object') cur[part] = {};
        cur = cur[part] as Record<string, unknown>;
      }
      cur[parts[parts.length - 1]] = content;
    }
    const calls: string[] = [];
    const listDir = async (dirPath: string) => {
      calls.push(`list:${dirPath}`);
      const prefix = dirPath.split('/').filter(Boolean);
      let cur: unknown = nested;
      for (const part of prefix) {
        if (!cur || typeof cur !== 'object') return [];
        cur = (cur as Record<string, unknown>)[part];
      }
      if (!cur || typeof cur !== 'object') throw new Error('нет папки');
      return Object.entries(cur as Record<string, unknown>).map(([name, value]) => ({
        name,
        isDir: !!value && typeof value === 'object',
        mtime: 0,
      }));
    };
    const readFile = async (filePath: string) => {
      calls.push(`read:${filePath}`);
      const parts = filePath.split('/').filter(Boolean);
      let cur: unknown = nested;
      for (const part of parts) {
        if (!cur || typeof cur !== 'object') return null;
        cur = (cur as Record<string, unknown>)[part];
      }
      if (cur === null) throw new Error('не читается');
      return typeof cur === 'string' ? cur : null;
    };
    return { listDir, readFile, calls };
  }

  it('рекурсивно собирает файлы под root с путями относительно root', async () => {
    const reader = makeReader({
      'vault/plugins/alpha/manifest.json': '{"id":"alpha"}',
      'vault/plugins/alpha/main.js': 'code',
      'vault/plugins/alpha/lib/util.js': 'util',
      'vault/plugins/beta/manifest.json': '{"id":"beta"}',
      'vault/plugins/beta/main.js': null,
      'vault/pages/note.md': 'не плагин',
    });
    const files = await readPluginFiles(reader, 'vault/plugins');
    expect(files).toEqual({
      'alpha/manifest.json': '{"id":"alpha"}',
      'alpha/main.js': 'code',
      'alpha/lib/util.js': 'util',
      'beta/manifest.json': '{"id":"beta"}',
    });
    expect(reader.calls).toContain('list:vault/plugins');
    expect(reader.calls).toContain('read:vault/plugins/alpha/lib/util.js');
  });

  it('отсутствие папки плагинов и ошибки чтения не приводят к исключению', async () => {
    const reader = makeReader({ 'vault/pages/a.md': 'x' });
    expect(await readPluginFiles(reader, 'vault/plugins')).toEqual({});
    const throwing: PluginVaultReader = {
      listDir: async () => {
        throw new Error('нет доступа');
      },
      readFile: async () => null,
    };
    expect(await readPluginFiles(throwing, 'plugins')).toEqual({});
    const badEntries = {
      listDir: async () => [
        { name: '', isDir: false },
        { name: '..', isDir: true },
        { name: 'a.js', isDir: false },
      ],
      readFile: async () => {
        throw new Error('сбой чтения');
      },
    } as PluginVaultReader;
    expect(await readPluginFiles(badEntries, 'plugins')).toEqual({});
  });

  it('loadFromReader загружает плагины из читалки и игнорирует чужие файлы', async () => {
    const reader = makeReader({
      'root/plugins/alpha/manifest.json': fullManifest('alpha', { permissions: ['slash'] }),
      'root/plugins/alpha/main.js': fullMain('alpha'),
      'root/pages/note.md': '# Заметка',
    });
    const loader = createPluginLoader();
    const list = await loader.loadFromReader(reader, 'root/plugins');
    expect(list.map((p) => [p.id, p.dir, p.status])).toEqual([
      ['alpha', 'alpha', 'loaded'],
    ]);
    expect(loader.slashItems().map((s) => s.id)).toEqual(['alpha.slash']);
  });
});

describe('PLUGIN_PERMISSION_LABELS', () => {
  it('содержит подпись для каждого известного права', () => {
    for (const perm of PLUGIN_PERMISSIONS) {
      expect(PLUGIN_PERMISSION_LABELS[perm]).toBeTruthy();
    }
    expect(Object.keys(PLUGIN_PERMISSION_LABELS).sort()).toEqual([...PLUGIN_PERMISSIONS].sort());
  });
});
