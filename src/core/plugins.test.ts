import { describe, expect, it, vi } from 'vitest';
import {
  PluginRegistry,
  builtinPlugins,
  createPluginRegistry,
  definePlugin,
} from './plugins';
import type { AppPlugin, PluginApi } from './plugins';

function makePlugin(id: string, setup: (api: PluginApi) => void): AppPlugin {
  return definePlugin({ id, name: `Плагин ${id}`, version: '1.0.0' }, setup);
}

function fullPlugin(id: string): AppPlugin {
  return makePlugin(id, (api) => {
    api.registerCommand({ id: `${id}.cmd`, title: `Команда ${id}`, run: () => {} });
    api.registerSlashItem({ id: `${id}.slash`, title: `Пункт ${id}`, hint: 'Подсказка' });
    api.registerTheme({
      id: `${id}.theme`,
      name: `Тема ${id}`,
      vars: { '--ws-accent': '#123456' },
      dark: true,
    });
    api.registerBlockType({ type: `${id}-block`, title: `Блок ${id}`, icon: '#' });
  });
}

describe('definePlugin', () => {
  it('возвращает плагин с манифестом и функцией setup', () => {
    const setup = () => {};
    const manifest = { id: 'my-plugin', name: 'Мой плагин', version: '1.0.0' };
    const plugin = definePlugin(manifest, setup);
    expect(plugin.manifest).toEqual(manifest);
    expect(plugin.setup).toBe(setup);
  });

  it('принимает допустимые id', () => {
    for (const id of ['a', '0plugin', 'word-count', 'word_count', 'word.count', 'a1-b2_c3.d']) {
      expect(() => definePlugin({ id, name: 'Имя', version: '1.0.0' }, () => {})).not.toThrow();
    }
  });

  it('отклоняет некорректный id с понятным сообщением', () => {
    for (const id of ['', 'WordCount', '-bad', '_bad', '.bad', 'bad id', 'плохой', 'bad/id']) {
      expect(() => definePlugin({ id, name: 'Имя', version: '1.0.0' }, () => {}))
        .toThrow(/id плагина|идентификатор/i);
    }
  });

  it('отклоняет пустые name и version', () => {
    expect(() => definePlugin({ id: 'my-plugin', name: '', version: '1.0.0' }, () => {}))
      .toThrow(/название/i);
    expect(() => definePlugin({ id: 'my-plugin', name: '   ', version: '1.0.0' }, () => {}))
      .toThrow(/название/i);
    expect(() => definePlugin({ id: 'my-plugin', name: 'Имя', version: '' }, () => {}))
      .toThrow(/версия/i);
    expect(() => definePlugin({ id: 'my-plugin', name: 'Имя', version: '   ' }, () => {}))
      .toThrow(/версия/i);
  });
});

