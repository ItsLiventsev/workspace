import { tr } from './i18n';
/**
 * Песочница плагинов (P1-19) для itsnotes: тестируемое ядро без реального
 * iframe/DOM, без eval/new Function и без сетевых вызовов.
 *
 * Слой отвечает за:
 *  - нормализацию манифеста и прав (vault:read, vault:write, ui, network)
 *    с безопасными значениями по умолчанию (network и ui — только явно);
 *  - протокол сообщений SandboxRequest/SandboxResponse (invoke → result/error
 *    с id корреляции);
 *  - allowlist методов с проверкой прав, таймаутом и отменой по id,
 *    защитой от неизвестных методов и prototype pollution;
 *  - журнал аудита вызовов без значений аргументов и результатов;
 *  - host плагина и реестр с enable/disable/revoke, версионированием и
 *    проверкой дублей id.
 */

import type { Plugin2Manifest, PluginPermission } from './plugins2';

/** Права песочницы. Строки с двоеточием — канонический формат. */
export type SandboxPermission = 'vault:read' | 'vault:write' | 'ui' | 'network';

/** Известные права песочницы в порядке документации. */
export const SANDBOX_PERMISSIONS: readonly SandboxPermission[] = [
  'vault:read',
  'vault:write',
  'ui',
  'network',
];

const KNOWN_SANDBOX_PERMISSIONS: ReadonlySet<string> = new Set<string>(SANDBOX_PERMISSIONS);

/**
 * Совместимость с правами plugins2 (vault.read/vault.write/ui) и каноническими
 * правами песочницы. Право network не имеет legacy-аналога и выдаётся только
 * при явном указании 'network'.
 */
const PERMISSION_ALIASES: Readonly<Record<string, SandboxPermission>> = Object.freeze({
  'vault:read': 'vault:read',
  'vault.read': 'vault:read',
  'vault:write': 'vault:write',
  'vault.write': 'vault:write',
  ui: 'ui',
  network: 'network',
});

/** Ключи, через которые возможна prototype pollution. */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const VERSION_RE = /^\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/;
const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const METHOD_NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

const DEFAULT_VERSION = '1.0.0';
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_AUDIT_ENTRIES = 500;
const MAX_SCAN_NODES = 500;

/** Требуемые права для встроенных методов песочницы. */
export const METHOD_PERMISSIONS: Readonly<Record<string, SandboxPermission>> = Object.freeze({
  readPage: 'vault:read',
  listPages: 'vault:read',
  searchNotes: 'vault:read',
  writePage: 'vault:write',
  deletePage: 'vault:write',
  fetch: 'network',
  renderUi: 'ui',
  notify: 'ui',
});

/** Коды ошибок ответа песочницы. */
export type SandboxErrorCode =
  | 'invalid_request'
  | 'permission_denied'
  | 'method_not_found'
  | 'duplicate_request'
  | 'timeout'
  | 'cancelled'
  | 'disabled'
  | 'revoked'
  | 'handler_error';

const ERROR_MESSAGES: Readonly<Record<SandboxErrorCode, string>> = Object.freeze({
  invalid_request: tr("Некорректное сообщение песочницы."),
  permission_denied: tr("Недостаточно прав для вызова метода."),
  method_not_found: tr("Метод не зарегистрирован в песочнице."),
  duplicate_request: tr("Запрос с таким id уже выполняется."),
  timeout: tr("Превышено время ожидания вызова метода."),
  cancelled: tr("Вызов метода отменён."),
  disabled: tr("Плагин выключен."),
  revoked: tr("Плагин отозван."),
  handler_error: tr("Ошибка выполнения метода."),
});

/** Нормализованный манифест песочницы. */
export interface SandboxManifest {
  id: string;
  name: string;
  version: string;
  permissions: readonly SandboxPermission[];
}

export interface NormalizeSandboxManifestResult {
  manifest?: SandboxManifest;
  errors: string[];
}

/** Запрос плагина к host на вызов метода. */
export interface SandboxInvokeRequest {
  type: 'invoke';
  id: string;
  method: string;
  args?: unknown;
}

export type SandboxRequest = SandboxInvokeRequest;

export interface SandboxErrorInfo {
  code: SandboxErrorCode;
  message: string;
}

