import { tr } from './i18n';
/**
 * Плагины 2.0 для itsnotes (v0.10): манифест с правами, изолированный host
 * с API и функцией отписки, загрузка плагина из файлов vault и хелперы для
 * меню/палитры. Модуль чистый, без DOM; main плагина запускается через
 * new Function('api', 'exports', code) с доступом только к api и exports.
 */

import type { PluginBlockType, PluginCommand, PluginSlashItem, PluginTheme } from './plugins';

export type PluginPermission =
  | 'vault.read'
  | 'vault.write'
  | 'commands'
  | 'slash'
  | 'themes'
  | 'blockTypes'
  | 'ui';

/** Известные права плагина (в порядке документации). */
export const PLUGIN_PERMISSIONS: readonly PluginPermission[] = [
  'vault.read',
  'vault.write',
  'commands',
  'slash',
  'themes',
  'blockTypes',
  'ui',
];

const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set<string>(PLUGIN_PERMISSIONS);

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const VERSION_RE = /^\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/;

/** Манифест плагина v2. */
export interface Plugin2Manifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Точка входа относительно папки плагина; по умолчанию main.js. */
  main?: string;
  /** Запрошенные плагином права; неизвестные отбрасываются при разборе. */
  permissions: PluginPermission[];
}

export interface ParseManifestResult {
  manifest?: Plugin2Manifest;
  errors: string[];
}

/**
 * Проверяет и нормализует манифест плагина из JSON-строки или объекта.
 * id — [a-z0-9][a-z0-9._-]*, name и version непустые (version вида 1.0.0),
 * неизвестные права и повторы отбрасываются, main по умолчанию main.js.
 * При критических ошибках manifest не возвращается, а errors содержит причины.
 */
export function parseManifest(jsonOrObj: unknown): ParseManifestResult {
  const errors: string[] = [];
  let raw: unknown = jsonOrObj;

  if (typeof raw === 'string') {
    const text = raw.replace(/^\uFEFF/, '').trim();
    if (!text) return { errors: [tr("Манифест плагина пуст.")] };
    try {
      raw = JSON.parse(text);
    } catch (e) {
      return {
        errors: [tr("Манифест плагина: некорректный JSON — {0}", e instanceof Error ? e.message : String(e))],
      };
    }
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { errors: [tr("Манифест плагина должен быть объектом.")] };
  }
  const o = raw as Record<string, unknown>;

  const id = typeof o.id === 'string' ? o.id.trim() : '';
  if (!id) {
    errors.push(tr("Идентификатор плагина (id) не может быть пустым."));
  } else if (!PLUGIN_ID_RE.test(id)) {
    errors.push(
      tr("Некорректный id плагина «{0}»: допустимы строчные латинские буквы, цифры, дефис, подчёркивание и точка; первый символ — буква или цифра.", id),
    );
  }

  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name) errors.push(tr("У плагина «{0}» не заполнено название (name).", id || '?'));

  const version = typeof o.version === 'string' ? o.version.trim() : '';
  if (!version) {
    errors.push(tr("У плагина «{0}» не заполнена версия (version).", id || '?'));
  } else if (!VERSION_RE.test(version)) {
    errors.push(tr("Некорректная версия плагина «{0}»: ожидается формат вида 1.0.0.", version));
  }

  let main = 'main.js';
  if (o.main !== undefined && o.main !== null) {
    if (typeof o.main !== 'string' || !o.main.trim()) {
      errors.push(tr("Поле main манифеста должно быть непустой строкой."));
    } else {
      const candidate = o.main.trim().replace(/\\/g, '/');
      const unsafe =
        candidate.startsWith('/') ||
        candidate.includes('..') ||
        candidate.split('/').some((part) => part === '');
      if (unsafe) {
        errors.push(tr("Некорректный путь main «{0}»: ожидается относительный путь внутри папки плагина.", o.main));
      } else {
        main = candidate;
      }
    }
  }

  let description: string | undefined;
  if (typeof o.description === 'string' && o.description.trim()) {
    description = o.description.trim();
  }

  const permissions: PluginPermission[] = [];
  if (o.permissions !== undefined) {
    if (!Array.isArray(o.permissions)) {
      errors.push(tr("Поле permissions манифеста должно быть массивом."));
    } else {
      const seen = new Set<string>();
      for (const p of o.permissions) {
        if (typeof p === 'string' && KNOWN_PERMISSIONS.has(p)) {
          if (!seen.has(p)) {
            seen.add(p);
            permissions.push(p as PluginPermission);
          }
        }
        // Неизвестные права и значения неверного типа отбрасываются.
      }
    }
  }

  if (errors.length) return { errors };
  const manifest: Plugin2Manifest = { id, name, version, permissions, main };
  if (description !== undefined) manifest.description = description;
  return { manifest, errors: [] };
}