describe('PluginRegistry: регистрация и состояние', () => {
  it('регистрирует плагин включённым по умолчанию и отдаёт его в list()/get()/isEnabled()', () => {
    const registry = new PluginRegistry();
    const setup = vi.fn();
    const plugin = makePlugin('alpha', setup);
    registry.register(plugin);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(registry.isEnabled('alpha')).toBe(true);
    expect(registry.get('alpha')).toBe(plugin);
    expect(registry.list()).toEqual([{ manifest: plugin.manifest, enabled: true }]);
  });

  it('учитывает initialEnabled из конструктора и не вызывает setup у выключенного плагина', () => {
    const registry = new PluginRegistry({ beta: false, alpha: true });
    const setupA = vi.fn((api: PluginApi) => {
      api.registerCommand({ id: 'a.cmd', title: 'A', run: () => {} });
    });
    const setupB = vi.fn((api: PluginApi) => {
      api.registerCommand({ id: 'b.cmd', title: 'B', run: () => {} });
    });
    registry.register(makePlugin('alpha', setupA));
    registry.register(makePlugin('beta', setupB));
    expect(setupA).toHaveBeenCalledTimes(1);
    expect(setupB).not.toHaveBeenCalled();
    expect(registry.isEnabled('alpha')).toBe(true);
    expect(registry.isEnabled('beta')).toBe(false);
    expect(registry.commands().map((c) => c.id)).toEqual(['a.cmd']);
    expect(registry.list().map((i) => [i.manifest.id, i.enabled])).toEqual([
      ['alpha', true],
      ['beta', false],
    ]);
  });

  it('повторная регистрация id выбрасывает ошибку и не ломает существующий плагин', () => {
    const registry = new PluginRegistry();
    registry.register(fullPlugin('alpha'));
    const dupSetup = vi.fn();
    expect(() => registry.register(makePlugin('alpha', dupSetup))).toThrow(/уже зарегистрирован/i);
    expect(dupSetup).not.toHaveBeenCalled();
    expect(registry.list()).toHaveLength(1);
    expect(registry.commands().map((c) => c.id)).toEqual(['alpha.cmd']);
  });

  it('register проверяет манифест и не регистрирует плагин с невалидным манифестом', () => {
    const registry = new PluginRegistry();
    const bad: AppPlugin = {
      manifest: { id: 'Bad', name: 'Имя', version: '1.0.0' },
      setup: () => {},
    };
    expect(() => registry.register(bad)).toThrow(/id плагина/i);
    expect(registry.list()).toEqual([]);
    expect(registry.isEnabled('Bad')).toBe(false);
  });

  it('отдаёт вклады включённых плагинов в порядке регистрации', () => {
    const registry = new PluginRegistry({ second: false });
    registry.register(makePlugin('first', (api) => {
      api.registerCommand({ id: '1', title: 'Один', run: () => {} });
      api.registerCommand({ id: '2', title: 'Два', run: () => {} });
    }));
    registry.register(makePlugin('second', (api) => {
      api.registerCommand({ id: '3', title: 'Три', run: () => {} });
    }));
    registry.register(makePlugin('third', (api) => {
      api.registerCommand({ id: '4', title: 'Четыре', run: () => {} });
    }));
    expect(registry.list().map((i) => i.manifest.id)).toEqual(['first', 'second', 'third']);
    expect(registry.commands().map((c) => c.id)).toEqual(['1', '2', '4']);
    registry.setEnabled('second', true);
    expect(registry.commands().map((c) => c.id)).toEqual(['1', '2', '3', '4']);
  });

  it('api.pluginId совпадает с id плагина и не префиксует id вкладов', () => {
    const registry = new PluginRegistry();
    let seenId = '';
    registry.register(makePlugin('alpha', (api) => {
      seenId = api.pluginId;
      api.registerCommand({ id: 'verbatim-id', title: 'Команда', run: () => {} });
    }));
    expect(seenId).toBe('alpha');
    expect(registry.commands()[0].id).toBe('verbatim-id');
  });

  it('setEnabled(false) скрывает вклады без потери описания, setEnabled(true) восстанавливает их повторным setup', () => {
    const registry = new PluginRegistry();
    const setup = vi.fn((api: PluginApi) => {
      api.registerCommand({ id: 'c1', title: 'Команда', run: () => {} });
      api.registerSlashItem({ id: 's1', title: 'Пункт' });
      api.registerTheme({ id: 't1', name: 'Тема', vars: { '--ws-accent': '#123456' } });
      api.registerBlockType({ type: 'bt1', title: 'Блок' });
    });
    registry.register(makePlugin('alpha', setup));
    expect(setup).toHaveBeenCalledTimes(1);
    expect(registry.commands()).toHaveLength(1);
    expect(registry.getTheme('t1')).toBeDefined();

    expect(registry.setEnabled('alpha', false)).toBe(true);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(registry.isEnabled('alpha')).toBe(false);
    expect(registry.commands()).toEqual([]);
    expect(registry.slashItems()).toEqual([]);
    expect(registry.themes()).toEqual([]);
    expect(registry.blockTypes()).toEqual([]);
    expect(registry.getTheme('t1')).toBeUndefined();
    expect(registry.list()).toEqual([{ manifest: { id: 'alpha', name: 'Плагин alpha', version: '1.0.0' }, enabled: false }]);

    expect(registry.setEnabled('alpha', true)).toBe(true);
    expect(setup).toHaveBeenCalledTimes(2);
    expect(registry.isEnabled('alpha')).toBe(true);
    expect(registry.commands().map((c) => c.id)).toEqual(['c1']);
    expect(registry.slashItems().map((i) => i.id)).toEqual(['s1']);
    expect(registry.themes().map((t) => t.id)).toEqual(['t1']);
    expect(registry.blockTypes().map((b) => b.type)).toEqual(['bt1']);
    expect(registry.getTheme('t1')?.vars).toEqual({ '--ws-accent': '#123456' });
  });

  it('повторное setEnabled(true) для включённого плагина не вызывает setup повторно', () => {
    const registry = new PluginRegistry();
    const setup = vi.fn();
    registry.register(makePlugin('alpha', setup));
    expect(registry.setEnabled('alpha', true)).toBe(true);
    expect(setup).toHaveBeenCalledTimes(1);
  });

  it('вызовы старого api после отключения плагина игнорируются', () => {
    const registry = new PluginRegistry();
    const apiRef: { current?: PluginApi } = {};
    registry.register(makePlugin('alpha', (api) => {
      apiRef.current = api;
      api.registerCommand({ id: 'c1', title: 'Первая', run: () => {} });
    }));
    registry.setEnabled('alpha', false);
    apiRef.current?.registerCommand({ id: 'c2', title: 'Вторая', run: () => {} });
    registry.setEnabled('alpha', true);
    expect(registry.commands().map((c) => c.id)).toEqual(['c1']);
  });

  it('setEnabled для неизвестного плагина возвращает false без побочных эффектов', () => {
    const registry = new PluginRegistry();
    expect(registry.setEnabled('ghost', true)).toBe(false);
    expect(registry.setEnabled('ghost', false)).toBe(false);
    expect(registry.isEnabled('ghost')).toBe(false);
    expect(registry.get('ghost')).toBeUndefined();
  });

  it('unregister удаляет плагин и его вклады; плагин можно зарегистрировать снова', () => {
    const registry = new PluginRegistry();
    const plugin = fullPlugin('alpha');
    registry.register(plugin);
    registry.register(fullPlugin('beta'));
    registry.unregister('alpha');
    expect(registry.get('alpha')).toBeUndefined();
    expect(registry.isEnabled('alpha')).toBe(false);
    expect(registry.commands().map((c) => c.id)).toEqual(['beta.cmd']);
    expect(registry.slashItems().map((i) => i.id)).toEqual(['beta.slash']);
    expect(registry.themes().map((t) => t.id)).toEqual(['beta.theme']);
    expect(registry.blockTypes().map((b) => b.type)).toEqual(['beta-block']);
    expect(() => registry.register(plugin)).not.toThrow();
    expect(registry.isEnabled('alpha')).toBe(true);
    expect(registry.list().map((i) => i.manifest.id)).toEqual(['beta', 'alpha']);
  });

  it('unregister для неизвестного плагина ничего не делает', () => {
    const registry = new PluginRegistry();
    registry.register(fullPlugin('alpha'));
    expect(() => registry.unregister('ghost')).not.toThrow();
    expect(registry.list()).toHaveLength(1);
  });

  it('дублирующиеся id вкладов игнорируются без исключения; скрыть владение первым плагином раскрывает вклад второго', () => {
    const registry = new PluginRegistry();
    registry.register(makePlugin('first', (api) => {
      api.registerCommand({ id: 'same-cmd', title: 'Первая команда', run: () => {} });
      api.registerSlashItem({ id: 'same-slash', title: 'Первый пункт' });
      api.registerTheme({ id: 'same-theme', name: 'Первая тема', vars: { '--ws-accent': '#111111' } });
      api.registerBlockType({ type: 'same-block', title: 'Первый блок' });
    }));
    expect(() => registry.register(makePlugin('second', (api) => {
      api.registerCommand({ id: 'same-cmd', title: 'Вторая команда', run: () => {} });
      api.registerSlashItem({ id: 'same-slash', title: 'Второй пункт' });
      api.registerTheme({ id: 'same-theme', name: 'Вторая тема', vars: { '--ws-accent': '#222222' } });
      api.registerBlockType({ type: 'same-block', title: 'Второй блок' });
    }))).not.toThrow();

    expect(registry.commands().map((c) => c.title)).toEqual(['Первая команда']);
    expect(registry.slashItems().map((i) => i.title)).toEqual(['Первый пункт']);
    expect(registry.themes().map((t) => t.name)).toEqual(['Первая тема']);
    expect(registry.getTheme('same-theme')?.vars['--ws-accent']).toBe('#111111');
    expect(registry.blockTypes().map((b) => b.title)).toEqual(['Первый блок']);

    registry.setEnabled('first', false);
    expect(registry.commands().map((c) => c.title)).toEqual(['Вторая команда']);
    expect(registry.slashItems().map((i) => i.title)).toEqual(['Второй пункт']);
    expect(registry.themes().map((t) => t.name)).toEqual(['Вторая тема']);
    expect(registry.getTheme('same-theme')?.vars['--ws-accent']).toBe('#222222');
    expect(registry.blockTypes().map((b) => b.title)).toEqual(['Второй блок']);

    registry.setEnabled('second', false);
    registry.setEnabled('first', true);
    expect(registry.commands().map((c) => c.title)).toEqual(['Первая команда']);
  });

  it('clear удаляет все плагины и вклады; плагин можно зарегистрировать снова', () => {
    const registry = new PluginRegistry();
    registry.register(fullPlugin('alpha'));
    registry.register(fullPlugin('beta'));
    registry.clear();
    expect(registry.list()).toEqual([]);
    expect(registry.commands()).toEqual([]);
    expect(registry.get('alpha')).toBeUndefined();
    expect(registry.isEnabled('alpha')).toBe(false);
    expect(() => registry.register(fullPlugin('alpha'))).not.toThrow();
    expect(registry.isEnabled('alpha')).toBe(true);
  });
});

