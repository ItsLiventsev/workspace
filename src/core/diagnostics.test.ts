import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, type AppSettings } from './settings';
import {
  STORAGE_WARN_BYTES,
  collectDiagnostics,
  formatDiagnostics,
  measureLocalStorage,
} from './diagnostics';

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

function base(): AppSettings {
  return defaultSettings();
}

describe('diagnostics: measureLocalStorage', () => {
  it('измеряет ключи и обнаруживает секреты старого формата, не возвращая их значения', () => {
    localStorage.setItem('itsnotes.settings', JSON.stringify({ webdavPass: 'secret-pass' }));
    localStorage.setItem('itsnotes.recent', '[]');
    const m = measureLocalStorage();
    expect(m.available).toBe(true);
    expect(m.keys).toBe(2);
    expect(m.bytes).toBeGreaterThan(0);
    expect(m.hasLegacySecrets).toBe(true);
    expect(JSON.stringify(m)).not.toContain('secret-pass');
  });

  it('без секретов hasLegacySecrets=false', () => {
    localStorage.setItem('itsnotes.settings', JSON.stringify({ webdavPass: '', ai: { apiKey: '' } }));
    expect(measureLocalStorage().hasLegacySecrets).toBe(false);
  });
});

describe('diagnostics: collectDiagnostics', () => {
  it('базовые проверки: storage, secrets, sync, ai, vault', () => {
    const checks = collectDiagnostics(base(), {
      storage: { available: true, bytes: 100, keys: 1, hasLegacySecrets: false },
      secureSecrets: true,
      desktop: true,
      vaultRoot: 'C:/vault',
      vaultAccessible: true,
    });
    expect(checks.map((c) => c.id)).toEqual(['storage', 'secrets', 'sync', 'ai', 'vault']);
    expect(checks.every((c) => c.status === 'ok')).toBe(true);
  });

  it('storage: недоступен → error, переполнение → warn, legacy → warn', () => {
    const unavailable = collectDiagnostics(base(), {
      storage: { available: false, bytes: 0, keys: 0, hasLegacySecrets: false },
    }).find((c) => c.id === 'storage');
    expect(unavailable?.status).toBe('error');

    const full = collectDiagnostics(base(), {
      storage: { available: true, bytes: STORAGE_WARN_BYTES + 1, keys: 3, hasLegacySecrets: false },
    }).find((c) => c.id === 'storage');
    expect(full?.status).toBe('warn');

    const legacy = collectDiagnostics(base(), {
      storage: { available: true, bytes: 100, keys: 1, hasLegacySecrets: true },
    }).find((c) => c.id === 'storage');
    expect(legacy?.status).toBe('warn');
  });

  it('secrets: веб-режим → warn без раскрытия значений', () => {
    const s = { ...base(), webdavPass: 'p@ss', ai: { ...base().ai, apiKey: 'sk-secret' } };
    const checks = collectDiagnostics(s, { secureSecrets: false });
    const sec = checks.find((c) => c.id === 'secrets');
    expect(sec?.status).toBe('warn');
    expect(formatDiagnostics(checks)).not.toContain('p@ss');
    expect(formatDiagnostics(checks)).not.toContain('sk-secret');
  });

  it('sync: http → warn, пустой url → warn, https → ok; пароль только фактом', () => {
    const http = collectDiagnostics(
      { ...base(), syncMode: 'webdav', webdavUrl: 'http://dav.example.com', webdavPass: 'secret' },
      { storage: { available: true, bytes: 0, keys: 0, hasLegacySecrets: false } },
    ).find((c) => c.id === 'sync');
    expect(http?.status).toBe('warn');
    expect(http?.detail).toContain('пароль задан');
    expect(http?.detail).not.toContain('secret');

    const empty = collectDiagnostics({ ...base(), syncMode: 'webdav', webdavUrl: '' }).find(
      (c) => c.id === 'sync',
    );
    expect(empty?.status).toBe('warn');

    const https = collectDiagnostics({
      ...base(),
      syncMode: 'webdav',
      webdavUrl: 'https://dav.example.com/itsnotes',
    }).find((c) => c.id === 'sync');
    expect(https?.status).toBe('ok');
    expect(https?.detail).toContain('dav.example.com');
  });

  it('ai: выключен → ok, ollama → ok, без ключа → warn, http → warn, https → ok', () => {
    const disabled = collectDiagnostics(base()).find((c) => c.id === 'ai');
    expect(disabled?.status).toBe('ok');

    const ollama = collectDiagnostics({
      ...base(),
      ai: { ...base().ai, enabled: true, provider: 'ollama' },
    }).find((c) => c.id === 'ai');
    expect(ollama?.status).toBe('ok');

    const noKey = collectDiagnostics({
      ...base(),
      ai: { ...base().ai, enabled: true, provider: 'openai', apiKey: '' },
    }).find((c) => c.id === 'ai');
    expect(noKey?.status).toBe('warn');

    const http = collectDiagnostics({
      ...base(),
      ai: {
        ...base().ai,
        enabled: true,
        provider: 'custom',
        apiKey: 'k',
        baseUrl: 'http://api.example.com/v1',
      },
    }).find((c) => c.id === 'ai');
    expect(http?.status).toBe('warn');

    const ok = collectDiagnostics({
      ...base(),
      ai: {
        ...base().ai,
        enabled: true,
        provider: 'openai',
        apiKey: 'k',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
      },
    }).find((c) => c.id === 'ai');
    expect(ok?.status).toBe('ok');
    expect(ok?.detail).toContain('gpt-4o-mini');
  });

  it('vault: desktop без папки/недоступна/ок; web → ok', () => {
    const noVault = collectDiagnostics(base(), { desktop: true, vaultRoot: null }).find(
      (c) => c.id === 'vault',
    );
    expect(noVault?.status).toBe('warn');

    const denied = collectDiagnostics(base(), {
      desktop: true,
      vaultRoot: 'C:/vault',
      vaultAccessible: false,
    }).find((c) => c.id === 'vault');
    expect(denied?.status).toBe('error');

    const ok = collectDiagnostics(base(), {
      desktop: true,
      vaultRoot: 'C:/vault',
      vaultAccessible: true,
    }).find((c) => c.id === 'vault');
    expect(ok?.status).toBe('ok');

    const web = collectDiagnostics(base(), { desktop: false }).find((c) => c.id === 'vault');
    expect(web?.status).toBe('ok');
  });
});