import { describe, expect, it, vi } from 'vitest';
import type { Plugin2Manifest } from './pluginHost';
import {
  METHOD_PERMISSIONS,
  SANDBOX_PERMISSIONS,
  createSandboxController,
  createSandboxHost,
  createSandboxRegistry,
  isSafeMethodName,
  normalizeSandboxManifest,
  normalizeSandboxPermissions,
  permissionsFromPluginManifest,
  validateSandboxMessage,
} from './pluginSandbox';
import type {
  SandboxAuditEntry,
  SandboxControllerOptions,
  SandboxMethods,
  SandboxResponse,
} from './pluginSandbox';

/** Возвращает код ошибки ответа, проверяя, что ответ неуспешный. */
function errorCodeOf(res: SandboxResponse): string {
  expect(res.ok).toBe(false);
  if (res.ok) return '';
  return res.error.code;
}

/** Promise, который никогда не завершается сам (для таймаута и отмены). */
function never<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

describe('нормализация манифеста и прав песочницы', () => {
  it('подставляет безопасные значения по умолчанию: без прав, name = id, version = 1.0.0', () => {
    const parsed = normalizeSandboxManifest({ id: 'beta' });
    expect(parsed.errors).toEqual([]);
    expect(parsed.manifest).toEqual({
      id: 'beta',
      name: 'beta',
      version: '1.0.0',
      permissions: [],
    });
  });

  it('разбирает JSON-манифест, приводит legacy-права и отбрасывает неизвестные и повторы', () => {
    const parsed = normalizeSandboxManifest(
      JSON.stringify({
        id: 'alpha',
        name: 'Альфа',
        version: '1.2.3',
        permissions: ['vault.read', 'network', 'ui', 'vault.write', 'commands', 'unknown', 'network'],
      }),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.manifest).toEqual({
      id: 'alpha',
      name: 'Альфа',
      version: '1.2.3',
      permissions: ['vault:read', 'network', 'ui', 'vault:write'],
    });
  });

  it('не выдаёт network и ui без явного разрешения', () => {
    const parsed = normalizeSandboxManifest({ id: 'quiet', permissions: ['vault.read', 'commands', 'slash'] });
    expect(parsed.manifest?.permissions).toEqual(['vault:read']);
  });

  it('возвращает ошибки для некорректного id, версии, permissions и JSON', () => {
    expect(normalizeSandboxManifest({ id: 'Bad ID' }).manifest).toBeUndefined();
    expect(normalizeSandboxManifest({ id: 'Bad ID' }).errors.length).toBeGreaterThan(0);
    expect(normalizeSandboxManifest({ id: 'ok', version: '1.x' }).errors.length).toBeGreaterThan(0);
    expect(normalizeSandboxManifest({ id: 'ok', permissions: 'all' }).errors.length).toBeGreaterThan(0);
    expect(normalizeSandboxManifest('').errors.length).toBeGreaterThan(0);
    expect(normalizeSandboxManifest('{не json').errors.length).toBeGreaterThan(0);
    expect(normalizeSandboxManifest([]).errors.length).toBeGreaterThan(0);
    expect(normalizeSandboxManifest('{}').errors.length).toBeGreaterThan(0);
  });

  it('normalizeSandboxPermissions оставляет только известные права и убирает повторы', () => {
    expect(normalizeSandboxPermissions(undefined)).toEqual([]);
    expect(normalizeSandboxPermissions('ui')).toEqual([]);
    expect(normalizeSandboxPermissions([42, null, 'ui', 'vault.read', 'network', 'ui', 'x'])).toEqual([
      'ui',
      'vault:read',
      'network',
    ]);
  });

  it('permissionsFromPluginManifest переносит права pluginHost без network', () => {
    const manifest: Pick<Plugin2Manifest, 'permissions'> = {
      permissions: ['vault.read', 'vault.write', 'ui', 'commands', 'slash', 'themes', 'blockTypes'],
    };
    expect(permissionsFromPluginManifest(manifest)).toEqual(['vault:read', 'vault:write', 'ui']);
  });

  it('экспортирует таблицу прав методов и список прав песочницы', () => {
    expect(SANDBOX_PERMISSIONS).toEqual(['vault:read', 'vault:write', 'ui', 'network']);
    expect(METHOD_PERMISSIONS.readPage).toBe('vault:read');
    expect(METHOD_PERMISSIONS.writePage).toBe('vault:write');
    expect(METHOD_PERMISSIONS.fetch).toBe('network');
  });
});

