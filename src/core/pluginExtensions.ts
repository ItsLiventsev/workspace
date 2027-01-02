import { tr } from './i18n';
/**
 * Точки расширения плагинов (P1-20, core) для itsnotes.
 *
 * Реестр ExtensionRegistry хранит вклады плагинов в фиксированные точки
 * расширения, проверяет владельца (pluginId), права (в формате pluginHost или
 * pluginSandbox), дубли id и лимиты, безопасно валидирует и сериализует
 * данные (только JSON-совместимые значения) и ведёт журнал аудита.
 * Модуль чистый: без DOM, сети и без исполнения кода плагинов.
 */

import {
  PLUGIN_PERMISSIONS,
  type PluginPermission,
} from './pluginHost';
import {
  normalizeSandboxPermissions,
  type SandboxPermission,
} from './pluginSandbox';

/* ------------------------------------------------------------------ */
/* Точки расширения и требуемые права                                  */
/* ------------------------------------------------------------------ */

export type ExtensionPoint =
  | 'settings-section'
  | 'sidebar-widget'
  | 'slash-item'
  | 'command'
  | 'block-renderer'
  | 'exporter'
  | 'protocol-handler'
  | 'status-bar';

/** Все известные точки расширения в порядке документации. */
export const EXTENSION_POINTS: readonly ExtensionPoint[] = Object.freeze([
  'settings-section',
  'sidebar-widget',
  'slash-item',
  'command',
  'block-renderer',
  'exporter',
  'protocol-handler',
  'status-bar',
]);

const KNOWN_POINTS: ReadonlySet<string> = new Set<string>(EXTENSION_POINTS);

/** Права, необходимые для точки расширения. */
export interface ExtensionPointPermission {
  /** Право манифеста плагина 2.0 (pluginHost). */
  plugin2: PluginPermission;
  /** Альтернативное право песочницы (pluginSandbox), если применимо. */
  sandbox?: SandboxPermission;
}

/**
 * Соответствие «точка расширения → право». UI-точки (settings-section,
 * sidebar-widget, status-bar) доступны по праву ui в обоих форматах.
 * Команды, слэш-пункты и рендереры блоков требуют специальных прав pluginHost
 * (commands / slash / blockTypes) — права песочницы их не заменяют.
 */
export const EXTENSION_POINT_PERMISSIONS: Readonly<
  Record<ExtensionPoint, ExtensionPointPermission>
> = Object.freeze({
  'settings-section': { plugin2: 'ui', sandbox: 'ui' },
  'sidebar-widget': { plugin2: 'ui', sandbox: 'ui' },
  'slash-item': { plugin2: 'slash' },
  command: { plugin2: 'commands' },
  'block-renderer': { plugin2: 'blockTypes' },
  exporter: { plugin2: 'vault.read', sandbox: 'vault:read' },
  'protocol-handler': { plugin2: 'vault.write', sandbox: 'vault:write' },
  'status-bar': { plugin2: 'ui', sandbox: 'ui' },
});

/** Проверяет, является ли строка известной точкой расширения. */
export function isValidExtensionPoint(value: unknown): value is ExtensionPoint {
  return typeof value === 'string' && KNOWN_POINTS.has(value);
}

/** Возвращает описание требуемых прав для точки либо null. */
export function requiredPermissionsFor(point: ExtensionPoint): ExtensionPointPermission | null {
  if (!isValidExtensionPoint(point)) return null;
  return EXTENSION_POINT_PERMISSIONS[point];
}

/* ------------------------------------------------------------------ */
/* Права и ограничения                                                 */
/* ------------------------------------------------------------------ */

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const LOCAL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_PRIORITY_ABS = 10_000;
const DEFAULT_MAX_PAYLOAD_BYTES = 64 * 1024;
const DEFAULT_MAX_PER_PLUGIN = 100;
const DEFAULT_MAX_AUDIT_ENTRIES = 500;
const MAX_PAYLOAD_DEPTH = 32;
const MAX_PAYLOAD_NODES = 5000;

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const KNOWN_PLUGIN2_PERMISSIONS: ReadonlySet<string> = new Set<string>(PLUGIN_PERMISSIONS);