/** Успешный ответ песочницы. */
export interface SandboxResultResponse {
  type: 'result';
  id: string;
  ok: true;
  result: unknown;
}

/** Ответ с ошибкой песочницы. */
export interface SandboxErrorResponse {
  type: 'error';
  id: string;
  ok: false;
  error: SandboxErrorInfo;
}

export type SandboxResponse = SandboxResultResponse | SandboxErrorResponse;

export type SandboxValidationResult =
  | { ok: true; request: SandboxRequest }
  | { ok: false; error: string };

/** Запись журнала аудита: без аргументов, результатов и текстов секретов. */
export interface SandboxAuditEntry {
  id: string;
  method: string;
  ok: boolean;
  durationMs: number;
  /** Код ошибки; текст исключения и данные плагина в аудит не попадают. */
  error?: SandboxErrorCode;
}

export type SandboxAuditCallback = (entry: SandboxAuditEntry) => void;

/** Контекст вызова метода, передаваемый обработчику. */
export interface SandboxCallContext {
  readonly pluginId: string;
  readonly requestId: string;
  readonly method: string;
  /** Сигнал отмены/таймаута для кооперативной остановки обработчика. */
  readonly signal: AbortSignal;
}

export type SandboxMethodHandler = (
  args: unknown,
  context: SandboxCallContext,
) => unknown | Promise<unknown>;

export interface SandboxMethodDefinition {
  handler: SandboxMethodHandler;
  /**
   * Дополнительное требуемое право для пользовательского метода. Для
   * встроенных методов из METHOD_PERMISSIONS право обязательно и не может
   * быть ослаблено через null.
   */
  permission?: SandboxPermission | null;
}

export type SandboxMethodEntry = SandboxMethodHandler | SandboxMethodDefinition;
export type SandboxMethods = Record<string, SandboxMethodEntry>;

export interface SandboxControllerOptions {
  pluginId: string;
  /** Права плагина; неизвестные отбрасываются, по умолчанию — пусто. */
  permissions?: readonly (SandboxPermission | PluginPermission)[];
  /** Allowlist методов плагина; методы вне списка недоступны. */
  methods?: SandboxMethods;
  /** Таймаут вызова в мс; по умолчанию 5000. */
  timeoutMs?: number;
  /** Размер кольцевого журнала аудита; по умолчанию 500. */
  maxAuditEntries?: number;
  /** Дополнительный приёмник записей аудита. */
  audit?: SandboxAuditCallback;
}

/** Контроллер песочницы: принимает сообщения, проверяет права и ведёт аудит. */
export interface SandboxController {
  readonly pluginId: string;
  readonly permissions: readonly SandboxPermission[];
  readonly enabled: boolean;
  readonly revoked: boolean;
  readonly pendingCount: number;
  handle(raw: unknown): Promise<SandboxResponse>;
  invoke(method: string, args?: unknown): Promise<SandboxResponse>;
  cancel(id: string): boolean;
  enable(): boolean;
  disable(): void;
  revoke(): void;
  can(permission: SandboxPermission | PluginPermission): boolean;
  hasMethod(method: string): boolean;
  allowedMethods(): string[];
  getAuditLog(): SandboxAuditEntry[];
  clearAuditLog(): void;
}

export interface SandboxHostOptions {
  pluginId: string;
  name?: string;
  version?: string;
  permissions?: readonly (SandboxPermission | PluginPermission)[];
  methods?: SandboxMethods;
  timeoutMs?: number;
  maxAuditEntries?: number;
  audit?: SandboxAuditCallback;
  /** Начальное состояние; по умолчанию плагин включён. */
  enabled?: boolean;
}

/** Host одного плагина: манифест, версия и управление жизненным циклом. */
export interface SandboxHost {
  readonly pluginId: string;
  readonly manifest: SandboxManifest;
  readonly version: string;
  readonly permissions: readonly SandboxPermission[];
  readonly enabled: boolean;
  readonly revoked: boolean;
  readonly controller: SandboxController;
  enable(): boolean;
  disable(): void;
  revoke(): void;
  handle(raw: unknown): Promise<SandboxResponse>;
  invoke(method: string, args?: unknown): Promise<SandboxResponse>;
  getAuditLog(): SandboxAuditEntry[];
}