/** Коллекция вкладов плагина: вызываемая функция = add, плюс .add/.list/.allowed/.length. */
export interface PluginCollection<T> {
  (item: unknown): boolean;
  add(item: unknown): boolean;
  list(): T[];
  readonly allowed: boolean;
  readonly length: number;
}

export type PluginEventHandler = (payload: unknown) => void;

/** API, который host передаёт плагину. */
export interface PluginHostApi {
  readonly pluginId: string;
  /** Подписка на событие; возвращает функцию отписки. */
  on(event: string, handler: PluginEventHandler): () => void;
  /** Отправляет событие подписчикам этого host; возвращает число вызванных обработчиков. */
  emit(event: string, payload?: unknown): number;
  /** Есть ли у плагина право (и активен ли host). */
  can(permission: PluginPermission): boolean;
  readonly commands: PluginCollection<PluginCommand>;
  readonly slashItems: PluginCollection<PluginSlashItem>;
  readonly themes: PluginCollection<PluginTheme>;
  readonly blockTypes: PluginCollection<PluginBlockType>;
}

export interface PluginHost {
  readonly manifest: Plugin2Manifest;
  readonly api: PluginHostApi;
  /** true после dispose(): host отозван, подписки и данные очищены. */
  readonly revoked: boolean;
  dispose(): void;
}

