import { describe, expect, it, vi } from 'vitest';
import {
  AccessControl,
  AuditLog,
  CliError,
  JSON_RPC_ERRORS,
  ToolRegistry,
  canCallScopes,
  cliUsage,
  handleJsonRpc,
  maskToken,
  parseCliArgs,
  runCli,
  validateToolArguments,
  type NotesDataProvider,
  type ToolDefinition,
} from './mcp';

function echoTool(overrides: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    name: 'echo',
    description: 'Повторяет аргументы',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Текст' },
        count: { type: 'integer' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    handler: (args) => ({ echoed: args.text, count: args.count ?? 1 }),
    ...overrides,
  };
}

function notesTool(overrides: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    name: 'notes_search',
    description: 'Поиск по заметкам',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
    scopes: ['notes:read'],
    handler: (args) => ({ hits: [String(args.query)] }),
    ...overrides,
  };
}

describe('mcp: ToolRegistry', () => {
  it('регистрирует инструменты, list() сортирует по имени и не отдаёт handler', () => {
    const registry = new ToolRegistry();
    registry.register(notesTool());
    registry.register(echoTool());
    expect(registry.size).toBe(2);
    const list = registry.list();
    expect(list.map((t) => t.name)).toEqual(['echo', 'notes_search']);
    expect('handler' in list[0]).toBe(false);
    expect(list[1].scopes).toEqual(['notes:read']);
    expect(registry.get('echo')?.handler).toBeTypeOf('function');
    expect(registry.get('missing')).toBeUndefined();
  });

  it('отклоняет дубликаты, плохие имена и некорректные определения', () => {
    const registry = new ToolRegistry([echoTool()]);
    expect(() => registry.register(echoTool())).toThrow(/уже зарегистрирован/);
    expect(() => registry.register(echoTool({ name: 'плохое имя' }))).toThrow(/Недопустимое имя/);
    expect(() =>
      registry.register({ ...echoTool({ name: 'x' }), handler: 'not-a-function' as never }),
    ).toThrow(/handler/);
    expect(() => registry.register(echoTool({ name: 'y', inputSchema: null as never }))).toThrow(
      /inputSchema/,
    );
  });

  it('unregister удаляет инструмент', () => {
    const registry = new ToolRegistry([echoTool()]);
    expect(registry.has('echo')).toBe(true);
    expect(registry.unregister('echo')).toBe(true);
    expect(registry.unregister('echo')).toBe(false);
    expect(registry.size).toBe(0);
  });

  it('валидация аргументов по JSON Schema', () => {
    const schema = echoTool().inputSchema;
    expect(validateToolArguments(schema, { text: 'ok' })).toEqual([]);
    expect(validateToolArguments(schema, {})).toContain('arguments.text: обязательное поле');
    expect(validateToolArguments(schema, { text: 'ok', count: 'два' })).toContain(
      'arguments.count: ожидается тип integer',
    );
    expect(validateToolArguments(schema, { text: 'ok', лишнее: 1 })).toContain(
      'arguments.лишнее: неизвестное поле',
    );
    expect(validateToolArguments(schema, null as never)).toEqual(['arguments: ожидается объект']);
  });

  it('валидация вложенных объектов, массивов и enum', () => {
    const schema = {
      type: 'object' as const,
      properties: {
        mode: { type: 'string' as const, enum: ['fast', 'full'] },
        tags: { type: 'array' as const, items: { type: 'string' as const } },
        nested: {
          type: 'object' as const,
          properties: { id: { type: 'number' as const } },
          required: ['id'],
        },
      },
      required: ['mode'],
    };
    expect(validateToolArguments(schema, { mode: 'fast', tags: ['a'], nested: { id: 1 } })).toEqual([]);
    expect(validateToolArguments(schema, { mode: 'slow' })[0]).toMatch(/допустимый список/);
    expect(validateToolArguments(schema, { mode: 'fast', tags: [1] })[0]).toMatch(/tags\[0\]/);
    expect(validateToolArguments(schema, { mode: 'fast', nested: {} })[0]).toMatch(/nested\.id/);
  });
});