export interface SandboxPluginInfo {
  id: string;
  version: string;
  permissions: SandboxPermission[];
  enabled: boolean;
  revoked: boolean;
}

/** Реестр плагинов песочницы с проверкой дублей id и версионированием. */
export interface SandboxRegistry {
  register(input: SandboxHostOptions | SandboxHost): SandboxHost;
  has(id: string): boolean;
  get(id: string): SandboxHost | undefined;
  list(): SandboxPluginInfo[];
  setEnabled(id: string, enabled: boolean): boolean;
  revoke(id: string): boolean;
  remove(id: string): boolean;
  revokeAll(): void;
  readonly size: number;
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizePermissionValue(value: unknown): SandboxPermission | null {
  if (typeof value !== 'string') return null;
  if (!hasOwn(PERMISSION_ALIASES, value)) return null;
  return PERMISSION_ALIASES[value];
}

/**
 * Нормализует список прав: оставляет только известные права песочницы,
 * приводит legacy-права plugins2 к каноническому виду и убирает повторы.
 * Не-массив и неизвестные значения дают пустой список (безопасный минимум).
 */
export function normalizeSandboxPermissions(raw: unknown): SandboxPermission[] {
  if (!Array.isArray(raw)) return [];
  const out: SandboxPermission[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const perm = normalizePermissionValue(item);
    if (perm && !seen.has(perm)) {
      seen.add(perm);
      out.push(perm);
    }
  }
  return out;
}

/**
 * Права песочницы, соответствующие манифесту плагина 2.0. Право network
 * никогда не появляется из legacy-манифеста — только при явном 'network'.
 */
export function permissionsFromPluginManifest(
  manifest: Pick<Plugin2Manifest, 'permissions'>,
): SandboxPermission[] {
  if (!manifest || !Array.isArray(manifest.permissions)) return [];
  return normalizeSandboxPermissions(manifest.permissions);
}

/**
 * Проверяет и нормализует манифест песочницы из объекта или JSON-строки.
 * id обязателен и проверяется тем же шаблоном, что и в plugins2; name по
 * умолчанию равен id; version по умолчанию 1.0.0; permissions по умолчанию
 * пустые, неизвестные права отбрасываются.
 */
export function normalizeSandboxManifest(raw: unknown): NormalizeSandboxManifestResult {
  const errors: string[] = [];
  let value: unknown = raw;

  if (typeof value === 'string') {
    const text = value.replace(/^\uFEFF/, '').trim();
    if (!text) return { errors: [tr("Манифест плагина пуст.")] };
    try {
      value = JSON.parse(text);
    } catch (e) {
      return {
        errors: [
          tr("Манифест плагина: некорректный JSON — {0}", e instanceof Error ? e.message : String(e)),
        ],
      };
    }
  }

  const o = asRecord(value);
  if (!o) return { errors: [tr("Манифест плагина должен быть объектом.")] };

  const id = typeof o.id === 'string' ? o.id.trim() : '';
  if (!id) {
    errors.push(tr("Идентификатор плагина (id) не может быть пустым."));
  } else if (!PLUGIN_ID_RE.test(id)) {
    errors.push(
      tr("Некорректный id плагина «{0}»: допустимы строчные латинские буквы, цифры, дефис, подчёркивание и точка; первый символ — буква или цифра.", id),
    );
  }

  let name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name && id) name = id;

  let version = DEFAULT_VERSION;
  if (o.version !== undefined && o.version !== null) {
    if (typeof o.version !== 'string' || !o.version.trim()) {
      errors.push(tr("Поле version манифеста должно быть непустой строкой."));
    } else {
      const candidate = o.version.trim();
      if (!VERSION_RE.test(candidate)) {
        errors.push(tr("Некорректная версия плагина «{0}»: ожидается формат вида 1.0.0.", candidate));
      } else {
        version = candidate;
      }
    }
  }

  let permissions: SandboxPermission[] = [];
  if (o.permissions !== undefined) {
    if (!Array.isArray(o.permissions)) {
      errors.push(tr("Поле permissions манифеста должно быть массивом."));
    } else {
      permissions = normalizeSandboxPermissions(o.permissions);
    }
  }