describe('validateSandboxMessage и безопасность имён', () => {
  it('принимает корректный объект и JSON-строку', () => {
    const obj = validateSandboxMessage({
      type: 'invoke',
      id: 'r1',
      method: 'readPage',
      args: { page: 'a.md' },
    });
    expect(obj).toEqual({
      ok: true,
      request: { type: 'invoke', id: 'r1', method: 'readPage', args: { page: 'a.md' } },
    });

    const str = validateSandboxMessage('{"type":"invoke","id":"r2","method":"ping"}');
    expect(str).toEqual({ ok: true, request: { type: 'invoke', id: 'r2', method: 'ping' } });
  });

  it('отклоняет не-объекты, неверный тип, пустой/опасный id и метод', () => {
    expect(validateSandboxMessage(null).ok).toBe(false);
    expect(validateSandboxMessage([]).ok).toBe(false);
    expect(validateSandboxMessage('не json').ok).toBe(false);
    expect(validateSandboxMessage('   ').ok).toBe(false);
    expect(validateSandboxMessage({ type: 'result', id: 'r1', method: 'readPage' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: '', method: 'readPage' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: 'плохой id', method: 'readPage' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: 'r1', method: '' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: 'r1', method: 'read page' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: 'r1', method: '__proto__' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: 'r1', method: 'constructor' }).ok).toBe(false);
    expect(validateSandboxMessage({ type: 'invoke', id: 'r1', method: 'a.prototype' }).ok).toBe(false);
  });

  it('отклоняет аргументы с __proto__/constructor/prototype на любой глубине', () => {
    const flat = validateSandboxMessage(
      '{"type":"invoke","id":"r1","method":"readPage","args":{"__proto__":{"polluted":true}}}',
    );
    expect(flat.ok).toBe(false);

    const nested = validateSandboxMessage({
      type: 'invoke',
      id: 'r1',
      method: 'readPage',
      args: { outer: [{ constructor: { prototype: { polluted: true } } }] },
    });
    expect(nested.ok).toBe(false);

    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('isSafeMethodName пропускает обычные имена и запрещает опасные сегменты', () => {
    expect(isSafeMethodName('readPage')).toBe(true);
    expect(isSafeMethodName('vault.read')).toBe(true);
    expect(isSafeMethodName('__proto__')).toBe(false);
    expect(isSafeMethodName('constructor')).toBe(false);
    expect(isSafeMethodName('a.prototype')).toBe(false);
    expect(isSafeMethodName('')).toBe(false);
    expect(isSafeMethodName('1method')).toBe(false);
  });
});

describe('контроллер песочницы: права и allowlist методов', () => {
  const baseMethods: SandboxMethods = {
    readPage: () => 'текст',
    writePage: (args) => ({ saved: true, args }),
    fetch: () => 'данные',
    notify: () => true,
  };

  it('без прав по умолчанию запрещает все методы, требующие разрешений', async () => {
    const c = createSandboxController({ pluginId: 'p', methods: baseMethods });
    expect(c.permissions).toEqual([]);
    for (const method of ['readPage', 'writePage', 'fetch', 'notify']) {
      const res = await c.handle({ type: 'invoke', id: `deny-${method}`, method });
      expect(errorCodeOf(res)).toBe('permission_denied');
      if (!res.ok) expect(res.error.message).toContain('Требуется право');
    }
    expect(c.getAuditLog().every((e) => e.error === 'permission_denied')).toBe(true);
  });

  it('vault:read позволяет readPage, но не writePage и не fetch', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      methods: baseMethods,
    });
    const ok = await c.handle({ type: 'invoke', id: 'r1', method: 'readPage' });
    expect(ok).toEqual({ type: 'result', id: 'r1', ok: true, result: 'текст' });
    expect(errorCodeOf(await c.invoke('writePage'))).toBe('permission_denied');
    expect(errorCodeOf(await c.invoke('fetch'))).toBe('permission_denied');
    expect(errorCodeOf(await c.invoke('notify'))).toBe('permission_denied');
  });

  it('vault:write, ui и network открывают только свои методы', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:write', 'ui', 'network'],
      methods: baseMethods,
    });
    const w = await c.invoke('writePage', { content: 'hi' });
    expect(w.ok).toBe(true);
    if (w.ok) expect(w.result).toEqual({ saved: true, args: { content: 'hi' } });
    expect((await c.invoke('notify')).ok).toBe(true);
    expect((await c.invoke('fetch')).ok).toBe(true);
    expect(errorCodeOf(await c.invoke('readPage'))).toBe('permission_denied');
    expect(c.can('vault:write')).toBe(true);
    expect(c.can('vault.read')).toBe(false);
  });

  it('принимает legacy-права pluginHost и нормализует их', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault.read'],
      methods: baseMethods,
    });
    expect(c.permissions).toEqual(['vault:read']);
    expect(c.can('vault.read')).toBe(true);
    expect((await c.invoke('readPage')).ok).toBe(true);
    expect(errorCodeOf(await c.invoke('fetch'))).toBe('permission_denied');
  });

  it('пользовательские методы без права доступны, а описание может требовать ui', async () => {
    const methods: SandboxMethods = {
      ping: () => 'pong',
      customUi: { handler: () => 'ui-ok', permission: 'ui' },
      fetch: { handler: () => 'net', permission: null },
    };
    const noUi = createSandboxController({ pluginId: 'p', methods });
    expect((await noUi.invoke('ping')).ok).toBe(true);
    expect(errorCodeOf(await noUi.invoke('customUi'))).toBe('permission_denied');
    expect(errorCodeOf(await noUi.invoke('fetch'))).toBe('permission_denied');

    const withUi = createSandboxController({ pluginId: 'p', permissions: ['ui'], methods });
    expect((await withUi.invoke('customUi')).ok).toBe(true);
    // Встроенное право network нельзя ослабить через permission: null.
    expect(errorCodeOf(await withUi.invoke('fetch'))).toBe('permission_denied');
    expect(withUi.allowedMethods()).toEqual(expect.arrayContaining(['ping', 'customUi', 'fetch']));
    expect(withUi.hasMethod('ping')).toBe(true);
    expect(withUi.hasMethod('__proto__')).toBe(false);
  });

  it('неизвестные методы и методы из прототипа возвращают method_not_found', async () => {
    const c = createSandboxController({ pluginId: 'p', methods: { ping: () => 'pong' } });
    expect(errorCodeOf(await c.invoke('missing'))).toBe('method_not_found');
    expect(errorCodeOf(await c.invoke('toString'))).toBe('method_not_found');
    expect(errorCodeOf(await c.invoke('hasOwnProperty'))).toBe('method_not_found');
    const log = c.getAuditLog();
    expect(log).toHaveLength(3);
    expect(log.every((e) => !e.ok && e.error === 'method_not_found')).toBe(true);
  });

  it('передаёт аргументы и контекст вызова обработчику', async () => {
    let seenArgs: unknown;
    let seen: { pluginId: string; requestId: string; method: string; aborted: boolean } | undefined;
    const c = createSandboxController({
      pluginId: 'ctx',
      permissions: ['vault:read'],
      methods: {
        readPage: (args, ctx) => {
          seenArgs = args;
          seen = {
            pluginId: ctx.pluginId,
            requestId: ctx.requestId,
            method: ctx.method,
            aborted: ctx.signal.aborted,
          };
          return 'ok';
        },
      },
    });
    const res = await c.handle({
      type: 'invoke',
      id: 'ctx-1',
      method: 'readPage',
      args: { page: 'notes/a.md' },
    });
    expect(res).toEqual({ type: 'result', id: 'ctx-1', ok: true, result: 'ok' });
    expect(seenArgs).toEqual({ page: 'notes/a.md' });
    expect(seen).toEqual({
      pluginId: 'ctx',
      requestId: 'ctx-1',
      method: 'readPage',
      aborted: false,
    });
  });

  it('отклоняет некорректные параметры контроллера и битые входящие сообщения', async () => {
    expect(() => createSandboxController({ pluginId: 'Bad ID' })).toThrow();
    expect(() =>
      createSandboxController(null as unknown as SandboxControllerOptions),
    ).toThrow();

    const c = createSandboxController({ pluginId: 'p' });
    const bad = await c.handle('не json');
    expect(errorCodeOf(bad)).toBe('invalid_request');
    if (!bad.ok) expect(bad.id).toBe('');

    const validShape = await c.handle('{"type":"invoke","id":"ok-1","method":"readPage"}');
    expect(validShape.id).toBe('ok-1');
    expect(errorCodeOf(validShape)).toBe('method_not_found');
  });
});

