import { describe, expect, it } from 'vitest';
import type { Block } from './types';
import {
  WYSIWYG_BLOCK_TYPES,
  WYSIWYG_STORAGE_KEY,
  isWysiwygBlockType,
  parseWysiwygPref,
  serializeWysiwygPref,
  shouldRenderRich,
} from './wysiwyg';

function blk(over: Partial<Block> = {}): Block {
  return { id: 'b1', type: 'p', text: 'Текст с **жирным**', ...over };
}

describe('wysiwyg', () => {
  it('ключ настройки соответствует контракту', () => {
    expect(WYSIWYG_STORAGE_KEY).toBe('itsnotes.wysiwyg');
  });

  it('isWysiwygBlockType: текстовые блоки — да, виджеты — нет', () => {
    for (const t of ['p', 'h1', 'h2', 'h3', 'bullets', 'ordered', 'todo', 'quote', 'callout']) {
      expect(isWysiwygBlockType(t)).toBe(true);
      expect(WYSIWYG_BLOCK_TYPES).toContain(t);
    }
    for (const t of ['code', 'table', 'db', 'mermaid', 'canvas', 'image', 'divider', 'tags', 'columns', 'metric']) {
      expect(isWysiwygBlockType(t)).toBe(false);
    }
    expect(isWysiwygBlockType(null)).toBe(false);
    expect(isWysiwygBlockType(undefined)).toBe(false);
    expect(isWysiwygBlockType('')).toBe(false);
  });

  it('parseWysiwygPref / serializeWysiwygPref', () => {
    expect(parseWysiwygPref('1')).toBe(true);
    expect(parseWysiwygPref('0')).toBe(false);
    expect(parseWysiwygPref(null)).toBe(false);
    expect(parseWysiwygPref('true')).toBe(false);
    expect(serializeWysiwygPref(true)).toBe('1');
    expect(serializeWysiwygPref(false)).toBe('0');
  });

  it('shouldRenderRich: только при включённом режиме и не в предпросмотре', () => {
    expect(shouldRenderRich(blk(), { enabled: false })).toBe(false);
    expect(shouldRenderRich(blk(), { enabled: true, preview: true })).toBe(false);
    expect(shouldRenderRich(blk(), { enabled: true })).toBe(true);
  });

  it('shouldRenderRich: блок в фокусе или активный остаётся в markdown', () => {
    expect(shouldRenderRich(blk({ id: 'a' }), { enabled: true, focusedId: 'a' })).toBe(false);
    expect(shouldRenderRich(blk({ id: 'a' }), { enabled: true, focusedId: 'b' })).toBe(true);
    expect(shouldRenderRich(blk({ id: 'a' }), { enabled: true, activeId: 'a' })).toBe(false);
    expect(shouldRenderRich(blk({ id: 'a' }), { enabled: true, focusedId: null, activeId: null })).toBe(true);
  });

  it('shouldRenderRich: неподходящие типы и пустой текст не рендерятся rich', () => {
    expect(shouldRenderRich(blk({ type: 'code' }), { enabled: true })).toBe(false);
    expect(shouldRenderRich(blk({ type: 'table' }), { enabled: true })).toBe(false);
    expect(shouldRenderRich(blk({ text: '' }), { enabled: true })).toBe(false);
    expect(shouldRenderRich(blk({ text: '   \n ' }), { enabled: true })).toBe(false);
    expect(shouldRenderRich(null, { enabled: true })).toBe(false);
    expect(shouldRenderRich(blk({ id: '' }), { enabled: true })).toBe(false);
  });

  it('shouldRenderRich: заголовки, списки, цитаты и callout поддерживаются', () => {
    for (const type of ['h1', 'h2', 'h3', 'bullets', 'ordered', 'todo', 'quote', 'callout'] as const) {
      expect(shouldRenderRich(blk({ type }), { enabled: true })).toBe(true);
    }
  });
});
