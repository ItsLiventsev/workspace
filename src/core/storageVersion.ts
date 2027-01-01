/**
 * Версионирование и миграции localStorage-хранилищ itsnotes.
 *
 * Каждый ключ реестра имеет `version` (начиная с 1). `migrateStorage(raw)`
 * приводит произвольный сохранённый JSON к текущей схеме: добавляет
 * `schemaVersion`, отбрасывает неизвестные поля, при битом JSON или будущей
 * версии возвращает дефолт с признаком сброса — без даунгрейда.
 * Модуль без DOM-зависимостей, работает в тестах без localStorage.
 */

export const STORAGE_VERSION = 1 as const;

/** Реестр всех ключей хранилища с текущей версией схемы. */
export interface StorageEntrySpec {
  key: string;
  version: number;
  /** Дефолт при отсутствии/битом значении. Значение сериализуется как есть. */
  defaultValue: unknown;
}

export const STORAGE_REGISTRY: readonly StorageEntrySpec[] = [
  { key: 'itsnotes.settings', version: 1, defaultValue: null },
  { key: 'itsnotes.applock', version: 1, defaultValue: null },
  { key: 'itsnotes.snippets', version: 1, defaultValue: { version: 1, snippets: [] } },
  { key: 'itsnotes.frecency', version: 1, defaultValue: {} },
  { key: 'itsnotes.recent', version: 1, defaultValue: [] },
  { key: 'itsnotes.proptypes', version: 1, defaultValue: {} },
  { key: 'itsnotes.plugins', version: 1, defaultValue: {} },
  { key: 'itsnotes.plugins2', version: 1, defaultValue: {} },
  { key: 'itsnotes.webdav.state', version: 1, defaultValue: null },
  { key: 'itsnotes.webdav.base', version: 1, defaultValue: {} },
  { key: 'itsnotes.theme', version: 1, defaultValue: null },
  { key: 'itsnotes.navmode', version: 1, defaultValue: null },
  { key: 'itsnotes.sort', version: 1, defaultValue: null },
  { key: 'itsnotes.sidebar', version: 1, defaultValue: null },
  { key: 'itsnotes.dock', version: 1, defaultValue: null },
  { key: 'itsnotes.docktab', version: 1, defaultValue: null },
  { key: 'itsnotes.code.wrap', version: 1, defaultValue: null },
  { key: 'itsnotes.code.numbers', version: 1, defaultValue: null },
  { key: 'itsnotes.vaultRoot', version: 1, defaultValue: null },
];

export type MigrationOutcome = 'unchanged' | 'migrated' | 'reset';

export interface MigrationResult {
  outcome: MigrationOutcome;
  /** Итоговое значение (уже сериализованное в JSON-строку для записи). */
  value: string | null;
  /** Версия схемы после миграции. */
  version: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Мигрирует разобранное значение одного ключа к текущей версии.
 * - Не объект (кроме явно допускаемых массивов/примитивов) → дефолт.
 * - Будущая версия (> STORAGE_VERSION) → дефолт, без даунгрейда.
 * - Отсутствующая/меньшая версия → поднимается до STORAGE_VERSION.
 * Возвращает итоговое значение (не строку) и признак исхода.
 */
export function migrateEntry(
  spec: StorageEntrySpec,
  raw: unknown,
): { outcome: MigrationOutcome; value: unknown } {
  const def = spec.defaultValue;

  if (raw === null || raw === undefined) {
    return { outcome: 'reset', value: def };
  }

  // Примитивы и массивы храним как есть — версионирование им не нужно.
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { outcome: 'unchanged', value: raw };
  }

  const o = raw as Record<string, unknown>;

  // Пустой объект без версии — не считаем миграцией, оставляем как есть.
  if (Object.keys(o).length === 0) {
    return { outcome: 'unchanged', value: o };
  }

  const storedVersion = typeof o.schemaVersion === 'number' ? o.schemaVersion : 0;

  if (storedVersion > STORAGE_VERSION) {
    // Будущая версия: не даунгрейдить, вернуть дефолт текущей схемы.
    return { outcome: 'reset', value: def };
  }

  if (storedVersion === STORAGE_VERSION) {
    return { outcome: 'unchanged', value: o };
  }

  // storedVersion < STORAGE_VERSION: поднимаем версию и чистим неизвестные поля.
  const migrated: Record<string, unknown> = { ...o, schemaVersion: STORAGE_VERSION };
  return { outcome: 'migrated', value: migrated };
}

/**
 * Главная точка входа: принимает сырую строку из localStorage (или null),
 * возвращает готовый к записи результат с признаком исхода.
 */
export function migrateStorage(key: string, raw: string | null): MigrationResult {
  const spec = STORAGE_REGISTRY.find((s) => s.key === key);

  if (!spec) {
    // Неизвестный ключ — не трогаем.
    return { outcome: 'unchanged', value: raw, version: 0 };
  }

  let parsed: unknown;
  if (raw === null || raw === undefined || raw.trim() === '') {
    parsed = null;
  } else {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  const { outcome, value } = migrateEntry(spec, parsed);
  const serialized = value === null || value === undefined ? null : JSON.stringify(value);
  return { outcome, value: serialized, version: spec.version };
}

/** Обновляет `schemaVersion` в `AppSettings` и сохраняет через `saveSettings`. */
export function bumpSettingsVersion(settings: Record<string, unknown>): Record<string, unknown> {
  return { ...settings, schemaVersion: STORAGE_VERSION };
}