describe('mcp: JSON-RPC 2.0', () => {
  const registry = new ToolRegistry([echoTool(), notesTool()]);

  it('initialize возвращает протокол, capabilities и serverInfo', async () => {
    const res = await handleJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      registry,
      { serverInfo: { name: 'itsnotes', version: '1.2.3' }, protocolVersion: '2024-11-05' },
    );
    expect(res).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'itsnotes', version: '1.2.3' },
      },
    });
  });

  it('tools/list возвращает публичные описания инструментов', async () => {
    const res = await handleJsonRpc({ jsonrpc: '2.0', id: 'a', method: 'tools/list' }, registry);
    expect(res).not.toBeNull();
    expect(res && 'result' in res).toBe(true);
    const result = (res as { result: { tools: Array<{ name: string }> } }).result;
    expect(result.tools.map((t) => t.name)).toEqual(['echo', 'notes_search']);
  });

  it('tools/call возвращает структурированный результат и текстовый content', async () => {
    const res = await handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'echo', arguments: { text: 'привет', count: 2 } },
      },
      registry,
    );
    expect(res).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: {
        content: [{ type: 'text', text: JSON.stringify({ echoed: 'привет', count: 2 }) }],
        structuredContent: { echoed: 'привет', count: 2 },
        isError: false,
      },
    });
  });

  it('tools/call поддерживает async handler', async () => {
    const reg = new ToolRegistry([
      echoTool({
        name: 'async_tool',
        inputSchema: { type: 'object' },
        handler: async () => ({ ok: true }),
      }),
    ]);
    const res = await handleJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'async_tool' } },
      reg,
    );
    expect(res).toMatchObject({
      result: { structuredContent: { ok: true }, isError: false },
    });
  });

  it('неизвестный метод → -32601', async () => {
    const res = await handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'unknown/method' }, registry);
    expect(res).toMatchObject({
      jsonrpc: '2.0',
      id: 2,
      error: { code: JSON_RPC_ERRORS.METHOD_NOT_FOUND },
    });
  });

  it('невалидные params → -32602', async () => {
    const noObject = await handleJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: 'строка' },
      registry,
    );
    expect(noObject).toMatchObject({ error: { code: JSON_RPC_ERRORS.INVALID_PARAMS } });

    const noName = await handleJsonRpc(
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { arguments: {} } },
      registry,
    );
    expect(noName).toMatchObject({ error: { code: JSON_RPC_ERRORS.INVALID_PARAMS } });

    const badArgs = await handleJsonRpc(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'echo', arguments: [] } },
      registry,
    );
    expect(badArgs).toMatchObject({ error: { code: JSON_RPC_ERRORS.INVALID_PARAMS } });

    const unknownTool = await handleJsonRpc(
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope', arguments: {} } },
      registry,
    );
    expect(unknownTool).toMatchObject({ error: { code: JSON_RPC_ERRORS.INVALID_PARAMS } });

    const missingRequired = await handleJsonRpc(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'echo', arguments: {} } },
      registry,
    );
    expect(missingRequired).toMatchObject({
      error: { code: JSON_RPC_ERRORS.INVALID_PARAMS },
    });
    expect((missingRequired as { error: { message: string } }).error.message).toContain(
      'arguments.text',
    );
  });

  it('ошибка handler → -32603 без утечки внутренних деталей', async () => {
    const reg = new ToolRegistry([
      echoTool({
        name: 'broken',
        inputSchema: { type: 'object' },
        handler: () => {
          throw new Error('секретная причина сбоя');
        },
      }),
    ]);
    const res = await handleJsonRpc(
      { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'broken' } },
      reg,
    );
    expect(res).toMatchObject({
      id: 9,
      error: { code: JSON_RPC_ERRORS.INTERNAL_ERROR, message: 'секретная причина сбоя' },
    });
    expect(JSON.stringify(res)).not.toContain('stack');
  });

  it('невалидный JSON, запрос и версия jsonrpc', async () => {
    const parse = await handleJsonRpc('{битый json', registry);
    expect(parse).toMatchObject({ id: null, error: { code: JSON_RPC_ERRORS.PARSE_ERROR } });

    const notObject = await handleJsonRpc(42, registry);
    expect(notObject).toMatchObject({ id: null, error: { code: JSON_RPC_ERRORS.INVALID_REQUEST } });

    const wrongVersion = await handleJsonRpc(
      { jsonrpc: '1.0', id: 1, method: 'initialize' },
      registry,
    );
    expect(wrongVersion).toMatchObject({
      id: 1,
      error: { code: JSON_RPC_ERRORS.INVALID_REQUEST },
    });

    const wrongMethod = await handleJsonRpc({ jsonrpc: '2.0', id: 1, method: '' }, registry);
    expect(wrongMethod).toMatchObject({ error: { code: JSON_RPC_ERRORS.INVALID_REQUEST } });
  });

  it('уведомление без id возвращает null и не выполняет handler', async () => {
    const spy = vi.fn(() => ({ ok: true }));
    const reg = new ToolRegistry([
      echoTool({ name: 'spy', inputSchema: { type: 'object' }, handler: spy }),
    ]);
    const res = await handleJsonRpc(
      { jsonrpc: '2.0', method: 'tools/call', params: { name: 'spy' } },
      reg,
    );
    expect(res).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('строковый JSON-запрос разбирается', async () => {
    const res = await handleJsonRpc(
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
      registry,
    );
    expect(res).toMatchObject({ id: 3 });
  });
});

