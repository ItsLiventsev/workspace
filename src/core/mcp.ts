import { tr } from './i18n';
/**
 * Локальное MCP/CLI-ядро без Electron и без сети.
 *
 * Содержит:
 *  - реестр инструментов (ToolRegistry) и JSON Schema-подобную валидацию аргументов;
 *  - обработчик JSON-RPC 2.0 (initialize, tools/list, tools/call);
 *  - токены/области доступа (AccessControl, canCall) и журнал аудита без секретов;
 *  - CLI-подобный разбор argv (parseCliArgs) и запуск команд через NotesDataProvider
 *    с JSON-выводом (без реального fs/сети).
 *
 * Все функции детерминированы; время для аудита подставляется через opts.now.
 */

/* ------------------------------------------------------------------ */
/* JSON и JSON Schema                                                   */
/* ------------------------------------------------------------------ */

export type JsonPrimitive = string | number | boolean | null;

export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: JsonValue[];
  additionalProperties?: boolean;
  default?: JsonValue;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/* ------------------------------------------------------------------ */
/* Инструменты и реестр                                                */
/* ------------------------------------------------------------------ */

export type JsonRpcId = string | number | null;

export interface ToolContext {
  /** Замаскированный идентификатор токена (для аудита и контекста). */
  tokenId?: string;
  /** Области доступа токена. */
  scopes: string[];
  requestId?: JsonRpcId;
}

export type ToolHandler = (
  args: Record<string, unknown>,
  ctx: ToolContext,
) => unknown | Promise<unknown>;

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  handler: ToolHandler;
  /** Необходимые области доступа; пусто — достаточно любого валидного токена. */
  scopes?: string[];
}

/** Публичные метаданные инструмента (без обработчика). */
export interface ToolInfo {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  scopes?: string[];
}

const TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/** Реестр инструментов: register / list / get. */
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  constructor(tools: ToolDefinition[] = []) {
    for (const tool of tools) this.register(tool);
  }

  register(tool: ToolDefinition): void {
    if (!tool || typeof tool !== 'object') throw new TypeError(tr("Инструмент должен быть объектом"));
    if (typeof tool.name !== 'string' || !TOOL_NAME_RE.test(tool.name)) {
      throw new Error(tr("Недопустимое имя инструмента: {0}", String(tool.name)));
    }
    if (typeof tool.description !== 'string') {
      throw new TypeError(tr("Инструмент {0}: описание должно быть строкой", tool.name));
    }
    if (!tool.inputSchema || typeof tool.inputSchema !== 'object') {
      throw new TypeError(tr("Инструмент {0}: inputSchema должен быть объектом", tool.name));
    }
    if (typeof tool.handler !== 'function') {
      throw new TypeError(tr("Инструмент {0}: handler должен быть функцией", tool.name));
    }
    if (this.tools.has(tool.name)) {
      throw new Error(tr("Инструмент уже зарегистрирован: {0}", tool.name));
    }
    const scopes = Array.isArray(tool.scopes)
      ? tool.scopes.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
      : undefined;
    this.tools.set(tool.name, { ...tool, ...(scopes && scopes.length ? { scopes } : {}) });
  }

  /** Публичный список инструментов, отсортированный по имени. */
  list(): ToolInfo[] {
    return [...this.tools.values()]
      .map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        ...(t.scopes && t.scopes.length ? { scopes: [...t.scopes] } : {}),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  get size(): number {
    return this.tools.size;
  }

  unregister(name: string): boolean {
    return this.tools.delete(name);
  }
}

/* ------------------------------------------------------------------ */
/* Валидация аргументов по JSON Schema (подмножество)                  */
/* ------------------------------------------------------------------ */

function typeOfValue(value: unknown): JsonSchema['type'] {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'boolean') return 'boolean';
  return undefined;
}

function isTypeMatch(expected: NonNullable<JsonSchema['type']>, value: unknown): boolean {
  switch (expected) {
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return true;
  }
}

function isSameJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function validateValue(schema: JsonSchema, value: unknown, path: string, errors: string[]): void {
  if (schema.type && !isTypeMatch(schema.type, value)) {
    errors.push(tr("{0}: ожидается тип {1}", path, schema.type));
    return;
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => isSameJson(item, value))) {
    errors.push(tr("{0}: значение не входит в допустимый список", path));
  }
  if (schema.type === 'object' || schema.properties) {
    if (!isPlainObject(value)) {
      if (!schema.type) errors.push(tr("{0}: ожидается объект", path));
      return;
    }
    const props = schema.properties ?? {};
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!(key in value) || value[key] === undefined) {
          errors.push(tr("{0}.{1}: обязательное поле", path, key));
        }
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) errors.push(tr("{0}.{1}: неизвестное поле", path, key));
      }
    }
    for (const [key, sub] of Object.entries(props)) {
      if (!(key in value) || value[key] === undefined) continue;
      validateValue(sub, value[key], `${path}.${key}`, errors);
    }
  }
  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    value.forEach((item, index) => validateValue(schema.items as JsonSchema, item, `${path}[${index}]`, errors));
  }
}

/** Проверяет аргументы по inputSchema; возвращает список ошибок (пусто — валидно). */
export function validateToolArguments(schema: JsonSchema, args: unknown): string[] {
  const errors: string[] = [];
  if (!isPlainObject(args)) {
    errors.push(tr("arguments: ожидается объект"));
    return errors;
  }
  validateValue({ ...schema, type: schema.type ?? 'object' }, args, 'arguments', errors);
  return errors;
}

/* ------------------------------------------------------------------ */
/* Доступ: токены и области                                            */
/* ------------------------------------------------------------------ */

/** Маскирует токен для журнала: полный секрет не попадает в аудит. */
export function maskToken(token: string): string {
  if (typeof token !== 'string') return '***';
  const t = token.trim();
  if (t.length <= 6) return '***';
  return `${t.slice(0, 3)}…${t.slice(-2)}`;
}

/** Достаточно ли областей у токена для вызова инструмента. */
export function canCallScopes(
  tokenScopes: readonly string[],
  requiredScopes?: readonly string[],
): boolean {
  if (!requiredScopes || requiredScopes.length === 0) return true;
  if (tokenScopes.includes('*')) return true;
  return requiredScopes.every((scope) => tokenScopes.includes(scope));
}

/** Токены → области доступа и проверка canCall(token, tool). */
export class AccessControl {
  private readonly tokens = new Map<string, string[]>();

  static from(map: Record<string, readonly string[]>): AccessControl {
    const ac = new AccessControl();
    for (const [token, scopes] of Object.entries(map)) ac.addToken(token, scopes);
    return ac;
  }

  addToken(token: string, scopes: readonly string[] = []): void {
    if (typeof token !== 'string' || token.trim() === '') {
      throw new Error(tr("Токен должен быть непустой строкой"));
    }
    this.tokens.set(token, [...new Set(scopes.filter((s) => typeof s === 'string' && s.trim() !== ''))]);
  }

  removeToken(token: string): boolean {
    return this.tokens.delete(token);
  }

  hasToken(token: string | undefined): boolean {
    return typeof token === 'string' && this.tokens.has(token);
  }

  getScopes(token: string): string[] {
    return [...(this.tokens.get(token) ?? [])];
  }

  canCall(token: string, tool: Pick<ToolDefinition, 'scopes'>): boolean {
    if (!this.tokens.has(token)) return false;
    return canCallScopes(this.tokens.get(token) ?? [], tool.scopes);
  }
}

/* ------------------------------------------------------------------ */
/* Аудит                                                               */
/* ------------------------------------------------------------------ */

export interface AuditEntry {
  seq: number;
  at: number;
  method: string;
  tool?: string;
  /** Замаскированный токен (никогда не сам секрет). */
  token?: string;
  ok: boolean;
  errorCode?: number;
  errorMessage?: string;
  /** Только имена аргументов, без значений. */
  argKeys?: string[];
}

/** Журнал аудита вызовов: без токенов, значений аргументов и прочих секретов. */
export class AuditLog {
  private readonly items: AuditEntry[] = [];
  private nextSeq = 1;

  constructor(private readonly limit = 1000) {}

  record(entry: Omit<AuditEntry, 'seq'>): AuditEntry {
    const full: AuditEntry = { seq: this.nextSeq++, ...entry };
    this.items.push(full);
    while (this.items.length > Math.max(1, this.limit)) this.items.shift();
    return { ...full };
  }