  if (errors.length) return { errors };
  const manifest: SandboxManifest = {
    id,
    name,
    version,
    permissions: Object.freeze(permissions.slice()),
  };
  return { manifest, errors: [] };
}

/** Проверяет имя метода: допустимый шаблон и отсутствие опасных сегментов. */
export function isSafeMethodName(name: string): boolean {
  if (typeof name !== 'string' || !METHOD_NAME_RE.test(name)) return false;
  for (const part of name.split('.')) {
    if (FORBIDDEN_KEYS.has(part)) return false;
  }
  return true;
}

/**
 * Ищет запрещённые ключи (__proto__, constructor, prototype) во вложенных
 * структурах аргументов. Слишком большие структуры отклоняются.
 */
function containsForbiddenKey(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const stack: unknown[] = [value];
  const seen = new Set<object>();
  let visited = 0;

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    if (seen.has(current)) continue;
    seen.add(current);
    visited += 1;
    if (visited > MAX_SCAN_NODES) return true;

    const record = current as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (FORBIDDEN_KEYS.has(key)) return true;
      stack.push(record[key]);
    }
  }
  return false;
}

/**
 * Валидирует входящее сообщение песочницы (объект или JSON-строку) и
 * возвращает нормализованный SandboxRequest либо причину отказа. Не
 * использует eval/new Function — только JSON.parse и структурные проверки.
 */
export function validateSandboxMessage(raw: unknown): SandboxValidationResult {
  let value: unknown = raw;

  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return { ok: false, error: tr("Сообщение песочницы пусто.") };
    try {
      value = JSON.parse(text);
    } catch {
      return { ok: false, error: tr("Сообщение песочницы: некорректный JSON.") };
    }
  }

  const o = asRecord(value);
  if (!o) return { ok: false, error: tr("Сообщение песочницы должно быть объектом.") };

  if (o.type !== 'invoke') {
    return { ok: false, error: tr("Неизвестный тип сообщения песочницы.") };
  }

  const id = typeof o.id === 'string' ? o.id : '';
  if (!id || !REQUEST_ID_RE.test(id)) {
    return { ok: false, error: tr("Некорректный идентификатор корреляции (id).") };
  }

  const method = typeof o.method === 'string' ? o.method : '';
  if (!method) {
    return { ok: false, error: tr("Не указан метод вызова.") };
  }
  if (!isSafeMethodName(method)) {
    return { ok: false, error: tr("Недопустимое имя метода.") };
  }

  const args = o.args;
  if (containsForbiddenKey(args)) {
    return { ok: false, error: tr("Аргументы содержат недопустимые ключи.") };
  }

  const request: SandboxRequest = { type: 'invoke', id, method };
  if (args !== undefined) request.args = args;
  return { ok: true, request };
}

function extractCorrelationId(raw: unknown): string {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return '';
    }
  }
  const o = asRecord(value);
  if (!o || typeof o.id !== 'string') return '';
  return REQUEST_ID_RE.test(o.id) ? o.id : '';
}

function builtinPermission(method: string): SandboxPermission | null {
  if (!hasOwn(METHOD_PERMISSIONS, method)) return null;
  return METHOD_PERMISSIONS[method];
}

function errorResponse(
  id: string,
  code: SandboxErrorCode,
  message?: string,
): SandboxErrorResponse {
  return {
    type: 'error',
    id,
    ok: false,
    error: { code, message: message ?? ERROR_MESSAGES[code] },
  };
}

interface PendingCall {
  cancel(code: SandboxErrorCode): void;
}

interface RegisteredMethod {
  handler: SandboxMethodHandler;
  permission: SandboxPermission | null;
}

/**
 * Создаёт контроллер песочницы плагина. Все вызовы проходят через allowlist
 * методов и проверку прав; таймаут и отмена по id завершают ожидание, даже
 * если обработчик не вернул результат. Ошибки обработчика не пробрасываются
 * наружу — контроллер всегда возвращает SandboxResponse.
 */
