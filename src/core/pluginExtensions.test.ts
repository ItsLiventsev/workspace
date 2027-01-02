import { describe, expect, it } from 'vitest';
import {
  EXTENSION_POINTS,
  EXTENSION_POINT_PERMISSIONS,
  ExtensionRegistry,
  createExtensionRegistry,
  isValidExtensionPoint,
  makeExtensionId,
  requiredPermissionsFor,
  serializeExtensions,
  validateExtensionPayload,
  type ExtensionRegisterResult,
  type RegisteredExtension,
} from './pluginExtensions';

function expectOk(result: ExtensionRegisterResult): RegisteredExtension {
  if (!result.ok) throw new Error(`Ожидалась успешная регистрация: ${result.error}`);
  return result.extension;
}

function expectFail(result: ExtensionRegisterResult): { code: string; error: string } {
  if (result.ok) throw new Error('Ожидался отказ регистрации');
  return { code: result.code, error: result.error };
}

function fullRegistry(options: Parameters<typeof createExtensionRegistry>[0] = {}): ExtensionRegistry {
  const reg = new ExtensionRegistry(options);
  reg.setPermissions('plug.full', [
    'ui',
    'commands',
    'slash',
    'blockTypes',
    'vault.read',
    'vault.write',
  ]);
  return reg;
}

describe('точки расширения и права', () => {
  it('содержит все восемь точек', () => {
    expect(EXTENSION_POINTS).toEqual([
      'settings-section',
      'sidebar-widget',
      'slash-item',
      'command',
      'block-renderer',
      'exporter',
      'protocol-handler',
      'status-bar',
    ]);
    for (const point of EXTENSION_POINTS) {
      expect(isValidExtensionPoint(point)).toBe(true);
      expect(requiredPermissionsFor(point)).not.toBeNull();
      expect(EXTENSION_POINT_PERMISSIONS[point].plugin2).toBeTruthy();
    }
    expect(isValidExtensionPoint('unknown')).toBe(false);
    expect(requiredPermissionsFor('unknown' as never)).toBeNull();
  });
});

