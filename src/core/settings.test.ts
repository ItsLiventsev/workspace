import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  DOCK_WIDTH_MAX,
  DOCK_WIDTH_MIN,
  SIDEBAR_COLLAPSED_WIDTH_MAX,
  SIDEBAR_COLLAPSED_WIDTH_MIN,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  defaultGeneral,
  defaultLayout,
  defaultSettings,
  loadSettings,
  normalizeGeneral,
  normalizeLayout,
  normalizeSettings,
  saveSettings,
  type AppSettings,
} from './settings';

let store: Map<string, string>;

function fakeStorage(): Storage {
  return {
    getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', fakeStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('settings: общие и раскладка', () => {
  it('defaultSettings содержит schemaVersion=1, general и layout по умолчанию', () => {
    const s = defaultSettings();
    expect(s.schemaVersion).toBe(1);
    expect(s.syncMode).toBe('folder');
    expect(s.general).toEqual({
      language: 'ru',
      showTabs: true,
      autoCheckUpdates: true,
      launchAtLogin: false,
      updateChannel: 'stable',
      lastVersion: '',
      lastUpdateCheckAt: 0,
      skippedVersion: '',
    });
    expect(s.layout.sidebarWidth).toBe(280);
    expect(s.layout.dockWidth).toBe(340);
    expect(s.layout.sidebarCollapsedWidth).toBe(56);
    expect(s.layout.sidebarOpen).toBe(true);
    expect(s.layout.dockOpen).toBe(false);
    expect(DEFAULT_SETTINGS.schemaVersion).toBe(1);
  });

  it('normalizeGeneral: неизвестные значения → дефолт, en сохраняется', () => {
    expect(normalizeGeneral(null)).toEqual(defaultGeneral());
    expect(normalizeGeneral({ language: 'de', autoCheckUpdates: 'yes', launchAtLogin: 1 })).toEqual({
      language: 'ru',
      showTabs: true,
      autoCheckUpdates: true,
      launchAtLogin: false,
      updateChannel: 'stable',
      lastVersion: '',
      lastUpdateCheckAt: 0,
      skippedVersion: '',
    });
    expect(
      normalizeGeneral({
        language: 'en',
        showTabs: false,
        autoCheckUpdates: false,
        launchAtLogin: true,
        updateChannel: 'beta',
        lastVersion: '0.1.0',
        lastUpdateCheckAt: 1234.6,
        skippedVersion: '0.2.0',
      }),
    ).toEqual({
      language: 'en',
      showTabs: false,
      autoCheckUpdates: false,
      launchAtLogin: true,
      updateChannel: 'beta',
      lastVersion: '0.1.0',
      lastUpdateCheckAt: 1235,
      skippedVersion: '0.2.0',
    });
    expect(normalizeGeneral({ updateChannel: 'nightly', lastUpdateCheckAt: -5 })).toMatchObject({
      updateChannel: 'nightly',
      lastUpdateCheckAt: 0,
    });
  });

  it('normalizeLayout: clamps ширины и сохраняет флаги', () => {
    const min = normalizeLayout({ sidebarWidth: 10, dockWidth: 10, sidebarCollapsedWidth: 1 });
    expect(min.sidebarWidth).toBe(SIDEBAR_WIDTH_MIN);
    expect(min.dockWidth).toBe(DOCK_WIDTH_MIN);
    expect(min.sidebarCollapsedWidth).toBe(SIDEBAR_COLLAPSED_WIDTH_MIN);

    const max = normalizeLayout({ sidebarWidth: 9999, dockWidth: 9999, sidebarCollapsedWidth: 9999 });
    expect(max.sidebarWidth).toBe(SIDEBAR_WIDTH_MAX);
    expect(max.dockWidth).toBe(DOCK_WIDTH_MAX);
    expect(max.sidebarCollapsedWidth).toBe(SIDEBAR_COLLAPSED_WIDTH_MAX);

    const flags = normalizeLayout({ sidebarOpen: false, dockOpen: true, sidebarWidth: '280' });
    expect(flags.sidebarOpen).toBe(false);
    expect(flags.dockOpen).toBe(true);
    expect(flags.sidebarWidth).toBe(defaultLayout().sidebarWidth);
  });

  it('normalizeSettings: старый объект без новых полей получает дефолты и schemaVersion=1', () => {
    const old = {
      syncMode: 'webdav',
      webdavUrl: 'https://dav.example.com/',
      webdavUser: 'u',
      webdavPass: 'p',
      autoSync: true,
      ai: { enabled: false, provider: 'openai', baseUrl: '', apiKey: '', model: '' },
      appearance: { accent: 'steel', font: 'golos', fontSize: 15, density: 'normal', radius: 10 },
    };
    const s = normalizeSettings(old);
    expect(s.schemaVersion).toBe(1);
    expect(s.syncMode).toBe('webdav');
    expect(s.webdavUrl).toBe('https://dav.example.com/');
    expect(s.general).toEqual(defaultGeneral());
    expect(s.layout).toEqual(defaultLayout());
  });

  it('normalizeSettings: будущая версия схемы → дефолт, без даунгрейда', () => {
    const s = normalizeSettings({ schemaVersion: 99, syncMode: 'webdav' });
    expect(s.schemaVersion).toBe(1);
    expect(s.syncMode).toBe('folder');
  });

  it('saveSettings/loadSettings: roundtrip сохраняет общие настройки и layout', () => {
    const next: AppSettings = {
      ...defaultSettings(),
      webdavUrl: 'https://dav.example.com/',
      general: {
        language: 'en',
        showTabs: true,
        autoCheckUpdates: false,
        launchAtLogin: true,
        updateChannel: 'beta',
        lastVersion: '0.1.0',
        lastUpdateCheckAt: 1700000000000,
        skippedVersion: '',
      },
      layout: {
        sidebarWidth: 360,
        dockWidth: 420,
        sidebarCollapsedWidth: 64,
        sidebarOpen: false,
        dockOpen: true,
      },
    };
    saveSettings(next);
    const raw = store.get('itsnotes.settings');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw as string);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.general.language).toBe('en');
    expect(parsed.layout.sidebarWidth).toBe(360);

    const loaded = loadSettings();
    expect(loaded.general).toEqual(next.general);
    expect(loaded.layout).toEqual(next.layout);
    expect(loaded.webdavUrl).toBe(next.webdavUrl);
    expect(loaded.schemaVersion).toBe(1);
  });

  it('loadSettings: старый JSON без schemaVersion мигрируется, битый и будущий — дефолт', () => {
    store.set('itsnotes.settings', JSON.stringify({ syncMode: 'webdav', autoSync: true }));
    const migrated = loadSettings();
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.syncMode).toBe('webdav');
    expect(migrated.autoSync).toBe(true);
    expect(migrated.general).toEqual(defaultGeneral());

    store.set('itsnotes.settings', '{broken');
    const broken = loadSettings();
    expect(broken.schemaVersion).toBe(1);
    expect(broken.syncMode).toBe('folder');

    store.set('itsnotes.settings', JSON.stringify({ schemaVersion: 99, syncMode: 'webdav' }));
    const future = loadSettings();
    expect(future.schemaVersion).toBe(1);
    expect(future.syncMode).toBe('folder');
  });
});