export function createSandboxController(options: SandboxControllerOptions): SandboxController {
  if (!options || typeof options !== 'object') {
    throw new Error(tr("Не переданы параметры песочницы плагина."));
  }
  const pluginId = typeof options.pluginId === 'string' ? options.pluginId.trim() : '';
  if (!pluginId || !PLUGIN_ID_RE.test(pluginId)) {
    throw new Error(tr("Некорректный id плагина песочницы «{0}».", pluginId));
  }

  const granted: ReadonlySet<SandboxPermission> = new Set<SandboxPermission>(
    normalizeSandboxPermissions(options.permissions ?? []),
  );
  const grantedList: readonly SandboxPermission[] = Object.freeze([...granted]);

  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const maxAuditEntries =
    typeof options.maxAuditEntries === 'number' &&
    Number.isFinite(options.maxAuditEntries) &&
    options.maxAuditEntries >= 0
      ? Math.floor(options.maxAuditEntries)
      : DEFAULT_MAX_AUDIT_ENTRIES;

  const auditCallback = typeof options.audit === 'function' ? options.audit : null;

  const registry = new Map<string, RegisteredMethod>();
  const rawMethods = options.methods && typeof options.methods === 'object' ? options.methods : {};
  for (const key of Object.keys(rawMethods)) {
    if (!isSafeMethodName(key)) continue; // опасные имена не регистрируем
    const entry = rawMethods[key];
    let handler: SandboxMethodHandler | null = null;
    let declaredPermission: SandboxPermission | null | undefined;

    if (typeof entry === 'function') {
      handler = entry;
    } else if (entry && typeof entry === 'object' && typeof entry.handler === 'function') {
      handler = entry.handler;
      if (entry.permission === null) declaredPermission = null;
      else if (typeof entry.permission === 'string' && KNOWN_SANDBOX_PERMISSIONS.has(entry.permission)) {
        declaredPermission = entry.permission as SandboxPermission;
      }
    }
    if (!handler) continue;

    // Встроенное право метода обязательно и не ослабляется описанием.
    const builtin = builtinPermission(key);
    const permission = builtin ?? (declaredPermission === undefined ? null : declaredPermission);
    registry.set(key, { handler, permission });
  }

  let enabled = true;
  let revoked = false;
  const pending = new Map<string, PendingCall>();
  const auditEntries: SandboxAuditEntry[] = [];
  let sequence = 0;

  const recordAudit = (entry: SandboxAuditEntry): void => {
    if (maxAuditEntries > 0) {
      auditEntries.push(entry);
      while (auditEntries.length > maxAuditEntries) auditEntries.shift();
    }
    if (auditCallback) {
      try {
        auditCallback({ ...entry });
      } catch {
        /* сбой приёмника аудита не должен ломать вызов */
      }
    }
  };

  const auditError = (
    request: SandboxRequest,
    code: SandboxErrorCode,
    durationMs: number,
    message?: string,
  ): SandboxErrorResponse => {
    recordAudit({
      id: request.id,
      method: request.method,
      ok: false,
      durationMs,
      error: code,
    });
    return errorResponse(request.id, code, message);
  };

  const cancelAllPending = (code: SandboxErrorCode): void => {
    for (const call of [...pending.values()]) call.cancel(code);
  };

  const handle = (raw: unknown): Promise<SandboxResponse> => {
    const validation = validateSandboxMessage(raw);
    if (!validation.ok) {
      return Promise.resolve(
        errorResponse(extractCorrelationId(raw), 'invalid_request', validation.error),
      );
    }
    const request = validation.request;

    if (revoked) {
      return Promise.resolve(auditError(request, 'revoked', 0));
    }
    if (!enabled) {
      return Promise.resolve(auditError(request, 'disabled', 0));
    }
    if (pending.has(request.id)) {
      return Promise.resolve(auditError(request, 'duplicate_request', 0));
    }

    const registered = registry.get(request.method);
    if (!registered) {
      return Promise.resolve(
        auditError(
          request,
          'method_not_found',
          0,
          tr("Метод «{0}» не зарегистрирован в песочнице.", request.method),
        ),
      );
    }
    if (registered.permission && !granted.has(registered.permission)) {
      return Promise.resolve(
        auditError(
          request,
          'permission_denied',
          0,
          tr("Требуется право «{0}».", registered.permission),
        ),
      );
    }

    return new Promise<SandboxResponse>((resolve) => {
      const startedAt = Date.now();
      const abort = new AbortController();
      let done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const finish = (
        ok: boolean,
        payload: { result?: unknown; code?: SandboxErrorCode; message?: string },
      ): void => {
        if (done) return;
        done = true;
        if (timer !== undefined) clearTimeout(timer);
        pending.delete(request.id);
        const durationMs = Math.max(0, Date.now() - startedAt);

        if (ok) {
          recordAudit({
            id: request.id,
            method: request.method,
            ok: true,
            durationMs,
          });
          resolve({ type: 'result', id: request.id, ok: true, result: payload.result });
        } else {
          const code = payload.code ?? 'handler_error';
          recordAudit({
            id: request.id,
            method: request.method,
            ok: false,
            durationMs,
            error: code,
          });
          resolve(errorResponse(request.id, code, payload.message));
        }
      };

      timer = setTimeout(() => {
        abort.abort();
        finish(false, { code: 'timeout' });
      }, timeoutMs);

      pending.set(request.id, {
        cancel: (code: SandboxErrorCode) => {
          abort.abort();
          finish(false, { code });
        },
      });

      const context: SandboxCallContext = {
        pluginId,
        requestId: request.id,
        method: request.method,
        signal: abort.signal,
      };

      try {
        const maybe = registered.handler(request.args, context);
        Promise.resolve(maybe).then(
          (result) => finish(true, { result }),
          () => finish(false, { code: 'handler_error' }),
        );
      } catch {
        finish(false, { code: 'handler_error' });
      }
    });
  };

  const invoke = (method: string, args?: unknown): Promise<SandboxResponse> => {
    let id = '';
    do {
      sequence += 1;
      id = `call-${sequence}`;
    } while (pending.has(id));
    const message: SandboxInvokeRequest = { type: 'invoke', id, method };
    if (args !== undefined) message.args = args;
    return handle(message);
  };

  const cancel = (id: string): boolean => {
    if (typeof id !== 'string' || !id) return false;
    const call = pending.get(id);
    if (!call) return false;
    call.cancel('cancelled');
    return true;
  };

  const enable = (): boolean => {
    if (revoked) return false;
    enabled = true;
    return true;
  };

  const disable = (): void => {
    if (revoked) return;
    enabled = false;
    cancelAllPending('disabled');
  };

  const revoke = (): void => {
    if (revoked) return;
    revoked = true;
    enabled = false;
    cancelAllPending('revoked');
  };

  const can = (permission: SandboxPermission | PluginPermission): boolean => {
    if (revoked || !enabled) return false;
    const mapped = normalizePermissionValue(permission);
    return mapped !== null && granted.has(mapped);
  };

  const controller: SandboxController = {
    get pluginId(): string {
      return pluginId;
    },
    get permissions(): readonly SandboxPermission[] {
      return grantedList;
    },
    get enabled(): boolean {
      return enabled && !revoked;
    },
    get revoked(): boolean {
      return revoked;
    },
    get pendingCount(): number {
      return pending.size;
    },
    handle,
    invoke,
    cancel,
    enable,
    disable,
    revoke,
    can,
    hasMethod(method: string): boolean {
      return typeof method === 'string' && registry.has(method);
    },
    allowedMethods(): string[] {
      return [...registry.keys()];
    },
    getAuditLog(): SandboxAuditEntry[] {
      return auditEntries.map((entry) => ({ ...entry }));
    },
    clearAuditLog(): void {
      auditEntries.length = 0;
    },
  };

  return Object.freeze(controller);
}

