import { defaultAiSettings, type AiProvider, type AiSettings } from './ai';
import { defaultAppearance, normalizeAppearance, type AppearanceSettings } from './appearance';
import { STORAGE_VERSION, migrateStorage } from './storageVersion';
import { SECRET_REFS, sanitizeSettingsForStorage } from './secretStorage';
import {
  DEFAULT_UPDATE_CHANNEL,
  isUpdateChannel,
  type UpdateChannel,
} from './updater';

export type SyncMode = 'folder' | 'webdav';

export type Language = 'ru' | 'en';

export interface GeneralSettings {
  language: Language;
  /** Показывать панель вкладок над рабочей областью. */
  showTabs: boolean;
  /** Проверять обновления при запуске приложения (раз в сутки). */
  autoCheckUpdates: boolean;
  /** Запускать приложение при входе в систему (Electron). */
  launchAtLogin: boolean;
  /** Канал обновлений: stable / beta / nightly. */
  updateChannel: UpdateChannel;
  /** Версия, с которой пользователь последний раз работал (для «Что нового»). */
  lastVersion: string;
  /** Время последней проверки обновлений, мс Unix epoch (0 — не проверялось). */
  lastUpdateCheckAt: number;
  /** Версия релиза, которую пользователь попросил пропустить. */
  skippedVersion: string;
}

export interface LayoutSettings {
  /** Ширина левой панели в пикселях. */
  sidebarWidth: number;
  /** Ширина правой панели (дока) в пикселях. */
  dockWidth: number;
  /** Ширина свёрнутой левой панели (компактный иконочный режим). */
  sidebarCollapsedWidth: number;
  /** Открыта ли левая панель. */
  sidebarOpen: boolean;
  /** Открыта ли правая панель. */
  dockOpen: boolean;
}

export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 480;
export const SIDEBAR_WIDTH_DEFAULT = 280;
export const SIDEBAR_COLLAPSED_WIDTH_MIN = 48;
export const SIDEBAR_COLLAPSED_WIDTH_MAX = 96;
export const SIDEBAR_COLLAPSED_WIDTH_DEFAULT = 56;
export const DOCK_WIDTH_MIN = 240;
export const DOCK_WIDTH_MAX = 520;
export const DOCK_WIDTH_DEFAULT = 340;

export interface AppSettings {
  /** Версия схемы настроек (см. core/storageVersion.ts). */
  schemaVersion: number;
  syncMode: SyncMode;
  webdavUrl: string;
  webdavUser: string;
  webdavPass: string;
  /** Автосинхронизация WebDAV по таймеру (раз в 5 минут, пока приложение открыто). */
  autoSync: boolean;
  ai: AiSettings;
  appearance: AppearanceSettings;
  general: GeneralSettings;
  layout: LayoutSettings;
  /** Ссылка на секрет пароля WebDAV в защищённом хранилище ('' — не задан). */
  webdavPassRef?: string;
  /** Ссылка на секрет API-ключа ИИ в защищённом хранилище ('' — не задан). */
  aiApiKeyRef?: string;
}

export function defaultGeneral(): GeneralSettings {
  return {
    language: 'ru',
    showTabs: true,
    autoCheckUpdates: true,
    launchAtLogin: false,
    updateChannel: DEFAULT_UPDATE_CHANNEL,
    lastVersion: '',
    lastUpdateCheckAt: 0,
    skippedVersion: '',
  };
}

export function defaultLayout(): LayoutSettings {
  return {
    sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
    dockWidth: DOCK_WIDTH_DEFAULT,
    sidebarCollapsedWidth: SIDEBAR_COLLAPSED_WIDTH_DEFAULT,
    sidebarOpen: true,
    dockOpen: false,
  };
}

export function defaultSettings(): AppSettings {
  return {
    schemaVersion: STORAGE_VERSION,
    syncMode: 'folder',
    webdavUrl: '',
    webdavUser: '',
    webdavPass: '',
    autoSync: false,
    ai: defaultAiSettings(),
    appearance: defaultAppearance(),
    general: defaultGeneral(),
    layout: defaultLayout(),
    webdavPassRef: '',
    aiApiKeyRef: '',
  };
}

export const DEFAULT_SETTINGS: AppSettings = defaultSettings();

const KEY = 'itsnotes.settings';

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.round(v)));
}

/** Приводит произвольный объект к валидным общим настройкам. */
export function normalizeGeneral(v: unknown): GeneralSettings {
  const d = defaultGeneral();
  if (!v || typeof v !== 'object') return d;
  const o = v as Record<string, unknown>;
  const lastCheck = o.lastUpdateCheckAt;
  return {
    language: o.language === 'en' ? 'en' : 'ru',
    showTabs: typeof o.showTabs === 'boolean' ? o.showTabs : d.showTabs,
    autoCheckUpdates: typeof o.autoCheckUpdates === 'boolean' ? o.autoCheckUpdates : d.autoCheckUpdates,
    launchAtLogin: typeof o.launchAtLogin === 'boolean' ? o.launchAtLogin : d.launchAtLogin,
    updateChannel: isUpdateChannel(o.updateChannel) ? o.updateChannel : d.updateChannel,
    lastVersion: typeof o.lastVersion === 'string' ? o.lastVersion : d.lastVersion,
    lastUpdateCheckAt:
      typeof lastCheck === 'number' && Number.isFinite(lastCheck) && lastCheck >= 0
        ? Math.round(lastCheck)
        : d.lastUpdateCheckAt,
    skippedVersion:
      typeof o.skippedVersion === 'string' ? o.skippedVersion : d.skippedVersion,
  };
}