describe('mcp: доступ и аудит', () => {
  const registry = new ToolRegistry([echoTool(), notesTool()]);

  it('AccessControl: токены, области, canCall и wildcard', () => {
    const ac = AccessControl.from({ 'tok-read': ['notes:read'], 'tok-admin': ['*'] });
    expect(ac.hasToken('tok-read')).toBe(true);
    expect(ac.hasToken('нет')).toBe(false);
    expect(ac.getScopes('tok-read')).toEqual(['notes:read']);
    expect(ac.canCall('tok-read', notesTool())).toBe(true);
    expect(ac.canCall('tok-read', echoTool())).toBe(true);
    expect(ac.canCall('tok-admin', notesTool())).toBe(true);
    expect(ac.canCall('нет', notesTool())).toBe(false);

    ac.addToken('tok-write', ['notes:write']);
    expect(ac.canCall('tok-write', notesTool())).toBe(false);
    expect(ac.removeToken('tok-write')).toBe(true);
    expect(canCallScopes([], [])).toBe(true);
    expect(canCallScopes(['a'], ['a', 'b'])).toBe(false);
    expect(canCallScopes(['*'], ['a', 'b'])).toBe(true);
    expect(() => ac.addToken('', [])).toThrow();
  });

  it('tools/call без валидного токена → -32001, без области → -32002', async () => {
    const access = AccessControl.from({ 'tok-read': ['notes:read'], 'tok-empty': [] });

    const noToken = await handleJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'notes_search', arguments: { query: 'x' } } },
      registry,
      { access },
    );
    expect(noToken).toMatchObject({ id: 1, error: { code: JSON_RPC_ERRORS.UNAUTHORIZED } });

    const badToken = await handleJsonRpc(
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'notes_search', arguments: { query: 'x' } } },
      registry,
      { access, token: 'чужой' },
    );
    expect(badToken).toMatchObject({ id: 2, error: { code: JSON_RPC_ERRORS.UNAUTHORIZED } });

    const forbidden = await handleJsonRpc(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'notes_search', arguments: { query: 'x' } } },
      registry,
      { access, token: 'tok-empty' },
    );
    expect(forbidden).toMatchObject({ id: 3, error: { code: JSON_RPC_ERRORS.FORBIDDEN } });
  });

  it('успешный вызов с областью получает scopes и tokenId в контексте', async () => {
    const access = AccessControl.from({ 'tok-secret-123': ['notes:read'] });
    let seenScopes: string[] = [];
    let seenTokenId: string | undefined;
    const reg = new ToolRegistry([
      notesTool({
        handler: (_args, ctx) => {
          seenScopes = ctx.scopes;
          seenTokenId = ctx.tokenId;
          return { ok: true };
        },
      }),
    ]);
    const res = await handleJsonRpc(
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'notes_search', arguments: { query: 'x' } } },
      reg,
      { access, token: 'tok-secret-123' },
    );
    expect(res).toMatchObject({ id: 4, result: { structuredContent: { ok: true } } });
    expect(seenScopes).toEqual(['notes:read']);
    expect(seenTokenId).toBe(maskToken('tok-secret-123'));
    expect(seenTokenId).not.toContain('secret');
  });

  it('журнал аудита фиксирует вызовы и ошибки без токенов и значений аргументов', async () => {
    const access = AccessControl.from({ 'tok-very-secret': ['notes:read', 'notes:write'] });
    const audit = new AuditLog();
    const token = 'tok-very-secret';
    const secretArg = 'пароль-который-нельзя-логировать';

    await handleJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'initialize' },
      registry,
      { access, token, audit, now: () => 1000 },
    );
    await handleJsonRpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'notes_search', arguments: { query: secretArg, extra: 1 } },
      },
      registry,
      { access, token, audit, now: () => 1000 },
    );
    await handleJsonRpc(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nope', arguments: {} } },
      registry,
      { access, token, audit, now: () => 1000 },
    );
    await handleJsonRpc(
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'notes_search', arguments: { query: 'x' } } },
      registry,
      { access, token: 'wrong', audit, now: () => 1000 },
    );

    const entries = audit.list();
    expect(entries).toHaveLength(4);
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(entries[0]).toMatchObject({ method: 'initialize', ok: true, at: 1000 });
    expect(entries[1]).toMatchObject({
      method: 'tools/call',
      tool: 'notes_search',
      ok: true,
      token: maskToken(token),
      argKeys: ['extra', 'query'],
    });
    expect(entries[2]).toMatchObject({
      tool: 'nope',
      ok: false,
      errorCode: JSON_RPC_ERRORS.INVALID_PARAMS,
    });
    expect(entries[3]).toMatchObject({
      ok: false,
      errorCode: JSON_RPC_ERRORS.UNAUTHORIZED,
    });

    const dump = audit.toJSON();
    expect(dump).not.toContain(token);
    expect(dump).not.toContain('very-secret');
    expect(dump).not.toContain(secretArg);
    expect(entries[1].argKeys).toEqual(['extra', 'query']);
  });

  it('AuditLog ограничивает размер и очищается', () => {
    const audit = new AuditLog(2);
    audit.record({ at: 1, method: 'a', ok: true });
    audit.record({ at: 2, method: 'b', ok: true });
    audit.record({ at: 3, method: 'c', ok: true });
    expect(audit.list().map((e) => e.method)).toEqual(['b', 'c']);
    expect(audit.list().map((e) => e.seq)).toEqual([2, 3]);
    audit.clear();
    expect(audit.list()).toEqual([]);
  });

  it('maskToken не раскрывает короткие и длинные токены', () => {
    expect(maskToken('abc')).toBe('***');
    expect(maskToken('123456')).toBe('***');
    expect(maskToken('tok-very-secret')).toBe('tok…et');
    expect(maskToken('tok-very-secret')).not.toBe('tok-very-secret');
  });
});

