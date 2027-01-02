import { describe, expect, it } from 'vitest';
import {
  searchSettings,
  settingsField,
  settingsSection,
  SETTINGS_SECTION_LABELS,
  SETTINGS_SEARCH_ITEMS,
  SETTINGS_SECTIONS,
} from './settingsSearch';

describe('settingsSearch: поиск по настройкам', () => {
  it('пустой запрос ничего не возвращает', () => {
    expect(searchSettings('')).toEqual([]);
    expect(searchSettings('   ')).toEqual([]);
  });

  it('ищет по названию пункта без учёта регистра', () => {
    const res = searchSettings('АКЦЕНТНАЯ');
    expect(res.some((r) => r.label === 'Акцентная палитра' && r.section === 'appearance')).toBe(true);
    expect(searchSettings('температура').map((r) => r.label)).toEqual(['Температура']);
  });

  it('ищет по ключевым словам и синонимам', () => {
    const dav = searchSettings('webdav');
    expect(dav.length).toBeGreaterThanOrEqual(3);
    expect(dav.every((r) => r.section === 'sync')).toBe(true);
    expect(searchSettings('токен').some((r) => r.label === 'API-ключ')).toBe(true);
    expect(searchSettings('облако').some((r) => r.section === 'sync')).toBe(true);
    expect(searchSettings('плотность').map((r) => r.label)).toEqual(['Плотность интерфейса']);
  });

  it('неизвестный запрос даёт пустой список', () => {
    expect(searchSettings('нетакого')).toEqual([]);
  });

  it('у всех пунктов валидный раздел и непустые названия', () => {
    for (const it of SETTINGS_SEARCH_ITEMS) {
      expect(SETTINGS_SECTION_LABELS[it.section]).toBeTruthy();
      expect(it.label.trim()).not.toBe('');
    }
    expect(Object.keys(SETTINGS_SECTION_LABELS).sort()).toEqual([
      'about',
      'ai',
      'appearance',
      'editor',
      'general',
      'navigation',
      'notifications',
      'plugins',
      'privacy',
      'sync',
      'updates',
    ]);
  });

  it('реестр разделов: 11 разделов, уникальные id, непустые поля и иконки', () => {
    expect(SETTINGS_SECTIONS.length).toBe(11);
    const ids = new Set(SETTINGS_SECTIONS.map((s) => s.id));
    expect(ids.size).toBe(SETTINGS_SECTIONS.length);
    for (const s of SETTINGS_SECTIONS) {
      expect(s.label.trim()).not.toBe('');
      expect(s.icon.trim()).not.toBe('');
      expect(s.fields.length).toBeGreaterThan(0);
      const fieldIds = new Set(s.fields.map((f) => f.id));
      expect(fieldIds.size).toBe(s.fields.length);
      for (const f of s.fields) {
        expect(f.id.trim()).not.toBe('');
        expect(f.label.trim()).not.toBe('');
      }
    }
  });

  it('поиск находит новые разделы: общие, редактор, обновления, о программе', () => {
    expect(searchSettings('язык интерфейса').some((r) => r.section === 'general')).toBe(true);
    expect(searchSettings('перенос строк').some((r) => r.section === 'editor')).toBe(true);
    expect(searchSettings('канал обновлений').some((r) => r.section === 'updates')).toBe(true);
    expect(searchSettings('лицензия').some((r) => r.section === 'about')).toBe(true);
    expect(searchSettings('политика конфиденциальности').some((r) => r.section === 'about')).toBe(true);
  });

  it('settingsSection/settingsField находят раздел и поле по id', () => {
    expect(settingsSection('general')?.label).toBe('Основные');
    expect(settingsSection('about')?.label).toBe('О программе и право');
    expect(settingsSection('sync')?.label).toBe('Синхронизация');
    expect(settingsField('appearance', 'density')?.label).toBe('Плотность интерфейса');
    expect(settingsField('updates', 'updateChannel')?.label).toBe('Канал обновлений');
    expect(settingsField('sync', 'no-such-field')).toBeUndefined();
  });
});
