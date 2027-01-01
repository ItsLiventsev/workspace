import { describe, expect, it } from 'vitest';
import {
  searchSettings,
  SETTINGS_SECTION_LABELS,
  SETTINGS_SEARCH_ITEMS,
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
      'ai',
      'appearance',
      'plugins',
      'privacy',
      'sync',
    ]);
  });
});
