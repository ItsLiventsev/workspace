import { describe, expect, it } from 'vitest';
import { filterPaletteEntries, flattenMenu, MENU_MODEL, paletteEntries } from './menu';

describe('menu: модель меню и палитра Ctrl+K', () => {
  it('flattenMenu собирает пути и клавиши листовых команд', () => {
    const leaves = flattenMenu(MENU_MODEL);
    const search = leaves.find((l) => l.command === 'search');
    expect(search).toMatchObject({ title: 'Поиск по заметкам', keys: 'Ctrl+P', path: ['Файл'] });

    const sidebar = leaves.find((l) => l.command === 'toggle-sidebar');
    expect(sidebar?.keys).toBe('Ctrl+Shift+B');
    expect(sidebar?.path).toEqual(['Вид']);

    const dark = leaves.find((l) => l.command === 'theme-dark');
    expect(dark).toMatchObject({ title: 'Тёмная', path: ['Вид', 'Тема'] });

    const comments = leaves.find((l) => l.command === 'dock-comments');
    expect(comments).toMatchObject({ title: 'Комментарии', path: ['Вид', 'Правая панель'] });
  });

  it('у всех команд уникальные id и непустые названия/группы', () => {
    const entries = paletteEntries();
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(entries.length).toBeGreaterThanOrEqual(14);
    for (const e of entries) {
      expect(e.title.trim()).not.toBe('');
      expect(e.group.trim()).not.toBe('');
      expect(e.command.trim()).not.toBe('');
    }
  });

  it('paletteEntries даёт группу по верхнему разделу и путь строкой', () => {
    const entries = paletteEntries();
    const comments = entries.find((e) => e.command === 'dock-comments');
    expect(comments).toMatchObject({
      id: 'menu-dock-comments',
      group: 'Вид',
      path: 'Вид → Правая панель',
    });
    const sync = entries.find((e) => e.command === 'sync-now');
    expect(sync).toMatchObject({ group: 'Синхронизация', path: 'Синхронизация' });
  });

  it('flattenMenu терпит пустое меню и ветки без команд', () => {
    expect(flattenMenu([])).toEqual([]);
    expect(flattenMenu([{ id: 'x', title: 'Пусто', children: [] }])).toEqual([]);
  });

  it('filterPaletteEntries ищет по названию, пути, клавишам и ключевым словам', () => {
    const entries = paletteEntries();
    expect(filterPaletteEntries(entries, 'тёмная').map((e) => e.command)).toEqual(['theme-dark']);
    expect(filterPaletteEntries(entries, 'ctrl+p').map((e) => e.command)).toEqual(['search']);
    expect(filterPaletteEntries(entries, 'оглавление').map((e) => e.command)).toEqual(['dock-outline']);
    expect(filterPaletteEntries(entries, 'webdav').map((e) => e.command)).toContain('sync-now');
    expect(filterPaletteEntries(entries, '  ').length).toBe(entries.length);
    expect(filterPaletteEntries(entries, 'нетакойкоманды')).toEqual([]);
  });
});
