import { describe, expect, it } from 'vitest';
import {
  KNOWN_BLOCK_TYPES,
  MENU_ITEMS,
  THIN_BLOCKS,
  buildPluginMenuItems,
  filterMenu,
} from './editorMenu';
import { detectSuggest } from './editorDom';

describe('editorMenu', () => {
  it('возвращает все пункты при пустом запросе', () => {
    expect(filterMenu('')).toHaveLength(MENU_ITEMS.length);
    expect(filterMenu('   ')).toHaveLength(MENU_ITEMS.length);
  });

  it('фильтрует по подписи, группе и ключевым словам', () => {
    const headings = filterMenu('заголовок');
    expect(headings.length).toBeGreaterThanOrEqual(3);
    expect(headings.every((it) => `${it.label} ${it.group} ${it.keywords ?? ''}`.includes('заголовок'))).toBe(true);
    const code = filterMenu('code');
    expect(code.some((it) => it.id === 'code')).toBe(true);
  });

  it('подключает дополнительные пункты (сниппеты/плагины)', () => {
    const extra = buildPluginMenuItems([
      { id: 'a', title: 'Мой плагин', pluginId: 'p1', blockType: 'mermaid' },
    ]);
    expect(extra).toHaveLength(1);
    expect(extra[0].id).toBe('plugin:p1:a');
    expect(extra[0].type).toBe('plugin:p1:a');
    expect(extra[0].pluginBlockType).toBe('mermaid');
    expect(extra[0].icon).toBe('🧩');
    expect(filterMenu('plugin', extra)).toHaveLength(1);
  });

  it('содержит набор известных и «тонких» типов блоков', () => {
    expect(KNOWN_BLOCK_TYPES.has('p')).toBe(true);
    expect(KNOWN_BLOCK_TYPES.has('columns')).toBe(true);
    expect(KNOWN_BLOCK_TYPES.has('unknown')).toBe(false);
    expect(THIN_BLOCKS).toEqual(['divider', 'image', 'canvas', 'pdf']);
  });
});

describe('detectSuggest', () => {
  it('распознаёт @, # и [[ перед курсором', () => {
    expect(detectSuggest('привет @стр', 11)).toEqual({
      kind: 'page',
      query: 'стр',
      start: 7,
      end: 11,
    });
    expect(detectSuggest('тег #work', 9)).toEqual({
      kind: 'tag',
      query: 'work',
      start: 4,
      end: 9,
    });
    expect(detectSuggest('[[Моя стран', 11)).toEqual({
      kind: 'wiki',
      query: 'Моя стран',
      start: 0,
      end: 11,
    });
  });

  it('не срабатывает внутри слова и после переноса строки', () => {
    expect(detectSuggest('email@example', 14)).toBeNull();
    expect(detectSuggest('x\n@a', 4)).toEqual({ kind: 'page', query: 'a', start: 2, end: 4 });
    expect(detectSuggest('обычный текст', 13)).toBeNull();
  });
});
