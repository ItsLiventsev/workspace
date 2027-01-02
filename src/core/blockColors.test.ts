import { describe, expect, it } from 'vitest';
import {
  BLOCK_BG_PRESETS,
  BLOCK_TEXT_PRESETS,
  blockColorStyle,
  normalizeBlockColor,
  withBlockColors,
} from './blockColors';
import { parsePage, serializePage } from './md';

describe('blockColors', () => {
  it('normalizeBlockColor принимает только hex и приводит к нижнему регистру', () => {
    expect(normalizeBlockColor('#FEF08A66')).toBe('#fef08a66');
    expect(normalizeBlockColor(' #abc ')).toBe('#abc');
    expect(normalizeBlockColor('red')).toBeUndefined();
    expect(normalizeBlockColor('javascript:alert(1)')).toBeUndefined();
    expect(normalizeBlockColor('')).toBeUndefined();
    expect(normalizeBlockColor(null)).toBeUndefined();
  });

  it('blockColorStyle отдаёт только валидные поля', () => {
    expect(blockColorStyle({ bg: '#fef08a66', color: 'bad' })).toEqual({
      background: '#fef08a66',
    });
    expect(blockColorStyle({ color: '#b45309' })).toEqual({ color: '#b45309' });
    expect(blockColorStyle({})).toEqual({});
  });

  it('withBlockColors устанавливает и сбрасывает фон и цвет', () => {
    const b: { id: string; type: 'p'; text: string; bg?: string; color?: string } = {
      id: 'a',
      type: 'p',
      text: 'x',
    };
    const styled = withBlockColors(b, '#fef08a66', '#b45309');
    expect(styled).toMatchObject({ bg: '#fef08a66', color: '#b45309' });
    expect(b).not.toHaveProperty('bg');
    const cleared = withBlockColors(styled, undefined, undefined);
    expect(cleared.bg).toBeUndefined();
    expect(cleared.color).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(cleared, 'bg')).toBe(false);
  });

  it('пресеты содержат валидные hex-цвета', () => {
    for (const p of [...BLOCK_BG_PRESETS, ...BLOCK_TEXT_PRESETS]) {
      expect(normalizeBlockColor(p.hex)).toBe(p.hex);
    }
  });

  it('фон и цвет блока сохраняются в markdown и читаются обратно', () => {
    const page = {
      id: 'p1',
      title: 'Цвет',
      tags: [],
      blocks: [
        { id: 'a', type: 'h2' as const, text: 'Заголовок', bg: '#fef08a66', color: '#b45309' },
        { id: 'b', type: 'p' as const, text: 'Обычный абзац' },
        { id: 'c', type: 'table' as const, text: '| a | b |\n| --- | --- |\n| 1 | 2 |', bg: '#bbf7d066' },
      ],
    };
    const md = serializePage(page);
    expect(md).toContain('itsnotes-style');
    const parsed = parsePage(md, 'p1');
    expect(parsed.blocks[0]).toMatchObject({ type: 'h2', text: 'Заголовок', bg: '#fef08a66', color: '#b45309' });
    expect(parsed.blocks[1].bg).toBeUndefined();
    expect(parsed.blocks[2]).toMatchObject({ type: 'table', bg: '#bbf7d066' });
  });
});