  list(): AuditEntry[] {
    return this.items.map((e) => ({
      ...e,
      ...(e.argKeys ? { argKeys: [...e.argKeys] } : {}),
    }));
  }

  clear(): void {
    this.items.length = 0;
  }

  toJSON(): string {
    return JSON.stringify(this.items);
  }
}

/* ------------------------------------------------------------------ */
/* JSON-RPC 2.0                                                        */
/* ------------------------------------------------------------------ */

export const JSON_RPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  UNAUTHORIZED: -32001,
  FORBIDDEN: -32002,
} as const;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface ServerInfo {
  name: string;
  version: string;
}

export interface HandleOptions {
  /** Версия протокола MCP, которую объявляет сервер. */
  protocolVersion?: string;
  serverInfo?: ServerInfo;
  /** Контроль доступа; если задан — tools/call требует валидный токен. */
  access?: AccessControl;
  /** Токен текущего вызова. */
  token?: string;
  /** Журнал аудита; если задан — все запросы фиксируются. */
  audit?: AuditLog;
  /** Источник времени для аудита (для детерминированных тестов). */
  now?: () => number;
}

interface HandleContext {
  opts: HandleOptions;
  registry: ToolRegistry;
  audit?: AuditLog;
  at: number;
  token?: string;
}

function errorResponse(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function auditRecord(
  ctx: HandleContext,
  partial: {
    method: string;
    tool?: string;
    ok: boolean;
    errorCode?: number;
    errorMessage?: string;
    argKeys?: string[];
  },
): void {
  if (!ctx.audit) return;
  ctx.audit.record({
    at: ctx.at,
    method: partial.method,
    ...(partial.tool ? { tool: partial.tool } : {}),
    ...(ctx.token ? { token: maskToken(ctx.token) } : {}),
    ok: partial.ok,
    ...(partial.errorCode !== undefined ? { errorCode: partial.errorCode } : {}),
    ...(partial.errorMessage ? { errorMessage: partial.errorMessage } : {}),
    ...(partial.argKeys ? { argKeys: partial.argKeys } : {}),
  });
}

function fail(
  ctx: HandleContext,
  id: JsonRpcId,
  code: number,
  message: string,
  meta: { method?: string; tool?: string; argKeys?: string[]; data?: unknown } = {},
): JsonRpcErrorResponse {
  auditRecord(ctx, {
    method: meta.method ?? '',
    ...(meta.tool ? { tool: meta.tool } : {}),
    ok: false,
    errorCode: code,
    errorMessage: message,
    ...(meta.argKeys ? { argKeys: meta.argKeys } : {}),
  });
  return errorResponse(id, code, message, meta.data);
}

function isValidId(id: unknown): id is JsonRpcId {
  return id === null || typeof id === 'string' || typeof id === 'number';
}

async function dispatch(
  req: JsonRpcRequest,
  id: JsonRpcId,
  ctx: HandleContext,
): Promise<JsonRpcResponse> {
  const { opts, registry } = ctx;
  const method = req.method;
  const params = req.params;

  const finalize = (
    result: unknown,
    audit: { tool?: string; argKeys?: string[] },
  ): JsonRpcSuccessResponse => {
    auditRecord(ctx, { method, ok: true, ...audit });
    return { jsonrpc: '2.0', id, result };
  };
  const failMethod = (
    code: number,
    message: string,
    meta: { tool?: string; argKeys?: string[]; data?: unknown } = {},
  ): JsonRpcErrorResponse => {
    auditRecord(ctx, {
      method,
      ...(meta.tool ? { tool: meta.tool } : {}),
      ok: false,
      errorCode: code,
      errorMessage: message,
      ...(meta.argKeys ? { argKeys: meta.argKeys } : {}),
    });
    return errorResponse(id, code, message, meta.data);
  };

  if (method === 'initialize') {
    if (params !== undefined && !isPlainObject(params)) {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, tr("initialize: params должен быть объектом"));
    }
    const serverInfo: ServerInfo = opts.serverInfo ?? { name: 'itsnotes-mcp', version: '0.1.0' };
    return finalize(
      {
        protocolVersion: opts.protocolVersion ?? '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo,
      },
      {},
    );
  }

  if (method === 'tools/list') {
    if (params !== undefined && !isPlainObject(params)) {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/list: params должен быть объектом"));
    }
    return finalize({ tools: registry.list() }, {});
  }

  if (method === 'tools/call') {
    if (!isPlainObject(params)) {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/call: params должен быть объектом"));
    }
    const name = params.name;
    if (typeof name !== 'string' || name.trim() === '') {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/call: params.name должен быть непустой строкой"));
    }
    const rawArgs = params.arguments;
    if (rawArgs !== undefined && !isPlainObject(rawArgs)) {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/call: params.arguments должен быть объектом"), {
        tool: name,
      });
    }
    const args: Record<string, unknown> = rawArgs ?? {};
    const argKeys = Object.keys(args).sort();

    if (opts.access) {
      if (!opts.token || !opts.access.hasToken(opts.token)) {
        return failMethod(JSON_RPC_ERRORS.UNAUTHORIZED, tr("Неавторизованный вызов: неизвестный токен"), {
          tool: name,
          argKeys,
        });
      }
    }

    const tool = registry.get(name);
    if (!tool) {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, tr("Неизвестный инструмент: {0}", name), {
        tool: name,
        argKeys,
      });
    }

    const scopes = opts.access && opts.token ? opts.access.getScopes(opts.token) : [];
    if (opts.access && (!opts.token || !opts.access.canCall(opts.token, tool))) {
      return failMethod(JSON_RPC_ERRORS.FORBIDDEN, tr("Недостаточно прав для инструмента: {0}", name), {
        tool: name,
        argKeys,
      });
    }

    const validationErrors = validateToolArguments(tool.inputSchema, args);
    if (validationErrors.length > 0) {
      return failMethod(JSON_RPC_ERRORS.INVALID_PARAMS, validationErrors.join('; '), {
        tool: name,
        argKeys,
        data: { errors: validationErrors },
      });
    }

    try {
      const value = await tool.handler(args, {
        ...(ctx.token ? { tokenId: maskToken(ctx.token) } : {}),
        scopes,
        requestId: id,
      });
      let text: string;
      try {
        text = JSON.stringify(value === undefined ? null : value);
        if (text === undefined) text = 'null';
      } catch {
        return failMethod(JSON_RPC_ERRORS.INTERNAL_ERROR, tr("Инструмент вернул несериализуемый результат"), {
          tool: name,
          argKeys,
        });
      }
      return finalize(
        {
          content: [{ type: 'text', text }],
          structuredContent: value === undefined ? null : value,
          isError: false,
        },
        { tool: name, argKeys },
      );
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : tr("Внутренняя ошибка инструмента");
      return failMethod(JSON_RPC_ERRORS.INTERNAL_ERROR, message, { tool: name, argKeys });
    }
  }

  return failMethod(JSON_RPC_ERRORS.METHOD_NOT_FOUND, tr("Метод не найден: {0}", method));
}