describe('mcp: CLI parseCliArgs', () => {
  it('search: запрос, --tag, --limit в разных формах', () => {
    expect(parseCliArgs(['search', 'отчёт за март'])).toEqual({
      command: 'search',
      query: 'отчёт за март',
    });
    expect(parseCliArgs(['search', 'релиз', '--tag=work', '--limit', '5', '--json'])).toEqual({
      command: 'search',
      query: 'релиз',
      tag: 'work',
      limit: 5,
    });
    expect(parseCliArgs(['search', '--limit=10', '--tag', 'ideas', 'план', '--json'])).toEqual({
      command: 'search',
      query: 'план',
      tag: 'ideas',
      limit: 10,
    });
    expect(parseCliArgs(['search', 'два', 'слова'])).toEqual({ command: 'search', query: 'два слова' });
  });

  it('read_page, backlinks, list_tags', () => {
    expect(parseCliArgs(['read_page', 'Заметка.md', '--json'])).toEqual({
      command: 'read_page',
      page: 'Заметка.md',
    });
    expect(parseCliArgs(['backlinks', 'План'])).toEqual({ command: 'backlinks', page: 'План' });
    expect(parseCliArgs(['list_tags'])).toEqual({ command: 'list_tags' });
    expect(parseCliArgs(['list_tags', '--json'])).toEqual({ command: 'list_tags' });
  });

  it('ошибки разбора: команда, аргументы, флаги', () => {
    const fail = (argv: string[], code: string): void => {
      try {
        parseCliArgs(argv);
        throw new Error('ожидалась ошибка');
      } catch (err) {
        expect(err).toBeInstanceOf(CliError);
        expect((err as CliError).code).toBe(code);
        expect((err as CliError).exitCode).toBe(2);
      }
    };
    fail([], 'usage');
    fail(['help'], 'usage');
    fail(['--help'], 'usage');
    fail(['unknown'], 'unknown_command');
    fail(['search'], 'invalid_args');
    fail(['read_page'], 'invalid_args');
    fail(['read_page', 'a', 'b'], 'invalid_args');
    fail(['backlinks'], 'invalid_args');
    fail(['search', 'q', '--limit', '0'], 'invalid_args');
    fail(['search', 'q', '--limit', 'abc'], 'invalid_args');
    fail(['search', 'q', '--limit'], 'invalid_args');
    fail(['search', 'q', '--tag'], 'invalid_args');
    fail(['search', 'q', '--tag='], 'invalid_args');
    fail(['read_page', 'x', '--tag', 't'], 'invalid_args');
    fail(['list_tags', 'лишнее'], 'invalid_args');
    fail(['search', 'q', '--unknown'], 'unknown_flag');
  });

  it('cliUsage упоминает все команды', () => {
    const usage = cliUsage();
    for (const cmd of ['search', 'read_page', 'backlinks', 'list_tags']) {
      expect(usage).toContain(cmd);
    }
  });
});

