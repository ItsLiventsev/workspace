import { describe, expect, it } from 'vitest';
import {
  collectBlockTypes,
  collectCommands,
  collectSlashItems,
  collectThemes,
  createPluginHost,
  findDuplicateIds,
  loadPluginFromFiles,
  parseManifest,
} from './pluginHost';
import type { Plugin2Manifest, PluginHost } from './pluginHost';

function makeHost(over: Partial<Plugin2Manifest> = {}): PluginHost {
  const manifest: Plugin2Manifest = {
    id: 'demo',
    name: 'Демо',
    version: '1.0.0',
    main: 'main.js',
    permissions: ['commands', 'slash', 'themes', 'blockTypes'],
    ...over,
  };
  return createPluginHost(manifest);
}

describe('parseManifest', () => {
  it('разбирает корректный манифест из JSON-строки и нормализует поля', () => {
    const json = JSON.stringify({
      id: 'my-plugin',
      name: '  Мой плагин  ',
      version: '2.1.0',
      description: '  Описание  ',
      permissions: ['commands', 'slash', 'commands', 'unknown.permission', 42],
    });
    const res = parseManifest(json);
    expect(res.errors).toEqual([]);
    expect(res.manifest).toEqual({
      id: 'my-plugin',
      name: 'Мой плагин',
      version: '2.1.0',
      description: 'Описание',
      main: 'main.js',
      permissions: ['commands', 'slash'],
    });
  });

  it('принимает объект с минимумом полей и безопасными значениями по умолчанию', () => {
    const res = parseManifest({ id: 'a', name: 'A', version: '0.1.0' });
    expect(res.errors).toEqual([]);
    expect(res.manifest).toEqual({ id: 'a', name: 'A', version: '0.1.0', main: 'main.js', permissions: [] });
    const withMain = parseManifest({ id: 'a', name: 'A', version: '1.0', main: 'src/entry.js' });
    expect(withMain.manifest?.main).toBe('src/entry.js');
    const withDesc = parseManifest({ id: 'a', name: 'A', version: '1.0.0', description: 123 });
    expect(withDesc.errors).toEqual([]);
    expect(withDesc.manifest?.description).toBeUndefined();
  });

  it('возвращает ошибки на битый JSON и не-объект', () => {
    const broken = parseManifest('{не json');
    expect(broken.manifest).toBeUndefined();
    expect(broken.errors[0]).toMatch(/JSON/i);
    expect(parseManifest('').errors[0]).toMatch(/пуст/i);
    expect(parseManifest(null).errors[0]).toMatch(/объектом/i);
    expect(parseManifest([1, 2]).errors[0]).toMatch(/объектом/i);
  });

  it('валидирует id, name, version, permissions и main', () => {
    const badId = parseManifest({ id: 'Bad Id', name: 'X', version: '1.0.0' });
    expect(badId.manifest).toBeUndefined();
    expect(badId.errors[0]).toMatch(/id/i);
    expect(parseManifest({ id: '', name: 'X', version: '1.0.0' }).errors.length).toBeGreaterThan(0);

    const badName = parseManifest({ id: 'ok', name: '   ', version: '1.0.0' });
    expect(badName.manifest).toBeUndefined();
    expect(badName.errors[0]).toMatch(/название/i);

    const badVersion = parseManifest({ id: 'ok', name: 'X', version: '1.x' });
    expect(badVersion.manifest).toBeUndefined();
    expect(badVersion.errors[0]).toMatch(/версия/i);
    expect(parseManifest({ id: 'ok', name: 'X', version: '' }).errors.length).toBeGreaterThan(0);

    const badPerms = parseManifest({ id: 'ok', name: 'X', version: '1.0.0', permissions: 'commands' });
    expect(badPerms.manifest).toBeUndefined();
    expect(badPerms.errors[0]).toMatch(/permissions/i);

    for (const main of ['../evil.js', '/etc/passwd', 'a/../b.js']) {
      const r = parseManifest({ id: 'ok', name: 'X', version: '1.0.0', main });
      expect(r.manifest).toBeUndefined();
      expect(r.errors[0]).toMatch(/main/i);
    }
  });
});

