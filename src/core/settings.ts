import { defaultAiSettings, type AiProvider, type AiSettings } from './ai';
import { defaultAppearance, normalizeAppearance, type AppearanceSettings } from './appearance';

export type SyncMode = 'folder' | 'webdav';

export interface AppSettings {
  syncMode: SyncMode;
  webdavUrl: string;
  webdavUser: string;
  webdavPass: string;
  /** Автосинхронизация WebDAV по таймеру (раз в 5 минут, пока приложение открыто). */
  autoSync: boolean;
  ai: AiSettings;
  appearance: AppearanceSettings;
}

export const DEFAULT_SETTINGS: AppSettings = {
  syncMode: 'folder',
  webdavUrl: '',
  webdavUser: '',
  webdavPass: '',
  autoSync: false,
  ai: defaultAiSettings(),
  appearance: defaultAppearance(),
};

const KEY = 'itsnotes.settings';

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

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, ai: defaultAiSettings(), appearance: defaultAppearance() };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      syncMode: parsed.syncMode === 'webdav' ? 'webdav' : 'folder',
      webdavUrl: typeof parsed.webdavUrl === 'string' ? parsed.webdavUrl : '',
      webdavUser: typeof parsed.webdavUser === 'string' ? parsed.webdavUser : '',
      webdavPass: typeof parsed.webdavPass === 'string' ? parsed.webdavPass : '',
      autoSync: parsed.autoSync === true,
      ai: normalizeAiSettings(parsed.ai),
      appearance: normalizeAppearance(parsed.appearance),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, ai: defaultAiSettings(), appearance: defaultAppearance() };
  }
}

export function saveSettings(s: AppSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* переполнение localStorage — игнорируем */
  }
}