describe('регистрация расширений', () => {
  it('регистрирует расширение с полным id pluginId:localId', () => {
    const reg = fullRegistry();
    const ext = expectOk(
      reg.register({
        pluginId: 'plug.full',
        point: 'sidebar-widget',
        id: 'weather',
        title: 'Погода',
        description: 'Виджет погоды',
        priority: 10,
        payload: { city: 'Москва' },
      }),
    );
    expect(ext.id).toBe('plug.full:weather');
    expect(ext.localId).toBe('weather');
    expect(ext.pluginId).toBe('plug.full');
    expect(ext.point).toBe('sidebar-widget');
    expect(ext.title).toBe('Погода');
    expect(ext.description).toBe('Виджет погоды');
    expect(ext.priority).toBe(10);
    expect(ext.payload).toEqual({ city: 'Москва' });
    expect(makeExtensionId('plug.full', 'weather')).toBe('plug.full:weather');
    expect(reg.size).toBe(1);
    expect(reg.get('plug.full:weather')).toBe(ext);
    expect(reg.has('plug.full:weather')).toBe(true);
  });

  it('разрешает точки по правам pluginHost', () => {
    const reg = fullRegistry();
    for (const point of EXTENSION_POINTS) {
      const res = reg.register({
        pluginId: 'plug.full',
        point,
        id: `ext-${point}`,
        title: `Расширение ${point}`,
      });
      expect(res.ok).toBe(true);
    }
    expect(reg.size).toBe(EXTENSION_POINTS.length);
  });

  it('отклоняет регистрацию без нужного права', () => {
    const reg = createExtensionRegistry();
    reg.setPermissions('plug.ui', ['ui']);
    reg.setPermissions('plug.cmd', ['commands']);

    expect(expectFail(reg.register({
      pluginId: 'plug.ui',
      point: 'command',
      id: 'run',
      title: 'Команда',
    })).code).toBe('permission_denied');

    expect(expectFail(reg.register({
      pluginId: 'plug.ui',
      point: 'slash-item',
      id: 'slash',
      title: 'Слэш',
    })).code).toBe('permission_denied');

    expect(expectFail(reg.register({
      pluginId: 'plug.cmd',
      point: 'settings-section',
      id: 'section',
      title: 'Секция',
    })).code).toBe('permission_denied');

    // Права на ui достаточно для UI-точек.
    expect(reg.register({
      pluginId: 'plug.ui',
      point: 'status-bar',
      id: 'status',
      title: 'Статус',
    }).ok).toBe(true);
  });

  it('понимает права песочницы (vault:read / vault:write / ui)', () => {
    const reg = createExtensionRegistry({
      permissions: {
        'sb.read': ['vault:read', 'ui'],
        'sb.write': ['vault:write'],
      },
    });
    expect(reg.canRegister('sb.read', 'exporter')).toBe(true);
    expect(reg.canRegister('sb.read', 'protocol-handler')).toBe(false);
    expect(reg.canRegister('sb.read', 'status-bar')).toBe(true);
    expect(reg.canRegister('sb.write', 'protocol-handler')).toBe(true);
    expect(reg.canRegister('sb.write', 'exporter')).toBe(false);
    expect(reg.canRegister('sb.write', 'command')).toBe(false);

    expect(reg.register({
      pluginId: 'sb.read',
      point: 'exporter',
      id: 'md-export',
      title: 'Экспорт MD',
    }).ok).toBe(true);
    expect(reg.register({
      pluginId: 'sb.write',
      point: 'protocol-handler',
      id: 'open-link',
      title: 'Открытие ссылок',
    }).ok).toBe(true);
  });

  it('проверяет владельца: неизвестный плагин, несовпадение actor, неактивность', () => {
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'], 'plug.b': ['ui'] },
      isPluginActive: (id) => id !== 'plug.b',
    });
    const input = { pluginId: 'plug.a', point: 'status-bar' as const, id: 's', title: 'Статус' };

    expect(expectFail(reg.register({ ...input, pluginId: 'plug.unknown' })).code).toBe(
      'owner_unknown',
    );
    expect(expectFail(reg.register({ ...input, pluginId: 'plug.b' })).code).toBe('owner_inactive');
    expect(expectFail(reg.register(input, 'plug.b')).code).toBe('owner_mismatch');
    expect(reg.register(input, 'plug.a').ok).toBe(true);
    // Без actor владелец подтверждается по pluginId (другой localId, чтобы не было дубля).
    expect(reg.register({ ...input, id: 's2' }).ok).toBe(true);
  });

  it('отклоняет дубли id внутри плагина и разрешает одинаковый localId у разных плагинов', () => {
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'], 'plug.b': ['ui'] },
    });
    expect(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'clock', title: 'Часы' }).ok).toBe(true);
    expect(
      expectFail(reg.register({ pluginId: 'plug.a', point: 'sidebar-widget', id: 'clock', title: 'Ещё часы' })).code,
    ).toBe('duplicate_id');
    expect(reg.register({ pluginId: 'plug.b', point: 'status-bar', id: 'clock', title: 'Часы B' }).ok).toBe(true);
    expect(reg.size).toBe(2);
  });

  it('учитывает лимит расширений на плагин', () => {
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'] },
      maxExtensionsPerPlugin: 2,
    });
    expect(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'one', title: '1' }).ok).toBe(true);
    expect(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'two', title: '2' }).ok).toBe(true);
    expect(expectFail(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'three', title: '3' })).code).toBe(
      'limit_exceeded',
    );
  });

  it('валидирует вход: объект, pluginId, точка, id, название, описание, приоритет', () => {
    const reg = fullRegistry();
    expect(expectFail(reg.register(null)).code).toBe('invalid_input');
    expect(expectFail(reg.register([])).code).toBe('invalid_input');
    expect(expectFail(reg.register({ pluginId: 'Bad ID', point: 'status-bar', id: 'a', title: 'A' })).code).toBe(
      'invalid_owner',
    );
    expect(expectFail(reg.register({ pluginId: 'plug.full', point: 'nope', id: 'a', title: 'A' })).code).toBe(
      'invalid_point',
    );
    expect(expectFail(reg.register({ pluginId: 'plug.full', point: 'status-bar', id: 'Bad Id', title: 'A' })).code).toBe(
      'invalid_id',
    );
    expect(expectFail(reg.register({ pluginId: 'plug.full', point: 'status-bar', id: 'a', title: '   ' })).code).toBe(
      'invalid_title',
    );
    expect(expectFail(reg.register({
      pluginId: 'plug.full',
      point: 'status-bar',
      id: 'a',
      title: 'A',
      description: 42,
    })).code).toBe('invalid_description');
    expect(expectFail(reg.register({
      pluginId: 'plug.full',
      point: 'status-bar',
      id: 'a',
      title: 'A',
      priority: Number.POSITIVE_INFINITY,
    })).code).toBe('invalid_priority');
    expect(expectFail(reg.register({
      pluginId: 'plug.full',
      point: 'status-bar',
      id: 'a',
      title: 'A',
      priority: 999999,
    })).code).toBe('invalid_priority');
  });
});

