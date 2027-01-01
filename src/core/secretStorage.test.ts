import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, loadSettings, saveSettings, type AppSettings } from './settings';
import {
  SECRET_REFS,
  clearSecretValues,
  createMemorySecretStore,
  extractSecretValues,
  loadSecretsInto,
  redactSettingsForDiagnostics,
  sanitizeSettingsForExport,
  sanitizeSettingsForStorage,
  saveSecretsToStore,
} from './secretStorage';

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

function withSecrets(): AppSettings {
  const s = defaultSettings();
  return {
    ...s,
    webdavPass: 'dav-secret-password',
    ai: { ...s.ai, apiKey: 'sk-ai-secret-key' },
    webdavPassRef: SECRET_REFS.webdavPassword,
    aiApiKeyRef: SECRET_REFS.aiApiKey,
  };
}

describe('secretStorage: хранилище секретов', () => {
  it('memory-store: set/get/delete', async () => {
    const mem = createMemorySecretStore();
    expect(await mem.get('x')).toBeNull();
    expect(await mem.set('x', 'value')).toBe(true);
    expect(await mem.get('x')).toBe('value');
    expect(await mem.delete('x')).toBe(true);
    expect(await mem.get('x')).toBeNull();
  });

  it('saveSecretsToStore пишет оба секрета, loadSecretsInto подмешивает их', async () => {
    const mem = createMemorySecretStore();
    const src = withSecrets();
    const saved = await saveSecretsToStore(mem, src);
    expect(saved).toEqual({ aiApiKey: true, webdavPassword: true });
    expect(await mem.get(SECRET_REFS.aiApiKey)).toBe('sk-ai-secret-key');
    expect(await mem.get(SECRET_REFS.webdavPassword)).toBe('dav-secret-password');

    const clean = clearSecretValues(defaultSettings());
    const loaded = await loadSecretsInto(mem, clean);
    expect(loaded.ai.apiKey).toBe('sk-ai-secret-key');
    expect(loaded.webdavPass).toBe('dav-secret-password');
    expect(loaded.aiApiKeyRef).toBe(SECRET_REFS.aiApiKey);
    expect(loaded.webdavPassRef).toBe(SECRET_REFS.webdavPassword);
  });

  it('legacy-значения из настроек переносятся в хранилище и не теряются', async () => {
    const mem = createMemorySecretStore();
    const legacy: AppSettings = {
      ...defaultSettings(),
      webdavPass: 'old-dav',
      ai: { ...defaultSettings().ai, apiKey: 'old-ai' },
    };
    const loaded = await loadSecretsInto(mem, legacy);
    expect(await mem.get(SECRET_REFS.aiApiKey)).toBe('old-ai');
    expect(await mem.get(SECRET_REFS.webdavPassword)).toBe('old-dav');
    expect(loaded.ai.apiKey).toBe('old-ai');
    expect(loaded.webdavPass).toBe('old-dav');
  });

  it('пустой store не затирает legacy-значения при загрузке', async () => {
    const failing = {
      get: async () => null,
      set: async () => false,
      delete: async () => false,
    };
    const legacy: AppSettings = { ...defaultSettings(), webdavPass: 'p' };
    const loaded = await loadSecretsInto(failing, legacy);
    expect(loaded.webdavPass).toBe('p');
  });

  it('extract/clear/sanitize: секреты очищаются, ссылки сохраняются', () => {
    const src = withSecrets();
    expect(extractSecretValues(src)).toEqual({
      aiApiKey: 'sk-ai-secret-key',
      webdavPassword: 'dav-secret-password',
    });
    const clean = clearSecretValues(src);
    expect(clean.webdavPass).toBe('');
    expect(clean.ai.apiKey).toBe('');

    const stored = sanitizeSettingsForStorage(src);
    expect(stored.webdavPass).toBe('');
    expect(stored.ai.apiKey).toBe('');
    expect(stored.webdavPassRef).toBe(SECRET_REFS.webdavPassword);
    expect(stored.aiApiKeyRef).toBe(SECRET_REFS.aiApiKey);

    const exported = sanitizeSettingsForExport(src);
    expect(exported.webdavPass).toBe('');
    expect(exported.ai.apiKey).toBe('');
    expect(exported.webdavPassRef).toBe('');
    expect(exported.aiApiKeyRef).toBe('');
  });

  it('redactSettingsForDiagnostics возвращает только флаги наличия', () => {
    expect(redactSettingsForDiagnostics(withSecrets())).toEqual({
      hasAiApiKey: true,
      hasWebdavPassword: true,
    });
    expect(redactSettingsForDiagnostics(defaultSettings())).toEqual({
      hasAiApiKey: false,
      hasWebdavPassword: false,
    });
  });
});

describe('secretStorage: localStorage не содержит секретов', () => {
  it('saveSettings не записывает пароль и API-ключ, но сохраняет ссылки', () => {
    saveSettings(withSecrets());
    const raw = store.get('itsnotes.settings') as string;
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('dav-secret-password');
    expect(raw).not.toContain('sk-ai-secret-key');
    const parsed = JSON.parse(raw);
    expect(parsed.webdavPass).toBe('');
    expect(parsed.ai.apiKey).toBe('');
    expect(parsed.webdavPassRef).toBe(SECRET_REFS.webdavPassword);
    expect(parsed.aiApiKeyRef).toBe(SECRET_REFS.aiApiKey);
  });

  it('loadSettings: старые секреты из raw читаются для миграции, после saveSettings исчезают', () => {
    store.set(
      'itsnotes.settings',
      JSON.stringify({
        syncMode: 'webdav',
        webdavPass: 'legacy-pass',
        ai: { ...defaultSettings().ai, apiKey: 'legacy-key' },
      }),
    );
    const loaded = loadSettings();
    expect(loaded.webdavPass).toBe('legacy-pass');
    expect(loaded.ai.apiKey).toBe('legacy-key');

    saveSettings(loaded);
    const raw = store.get('itsnotes.settings') as string;
    expect(raw).not.toContain('legacy-pass');
    expect(raw).not.toContain('legacy-key');
  });
});