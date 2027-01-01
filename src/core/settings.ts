export type SyncMode = 'folder' | 'webdav';

export interface AppSettings {
  syncMode: SyncMode;
  webdavUrl: string;
  webdavUser: string;
  webdavPass: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  syncMode: 'folder',
  webdavUrl: '',
  webdavUser: '',
  webdavPass: '',
};

const KEY = 'itsnotes.settings';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      syncMode: parsed.syncMode === 'webdav' ? 'webdav' : 'folder',
      webdavUrl: typeof parsed.webdavUrl === 'string' ? parsed.webdavUrl : '',
      webdavUser: typeof parsed.webdavUser === 'string' ? parsed.webdavUser : '',
      webdavPass: typeof parsed.webdavPass === 'string' ? parsed.webdavPass : '',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AppSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* переполнение localStorage — игнорируем */
  }
}