/**
 * Обрабатывает один JSON-RPC 2.0 запрос.
 * Уведомления (без поля id) возвращают null и не выполняются.
 * Строковый вход разбирается как JSON (ошибка → -32700).
 */
export async function handleJsonRpc(
  request: unknown,
  registry: ToolRegistry,
  opts: HandleOptions = {},
): Promise<JsonRpcResponse | null> {
  const at = opts.now ? opts.now() : Date.now();
  const ctx: HandleContext = {
    opts,
    registry,
    ...(opts.audit ? { audit: opts.audit } : {}),
    at,
    ...(opts.token !== undefined ? { token: opts.token } : {}),
  };

  let raw: unknown = request;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return fail(ctx, null, JSON_RPC_ERRORS.PARSE_ERROR, tr("Некорректный JSON"));
    }
  }

  if (!isPlainObject(raw)) {
    return fail(ctx, null, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Запрос должен быть объектом JSON-RPC 2.0"));
  }

  const rawId = raw.id;
  if ('id' in raw && !isValidId(rawId)) {
    return fail(ctx, null, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Недопустимый id запроса"));
  }
  const id: JsonRpcId = 'id' in raw ? (rawId as JsonRpcId) : null;
  const isNotification = !('id' in raw) || raw.id === undefined;

  if (raw.jsonrpc !== '2.0') {
    return isNotification
      ? null
      : fail(ctx, id, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Поле jsonrpc должно быть \"2.0\""));
  }

  if (typeof raw.method !== 'string' || raw.method.trim() === '') {
    return isNotification
      ? null
      : fail(ctx, id, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Поле method должно быть непустой строкой"));
  }

  if (isNotification) return null;

  const req: JsonRpcRequest = {
    jsonrpc: '2.0',
    id,
    method: raw.method,
    ...(raw.params !== undefined ? { params: raw.params } : {}),
  };

  try {
    return await dispatch(req, id, ctx);
  } catch {
    // Непредвиденная ошибка вне обработчика инструмента.
    return fail(ctx, id, JSON_RPC_ERRORS.INTERNAL_ERROR, tr("Внутренняя ошибка сервера"), {
      method: raw.method,
    });
  }
}

/* ------------------------------------------------------------------ */
/* CLI: разбор argv и запуск с JSON-выводом                            */
/* ------------------------------------------------------------------ */

export interface CliErrorInfo {
  code: string;
  message: string;
}

export class CliError extends Error {
  readonly code: string;
  readonly exitCode: number;

  constructor(code: string, message: string, exitCode = 2) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
  }
}