describe('безопасная валидация и сериализация payload', () => {
  it('принимает JSON-совместимые значения и возвращает копию', () => {
    const value = { a: 1, b: [true, null, 'x'], c: { d: -2.5 } };
    const res = validateExtensionPayload(value);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual(value);
      expect(res.value).not.toBe(value);
    }
  });

  it('отклоняет функции, NaN, undefined, циклы и опасные ключи', () => {
    expect(validateExtensionPayload({ fn: () => 1 }).ok).toBe(false);
    expect(validateExtensionPayload({ n: Number.NaN }).ok).toBe(false);
    expect(validateExtensionPayload({ n: Number.POSITIVE_INFINITY }).ok).toBe(false);
    expect(validateExtensionPayload({ a: undefined }).ok).toBe(false);
    expect(validateExtensionPayload({ d: new Date() }).ok).toBe(false);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(validateExtensionPayload(cyclic).ok).toBe(false);
    const proto = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(validateExtensionPayload(proto).ok).toBe(false);
    expect(validateExtensionPayload('x'.repeat(100), 10).ok).toBe(false);
  });

  it('отклоняет невалидный payload при регистрации с кодом invalid_payload', () => {
    const reg = fullRegistry();
    const res = reg.register({
      pluginId: 'plug.full',
      point: 'status-bar',
      id: 'bad',
      title: 'Плохие данные',
      payload: { fn: () => 1 },
    });
    expect(expectFail(res).code).toBe('invalid_payload');
    expect(reg.size).toBe(0);
  });

  it('копирует и замораживает payload, входные данные не влияют на реестр', () => {
    const reg = fullRegistry();
    const payload = { nested: { count: 1 } };
    const ext = expectOk(
      reg.register({
        pluginId: 'plug.full',
        point: 'status-bar',
        id: 'cfg',
        title: 'Конфиг',
        payload,
      }),
    );
    payload.nested.count = 99;
    expect((ext.payload as { nested: { count: number } }).nested.count).toBe(1);
    expect(Object.isFrozen(ext)).toBe(true);
    expect(Object.isFrozen(ext.payload)).toBe(true);
  });

  it('serializeExtensions выдаёт детерминированный JSON только с известными полями', () => {
    const reg = fullRegistry();
    expectOk(reg.register({
      pluginId: 'plug.full',
      point: 'command',
      id: 'run',
      title: 'Запуск',
      priority: 3,
      payload: { key: 'k' },
    }));
    const json = serializeExtensions(reg.list());
    const parsed = JSON.parse(json) as Array<Record<string, unknown>>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      id: 'plug.full:run',
      localId: 'run',
      pluginId: 'plug.full',
      point: 'command',
      title: 'Запуск',
      priority: 3,
      payload: { key: 'k' },
    });
    expect(serializeExtensions(reg.list())).toBe(json);
    expect(serializeExtensions([])).toBe('[]');
  });
});