interface GrantSet {
  plugin2: Set<PluginPermission>;
  sandbox: Set<SandboxPermission>;
  raw: Array<PluginPermission | SandboxPermission>;
}

function normalizeGrants(input: unknown): GrantSet {
  const plugin2 = new Set<PluginPermission>();
  const sandbox = new Set<SandboxPermission>();
  const raw: Array<PluginPermission | SandboxPermission> = [];
  const seenRaw = new Set<string>();
  if (!Array.isArray(input)) return { plugin2, sandbox, raw };
  for (const item of input ?? []) {
    if (typeof item !== 'string') continue;
    if (KNOWN_PLUGIN2_PERMISSIONS.has(item)) {
      plugin2.add(item as PluginPermission);
      if (!seenRaw.has(item)) {
        seenRaw.add(item);
        raw.push(item as PluginPermission);
      }
    }
    const normalizedSandbox = normalizeSandboxPermissions([item]);
    for (const perm of normalizedSandbox) {
      sandbox.add(perm);
      if (!seenRaw.has(perm)) {
        seenRaw.add(perm);
        raw.push(perm);
      }
    }
  }
  return { plugin2, sandbox, raw };
}

function hasGrant(grants: GrantSet, point: ExtensionPoint): boolean {
  const required = EXTENSION_POINT_PERMISSIONS[point];
  if (grants.plugin2.has(required.plugin2)) return true;
  if (required.sandbox && grants.sandbox.has(required.sandbox)) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* Безопасная валидация данных                                         */
/* ------------------------------------------------------------------ */

export type PayloadValidationResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Проверяет, что значение является JSON-совместимым (только null, boolean,
 * конечные числа, строки, массивы и простые объекты; без функций, символов,
 * bigint, undefined, NaN/Infinity, циклических ссылок и опасных ключей
 * __proto__/constructor/prototype), и возвращает его глубокую копию.
 * Размер в байтах UTF-8 ограничен `maxBytes` (по умолчанию 64 КиБ).
 */
export function validateExtensionPayload(
  raw: unknown,
  maxBytes: number = DEFAULT_MAX_PAYLOAD_BYTES,
): PayloadValidationResult {
  const limit =
    typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0
      ? Math.floor(maxBytes)
      : DEFAULT_MAX_PAYLOAD_BYTES;
  let nodeCount = 0;
  const visiting = new Set<object>();

  const check = (value: unknown, depth: number): string | null => {
    nodeCount += 1;
    if (nodeCount > MAX_PAYLOAD_NODES) return tr("Слишком большой объём данных расширения.");
    if (value === null) return null;
    const t = typeof value;
    if (t === 'string' || t === 'boolean') return null;
    if (t === 'number') return Number.isFinite(value) ? null : tr("Число должно быть конечным.");
    if (t === 'undefined') return tr("Значение undefined недопустимо.");
    if (t !== 'object') return tr("Недопустимый тип данных: {0}.", t);
    if (depth >= MAX_PAYLOAD_DEPTH) return tr("Слишком большая вложенность данных расширения.");
    const obj = value as object;
    if (visiting.has(obj)) return tr("Данные расширения содержат циклическую ссылку.");
    if (Array.isArray(obj)) {
      visiting.add(obj);
      for (let i = 0; i < obj.length; i += 1) {
        const err = check(obj[i], depth + 1);
        if (err) {
          visiting.delete(obj);
          return err;
        }
      }
      visiting.delete(obj);
      return null;
    }
    if (!isPlainObject(obj)) return tr("Допустимы только массивы и простые объекты.");
    visiting.add(obj);
    const record = obj as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (FORBIDDEN_KEYS.has(key)) {
        visiting.delete(obj);
        return tr("Данные расширения содержат недопустимые ключи.");
      }
      if (key.length > 256) {
        visiting.delete(obj);
        return tr("Слишком длинный ключ данных расширения.");
      }
      const err = check(record[key], depth + 1);
      if (err) {
        visiting.delete(obj);
        return err;
      }
    }
    visiting.delete(obj);
    return null;
  };

  if (raw === undefined) return { ok: true, value: undefined };
  const error = check(raw, 0);
  if (error) return { ok: false, error };

  let cloned: unknown;
  let json: string;
  try {
    json = JSON.stringify(raw ?? null);
    cloned = JSON.parse(json);
  } catch {
    return { ok: false, error: tr("Данные расширения не сериализуются в JSON.") };
  }
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > limit) {
    return {
      ok: false,
      error: tr("Данные расширения превышают лимит {0} байт ({1} байт).", limit, bytes),
    };
  }
  return { ok: true, value: cloned };
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return Object.freeze(value);
}