/** Приводит произвольный объект к валидным настройкам раскладки. */
export function normalizeLayout(v: unknown): LayoutSettings {
  const d = defaultLayout();
  if (!v || typeof v !== 'object') return d;
  const o = v as Record<string, unknown>;
  return {
    sidebarWidth: clampNumber(
      o.sidebarWidth,
      SIDEBAR_WIDTH_MIN,
      SIDEBAR_WIDTH_MAX,
      d.sidebarWidth,
    ),
    dockWidth: clampNumber(o.dockWidth, DOCK_WIDTH_MIN, DOCK_WIDTH_MAX, d.dockWidth),
    sidebarCollapsedWidth: clampNumber(
      o.sidebarCollapsedWidth,
      SIDEBAR_COLLAPSED_WIDTH_MIN,
      SIDEBAR_COLLAPSED_WIDTH_MAX,
      d.sidebarCollapsedWidth,
    ),
    sidebarOpen: typeof o.sidebarOpen === 'boolean' ? o.sidebarOpen : d.sidebarOpen,
    dockOpen: typeof o.dockOpen === 'boolean' ? o.dockOpen : d.dockOpen,
  };
}

/** Приводит произвольный объект к валидным настройкам ИИ (для старых сохранений и битого JSON). */
export function normalizeAiSettings(v: unknown): AiSettings {
  const d = defaultAiSettings();
  if (!v || typeof v !== 'object') return d;
  const o = v as Record<string, unknown>;
  const provider: AiProvider =
    o.provider === 'openai' || o.provider === 'openrouter' || o.provider === 'ollama' || o.provider === 'custom'
      ? o.provider
      : d.provider;
  const temp =
    typeof o.temperature === 'number' && Number.isFinite(o.temperature)
      ? Math.min(2, Math.max(0, o.temperature))
      : d.temperature;
  const maxTokens =
    typeof o.maxTokens === 'number' && Number.isFinite(o.maxTokens) && o.maxTokens > 0
      ? Math.round(o.maxTokens)
      : undefined;
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : d.enabled,
    provider,
    baseUrl: typeof o.baseUrl === 'string' ? o.baseUrl : d.baseUrl,
    apiKey: typeof o.apiKey === 'string' ? o.apiKey : d.apiKey,
    model: typeof o.model === 'string' ? o.model : d.model,
    temperature: temp,
    maxTokens,
    systemPrompt:
      typeof o.systemPrompt === 'string' && o.systemPrompt.trim() ? o.systemPrompt : undefined,
  };
}

/** Нормализует произвольный объект настроек (старый формат, импорт, битые данные). */
export function normalizeSettings(v: unknown): AppSettings {
  const d = defaultSettings();
  if (!v || typeof v !== 'object' || Array.isArray(v)) return d;
  const o = v as Record<string, unknown>;
  if (typeof o.schemaVersion === 'number' && o.schemaVersion > STORAGE_VERSION) {
    // Будущая версия схемы: не даунгрейдим и не угадываем несовместимые поля.
    return d;
  }
  const ai = normalizeAiSettings(o.ai);
  const webdavPass = typeof o.webdavPass === 'string' ? o.webdavPass : '';
  return {
    schemaVersion: STORAGE_VERSION,
    syncMode: o.syncMode === 'webdav' ? 'webdav' : 'folder',
    webdavUrl: typeof o.webdavUrl === 'string' ? o.webdavUrl : '',
    webdavUser: typeof o.webdavUser === 'string' ? o.webdavUser : '',
    webdavPass,
    autoSync: o.autoSync === true,
    ai,
    appearance: normalizeAppearance(o.appearance),
    general: normalizeGeneral(o.general),
    layout: normalizeLayout(o.layout),
    webdavPassRef:
      typeof o.webdavPassRef === 'string'
        ? o.webdavPassRef
        : webdavPass
          ? SECRET_REFS.webdavPassword
          : '',
    aiApiKeyRef:
      typeof o.aiApiKeyRef === 'string'
        ? o.aiApiKeyRef
        : ai.apiKey
          ? SECRET_REFS.aiApiKey
          : '',
  };
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSettings();
    const migrated = migrateStorage(KEY, raw);
    if (migrated.value === null || migrated.value === undefined) return defaultSettings();
    let parsed: unknown;
    try {
      parsed = JSON.parse(migrated.value);
    } catch {
      return defaultSettings();
    }
    return normalizeSettings(parsed);
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: AppSettings): void {
  try {
    // В localStorage пишем только настройки и ссылки на секреты, без самих секретов.
    const safe = sanitizeSettingsForStorage(normalizeSettings(s));
    localStorage.setItem(KEY, JSON.stringify(safe));
  } catch {
    /* переполнение localStorage — игнорируем */
  }
}