describe('createPluginHost: права и API', () => {
  it('с полными правами регистрирует команды, пункты, темы и типы блоков', () => {
    const host = makeHost();
    const cmd = () => {};
    expect(host.api.commands.add({ id: 'demo.cmd', title: 'Команда', hint: 'Подсказка', run: cmd })).toBe(true);
    expect(host.api.commands.add({ id: 'demo.cmd', title: 'Дубликат', run: cmd })).toBe(false);
    expect(host.api.commands.add({ id: 'demo.cmd2', title: 'Команда 2' })).toBe(true);
    expect(host.api.commands.list().map((c) => c.id)).toEqual(['demo.cmd', 'demo.cmd2']);
    expect(typeof host.api.commands.list()[1].run).toBe('function');

    // Вызов коллекции как функции — то же самое, что add.
    expect(host.api.slashItems({ id: 'demo.slash', title: 'Пункт', icon: '#' })).toBe(true);
    expect(host.api.slashItems.add({ id: '', title: 'Плохой' })).toBe(false);
    expect(host.api.slashItems.length).toBe(1);

    expect(host.api.themes({ id: 'demo.theme', name: 'Тема', vars: { '--ws-accent': '#123456' }, dark: true })).toBe(true);
    expect(host.api.themes.list()[0].vars).toEqual({ '--ws-accent': '#123456' });
    expect(host.api.themes.list()[0].dark).toBe(true);

    expect(host.api.blockTypes({ type: 'demo-block', title: 'Блок', icon: '§' })).toBe(true);
    expect(host.api.blockTypes.list()[0].type).toBe('demo-block');

    expect(host.revoked).toBe(false);
    expect(host.api.can('vault.read')).toBe(false);
    expect(host.api.can('commands')).toBe(true);
  });

  it('права реально ограничивают вклады: без права add возвращает false', () => {
    const onlyCommands = makeHost({ id: 'c1', permissions: ['commands'] });
    expect(onlyCommands.api.commands.allowed).toBe(true);
    expect(onlyCommands.api.commands.add({ id: 'c1.cmd', title: 'C' })).toBe(true);
    expect(onlyCommands.api.slashItems.allowed).toBe(false);
    expect(onlyCommands.api.slashItems.add({ id: 'c1.s', title: 'S' })).toBe(false);
    expect(onlyCommands.api.themes.add({ id: 't', name: 'T', vars: {} })).toBe(false);
    expect(onlyCommands.api.blockTypes.add({ type: 'b', title: 'B' })).toBe(false);
    expect(onlyCommands.api.slashItems.list()).toEqual([]);

    const empty = makeHost({ id: 'c2', permissions: [] });
    expect(empty.api.commands.add({ id: 'c2.cmd', title: 'C' })).toBe(false);
    expect(empty.api.commands.allowed).toBe(false);
    expect(empty.api.can('vault.write')).toBe(false);

    const vaultOnly = makeHost({ id: 'c3', permissions: ['vault.read', 'vault.write', 'ui'] });
    expect(vaultOnly.api.can('vault.read')).toBe(true);
    expect(vaultOnly.api.can('vault.write')).toBe(true);
    expect(vaultOnly.api.can('ui')).toBe(true);
    expect(vaultOnly.api.can('commands')).toBe(false);
  });

  it('события: on/emit с отпиской, несколько подписчиков, ошибка обработчика не ломает остальных', () => {
    const host = makeHost();
    const seen: unknown[] = [];
    const off1 = host.api.on('change', (p) => seen.push(['a', p]));
    const off2 = host.api.on('change', (p) => seen.push(['b', p]));
    const offBad = host.api.on('change', () => {
      throw new Error('сбой');
    });
    expect(typeof off1).toBe('function');

    expect(host.api.emit('change', 42)).toBe(2);
    expect(seen).toEqual([
      ['a', 42],
      ['b', 42],
    ]);

    off1();
    off1();
    expect(host.api.emit('change', 7)).toBe(1);
    expect(seen).toEqual([
      ['a', 42],
      ['b', 42],
      ['b', 7],
    ]);
    offBad();
    off2();
    expect(host.api.emit('change', 1)).toBe(0);
    expect(host.api.emit('', 1)).toBe(0);
  });

  it('dispose очищает подписки и данные, отзывает api и идемпотентен', () => {
    const host = makeHost();
    const seen: unknown[] = [];
    host.api.on('tick', (p) => seen.push(p));
    host.api.commands.add({ id: 'demo.cmd', title: 'Команда' });
    host.api.slashItems.add({ id: 'demo.slash', title: 'Пункт' });
    host.dispose();
    expect(host.revoked).toBe(true);
    expect(host.api.emit('tick', 1)).toBe(0);
    expect(host.api.commands.list()).toEqual([]);
    expect(host.api.slashItems.list()).toEqual([]);
    expect(host.api.commands.add({ id: 'new.cmd', title: 'Новая' })).toBe(false);
    expect(host.api.on('tick', () => {})).toBeTypeOf('function');
    host.api.on('tick', () => {})();
    host.dispose();
    expect(seen).toEqual([]);
    expect(host.api.can('commands')).toBe(false);
  });

  it('начальные данные из options добавляются только при наличии прав', () => {
    const host = createPluginHost(
      { id: 'seed', name: 'Seed', version: '1.0.0', main: 'main.js', permissions: ['slash'] },
      {
        commands: [{ id: 'seed.cmd', title: 'C', run: () => {} }],
        slashItems: [{ id: 'seed.slash', title: 'S' }],
      },
    );
    expect(host.api.commands.list()).toEqual([]);
    expect(host.api.slashItems.list().map((s) => s.id)).toEqual(['seed.slash']);
  });

  it('createPluginHost бросает ошибку на некорректном манифесте', () => {
    expect(() => createPluginHost({ id: 'BAD', name: '', version: '', permissions: [] })).toThrow(/манифест/i);
  });
});