describe('контроллер песочницы: prototype pollution', () => {
  it('игнорирует опасные имена методов при регистрации и не загрязняет прототип', async () => {
    const methods: SandboxMethods = { readPage: () => 'ok' };
    Object.defineProperty(methods, '__proto__', {
      value: () => 'polluted',
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(methods, 'constructor', {
      value: () => 'polluted',
      enumerable: true,
      configurable: true,
    });

    const c = createSandboxController({ pluginId: 'p', permissions: ['vault:read'], methods });
    expect(c.hasMethod('__proto__')).toBe(false);
    expect(c.hasMethod('constructor')).toBe(false);
    expect(c.allowedMethods()).toEqual(['readPage']);

    expect(errorCodeOf(await c.handle({ type: 'invoke', id: 'x1', method: 'constructor' }))).toBe(
      'invalid_request',
    );

    const parsedArgs: unknown = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"x":1}}');
    const withProto = await c.handle({
      type: 'invoke',
      id: 'x2',
      method: 'readPage',
      args: parsedArgs,
    });
    expect(errorCodeOf(withProto)).toBe('invalid_request');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();

    const good = await c.handle({ type: 'invoke', id: 'x3', method: 'readPage' });
    expect(good.ok).toBe(true);
  });
});

describe('контроллер песочницы: ошибки, таймаут и отмена', () => {
  it('возвращает handler_error без утечки текста исключения и аргументов в аудит', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read', 'vault:write'],
      methods: {
        readPage: () => {
          throw new Error('секрет: token-abc');
        },
        writePage: () => Promise.reject(new Error('секрет: token-xyz')),
      },
    });

    const syncFail = await c.handle({ type: 'invoke', id: 'e1', method: 'readPage' });
    expect(errorCodeOf(syncFail)).toBe('handler_error');
    if (!syncFail.ok) expect(syncFail.error.message).not.toContain('token-abc');

    const asyncFail = await c.handle({
      type: 'invoke',
      id: 'e2',
      method: 'writePage',
      args: { secret: 'token-args' },
    });
    expect(errorCodeOf(asyncFail)).toBe('handler_error');
    if (!asyncFail.ok) expect(asyncFail.error.message).not.toContain('token-xyz');

    const log = c.getAuditLog();
    expect(log).toHaveLength(2);
    expect(log.every((e) => e.error === 'handler_error' && e.ok === false)).toBe(true);
    expect(JSON.stringify(log)).not.toContain('token');
    expect(JSON.stringify(log)).not.toContain('secret');
  });

  it('по таймауту возвращает timeout, отменяет сигнал и очищает pending', async () => {
    let capturedSignal: AbortSignal | undefined;
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      timeoutMs: 15,
      methods: {
        readPage: (_args, ctx) => {
          capturedSignal = ctx.signal;
          return never<string>();
        },
      },
    });
    const res = await c.handle({ type: 'invoke', id: 't1', method: 'readPage' });
    expect(errorCodeOf(res)).toBe('timeout');
    if (!res.ok) expect(res.error.message).toContain('время ожидания');
    expect(capturedSignal?.aborted).toBe(true);
    expect(c.pendingCount).toBe(0);

    const log = c.getAuditLog();
    expect(log).toHaveLength(1);
    expect(log[0].id).toBe('t1');
    expect(log[0].method).toBe('readPage');
    expect(log[0].ok).toBe(false);
    expect(log[0].error).toBe('timeout');
    expect(typeof log[0].durationMs).toBe('number');
  });

  it('отменяет вызов по id и игнорирует поздний результат обработчика', async () => {
    let release: ((value: string) => void) | undefined;
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      timeoutMs: 1000,
      methods: {
        readPage: () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      },
    });

    const promise = c.handle({ type: 'invoke', id: 'c1', method: 'readPage' });
    expect(c.pendingCount).toBe(1);
    expect(c.cancel('unknown')).toBe(false);
    expect(c.cancel('c1')).toBe(true);

    const res = await promise;
    expect(errorCodeOf(res)).toBe('cancelled');
    expect(c.pendingCount).toBe(0);
    expect(c.cancel('c1')).toBe(false);

    release?.('поздний ответ');
    await Promise.resolve();
    await Promise.resolve();

    const log = c.getAuditLog();
    expect(log).toHaveLength(1);
    expect(log[0].error).toBe('cancelled');
  });

  it('отклоняет повторный запрос с тем же id, пока первый выполняется', async () => {
    let release: ((value: string) => void) | undefined;
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      timeoutMs: 1000,
      methods: {
        readPage: () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      },
    });

    const first = c.handle({ type: 'invoke', id: 'd1', method: 'readPage' });
    const second = c.handle({ type: 'invoke', id: 'd1', method: 'readPage' });
    expect(errorCodeOf(await second)).toBe('duplicate_request');
    expect(c.pendingCount).toBe(1);

    expect(c.cancel('d1')).toBe(true);
    expect(errorCodeOf(await first)).toBe('cancelled');
    release?.('x');
    expect(c.getAuditLog()).toHaveLength(2);
  });

  it('invoke сам генерирует уникальные id корреляции', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      methods: { ping: (args) => args },
    });
    const r1 = await c.invoke('ping', { a: 1 });
    const r2 = await c.invoke('ping');
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.result).toEqual({ a: 1 });
    expect(r1.id).toMatch(/^call-\d+$/);
    expect(r1.id).not.toBe(r2.id);
  });
});

