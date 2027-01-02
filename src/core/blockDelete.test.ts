import { describe, expect, it } from 'vitest';
import { handleBackspace } from './blockselection';
import type { Block, BlockType } from './types';

const b = (id: string, text: string, type: BlockType = 'p', extra: Partial<Block> = {}): Block => ({
  id,
  type,
  text,
  ...extra,
});

const ids = (blocks: Block[]) => blocks.map((x) => x.id);

describe('handleBackspace: удаление блоков из меню с переходом курсора', () => {
  it('пустой заголовок удаляется, курсор переходит в конец предыдущего абзаца', () => {
    const blocks = [b('a', 'Вступление'), b('h', '', 'h2')];
    const res = handleBackspace(blocks, 'h', 0);
    expect(res.handled).toBe(true);
    expect(ids(res.blocks)).toEqual(['a']);
    expect(res.caret).toEqual({ blockId: 'a', offset: 'Вступление'.length });
    expect(res.selection.ids).toEqual(['a']);
  });

  it('таблица после абзаца удаляется по Backspace, курсор в конце абзаца', () => {
    const blocks = [b('a', 'Текст'), b('t', '| a | b |\n| --- | --- |\n| 1 | 2 |', 'table')];
    const res = handleBackspace(blocks, 't', 0);
    expect(res.handled).toBe(true);
    expect(ids(res.blocks)).toEqual(['a']);
    expect(res.caret).toEqual({ blockId: 'a', offset: 5 });
  });

  it('Backspace в начале абзаца после блока-виджета удаляет виджет, курсор остаётся здесь', () => {
    const blocks = [b('a', 'Текст'), b('t', '| a |', 'table'), b('z', 'После таблицы')];
    const res = handleBackspace(blocks, 'z', 0);
    expect(res.handled).toBe(true);
    expect(ids(res.blocks)).toEqual(['a', 'z']);
    expect(res.caret).toEqual({ blockId: 'z', offset: 0 });
  });

  it('удаление виджета пропускает другие виджеты и ставит курсор в предыдущий текстовый блок', () => {
    const blocks = [
      b('a', 'Начало'),
      b('t', '| a |', 'table'),
      b('h', '', 'h2'),
    ];
    const res = handleBackspace(blocks, 'h', 0);
    expect(res.handled).toBe(true);
    expect(ids(res.blocks)).toEqual(['a', 't']);
    expect(res.caret).toEqual({ blockId: 'a', offset: 'Начало'.length });
  });

  it('пустой блок заметки (callout) удаляется с переходом курсора назад', () => {
    const blocks = [b('a', 'Текст'), b('c', '', 'callout')];
    const res = handleBackspace(blocks, 'c', 0);
    expect(res.handled).toBe(true);
    expect(ids(res.blocks)).toEqual(['a']);
    expect(res.caret).toEqual({ blockId: 'a', offset: 5 });
  });

  it('единственный блок-виджет заменяется пустым абзацем с курсором', () => {
    const res = handleBackspace([b('d', '', 'divider')], 'd', 0);
    expect(res.handled).toBe(true);
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]).toMatchObject({ type: 'p', text: '' });
    expect(res.caret).toEqual({ blockId: res.blocks[0].id, offset: 0 });
  });

  it('неразрывный текст по-прежнему склеивается с предыдущим блоком', () => {
    const res = handleBackspace([b('a', 'привет '), b('b', 'мир')], 'b', 0);
    expect(res.handled).toBe(true);
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0].text).toBe('привет мир');
    expect(res.caret).toEqual({ blockId: 'a', offset: 7 });
  });
});