describe('builtinPlugins', () => {
  it('содержит минимум два плагина с уникальными валидными id и метаданными', () => {
    expect(builtinPlugins.length).toBeGreaterThanOrEqual(2);
    const ids = new Set(builtinPlugins.map((p) => p.manifest.id));
    expect(ids.size).toBe(builtinPlugins.length);
    expect(ids.has('word-count')).toBe(true);
    for (const p of builtinPlugins) {
      expect(p.manifest.name.trim().length).toBeGreaterThan(0);
      expect(p.manifest.version.trim().length).toBeGreaterThan(0);
    }
  });

  it('все встроенные плагины регистрируются без ошибок и дают команды, пункты, темы и блоки', () => {
    const registry = new PluginRegistry();
    for (const p of builtinPlugins) {
      expect(() => registry.register(p)).not.toThrow();
    }
    expect(registry.commands().length).toBeGreaterThanOrEqual(1);
    expect(registry.slashItems().length).toBeGreaterThanOrEqual(1);
    expect(registry.themes().length).toBeGreaterThanOrEqual(1);
    expect(registry.blockTypes().length).toBeGreaterThanOrEqual(1);
    expect(registry.list().every((i) => i.enabled)).toBe(true);

    const countCmd = registry.commands().find((c) => c.title === 'Посчитать слова');
    expect(countCmd).toBeDefined();
    expect(() => countCmd?.run()).not.toThrow();

    const ocean = registry.getTheme('ocean');
    expect(ocean).toBeDefined();
    expect(ocean?.vars).toEqual({
      '--ws-accent': '#2f5b74',
      '--ws-accent-soft': '#e1ecf1',
    });
  });

  it('встроенные плагины регистрируются в независимых реестрах', () => {
    const a = new PluginRegistry();
    const b = new PluginRegistry();
    for (const p of builtinPlugins) {
      a.register(p);
      b.register(p);
    }
    expect(a.commands().map((c) => c.id)).toEqual(b.commands().map((c) => c.id));
    expect(b.getTheme('ocean')?.vars['--ws-accent-soft']).toBe('#e1ecf1');
  });
});

describe('createPluginRegistry', () => {
  it('возвращает экземпляр PluginRegistry с картой initialEnabled', () => {
    const registry = createPluginRegistry({ off: false });
    expect(registry).toBeInstanceOf(PluginRegistry);
    registry.register(fullPlugin('off'));
    registry.register(fullPlugin('on'));
    expect(registry.isEnabled('off')).toBe(false);
    expect(registry.isEnabled('on')).toBe(true);
    expect(registry.commands().map((c) => c.id)).toEqual(['on.cmd']);
  });

  it('создаёт пустой реестр без аргументов', () => {
    const registry = createPluginRegistry();
    expect(registry).toBeInstanceOf(PluginRegistry);
    expect(registry.list()).toEqual([]);
  });
});