/* ------------------------------------------------------------------ */
/* Модель расширения и результат регистрации                           */
/* ------------------------------------------------------------------ */

export interface ExtensionInput {
  /** Плагин-владелец (owner). */
  pluginId: string;
  /** Точка расширения. */
  point: ExtensionPoint;
  /** Локальный id расширения внутри плагина. */
  id: string;
  /** Название для интерфейса. */
  title: string;
  description?: string;
  /** Приоритет сортировки (больше — выше); по умолчанию 0. */
  priority?: number;
  /** JSON-совместимые данные расширения. */
  payload?: unknown;
}

export interface RegisteredExtension {
  /** Полный id: `${pluginId}:${id}`. */
  readonly id: string;
  readonly localId: string;
  readonly pluginId: string;
  readonly point: ExtensionPoint;
  readonly title: string;
  readonly description?: string;
  readonly priority: number;
  readonly payload?: unknown;
}

export type ExtensionErrorCode =
  | 'invalid_input'
  | 'invalid_owner'
  | 'owner_mismatch'
  | 'owner_unknown'
  | 'owner_inactive'
  | 'invalid_point'
  | 'invalid_id'
  | 'invalid_title'
  | 'invalid_description'
  | 'invalid_priority'
  | 'invalid_payload'
  | 'permission_denied'
  | 'duplicate_id'
  | 'limit_exceeded';

export type ExtensionRegisterResult =
  | { ok: true; extension: RegisteredExtension }
  | { ok: false; code: ExtensionErrorCode; error: string };

export function makeExtensionId(pluginId: string, localId: string): string {
  return `${pluginId}:${localId}`;
}

/* ------------------------------------------------------------------ */
/* Аудит                                                               */
/* ------------------------------------------------------------------ */

export type ExtensionAuditAction =
  | 'register'
  | 'register-rejected'
  | 'unregister'
  | 'unregister-plugin'
  | 'set-permissions';

export interface ExtensionAuditEntry {
  readonly seq: number;
  readonly action: ExtensionAuditAction;
  readonly ok: boolean;
  readonly pluginId?: string;
  readonly extensionId?: string;
  readonly point?: ExtensionPoint;
  readonly code?: ExtensionErrorCode | 'ok';
  readonly message?: string;
  readonly removedCount?: number;
}

export type ExtensionAuditCallback = (entry: ExtensionAuditEntry) => void;

/* ------------------------------------------------------------------ */
/* Реестр                                                              */
/* ------------------------------------------------------------------ */

export interface ExtensionRegistryOptions {
  /** Начальные права плагинов: Record<pluginId, права pluginHost/sandbox>. */
  permissions?: Record<string, readonly (PluginPermission | SandboxPermission)[]>;
  /** Дополнительная проверка активности плагина (false — регистрация отклоняется). */
  isPluginActive?: (pluginId: string) => boolean;
  /** Максимум расширений на один плагин; по умолчанию 100. */
  maxExtensionsPerPlugin?: number;
  /** Максимальный размер payload в байтах; по умолчанию 64 КиБ. */
  maxPayloadBytes?: number;
  /** Размер кольцевого журнала аудита; по умолчанию 500. */
  maxAuditEntries?: number;
  /** Дополнительный приёмник записей аудита. */
  audit?: ExtensionAuditCallback;
}

