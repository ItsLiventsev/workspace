import { describe, expect, it } from 'vitest';
import {
  PAGE_EMOJIS,
  PAGE_GLYPHS,
  PAGE_ICON_COLORS,
  isPageGlyphIcon,
  makeGlyphIcon,
  parsePageIcon,
} from './pageIcons';
import { tr } from './i18n';

describe('pageIcons: наборы значений', () => {
  it('цвета иконок — уникальные шестнадцатеричные цвета', () => {
    expect(PAGE_ICON_COLORS.length).toBeGreaterThan(0);
    expect(new Set(PAGE_ICON_COLORS).size).toBe(PAGE_ICON_COLORS.length);
    for (const color of PAGE_ICON_COLORS) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('эмодзи уникальны и непусты', () => {
    expect(PAGE_EMOJIS.length).toBeGreaterThan(0);
    expect(new Set(PAGE_EMOJIS).size).toBe(PAGE_EMOJIS.length);
    for (const emoji of PAGE_EMOJIS) {
      expect(typeof emoji).toBe('string');
      expect(emoji.trim().length).toBeGreaterThan(0);
    }
  });

  it('глифы имеют уникальные имена и непустые подписи', () => {
    expect(PAGE_GLYPHS.length).toBeGreaterThan(0);
    const names = PAGE_GLYPHS.map((g) => g.name);
    expect(new Set(names).size).toBe(names.length);
    for (const glyph of PAGE_GLYPHS) {
      expect(glyph.name.trim().length).toBeGreaterThan(0);
      expect(typeof glyph.label).toBe('string');
      expect(glyph.label.trim().length).toBeGreaterThan(0);
    }
  });

  it('подпись глифа file совпадает с переводом строки-оригинала', () => {
    const fileGlyph = PAGE_GLYPHS.find((g) => g.name === 'file');
    expect(fileGlyph).toBeDefined();
    expect(fileGlyph?.label).toBe(tr('Заметка'));
  });

  it('каждый глиф сериализуется и разбирается без потерь', () => {
    for (const glyph of PAGE_GLYPHS) {
      const icon = makeGlyphIcon(glyph.name);
      expect(isPageGlyphIcon(icon)).toBe(true);
      expect(parsePageIcon(icon)).toEqual({ type: 'glyph', name: glyph.name });
    }
  });
});

describe('pageIcons: parsePageIcon', () => {
  it('пустое значение и пробелы дают none', () => {
    expect(parsePageIcon()).toEqual({ type: 'none' });
    expect(parsePageIcon(undefined)).toEqual({ type: 'none' });
    expect(parsePageIcon('')).toEqual({ type: 'none' });
    expect(parsePageIcon('   ')).toEqual({ type: 'none' });
  });

  it('строка ico:<имя> даёт встроенный глиф, пробелы обрезаются', () => {
    expect(parsePageIcon('ico:star')).toEqual({ type: 'glyph', name: 'star' });
    expect(parsePageIcon('  ico:file  ')).toEqual({ type: 'glyph', name: 'file' });
    expect(parsePageIcon('ico:')).toEqual({ type: 'glyph', name: '' });
  });

  it('любая другая строка трактуется как эмодзи с обрезкой пробелов', () => {
    expect(parsePageIcon('🦊')).toEqual({ type: 'emoji', emoji: '🦊' });
    expect(parsePageIcon('  🦊  ')).toEqual({ type: 'emoji', emoji: '🦊' });
    expect(parsePageIcon('some text')).toEqual({ type: 'emoji', emoji: 'some text' });
    expect(parsePageIcon('ICO:star')).toEqual({ type: 'emoji', emoji: 'ICO:star' });
    expect(parsePageIcon('icon')).toEqual({ type: 'emoji', emoji: 'icon' });
  });
});

describe('pageIcons: makeGlyphIcon и isPageGlyphIcon', () => {
  it('makeGlyphIcon формирует префикс ico:', () => {
    expect(makeGlyphIcon('star')).toBe('ico:star');
    expect(makeGlyphIcon('file')).toBe('ico:file');
  });

  it('isPageGlyphIcon распознаёт префикс ico: с пробелами и отвергает остальное', () => {
    expect(isPageGlyphIcon('ico:star')).toBe(true);
    expect(isPageGlyphIcon('  ico:star')).toBe(true);
    expect(isPageGlyphIcon(makeGlyphIcon('file'))).toBe(true);

    expect(isPageGlyphIcon(undefined)).toBe(false);
    expect(isPageGlyphIcon('')).toBe(false);
    expect(isPageGlyphIcon('   ')).toBe(false);
    expect(isPageGlyphIcon('🦊')).toBe(false);
    expect(isPageGlyphIcon('ICO:star')).toBe(false);
    expect(isPageGlyphIcon('icon:star')).toBe(false);
    expect(isPageGlyphIcon(null as unknown as string)).toBe(false);
  });
});