export interface PluginHostOptions {
  /** Начальные вклады (добавляются с учётом прав). */
  commands?: PluginCommand[];
  slashItems?: PluginSlashItem[];
  themes?: PluginTheme[];
  blockTypes?: PluginBlockType[];
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function normalizeCommand(raw: unknown): PluginCommand | null {
  const o = asRecord(raw);
  if (!o) return null;
  const id = str(o.id);
  const title = str(o.title);
  if (!id || /\s/.test(id) || !title) return null;
  const cmd: PluginCommand = {
    id,
    title,
    run: typeof o.run === 'function' ? (o.run as () => void) : () => {},
  };
  const hint = str(o.hint);
  if (hint) cmd.hint = hint;
  return cmd;
}

function normalizeSlashItem(raw: unknown): PluginSlashItem | null {
  const o = asRecord(raw);
  if (!o) return null;
  const id = str(o.id);
  const title = str(o.title);
  if (!id || /\s/.test(id) || !title) return null;
  const item: PluginSlashItem = { id, title };
  const hint = str(o.hint);
  const blockType = str(o.blockType);
  const icon = str(o.icon);
  if (hint) item.hint = hint;
  if (blockType) item.blockType = blockType;
  if (icon) item.icon = icon;
  return item;
}

function normalizeTheme(raw: unknown): PluginTheme | null {
  const o = asRecord(raw);
  if (!o) return null;
  const id = str(o.id);
  const name = str(o.name);
  if (!id || /\s/.test(id) || !name) return null;
  const vars: Record<string, string> = {};
  const rawVars = asRecord(o.vars);
  if (rawVars) {
    for (const [key, value] of Object.entries(rawVars)) {
      if (typeof value === 'string') vars[key] = value;
    }
  }
  const theme: PluginTheme = { id, name, vars };
  if (typeof o.dark === 'boolean') theme.dark = o.dark;
  return theme;
}

function normalizeBlockType(raw: unknown): PluginBlockType | null {
  const o = asRecord(raw);
  if (!o) return null;
  const type = str(o.type);
  const title = str(o.title);
  if (!type || /\s/.test(type) || !title) return null;
  const block: PluginBlockType = { type, title };
  const icon = str(o.icon);
  if (icon) block.icon = icon;
  return block;
}

interface CollectionParts<T> {
  collection: PluginCollection<T>;
  items: T[];
}

function makeCollection<T>(
  canUse: () => boolean,
  normalize: (raw: unknown) => T | null,
  idOf: (item: T) => string,
): CollectionParts<T> {
  const items: T[] = [];
  const add = (raw: unknown): boolean => {
    if (!canUse()) return false;
    const item = normalize(raw);
    if (!item) return false;
    const id = idOf(item);
    if (id && items.some((it) => idOf(it) === id)) return false;
    items.push(item);
    return true;
  };
  const fn = ((raw: unknown): boolean => add(raw)) as unknown as PluginCollection<T>;
  Object.defineProperties(fn, {
    add: { value: add, enumerable: true },
    list: { value: (): T[] => items.slice(), enumerable: true },
    allowed: { get: (): boolean => canUse(), enumerable: true },
    length: { get: (): number => items.length, enumerable: true },
  });
  Object.freeze(fn);
  return { collection: fn, items };
}

interface Listener {
  handler: PluginEventHandler;
}

/**
 * Создаёт изолированный host плагина по манифесту. API плагина ограничено
 * правами манифеста: без 'commands' добавить команду нельзя (add вернёт false),
 * без 'slash' — пункты слэш-меню, без 'themes' — темы, без 'blockTypes' — типы
 * блоков. dispose() отзывает host: подписки и данные очищаются, api отвечает
 * отказом. Исключения в обработчиках событий не ломают emit.
 */
export function createPluginHost(manifestInput: Plugin2Manifest, options?: PluginHostOptions): PluginHost {
  const parsed = parseManifest(manifestInput);
  if (!parsed.manifest) {
    throw new Error(tr("Некорректный манифест плагина: {0}", parsed.errors.join(' ')));
  }
  const manifest = parsed.manifest;
  const perms = new Set<PluginPermission>(manifest.permissions);
  let active = true;
  const listeners = new Map<string, Set<Listener>>();

  const canUse = (permission: PluginPermission): boolean => active && perms.has(permission);

  const commandsCol = makeCollection<PluginCommand>(
    () => canUse('commands'),
    normalizeCommand,
    (c) => c.id,
  );
  const slashCol = makeCollection<PluginSlashItem>(
    () => canUse('slash'),
    normalizeSlashItem,
    (i) => i.id,
  );
  const themesCol = makeCollection<PluginTheme>(
    () => canUse('themes'),
    normalizeTheme,
    (t) => t.id,
  );
  const blockTypesCol = makeCollection<PluginBlockType>(
    () => canUse('blockTypes'),
    normalizeBlockType,
    (b) => b.type,
  );

  const apiObj = {
    get pluginId(): string {
      return manifest.id;
    },

    on(event: string, handler: PluginEventHandler): () => void {
      if (!active) return () => {};
      const ev = typeof event === 'string' ? event.trim() : '';
      if (!ev || typeof handler !== 'function') return () => {};
      let set = listeners.get(ev);
      if (!set) {
        set = new Set<Listener>();
        listeners.set(ev, set);
      }
      const listener: Listener = { handler };
      set.add(listener);
      let removed = false;
      return (): void => {
        if (removed) return;
        removed = true;
        const current = listeners.get(ev);
        if (current && current.delete(listener) && current.size === 0) listeners.delete(ev);
      };
    },

    emit(event: string, payload?: unknown): number {
      if (!active) return 0;
      const ev = typeof event === 'string' ? event.trim() : '';
      if (!ev) return 0;
      const set = listeners.get(ev);
      if (!set || set.size === 0) return 0;
      let called = 0;
      for (const listener of [...set]) {
        if (!active) break;
        if (!set.has(listener)) continue;
        try {
          listener.handler(payload);
          called += 1;
        } catch {
          // Ошибка одного обработчика не должна прерывать остальные подписки.
        }
      }
      return called;
    },

    can(permission: PluginPermission): boolean {
      return typeof permission === 'string' && canUse(permission);
    },

    commands: commandsCol.collection,
    slashItems: slashCol.collection,
    themes: themesCol.collection,
    blockTypes: blockTypesCol.collection,
  };

  const api = Object.freeze(apiObj) as PluginHostApi;

  const dispose = (): void => {
    if (!active) return;
    active = false;
    listeners.clear();
    commandsCol.items.length = 0;
    slashCol.items.length = 0;
    themesCol.items.length = 0;
    blockTypesCol.items.length = 0;
  };

  if (options) {
    if (Array.isArray(options.commands)) for (const c of options.commands) commandsCol.collection(c);
    if (Array.isArray(options.slashItems)) for (const s of options.slashItems) slashCol.collection(s);
    if (Array.isArray(options.themes)) for (const t of options.themes) themesCol.collection(t);
    if (Array.isArray(options.blockTypes)) for (const b of options.blockTypes) blockTypesCol.collection(b);
  }

  const host: PluginHost = {
    manifest,
    api,
    get revoked(): boolean {
      return !active;
    },
    dispose,
  };
  return Object.freeze(host);
}

export interface LoadedPluginResult {
  manifest: Plugin2Manifest;
  host: PluginHost;
  exports: Record<string, unknown>;
}

export interface FailedPluginResult {
  error: string;
}

export type LoadPluginResult = LoadedPluginResult | FailedPluginResult;

function normalizeRelPath(p: string): string {
  return String(p ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/');
}

function normalizeDir(dir: string): string {
  const d = normalizeRelPath(dir).replace(/\/+$/, '');
  return d ? `${d}/` : '';
}

/**
 * Загружает плагин из файлов vault: находит manifest.json и main (из манифеста,
 * по умолчанию main.js) в папке плагина, создаёт host по манифесту и исполняет
 * main через new Function('api', 'exports', code). Регистрация вкладов идёт
 * через api с учётом прав. Ошибки манифеста, отсутствие файлов и исключения
 * исполнения возвращаются как { error }.
 */
export function loadPluginFromFiles(files: Record<string, string>, dir?: string): LoadPluginResult {
  if (!files || typeof files !== 'object') return { error: tr("Не переданы файлы плагина.") };
  const normalized = new Map<string, string>();
  for (const [key, value] of Object.entries(files)) {
    if (typeof value !== 'string') continue;
    normalized.set(normalizeRelPath(key), value);
  }

  let base = '';
  let manifestKey = '';
  if (typeof dir === 'string' && dir.trim()) {
    base = normalizeDir(dir);
    manifestKey = `${base}manifest.json`;
    if (!normalized.has(manifestKey)) {
      return { error: tr("В папке «{0}» не найден manifest.json.", base.replace(/\/$/, '')) };
    }
  } else {
    const candidates = [...normalized.keys()].filter((k) => k === 'manifest.json' || k.endsWith('/manifest.json'));
    if (candidates.length === 0) return { error: tr("Не найден manifest.json плагина.") };
    candidates.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    manifestKey = candidates[0];
    base = manifestKey === 'manifest.json' ? '' : manifestKey.slice(0, manifestKey.length - 'manifest.json'.length);
  }

  const parsed = parseManifest(normalized.get(manifestKey) ?? '');
  if (!parsed.manifest) {
    return { error: tr("Некорректный манифест плагина: {0}", parsed.errors.join(' ')) };
  }
  const manifest = parsed.manifest;
  const mainRel = (manifest.main ?? 'main.js').trim() || 'main.js';
  const mainKey = `${base}${mainRel}`;
  const code = normalized.get(mainKey);
  if (typeof code !== 'string') {
    return { error: tr("В папке плагина «{0}» не найден файл «{1}».", manifest.id, mainRel) };
  }

  const host = createPluginHost(manifest);
  const exportsObj: Record<string, unknown> = {};
  try {
    const fn = new Function('api', 'exports', code) as unknown as (
      api: PluginHostApi,
      exp: Record<string, unknown>,
    ) => unknown;
    fn(host.api, exportsObj);
  } catch (e) {
    host.dispose();
    return {
      error: tr("Ошибка выполнения плагина «{0}»: {1}", manifest.id, e instanceof Error ? e.message : String(e)),
    };
  }
  return { manifest, host, exports: exportsObj };
}

export type SourcedCommand = PluginCommand & { pluginId: string };
export type SourcedSlashItem = PluginSlashItem & { pluginId: string };
export type SourcedTheme = PluginTheme & { pluginId: string };
export type SourcedBlockType = PluginBlockType & { pluginId: string };

/** Пункты слэш-меню всех активных host с правом 'slash', с пометкой pluginId. */
export function collectSlashItems(hosts: readonly PluginHost[]): SourcedSlashItem[] {
  const out: SourcedSlashItem[] = [];
  for (const host of hosts ?? []) {
    if (!host || !host.api || host.revoked) continue;
    const api = host.api;
    if (!api.can('slash')) continue;
    for (const item of api.slashItems.list()) {
      out.push({ ...item, pluginId: api.pluginId });
    }
  }
  return out;
}

/** Темы всех активных host с правом 'themes', с пометкой pluginId. */
export function collectThemes(hosts: readonly PluginHost[]): SourcedTheme[] {
  const out: SourcedTheme[] = [];
  for (const host of hosts ?? []) {
    if (!host || !host.api || host.revoked) continue;
    const api = host.api;
    if (!api.can('themes')) continue;
    for (const theme of api.themes.list()) {
      out.push({ ...theme, pluginId: api.pluginId });
    }
  }
  return out;
}

/** Команды всех активных host с правом 'commands', с пометкой pluginId. */
export function collectCommands(hosts: readonly PluginHost[]): SourcedCommand[] {
  const out: SourcedCommand[] = [];
  for (const host of hosts ?? []) {
    if (!host || !host.api || host.revoked) continue;
    const api = host.api;
    if (!api.can('commands')) continue;
    for (const cmd of api.commands.list()) {
      out.push({ ...cmd, pluginId: api.pluginId });
    }
  }
  return out;
}

/** Типы блоков всех активных host с правом 'blockTypes', с пометкой pluginId. */
export function collectBlockTypes(hosts: readonly PluginHost[]): SourcedBlockType[] {
  const out: SourcedBlockType[] = [];
  for (const host of hosts ?? []) {
    if (!host || !host.api || host.revoked) continue;
    const api = host.api;
    if (!api.can('blockTypes')) continue;
    for (const block of api.blockTypes.list()) {
      out.push({ ...block, pluginId: api.pluginId });
    }
  }
  return out;
}

/**
 * Находит конфликтующие id в объединённом списке (пункты меню, команды, темы).
 * Возвращает повторяющиеся id в порядке первого конфликта.
 */
export function findDuplicateIds<T extends { id: string }>(items: readonly T[]): string[] {
  const seen = new Set<string>();
  const reported = new Set<string>();
  const duplicates: string[] = [];
  for (const item of items ?? []) {
    const id = item && typeof item.id === 'string' ? item.id : '';
    if (!id) continue;
    if (seen.has(id)) {
      if (!reported.has(id)) {
        reported.add(id);
        duplicates.push(id);
      }
    } else {
      seen.add(id);
    }
  }
  return duplicates;
}