function parseRegistration(raw: unknown): {
  input?: ExtensionInput;
  code?: ExtensionErrorCode;
  error?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { code: 'invalid_input', error: tr("Описание расширения должно быть объектом.") };
  }
  const o = raw as Record<string, unknown>;

  const pluginId = typeof o.pluginId === 'string' ? o.pluginId.trim() : '';
  if (!pluginId || !PLUGIN_ID_RE.test(pluginId)) {
    return {
      code: 'invalid_owner',
      error: tr("Некорректный идентификатор плагина-владельца (pluginId)."),
    };
  }

  if (!isValidExtensionPoint(o.point)) {
    return {
      code: 'invalid_point',
      error: tr("Неизвестная точка расширения «{0}».", String(o.point ?? '')),
    };
  }
  const point = o.point;

  const id = typeof o.id === 'string' ? o.id.trim() : '';
  if (!id || !LOCAL_ID_RE.test(id)) {
    return {
      code: 'invalid_id',
      error:
        tr("Некорректный id расширения: допустимы строчные латинские буквы, цифры, дефис, подчёркивание и точка; первый символ — буква или цифра."),
    };
  }

  const title = typeof o.title === 'string' ? o.title.trim() : '';
  if (!title) return { code: 'invalid_title', error: tr("Не заполнено название расширения (title).") };
  if (title.length > MAX_TITLE_LENGTH) {
    return {
      code: 'invalid_title',
      error: tr("Название расширения длиннее {0} символов.", MAX_TITLE_LENGTH),
    };
  }

  let description: string | undefined;
  if (o.description !== undefined && o.description !== null) {
    if (typeof o.description !== 'string') {
      return { code: 'invalid_description', error: tr("Описание расширения должно быть строкой.") };
    }
    const trimmed = o.description.trim();
    if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
      return {
        code: 'invalid_description',
        error: tr("Описание расширения длиннее {0} символов.", MAX_DESCRIPTION_LENGTH),
      };
    }
    if (trimmed) description = trimmed;
  }

  let priority = 0;
  if (o.priority !== undefined && o.priority !== null) {
    if (typeof o.priority !== 'number' || !Number.isFinite(o.priority)) {
      return { code: 'invalid_priority', error: tr("Приоритет расширения должен быть числом.") };
    }
    if (Math.abs(o.priority) > MAX_PRIORITY_ABS) {
      return {
        code: 'invalid_priority',
        error: tr("Приоритет расширения должен быть в пределах ±{0}.", MAX_PRIORITY_ABS),
      };
    }
    priority = o.priority;
  }

  const input: ExtensionInput = { pluginId, point, id, title, priority };
  if (description !== undefined) input.description = description;
  if (o.payload !== undefined) input.payload = o.payload;
  return { input };
}

/**
 * Реестр точек расширения плагинов.
 *
 * Владелец подтверждается тем, что плагин известен реестру (через
 * setPermissions или options.permissions) и активен (isPluginActive), а при
 * передаче actorPluginId — совпадает с ним. Права проверяются по
 * EXTENSION_POINT_PERMISSIONS. Полный id расширения — `pluginId:id`, дубли
 * отклоняются. Данные payload валидируются и копируются.
 */
export class ExtensionRegistry {
  private readonly grants = new Map<string, GrantSet>();
  private readonly extensions = new Map<string, RegisteredExtension>();
  private readonly perPluginCount = new Map<string, number>();
  private readonly auditEntries: ExtensionAuditEntry[] = [];
  private readonly isPluginActiveFn: ((pluginId: string) => boolean) | null;
  private readonly maxPerPlugin: number;
  private readonly maxPayloadBytes: number;
  private readonly maxAuditEntries: number;
  private readonly auditCallback: ExtensionAuditCallback | null;
  private auditSeq = 0;