describe('журнал аудита', () => {
  it('хранит id, method, ok, durationMs и не сохраняет аргументы и результаты', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:write'],
      methods: { writePage: (args) => ({ echo: args }) },
    });
    const res = await c.handle({
      type: 'invoke',
      id: 'w1',
      method: 'writePage',
      args: { content: 'секретные данные', token: 'abc123' },
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.result).toEqual({ echo: { content: 'секретные данные', token: 'abc123' } });

    const log = c.getAuditLog();
    expect(log).toEqual([
      { id: 'w1', method: 'writePage', ok: true, durationMs: expect.any(Number) },
    ]);
    expect(Object.keys(log[0]).sort()).toEqual(['durationMs', 'id', 'method', 'ok']);
    expect(JSON.stringify(log)).not.toContain('секретные');
    expect(JSON.stringify(log)).not.toContain('abc123');
  });

  it('вызывает audit-callback, соблюдает лимит кольца и очищается', async () => {
    const received: SandboxAuditEntry[] = [];
    const c = createSandboxController({
      pluginId: 'p',
      methods: { ping: (args) => args },
      maxAuditEntries: 2,
      audit: (entry) => received.push(entry),
    });

    await c.invoke('ping', 1);
    await c.invoke('ping', 2);
    await c.invoke('ping', 3);

    expect(received).toHaveLength(3);
    const log = c.getAuditLog();
    expect(log).toHaveLength(2);
    expect(log.map((e) => e.id)).toEqual(['call-2', 'call-3']);
    expect(log.every((e) => e.ok && e.error === undefined)).toBe(true);

    c.clearAuditLog();
    expect(c.getAuditLog()).toEqual([]);
  });

  it('сбой audit-callback не ломает вызов метода', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      methods: { ping: () => 'pong' },
      audit: () => {
        throw new Error('audit fail');
      },
    });
    const res = await c.invoke('ping');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.result).toBe('pong');
  });

  it('запись аудита при отказе в праве не содержит значений аргументов', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      methods: { writePage: () => 'ok' },
    });
    const res = await c.handle({
      type: 'invoke',
      id: 'deny-1',
      method: 'writePage',
      args: { secret: 'пароль-123' },
    });
    expect(errorCodeOf(res)).toBe('permission_denied');
    const log = c.getAuditLog();
    expect(log).toHaveLength(1);
    expect(log[0].error).toBe('permission_denied');
    expect(JSON.stringify(log)).not.toContain('пароль-123');
  });
});