export type CliCommand =
  | { command: 'search'; query: string; tag?: string; limit?: number }
  | { command: 'read_page'; page: string }
  | { command: 'backlinks'; page: string }
  | { command: 'list_tags' };

export const CLI_COMMANDS = ['search', 'read_page', 'backlinks', 'list_tags'] as const;

export function cliUsage(): string {
  return [
    tr("itsnotes-cli <команда> [аргументы] [--json]"),
    '',
    tr("Команды:"),
    tr("  search <запрос> [--tag <тег>] [--limit <N>]"),
    tr("  read_page <страница>"),
    tr("  backlinks <страница>"),
    '  list_tags',
    '',
    tr("Вывод всегда JSON. Флаг --json принимается для совместимости."),
  ].join('\n');
}

/** Разбирает argv (без имени программы) в команду CLI. */
export function parseCliArgs(argv: string[]): CliCommand {
  if (!Array.isArray(argv)) throw new CliError('invalid_args', tr("argv должен быть массивом строк"));
  const args = argv.map((a) => String(a));
  if (args.length === 0 || args[0].trim() === '') {
    throw new CliError('usage', tr("Не указана команда.\n\n{0}", cliUsage()));
  }
  const command = args[0].trim();
  if (command === '--help' || command === '-h' || command === 'help') {
    throw new CliError('usage', cliUsage());
  }
  if (!(CLI_COMMANDS as readonly string[]).includes(command)) {
    throw new CliError('unknown_command', tr("Неизвестная команда: {0}\n\n{1}", command, cliUsage()));
  }

  const positionals: string[] = [];
  let tag: string | undefined;
  let limit: number | undefined;
  let endOfFlags = false;

  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (endOfFlags) {
      positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      endOfFlags = true;
      continue;
    }
    if (arg === '--json') continue;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const flag = eq >= 0 ? arg.slice(0, eq) : arg;
      let value: string | undefined = eq >= 0 ? arg.slice(eq + 1) : undefined;
      const takeValue = (): string => {
        if (value === undefined) {
          i += 1;
          if (i >= args.length) {
            throw new CliError('invalid_args', tr("Флаг {0} требует значения", flag));
          }
          value = args[i];
        }
        return value;
      };
      if (flag === '--tag') {
        if (command !== 'search') {
          throw new CliError('invalid_args', tr("Флаг --tag не поддерживается командой {0}", command));
        }
        const v = takeValue().trim();
        if (!v) throw new CliError('invalid_args', tr("Флаг --tag требует непустого значения"));
        tag = v;
        continue;
      }
      if (flag === '--limit') {
        if (command !== 'search') {
          throw new CliError('invalid_args', tr("Флаг --limit не поддерживается командой {0}", command));
        }
        const v = takeValue().trim();
        if (!/^\d+$/.test(v) || Number(v) < 1) {
          throw new CliError('invalid_args', tr("Флаг --limit требует положительного целого числа"));
        }
        limit = Number(v);
        continue;
      }
      throw new CliError('unknown_flag', tr("Неизвестный флаг: {0}", flag));
    }
    positionals.push(arg);
  }

  if (command === 'search') {
    const query = positionals.join(' ').trim();
    if (!query) throw new CliError('invalid_args', tr("Команда search требует поисковый запрос"));
    return {
      command: 'search',
      query,
      ...(tag !== undefined ? { tag } : {}),
      ...(limit !== undefined ? { limit } : {}),
    };
  }

  if (command === 'read_page' || command === 'backlinks') {
    if (positionals.length === 0) {
      throw new CliError('invalid_args', tr("Команда {0} требует имя страницы", command));
    }
    if (positionals.length > 1) {
      throw new CliError('invalid_args', tr("Команда {0} принимает ровно одну страницу", command));
    }
    const page = positionals[0].trim();
    if (!page) throw new CliError('invalid_args', tr("Команда {0} требует имя страницы", command));
    return { command, page };
  }

  if (positionals.length > 0) {
    throw new CliError('invalid_args', tr("Команда list_tags не принимает позиционных аргументов"));
  }
  return { command: 'list_tags' };
}