describe('loadPluginFromFiles', () => {
  const manifestJson = JSON.stringify({
    id: 'vault-plugin',
    name: 'Плагин из vault',
    version: '1.0.0',
    permissions: ['commands', 'slash'],
  });
  const mainCode = [
    'api.commands.add({ id: "vault-plugin.cmd", title: "Команда из main", run: function () { exports.ran = true; } });',
    'api.slashItems.add({ id: "vault-plugin.slash", title: "Пункт из main", icon: "+" });',
    'api.themes.add({ id: "vault-plugin.theme", name: "Без права", vars: {} });',
    'exports.version = "1.0.0";',
    'exports.greet = function () { return "привет"; };',
  ].join('\n');

  it('загружает плагин по указанной папке, регистрирует вклады с учётом прав и возвращает exports', () => {
    const res = loadPluginFromFiles(
      {
        'plugins/vault-plugin/manifest.json': manifestJson,
        'plugins/vault-plugin/main.js': mainCode,
        'plugins/other/manifest.json': '{}',
      },
      'plugins/vault-plugin',
    );
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.manifest.id).toBe('vault-plugin');
    expect(res.exports.version).toBe('1.0.0');
    expect(typeof res.exports.greet).toBe('function');
    expect((res.exports.greet as () => string)()).toBe('привет');
    expect(res.host.api.commands.list().map((c) => c.id)).toEqual(['vault-plugin.cmd']);
    expect(res.host.api.slashItems.list().map((s) => s.id)).toEqual(['vault-plugin.slash']);
    // Права 'themes' нет — тема не зарегистрирована.
    expect(res.host.api.themes.list()).toEqual([]);
    // run команды работает и видит exports.
    res.host.api.commands.list()[0].run();
    expect(res.exports.ran).toBe(true);
  });

  it('находит папку плагина автоматически и нормализует пути с обратными слэшами', () => {
    const res = loadPluginFromFiles({
      'vault\\plugins\\auto\\manifest.json': manifestJson,
      'vault\\plugins\\auto\\main.js': mainCode,
    });
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.manifest.id).toBe('vault-plugin');
    expect(res.host.api.commands.list()).toHaveLength(1);
  });

  it('поддерживает пользовательский main из манифеста и вложенные файлы', () => {
    const manifest = JSON.stringify({
      id: 'custom-main',
      name: 'Свой вход',
      version: '1.0.0',
      main: 'src/index.js',
      permissions: ['commands'],
    });
    const res = loadPluginFromFiles(
      {
        'plugins/custom/main.json': '',
        'plugins/custom/manifest.json': manifest,
        'plugins/custom/src/index.js': 'api.commands.add({ id: "custom.cmd", title: "C" }); exports.ok = 1;',
      },
      'plugins/custom',
    );
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.manifest.main).toBe('src/index.js');
    expect(res.exports.ok).toBe(1);
    expect(res.host.api.commands.list()[0].id).toBe('custom.cmd');
  });

  it('возвращает ошибки для отсутствующего manifest.json, битого манифеста и отсутствующего main', () => {
    const noManifest = loadPluginFromFiles({ 'plugins/x/main.js': '' }, 'plugins/x');
    expect('error' in noManifest && noManifest.error).toMatch(/manifest\.json/i);

    const noManifestAny = loadPluginFromFiles({ 'readme.txt': 'x' });
    expect('error' in noManifestAny && noManifestAny.error).toMatch(/manifest\.json/i);

    const badManifest = loadPluginFromFiles(
      { 'plugins/x/manifest.json': '{битый', 'plugins/x/main.js': '' },
      'plugins/x',
    );
    expect('error' in badManifest && badManifest.error).toMatch(/манифест/i);

    const noMain = loadPluginFromFiles({ 'plugins/x/manifest.json': manifestJson }, 'plugins/x');
    expect('error' in noMain && noMain.error).toMatch(/main\.js/i);
  });

  it('перехватывает исключения исполнения main и возвращает их строкой', () => {
    const res = loadPluginFromFiles(
      {
        'plugins/broken/manifest.json': JSON.stringify({ id: 'broken', name: 'B', version: '1.0.0' }),
        'plugins/broken/main.js': 'throw new Error("взрыв в main");',
      },
      'plugins/broken',
    );
    expect('error' in res).toBe(true);
    if ('error' in res) {
      expect(res.error).toMatch(/Ошибка выполнения плагина «broken»/);
      expect(res.error).toMatch(/взрыв в main/);
    }
    // Синтаксическая ошибка тоже перехватывается.
    const syntax = loadPluginFromFiles(
      {
        'plugins/syntax/manifest.json': JSON.stringify({ id: 'syntax', name: 'S', version: '1.0.0' }),
        'plugins/syntax/main.js': 'function (',
      },
      'plugins/syntax',
    );
    expect('error' in syntax).toBe(true);
  });
});