describe('жизненный цикл: disable/enable/revoke', () => {
  it('выключение блокирует вызовы, включение возвращает доступ', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      methods: { readPage: () => 'ok' },
    });
    expect(c.enabled).toBe(true);
    expect(c.can('vault:read')).toBe(true);
    c.disable();
    expect(c.enabled).toBe(false);
    expect(c.can('vault:read')).toBe(false);

    const res = await c.handle({ type: 'invoke', id: 'dis-1', method: 'readPage' });
    expect(errorCodeOf(res)).toBe('disabled');

    expect(c.enable()).toBe(true);
    expect(c.can('vault:read')).toBe(true);
    expect((await c.invoke('readPage')).ok).toBe(true);
    expect(c.getAuditLog().some((e) => e.error === 'disabled')).toBe(true);
  });

  it('выключение отменяет текущие вызовы с кодом disabled', async () => {
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      timeoutMs: 1000,
      methods: { readPage: () => never<string>() },
    });
    const promise = c.handle({ type: 'invoke', id: 'dis-p', method: 'readPage' });
    c.disable();
    const res = await promise;
    expect(errorCodeOf(res)).toBe('disabled');
    expect(c.pendingCount).toBe(0);
    expect(c.getAuditLog()).toHaveLength(1);
  });

  it('отзыв отменяет pending, блокирует вызовы и не даёт включить плагин снова', async () => {
    let release: ((value: string) => void) | undefined;
    const c = createSandboxController({
      pluginId: 'p',
      permissions: ['vault:read'],
      timeoutMs: 1000,
      methods: {
        readPage: () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      },
    });

    const promise = c.handle({ type: 'invoke', id: 'rv1', method: 'readPage' });
    c.revoke();
    const res = await promise;
    expect(errorCodeOf(res)).toBe('revoked');
    expect(c.pendingCount).toBe(0);
    expect(c.revoked).toBe(true);
    expect(c.enabled).toBe(false);
    expect(c.enable()).toBe(false);
    expect(c.can('vault:read')).toBe(false);

    const after = await c.handle({ type: 'invoke', id: 'rv2', method: 'readPage' });
    expect(errorCodeOf(after)).toBe('revoked');

    release?.('x');
    await Promise.resolve();
    expect(c.getAuditLog()).toHaveLength(2);
    expect(c.getAuditLog().every((e) => e.error === 'revoked')).toBe(true);
  });
});

