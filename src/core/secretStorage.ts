/**
 * Безопасное хранение секретов itsnotes (API-ключ ИИ и пароль WebDAV).
 *
 * В Electron секреты шифруются через safeStorage (IPC `itsnotes:secretGet/Set/Delete`),
 * в браузере используется только память на время сессии. В localStorage
 * (`itsnotes.settings`) значения секретов не записываются — только ссылки-идентификаторы.
 */
import type { AppSettings } from './settings';

export interface SecretStoreLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<boolean>;
  delete(key: string): Promise<boolean>;
}

/** Идентификаторы секретов (совпадают с SECRET_KEYS в core/fsstore.ts). */
export const SECRET_REFS = {
  aiApiKey: 'ai.apiKey',
  webdavPassword: 'webdav.password',
} as const;

export interface SecretValues {
  aiApiKey: string;
  webdavPassword: string;
}

export interface SaveSecretsResult {
  aiApiKey: boolean;
  webdavPassword: boolean;
}

/** Достаёт секреты из объекта настроек (для сохранения/миграции). */
export function extractSecretValues(
  settings: Pick<AppSettings, 'webdavPass' | 'ai'>,
): SecretValues {
  return {
    aiApiKey: typeof settings.ai?.apiKey === 'string' ? settings.ai.apiKey : '',
    webdavPassword: typeof settings.webdavPass === 'string' ? settings.webdavPass : '',
  };
}

/** Возвращает копию настроек с пустыми значениями секретов. */
export function clearSecretValues(settings: AppSettings): AppSettings {
  return {
    ...settings,
    webdavPass: '',
    ai: { ...settings.ai, apiKey: '' },
  };
}

/**
 * Версия настроек для записи в localStorage: значения секретов очищаются,
 * ссылки на секреты выставляются по наличию значений (или сохраняются прежние).
 */
export function sanitizeSettingsForStorage(settings: AppSettings): AppSettings {
  const values = extractSecretValues(settings);
  const cleared = clearSecretValues(settings);
  return {
    ...cleared,
    webdavPassRef: values.webdavPassword
      ? SECRET_REFS.webdavPassword
      : (cleared.webdavPassRef ?? ''),
    aiApiKeyRef: values.aiApiKey ? SECRET_REFS.aiApiKey : (cleared.aiApiKeyRef ?? ''),
  };
}

/** Версия настроек для экспорта: без значений и ссылок на секреты. */
export function sanitizeSettingsForExport(settings: AppSettings): AppSettings {
  return {
    ...clearSecretValues(settings),
    webdavPassRef: '',
    aiApiKeyRef: '',
  };
}

/** Безопасная сводка для диагностики: только факт наличия секрета, без значения. */
export function redactSettingsForDiagnostics(settings: AppSettings): {
  hasAiApiKey: boolean;
  hasWebdavPassword: boolean;
} {
  const v = extractSecretValues(settings);
  return {
    hasAiApiKey: v.aiApiKey.trim().length > 0,
    hasWebdavPassword: v.webdavPassword.trim().length > 0,
  };
}

/** Хранилище секретов в памяти (браузер / тесты); исчезает при перезагрузке. */
export function createMemorySecretStore(initial: Record<string, string> = {}): SecretStoreLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get: async (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    set: async (key: string, value: string) => {
      map.set(key, String(value));
      return true;
    },
    delete: async (key: string) => map.delete(key),
  };
}

async function safeGet(store: SecretStoreLike, key: string): Promise<string> {
  try {
    const v = await store.get(key);
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}

async function safeSet(store: SecretStoreLike, key: string, value: string): Promise<boolean> {
  try {
    return (await store.set(key, value)) === true;
  } catch {
    return false;
  }
}

/**
 * Загружает секреты из хранилища и подмешивает их в настройки.
 * Если в настройках остались legacy-значения (старая версия хранила их в
 * localStorage), они переносятся в хранилище и не теряются.
 */
export async function loadSecretsInto(
  store: SecretStoreLike,
  settings: AppSettings,
): Promise<AppSettings> {
  const legacy = extractSecretValues(settings);
  const storedAi = await safeGet(store, SECRET_REFS.aiApiKey);
  const storedDav = await safeGet(store, SECRET_REFS.webdavPassword);

  let ai = storedAi;
  let dav = storedDav;

  if (!ai && legacy.aiApiKey) {
    await safeSet(store, SECRET_REFS.aiApiKey, legacy.aiApiKey);
    ai = legacy.aiApiKey;
  }
  if (!dav && legacy.webdavPassword) {
    await safeSet(store, SECRET_REFS.webdavPassword, legacy.webdavPassword);
    dav = legacy.webdavPassword;
  }

  return {
    ...clearSecretValues(settings),
    webdavPass: dav,
    ai: { ...settings.ai, apiKey: ai },
    webdavPassRef: dav ? SECRET_REFS.webdavPassword : '',
    aiApiKeyRef: ai ? SECRET_REFS.aiApiKey : '',
  };
}

/** Сохраняет секреты из настроек в хранилище; возвращает статус по каждому ключу. */
export async function saveSecretsToStore(
  store: SecretStoreLike,
  settings: Pick<AppSettings, 'webdavPass' | 'ai'>,
): Promise<SaveSecretsResult> {
  const values = extractSecretValues(settings);
  const [aiApiKey, webdavPassword] = await Promise.all([
    safeSet(store, SECRET_REFS.aiApiKey, values.aiApiKey),
    safeSet(store, SECRET_REFS.webdavPassword, values.webdavPassword),
  ]);
  return { aiApiKey, webdavPassword };
}