describe('хелперы меню/палитры', () => {
  it('collectSlashItems/collectThemes/collectCommands фильтруют по правам и помечают pluginId', () => {
    const full = makeHost({ id: 'full' });
    full.api.commands.add({ id: 'shared.cmd', title: 'F' });
    full.api.slashItems.add({ id: 'full.slash', title: 'Пункт F' });
    full.api.themes.add({ id: 'full.theme', name: 'Тема F', vars: { '--x': '1' } });
    full.api.blockTypes.add({ type: 'full-block', title: 'Блок F' });

    const limited = makeHost({ id: 'limited', permissions: ['commands'] });
    limited.api.commands.add({ id: 'shared.cmd', title: 'L' });
    limited.api.commands.add({ id: 'limited.cmd', title: 'L2' });

    const disposed = makeHost({ id: 'disposed' });
    disposed.api.commands.add({ id: 'gone.cmd', title: 'G' });
    disposed.api.slashItems.add({ id: 'gone.slash', title: 'GS' });
    disposed.dispose();

    const hosts = [full, limited, disposed];
    const slash = collectSlashItems(hosts);
    expect(slash).toEqual([{ id: 'full.slash', title: 'Пункт F', pluginId: 'full' }]);
    const themes = collectThemes(hosts);
    expect(themes.map((t) => [t.id, t.pluginId])).toEqual([['full.theme', 'full']]);
    const commands = collectCommands(hosts);
    expect(commands.map((c) => [c.id, c.pluginId])).toEqual([
      ['shared.cmd', 'full'],
      ['shared.cmd', 'limited'],
      ['limited.cmd', 'limited'],
    ]);
    const blocks = collectBlockTypes(hosts);
    expect(blocks.map((b) => [b.type, b.pluginId])).toEqual([['full-block', 'full']]);
  });

  it('findDuplicateIds находит конфликтующие id в порядке первого конфликта', () => {
    expect(
      findDuplicateIds([
        { id: 'a' },
        { id: 'b' },
        { id: 'a' },
        { id: 'a' },
        { id: 'c' },
        { id: 'b' },
      ]),
    ).toEqual(['a', 'b']);
    expect(findDuplicateIds([{ id: 'x' }, { id: 'y' }])).toEqual([]);
    expect(findDuplicateIds([])).toEqual([]);
    const dup = findDuplicateIds(collectCommands([makeHost({ id: 'one' }), makeHost({ id: 'two' })]));
    expect(dup).toEqual([]);
  });
});