describe('host плагина', () => {
  it('создаёт host с манифестом, версией и правами', async () => {
    const host = createSandboxHost({
      pluginId: 'demo',
      name: 'Демо',
      version: '2.1.0',
      permissions: ['vault:read', 'network'],
      methods: {
        readPage: () => 'строка',
        fetch: () => 'ответ',
        writePage: () => 'запись',
        notify: () => true,
      },
    });
    expect(host.pluginId).toBe('demo');
    expect(host.version).toBe('2.1.0');
    expect(host.manifest).toEqual({
      id: 'demo',
      name: 'Демо',
      version: '2.1.0',
      permissions: ['vault:read', 'network'],
    });
    expect(host.permissions).toEqual(['vault:read', 'network']);
    expect(host.enabled).toBe(true);
    expect(host.revoked).toBe(false);

    expect((await host.handle({ type: 'invoke', id: 'h1', method: 'readPage' })).ok).toBe(true);
    expect((await host.invoke('fetch')).ok).toBe(true);
    expect(errorCodeOf(await host.handle({ type: 'invoke', id: 'h2', method: 'writePage' }))).toBe(
      'permission_denied',
    );
    expect(errorCodeOf(await host.handle({ type: 'invoke', id: 'h3', method: 'notify' }))).toBe(
      'permission_denied',
    );

    host.disable();
    expect(host.enabled).toBe(false);
    expect(errorCodeOf(await host.invoke('readPage'))).toBe('disabled');

    expect(host.enable()).toBe(true);
    expect((await host.invoke('readPage')).ok).toBe(true);

    host.revoke();
    expect(host.revoked).toBe(true);
    expect(host.enable()).toBe(false);
    expect(errorCodeOf(await host.invoke('readPage'))).toBe('revoked');
    expect(host.getAuditLog().length).toBeGreaterThanOrEqual(5);
  });

  it('поддерживает отложенное включение через enabled: false', async () => {
    const host = createSandboxHost({
      pluginId: 'off',
      enabled: false,
      methods: { ping: () => 'pong' },
    });
    expect(host.enabled).toBe(false);
    expect(errorCodeOf(await host.invoke('ping'))).toBe('disabled');
    expect(host.enable()).toBe(true);
    const res = await host.invoke('ping');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.result).toBe('pong');
  });

  it('отклоняет некорректные id и версию', () => {
    expect(() => createSandboxHost({ pluginId: 'Bad ID' })).toThrow();
    expect(() => createSandboxHost({ pluginId: 'ok', version: '1.x' })).toThrow();
    expect(() =>
      createSandboxHost(null as unknown as Parameters<typeof createSandboxHost>[0]),
    ).toThrow();
  });
});