describe('mcp: CLI runCli с NotesDataProvider', () => {
  function provider(overrides: Partial<NotesDataProvider> = {}): NotesDataProvider & {
    calls: Array<{ method: string; args: unknown[] }>;
  } {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const base: NotesDataProvider = {
      search: (query, opts) => {
        calls.push({ method: 'search', args: [query, opts] });
        return [{ page: 'p1', title: 'План', snippet: `найдено: ${query}` }];
      },
      readPage: (page) => {
        calls.push({ method: 'readPage', args: [page] });
        return { page, title: 'План', content: '# План' };
      },
      backlinks: (page) => {
        calls.push({ method: 'backlinks', args: [page] });
        return [{ page: 'p2', context: `ссылка на ${page}` }];
      },
      listTags: () => {
        calls.push({ method: 'listTags', args: [] });
        return ['work', 'ideas'];
      },
      ...overrides,
    };
    return Object.assign(base, { calls });
  }

  it('search выводит JSON и передаёт запрос/фильтры', async () => {
    const p = provider();
    const res = await runCli(['search', 'план', '--tag=work', '--limit', '3'], p);
    expect(res.exitCode).toBe(0);
    expect(res.stderr).toBe('');
    expect(JSON.parse(res.stdout)).toEqual({
      ok: true,
      command: 'search',
      result: [{ page: 'p1', title: 'План', snippet: 'найдено: план' }],
    });
    expect(p.calls[0]).toEqual({ method: 'search', args: ['план', { tag: 'work', limit: 3 }] });
  });

  it('read_page, backlinks, list_tags возвращают JSON', async () => {
    const p = provider();
    const read = await runCli(['read_page', 'План'], p);
    expect(read.exitCode).toBe(0);
    expect(JSON.parse(read.stdout)).toEqual({
      ok: true,
      command: 'read_page',
      result: { page: 'План', title: 'План', content: '# План' },
    });

    const back = await runCli(['backlinks', 'План'], p);
    expect(back.exitCode).toBe(0);
    expect(JSON.parse(back.stdout)).toEqual({
      ok: true,
      command: 'backlinks',
      result: [{ page: 'p2', context: 'ссылка на План' }],
    });

    const tags = await runCli(['list_tags', '--json'], p);
    expect(tags.exitCode).toBe(0);
    expect(JSON.parse(tags.stdout)).toEqual({
      ok: true,
      command: 'list_tags',
      result: ['work', 'ideas'],
    });
  });

  it('read_page для отсутствующей страницы → exitCode 1 и JSON ошибки', async () => {
    const p = provider({ readPage: () => null });
    const res = await runCli(['read_page', 'Нет'], p);
    expect(res.exitCode).toBe(1);
    expect(res.stdout).toBe('');
    expect(JSON.parse(res.stderr)).toEqual({
      ok: false,
      error: { code: 'not_found', message: 'Страница не найдена: Нет' },
    });
  });

  it('ошибка провайдера → exitCode 1, ошибка аргументов → exitCode 2', async () => {
    const failing = provider({
      search: () => {
        throw new Error('диск недоступен');
      },
    });
    const res = await runCli(['search', 'x'], failing);
    expect(res.exitCode).toBe(1);
    expect(res.stdout).toBe('');
    expect(JSON.parse(res.stderr)).toEqual({
      ok: false,
      error: { code: 'provider_error', message: 'диск недоступен' },
    });

    const bad = await runCli(['unknown'], provider());
    expect(bad.exitCode).toBe(2);
    expect(JSON.parse(bad.stderr)).toMatchObject({
      ok: false,
      error: { code: 'unknown_command' },
    });
  });

  it('поддерживает асинхронные методы провайдера', async () => {
    const p = provider({
      listTags: async () => ['async-tag'],
    });
    const res = await runCli(['list_tags'], p);
    expect(res.exitCode).toBe(0);
    expect(JSON.parse(res.stdout).result).toEqual(['async-tag']);
  });
});
