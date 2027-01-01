import { describe, expect, it } from 'vitest';
import {
  STORAGE_REGISTRY,
  STORAGE_VERSION,
  migrateEntry,
  migrateStorage,
  type MigrationOutcome,
  type StorageEntrySpec,
} from './storageVersion';

const settingsSpec: StorageEntrySpec = {
  key: 'itsnotes.settings',
  version: 1,
  defaultValue: null,
};

describe('storageVersion', () => {
  it('реестр содержит все известные ключи', () => {
    const keys = STORAGE_REGISTRY.map((s) => s.key);
    expect(keys).toContain('itsnotes.settings');
    expect(keys).toContain('itsnotes.applock');
    expect(keys).toContain('itsnotes.snippets');
    expect(keys).toContain('itsnotes.frecency');
    expect(keys).toContain('itsnotes.recent');
    expect(keys).toContain('itsnotes.proptypes');
    expect(keys).toContain('itsnotes.plugins');
    expect(keys).toContain('itsnotes.plugins2');
    expect(keys).toContain('itsnotes.webdav.state');
    expect(keys).toContain('itsnotes.webdav.base');
    expect(keys).toContain('itsnotes.theme');
    expect(keys).toContain('itsnotes.sidebar');
    expect(keys).toContain('itsnotes.dock');
    expect(keys).toContain('itsnotes.docktab');
    expect(keys).toContain('itsnotes.code.wrap');
    expect(keys).toContain('itsnotes.code.numbers');
    expect(keys).toContain('itsnotes.vaultRoot');
  });

  it('null/пустая строка → reset с дефолтом', () => {
    const r = migrateStorage('itsnotes.settings', null);
    expect(r.outcome).toBe('reset');
    expect(r.value).toBeNull();
    expect(r.version).toBe(1);

    const r2 = migrateStorage('itsnotes.settings', '   ');
    expect(r2.outcome).toBe('reset');
  });

  it('битый JSON → reset', () => {
    const r = migrateStorage('itsnotes.settings', '{broken');
    expect(r.outcome).toBe('reset');
    expect(r.value).toBeNull();
  });

  it('объект без версии → migrated, добавляется schemaVersion=1', () => {
    const raw = '{ "syncMode": "webdav", "autoSync": true }';
    const r = migrateStorage('itsnotes.settings', raw);
    expect(r.outcome).toBe('migrated');
    const parsed = JSON.parse(r.value as string);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.syncMode).toBe('webdav');
    expect(parsed.autoSync).toBe(true);
  });

  it('объект с текущей версией → unchanged', () => {
    const raw = '{ "schemaVersion": 1, "syncMode": "folder" }';
    const r = migrateStorage('itsnotes.settings', raw);
    expect(r.outcome).toBe('unchanged');
    const parsed = JSON.parse(r.value as string);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.syncMode).toBe('folder');
  });

  it('будущая версия → reset без даунгрейда', () => {
    const raw = '{ "schemaVersion": 99, "syncMode": "folder" }';
    const r = migrateStorage('itsnotes.settings', raw);
    expect(r.outcome).toBe('reset');
    expect(r.value).toBeNull();
  });

  it('примитивы и массивы возвращаются unchanged', () => {
    const r1 = migrateStorage('itsnotes.recent', '["a","b"]');
    expect(r1.outcome).toBe('unchanged');
    expect(JSON.parse(r1.value as string)).toEqual(['a', 'b']);

    const r2 = migrateStorage('itsnotes.frecency', '{}');
    expect(r2.outcome).toBe('unchanged');
  });

  it('сниппеты: дефолт содержит version и пустой массив', () => {
    const spec = STORAGE_REGISTRY.find((s) => s.key === 'itsnotes.snippets')!;
    const r = migrateStorage(spec.key, null);
    expect(r.outcome).toBe('reset');
    const parsed = JSON.parse(r.value as string);
    expect(parsed.version).toBe(1);
    expect(Array.isArray(parsed.snippets)).toBe(true);
    expect(parsed.snippets.length).toBe(0);
  });

  it('migrateEntry: неизвестный ключ не трогается через migrateStorage', () => {
    const r = migrateStorage('itsnotes.unknown', '{"foo":1}');
    expect(r.outcome).toBe('unchanged');
    expect(r.value).toBe('{"foo":1}');
    expect(r.version).toBe(0);
  });

  it('STORAGE_VERSION — число 1', () => {
    expect(STORAGE_VERSION).toBe(1);
  });
});