describe('реестр плагинов песочницы', () => {
  it('регистрирует плагин, отдаёт сведения и отклоняет дубли id', () => {
    const reg = createSandboxRegistry();
    const host = reg.register({
      pluginId: 'alpha',
      version: '1.2.0',
      permissions: ['vault:read', 'network'],
      methods: { readPage: () => 'ok' },
    });

    expect(reg.size).toBe(1);
    expect(reg.has('alpha')).toBe(true);
    expect(reg.get('alpha')).toBe(host);
    expect(reg.get('missing')).toBeUndefined();
    expect(reg.list()).toEqual([
      {
        id: 'alpha',
        version: '1.2.0',
        permissions: ['vault:read', 'network'],
        enabled: true,
        revoked: false,
      },
    ]);

    expect(() => reg.register({ pluginId: 'alpha', version: '9.9.9', methods: {} })).toThrow(
      /уже зарегистрирован/,
    );
    expect(() => reg.register({ pluginId: 'alpha' })).toThrow(/уже зарегистрирован/);
    expect(reg.size).toBe(1);
  });

  it('управляет enable/disable/revoke и удалением плагина', async () => {
    const reg = createSandboxRegistry();
    const host = reg.register({
      pluginId: 'alpha',
      version: '1.2.0',
      permissions: ['vault:read'],
      methods: { readPage: () => 'ok' },
    });

    expect(reg.setEnabled('unknown', true)).toBe(false);
    expect(reg.setEnabled('alpha', false)).toBe(true);
    expect(host.enabled).toBe(false);
    expect(errorCodeOf(await host.invoke('readPage'))).toBe('disabled');

    expect(reg.setEnabled('alpha', true)).toBe(true);
    expect(host.enabled).toBe(true);
    expect((await host.invoke('readPage')).ok).toBe(true);

    expect(reg.revoke('missing')).toBe(false);
    expect(reg.revoke('alpha')).toBe(true);
    expect(host.revoked).toBe(true);
    expect(reg.setEnabled('alpha', true)).toBe(false);

    expect(reg.remove('alpha')).toBe(true);
    expect(reg.has('alpha')).toBe(false);
    expect(reg.remove('alpha')).toBe(false);
    expect(reg.size).toBe(0);
  });

  it('принимает готовый host и не даёт зарегистрировать его дважды или отозванным', () => {
    const reg = createSandboxRegistry();
    const host = createSandboxHost({ pluginId: 'beta', methods: { ping: () => 'pong' } });
    expect(reg.register(host)).toBe(host);
    expect(() => reg.register(host)).toThrow(/уже зарегистрирован/);

    const dead = createSandboxHost({ pluginId: 'dead' });
    dead.revoke();
    expect(() => createSandboxRegistry().register(dead)).toThrow(/отозванный/);
    expect(() => reg.register({ pluginId: 'Bad ID' })).toThrow();
  });

  it('revokeAll отзывает все плагины и сохраняет возможность регистрации новых', () => {
    const reg = createSandboxRegistry();
    const a = reg.register({ pluginId: 'a' });
    const b = reg.register({ pluginId: 'b' });
    expect(reg.size).toBe(2);
    reg.revokeAll();
    expect(a.revoked).toBe(true);
    expect(b.revoked).toBe(true);
    expect(reg.list().every((info) => info.revoked && !info.enabled)).toBe(true);

    const c = reg.register({ pluginId: 'c' });
    expect(c.revoked).toBe(false);
    expect(reg.size).toBe(3);
  });
});