  constructor(options: ExtensionRegistryOptions = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    this.isPluginActiveFn = typeof opts.isPluginActive === 'function' ? opts.isPluginActive : null;
    this.maxPerPlugin =
      typeof opts.maxExtensionsPerPlugin === 'number' &&
      Number.isFinite(opts.maxExtensionsPerPlugin) &&
      opts.maxExtensionsPerPlugin >= 0
        ? Math.floor(opts.maxExtensionsPerPlugin)
        : DEFAULT_MAX_PER_PLUGIN;
    this.maxPayloadBytes =
      typeof opts.maxPayloadBytes === 'number' &&
      Number.isFinite(opts.maxPayloadBytes) &&
      opts.maxPayloadBytes > 0
        ? Math.floor(opts.maxPayloadBytes)
        : DEFAULT_MAX_PAYLOAD_BYTES;
    this.maxAuditEntries =
      typeof opts.maxAuditEntries === 'number' &&
      Number.isFinite(opts.maxAuditEntries) &&
      opts.maxAuditEntries >= 0
        ? Math.floor(opts.maxAuditEntries)
        : DEFAULT_MAX_AUDIT_ENTRIES;
    this.auditCallback = typeof opts.audit === 'function' ? opts.audit : null;

    if (opts.permissions && typeof opts.permissions === 'object') {
      for (const pluginId of Object.keys(opts.permissions)) {
        if (!PLUGIN_ID_RE.test(pluginId)) continue;
        this.grants.set(pluginId, normalizeGrants(opts.permissions[pluginId]));
      }
    }
  }

  /** Число зарегистрированных расширений. */
  get size(): number {
    return this.extensions.size;
  }

  private recordAudit(entry: Omit<ExtensionAuditEntry, 'seq'>): void {
    this.auditSeq += 1;
    const full: ExtensionAuditEntry = Object.freeze({ seq: this.auditSeq, ...entry });
    if (this.maxAuditEntries > 0) {
      this.auditEntries.push(full);
      while (this.auditEntries.length > this.maxAuditEntries) this.auditEntries.shift();
    }
    if (this.auditCallback) {
      try {
        this.auditCallback({ ...full });
      } catch {
        /* сбой приёмника аудита не ломает работу реестра */
      }
    }
  }

  /**
   * Устанавливает права плагина (заменяет прежние). Неизвестные значения
   * отбрасываются. Плагин после этого считается известным реестру.
   */
  setPermissions(
    pluginId: string,
    permissions: readonly (PluginPermission | SandboxPermission)[],
  ): boolean {
    const id = typeof pluginId === 'string' ? pluginId.trim() : '';
    if (!id || !PLUGIN_ID_RE.test(id)) return false;
    const grants = normalizeGrants(permissions);
    this.grants.set(id, grants);
    this.recordAudit({
      action: 'set-permissions',
      ok: true,
      pluginId: id,
      code: 'ok',
    });
    return true;
  }

  /** Нормализованные права плагина (копия) либо пустой массив. */
  getPermissions(pluginId: string): Array<PluginPermission | SandboxPermission> {
    if (typeof pluginId !== 'string') return [];
    const grants = this.grants.get(pluginId.trim());
    return grants ? [...grants.raw] : [];
  }

  /** Зарегистрирован ли плагин-владелец в реестре. */
  isPluginKnown(pluginId: string): boolean {
    return typeof pluginId === 'string' && this.grants.has(pluginId.trim());
  }

  /** Есть ли у плагина право на точку расширения. */
  canRegister(pluginId: string, point: ExtensionPoint): boolean {
    if (typeof pluginId !== 'string' || !isValidExtensionPoint(point)) return false;
    const grants = this.grants.get(pluginId.trim());
    if (!grants) return false;
    if (this.isPluginActiveFn && !this.isPluginActiveFn(pluginId.trim())) return false;
    return hasGrant(grants, point);
  }