/**
 * Создаёт host плагина песочницы: проверяет и нормализует манифест,
 * создаёт контроллер и управляет его жизненным циклом (enable/disable/revoke).
 * Отозванный host включить нельзя.
 */
export function createSandboxHost(options: SandboxHostOptions): SandboxHost {
  if (!options || typeof options !== 'object') {
    throw new Error(tr("Не переданы параметры host плагина."));
  }
  const parsed = normalizeSandboxManifest({
    id: options.pluginId,
    name: options.name ?? options.pluginId,
    version: options.version ?? DEFAULT_VERSION,
    permissions: options.permissions ?? [],
  });
  if (!parsed.manifest) {
    throw new Error(tr("Некорректный манифест плагина песочницы: {0}", parsed.errors.join(' ')));
  }
  const manifest = Object.freeze(parsed.manifest) as SandboxManifest;

  const controller = createSandboxController({
    pluginId: manifest.id,
    permissions: manifest.permissions,
    methods: options.methods,
    timeoutMs: options.timeoutMs,
    maxAuditEntries: options.maxAuditEntries,
    audit: options.audit,
  });

  if (options.enabled === false) controller.disable();

  const host: SandboxHost = {
    get pluginId(): string {
      return manifest.id;
    },
    get manifest(): SandboxManifest {
      return manifest;
    },
    get version(): string {
      return manifest.version;
    },
    get permissions(): readonly SandboxPermission[] {
      return controller.permissions;
    },
    get enabled(): boolean {
      return controller.enabled;
    },
    get revoked(): boolean {
      return controller.revoked;
    },
    get controller(): SandboxController {
      return controller;
    },
    enable(): boolean {
      return controller.enable();
    },
    disable(): void {
      controller.disable();
    },
    revoke(): void {
      controller.revoke();
    },
    handle(raw: unknown): Promise<SandboxResponse> {
      return controller.handle(raw);
    },
    invoke(method: string, args?: unknown): Promise<SandboxResponse> {
      return controller.invoke(method, args);
    },
    getAuditLog(): SandboxAuditEntry[] {
      return controller.getAuditLog();
    },
  };

  return Object.freeze(host);
}