describe('списки, удаление и аудит', () => {
  it('listByPoint сортирует по приоритету (убыв.), затем по id', () => {
    const reg = fullRegistry();
    for (const [id, priority] of [
      ['b', 1],
      ['a', 1],
      ['c', 5],
      ['d', 0],
    ] as const) {
      expectOk(reg.register({ pluginId: 'plug.full', point: 'status-bar', id, title: id, priority }));
    }
    expect(reg.listByPoint('status-bar').map((e) => e.id)).toEqual([
      'plug.full:c',
      'plug.full:a',
      'plug.full:b',
      'plug.full:d',
    ]);
    expect(reg.listByPoint('command')).toEqual([]);
    expect(reg.listByPoint('nope' as never)).toEqual([]);
    expect(reg.list().map((e) => e.id)).toEqual([
      'plug.full:a',
      'plug.full:b',
      'plug.full:c',
      'plug.full:d',
    ]);
  });

  it('unregisterPlugin удаляет только расширения своего плагина', () => {
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'], 'plug.b': ['ui'] },
    });
    expectOk(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'one', title: '1' }));
    expectOk(reg.register({ pluginId: 'plug.a', point: 'sidebar-widget', id: 'two', title: '2' }));
    expectOk(reg.register({ pluginId: 'plug.b', point: 'status-bar', id: 'three', title: '3' }));
    expect(reg.countByPlugin('plug.a')).toBe(2);
    expect(reg.unregisterPlugin('plug.a')).toBe(2);
    expect(reg.size).toBe(1);
    expect(reg.countByPlugin('plug.a')).toBe(0);
    expect(reg.get('plug.b:three')).toBeDefined();
    expect(reg.unregisterPlugin('plug.a')).toBe(0);
    expect(reg.unregisterPlugin('')).toBe(0);
  });

  it('unregister проверяет владельца при указании actor', () => {
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'], 'plug.b': ['ui'] },
    });
    expectOk(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'one', title: '1' }));
    expect(reg.unregister('plug.a:one', 'plug.b')).toBe(false);
    expect(reg.has('plug.a:one')).toBe(true);
    expect(reg.unregister('plug.a:one', 'plug.a')).toBe(true);
    expect(reg.has('plug.a:one')).toBe(false);
    expect(reg.unregister('plug.a:one')).toBe(false);
  });

  it('ведёт журнал аудита: регистрация, отказы, удаление, права; лимит кольца', () => {
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'] },
      maxAuditEntries: 4,
    });
    expectOk(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'one', title: '1' }));
    expectFail(reg.register({ pluginId: 'plug.a', point: 'command', id: 'two', title: '2' }));
    expectFail(reg.register({ pluginId: 'plug.missing', point: 'status-bar', id: 'x', title: 'X' }));
    reg.unregisterPlugin('plug.a');

    const log = reg.getAuditLog();
    expect(log).toHaveLength(4);
    expect(log.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(log.map((e) => e.action)).toEqual([
      'register',
      'register-rejected',
      'register-rejected',
      'unregister-plugin',
    ]);
    expect(log[1].code).toBe('permission_denied');
    expect(log[2].code).toBe('owner_unknown');
    expect(log[3].removedCount).toBe(1);
    expect(log[3].ok).toBe(true);

    reg.clearAuditLog();
    expect(reg.getAuditLog()).toEqual([]);
  });

  it('вызывает приёмник аудита и переживает его исключение', () => {
    const received: string[] = [];
    const reg = createExtensionRegistry({
      permissions: { 'plug.a': ['ui'] },
      audit: (entry) => {
        received.push(`${entry.action}:${entry.ok}`);
        if (entry.action === 'register') throw new Error('сбой приёмника');
      },
    });
    expect(reg.register({ pluginId: 'plug.a', point: 'status-bar', id: 'one', title: '1' }).ok).toBe(true);
    expect(received).toContain('register:true');
  });

  it('setPermissions заменяет права и нормализует значения', () => {
    const reg = createExtensionRegistry();
    expect(reg.isPluginKnown('plug.a')).toBe(false);
    expect(reg.setPermissions('Bad Id', ['ui'])).toBe(false);
    expect(reg.setPermissions('plug.a', ['ui', 'vault:read', 'unknown' as never])).toBe(true);
    expect(reg.isPluginKnown('plug.a')).toBe(true);
    expect(reg.getPermissions('plug.a')).toEqual(['ui', 'vault:read']);
    expect(reg.canRegister('plug.a', 'exporter')).toBe(true);
    expect(reg.canRegister('plug.a', 'command')).toBe(false);
    expect(reg.setPermissions('plug.a', ['commands'])).toBe(true);
    expect(reg.canRegister('plug.a', 'exporter')).toBe(false);
    expect(reg.canRegister('plug.a', 'command')).toBe(true);
    expect(reg.canRegister('unknown', 'status-bar')).toBe(false);
  });
});