  /**
   * Регистрирует расширение. `raw` валидируется как ExtensionInput,
   * `actorPluginId` (если передан) должен совпадать с владельцем.
   * Возвращает { ok: true, extension } либо { ok: false, code, error }.
   */
  register(raw: unknown, actorPluginId?: string): ExtensionRegisterResult {
    const parsed = parseRegistration(raw);
    const rawObj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const rawPluginId = typeof rawObj?.pluginId === 'string' ? rawObj.pluginId.trim() : undefined;
    const rawPoint = isValidExtensionPoint(rawObj?.point) ? rawObj.point : undefined;

    const reject = (
      code: ExtensionErrorCode,
      error: string,
      pluginId?: string,
      extensionId?: string,
    ): ExtensionRegisterResult => {
      this.recordAudit({
        action: 'register-rejected',
        ok: false,
        pluginId: pluginId ?? rawPluginId,
        extensionId,
        point: rawPoint,
        code,
        message: error,
      });
      return { ok: false, code, error };
    };

    if (!parsed.input) {
      return reject(parsed.code ?? 'invalid_input', parsed.error ?? tr("Некорректное описание расширения."));
    }
    const input = parsed.input;
    const fullId = makeExtensionId(input.pluginId, input.id);

    if (actorPluginId !== undefined) {
      const actor = typeof actorPluginId === 'string' ? actorPluginId.trim() : '';
      if (actor !== input.pluginId) {
        return reject(
          'owner_mismatch',
          tr("Плагин «{0}» не является владельцем расширения «{1}».", actor || '?', fullId),
          input.pluginId,
          fullId,
        );
      }
    }

    const grants = this.grants.get(input.pluginId);
    if (!grants) {
      return reject(
        'owner_unknown',
        tr("Плагин-владелец «{0}» не зарегистрирован в реестре расширений.", input.pluginId),
        input.pluginId,
        fullId,
      );
    }
    if (this.isPluginActiveFn && !this.isPluginActiveFn(input.pluginId)) {
      return reject(
        'owner_inactive',
        tr("Плагин-владелец «{0}» неактивен.", input.pluginId),
        input.pluginId,
        fullId,
      );
    }
    if (!hasGrant(grants, input.point)) {
      const required = EXTENSION_POINT_PERMISSIONS[input.point];
      const needed = required.sandbox
        ? tr("{0} (или {1})", required.plugin2, required.sandbox)
        : required.plugin2;
      return reject(
        'permission_denied',
        tr("Для точки «{0}» плагину «{1}» требуется право {2}.", input.point, input.pluginId, needed),
        input.pluginId,
        fullId,
      );
    }
    if (this.extensions.has(fullId)) {
      return reject(
        'duplicate_id',
        tr("Расширение с id «{0}» уже зарегистрировано.", fullId),
        input.pluginId,
        fullId,
      );
    }
    const currentCount = this.perPluginCount.get(input.pluginId) ?? 0;
    if (currentCount >= this.maxPerPlugin) {
      return reject(
        'limit_exceeded',
        tr("Плагин «{0}» достиг лимита расширений ({1}).", input.pluginId, this.maxPerPlugin),
        input.pluginId,
        fullId,
      );
    }

    if (input.payload !== undefined) {
      const payloadCheck = validateExtensionPayload(input.payload, this.maxPayloadBytes);
      if (!payloadCheck.ok) {
        return reject('invalid_payload', payloadCheck.error, input.pluginId, fullId);
      }
      input.payload = payloadCheck.value;
    }

    const extension: RegisteredExtension = {
      id: fullId,
      localId: input.id,
      pluginId: input.pluginId,
      point: input.point,
      title: input.title,
      priority: input.priority ?? 0,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.payload !== undefined ? { payload: deepFreeze(input.payload) } : {}),
    };
    deepFreeze(extension);