function isSandboxHost(value: unknown): value is SandboxHost {
  const o = asRecord(value);
  return !!o && typeof o.handle === 'function' && typeof o.pluginId === 'string' && !!asRecord(o.manifest);
}

/**
 * Создаёт реестр плагинов песочницы. Регистрация проверяет дубли id (даже с
 * другой версией) и некорректные манифесты; управление — enable/disable/revoke.
 */
export function createSandboxRegistry(): SandboxRegistry {
  const hosts = new Map<string, SandboxHost>();

  const register = (input: SandboxHostOptions | SandboxHost): SandboxHost => {
    const incomingId =
      input && typeof input === 'object' && typeof (input as SandboxHostOptions).pluginId === 'string'
        ? (input as SandboxHostOptions).pluginId
        : '';
    if (incomingId && hosts.has(incomingId)) {
      throw new Error(tr("Плагин с id «{0}» уже зарегистрирован в песочнице.", incomingId));
    }

    const host = isSandboxHost(input) ? input : createSandboxHost(input);
    if (hosts.has(host.pluginId)) {
      throw new Error(tr("Плагин с id «{0}» уже зарегистрирован в песочнице.", host.pluginId));
    }
    if (host.revoked) {
      throw new Error(tr("Нельзя зарегистрировать отозванный плагин «{0}».", host.pluginId));
    }
    hosts.set(host.pluginId, host);
    return host;
  };

  const setEnabled = (id: string, enabled: boolean): boolean => {
    const host = hosts.get(id);
    if (!host) return false;
    if (enabled) return host.enable();
    host.disable();
    return true;
  };

  const registry: SandboxRegistry = {
    register,
    has(id: string): boolean {
      return typeof id === 'string' && hosts.has(id);
    },
    get(id: string): SandboxHost | undefined {
      return typeof id === 'string' ? hosts.get(id) : undefined;
    },
    list(): SandboxPluginInfo[] {
      const out: SandboxPluginInfo[] = [];
      for (const host of hosts.values()) {
        out.push({
          id: host.pluginId,
          version: host.version,
          permissions: [...host.permissions],
          enabled: host.enabled,
          revoked: host.revoked,
        });
      }
      return out;
    },
    setEnabled,
    revoke(id: string): boolean {
      const host = hosts.get(id);
      if (!host) return false;
      host.revoke();
      return true;
    },
    remove(id: string): boolean {
      const host = hosts.get(id);
      if (!host) return false;
      host.revoke();
      hosts.delete(id);
      return true;
    },
    revokeAll(): void {
      for (const host of hosts.values()) host.revoke();
    },
    get size(): number {
      return hosts.size;
    },
  };

  return Object.freeze(registry);
}