export interface CliSearchHit {
  page: string;
  title?: string;
  snippet?: string;
}

export interface CliPageRecord {
  page: string;
  title?: string;
  content: string;
  tags?: string[];
}

export interface CliBacklink {
  page: string;
  title?: string;
  context?: string;
}

/** Источник данных для CLI: реальный fs/сеть не используются, только этот интерфейс. */
export interface NotesDataProvider {
  search(
    query: string,
    opts?: { tag?: string; limit?: number },
  ): CliSearchHit[] | Promise<CliSearchHit[]>;
  readPage(page: string): CliPageRecord | null | Promise<CliPageRecord | null>;
  backlinks(page: string): CliBacklink[] | Promise<CliBacklink[]>;
  listTags(): string[] | Promise<string[]>;
}

export interface CliResult {
  exitCode: number;
  /** JSON в stdout (с переводом строки) либо пустая строка при ошибке. */
  stdout: string;
  /** JSON ошибки в stderr (с переводом строки) либо пустая строка при успехе. */
  stderr: string;
}

function jsonLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

/**
 * Выполняет CLI-команду через NotesDataProvider.
 * Успех: stdout = {"ok":true,"command":…,"result":…}, exitCode 0.
 * Ошибка: stderr = {"ok":false,"error":{"code":…,"message":…}}, exitCode 2 (аргументы) или 1.
 */
export async function runCli(argv: string[], provider: NotesDataProvider): Promise<CliResult> {
  let cmd: CliCommand;
  try {
    cmd = parseCliArgs(argv);
  } catch (err) {
    const e = err instanceof CliError ? err : new CliError('invalid_args', String(err));
    return {
      exitCode: e.exitCode,
      stdout: '',
      stderr: jsonLine({ ok: false, error: { code: e.code, message: e.message } }),
    };
  }

  try {
    let result: unknown;
    if (cmd.command === 'search') {
      const opts: { tag?: string; limit?: number } = {};
      if (cmd.tag !== undefined) opts.tag = cmd.tag;
      if (cmd.limit !== undefined) opts.limit = cmd.limit;
      const hits = await Promise.resolve(provider.search(cmd.query, opts));
      result = hits ?? [];
    } else if (cmd.command === 'read_page') {
      const page = await Promise.resolve(provider.readPage(cmd.page));
      if (page === null || page === undefined) {
        return {
          exitCode: 1,
          stdout: '',
          stderr: jsonLine({
            ok: false,
            error: { code: 'not_found', message: tr("Страница не найдена: {0}", cmd.page) },
          }),
        };
      }
      result = page;
    } else if (cmd.command === 'backlinks') {
      const links = await Promise.resolve(provider.backlinks(cmd.page));
      result = links ?? [];
    } else {
      const tags = await Promise.resolve(provider.listTags());
      result = tags ?? [];
    }
    return {
      exitCode: 0,
      stdout: jsonLine({ ok: true, command: cmd.command, result }),
      stderr: '',
    };
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : tr("Ошибка источника данных");
    return {
      exitCode: 1,
      stdout: '',
      stderr: jsonLine({ ok: false, error: { code: 'provider_error', message } }),
    };
  }
}