    this.extensions.set(fullId, extension);
    this.perPluginCount.set(input.pluginId, currentCount + 1);
    this.recordAudit({
      action: 'register',
      ok: true,
      pluginId: input.pluginId,
      extensionId: fullId,
      point: input.point,
      code: 'ok',
    });
    return { ok: true, extension };
  }

  /** Находит расширение по полному id `pluginId:localId`. */
  get(fullId: string): RegisteredExtension | undefined {
    return typeof fullId === 'string' ? this.extensions.get(fullId) : undefined;
  }

  has(fullId: string): boolean {
    return typeof fullId === 'string' && this.extensions.has(fullId);
  }

  /** Все расширения плагина (копия массива, порядок регистрации). */
  listByPlugin(pluginId: string): RegisteredExtension[] {
    if (typeof pluginId !== 'string') return [];
    const out: RegisteredExtension[] = [];
    for (const ext of this.extensions.values()) {
      if (ext.pluginId === pluginId) out.push(ext);
    }
    return out;
  }

  /** Расширения точки, отсортированные: приоритет по убыванию, затем id. */
  listByPoint(point: ExtensionPoint): RegisteredExtension[] {
    if (!isValidExtensionPoint(point)) return [];
    const out: RegisteredExtension[] = [];
    for (const ext of this.extensions.values()) {
      if (ext.point === point) out.push(ext);
    }
    out.sort((a, b) => {
      if (a.priority !== b.priority) return b.priority - a.priority;
      return a.id.localeCompare(b.id);
    });
    return out;
  }

  /** Все расширения, отсортированные по id. */
  list(): RegisteredExtension[] {
    return [...this.extensions.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Число расширений плагина. */
  countByPlugin(pluginId: string): number {
    return typeof pluginId === 'string' ? (this.perPluginCount.get(pluginId) ?? 0) : 0;
  }

  /**
   * Удаляет одно расширение по полному id. Если передан actorPluginId, он
   * должен совпадать с владельцем. Возвращает true, если расширение удалено.
   */
  unregister(fullId: string, actorPluginId?: string): boolean {
    if (typeof fullId !== 'string' || !fullId) return false;
    const ext = this.extensions.get(fullId);
    if (!ext) return false;
    if (actorPluginId !== undefined) {
      const actor = typeof actorPluginId === 'string' ? actorPluginId.trim() : '';
      if (actor !== ext.pluginId) {
        this.recordAudit({
          action: 'unregister',
          ok: false,
          pluginId: actor || undefined,
          extensionId: fullId,
          point: ext.point,
          code: 'owner_mismatch',
          message: tr("Плагин «{0}» не является владельцем расширения «{1}».", actor || '?', fullId),
        });
        return false;
      }
    }
    this.extensions.delete(fullId);
    const count = Math.max(0, (this.perPluginCount.get(ext.pluginId) ?? 1) - 1);
    if (count === 0) this.perPluginCount.delete(ext.pluginId);
    else this.perPluginCount.set(ext.pluginId, count);
    this.recordAudit({
      action: 'unregister',
      ok: true,
      pluginId: ext.pluginId,
      extensionId: fullId,
      point: ext.point,
      code: 'ok',
    });
    return true;
  }

  /**
   * Удаляет все расширения плагина (права плагина сохраняются).
   * Возвращает количество удалённых расширений.
   */
  unregisterPlugin(pluginId: string): number {
    const id = typeof pluginId === 'string' ? pluginId.trim() : '';
    if (!id) return 0;
    let removed = 0;
    for (const ext of [...this.extensions.values()]) {
      if (ext.pluginId !== id) continue;
      this.extensions.delete(ext.id);
      removed += 1;
    }
    this.perPluginCount.delete(id);
    if (removed > 0) {
      this.recordAudit({
        action: 'unregister-plugin',
        ok: true,
        pluginId: id,
        code: 'ok',
        removedCount: removed,
      });
    }
    return removed;
  }

  /** Копия журнала аудита (в порядке добавления). */
  getAuditLog(): ExtensionAuditEntry[] {
    return this.auditEntries.map((e) => ({ ...e }));
  }

  clearAuditLog(): void {
    this.auditEntries.length = 0;
  }
}

/** Создаёт реестр расширений (удобная фабрика). */
export function createExtensionRegistry(options: ExtensionRegistryOptions = {}): ExtensionRegistry {
  return new ExtensionRegistry(options);
}

/**
 * Безопасная сериализация списка расширений в JSON: только известные поля,
 * payload уже проверен при регистрации. Результат детерминирован.
 */
export function serializeExtensions(extensions: readonly RegisteredExtension[]): string {
  const list = Array.isArray(extensions) ? extensions : [];
  const plain = list.map((ext) => {
    const item: Record<string, unknown> = {
      id: ext.id,
      localId: ext.localId,
      pluginId: ext.pluginId,
      point: ext.point,
      title: ext.title,
      priority: ext.priority,
    };
    if (ext.description !== undefined) item.description = ext.description;
    if (ext.payload !== undefined) item.payload = ext.payload;
    return item;
  });
  return JSON.stringify(plain);
}
