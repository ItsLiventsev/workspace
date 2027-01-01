import { describe, expect, it } from 'vitest';
import { createBlock, createPage, matchMarkdownShortcut, mergeBlocks, splitBlock } from './blocks';
import { canRedo, canUndo, createHistory, pushHistory, redo, undo } from './history';

describe('matchMarkdownShortcut', () => {
  it('recognises headings, lists, todo, quote, code and divider', () => {
    expect(matchMarkdownShortcut('# Заголовок')).toEqual({ type: 'h1', text: 'Заголовок' });
    expect(matchMarkdownShortcut('## Раздел')).toEqual({ type: 'h2', text: 'Раздел' });
    expect(matchMarkdownShortcut('### Пункт')).toEqual({ type: 'h3', text: 'Пункт' });
    expect(matchMarkdownShortcut('- пункт')).toEqual({ type: 'bullets', text: 'пункт' });
    expect(matchMarkdownShortcut('1. первый')).toEqual({ type: 'ordered', text: 'первый' });
    expect(matchMarkdownShortcut('[] задача')).toEqual({ type: 'todo', text: 'задача' });
    expect(matchMarkdownShortcut('> цитата')).toEqual({ type: 'quote', text: 'цитата' });
    expect(matchMarkdownShortcut('```')).toEqual({ type: 'code', text: '' });
    expect(matchMarkdownShortcut('---')).toEqual({ type: 'divider', text: '' });
  });

  it('returns null for ordinary text', () => {
    expect(matchMarkdownShortcut('просто текст')).toBeNull();
    expect(matchMarkdownShortcut('#безпробела')).toBeNull();
  });
});

describe('splitBlock', () => {
  it('splits text at the caret', () => {
    const block = { ...createBlock('p', 'привет мир'), id: 'b1' };
    const { left, right } = splitBlock(block, 7);
    expect(left.text).toBe('привет ');
    expect(right.text).toBe('мир');
    expect(left.id).toBe('b1');
    expect(right.id).not.toBe('b1');
  });

  it('clamps offsets and keeps list type for new block', () => {
    const block = createBlock('todo', 'задача');
    const { right } = splitBlock(block, 999);
    expect(right.text).toBe('');
    expect(right.type).toBe('todo');
    expect(right.checked).toBe(false);
  });

  it('keeps code language on both halves of a code block', () => {
    const block = { ...createBlock('code', 'const a = 1;\nconst b = 2;'), id: 'c1', language: 'js' };
    const { left, right } = splitBlock(block, 12);
    expect(left.language).toBe('js');
    expect(right.language).toBe('js');
    expect(left.text).toBe('const a = 1;');
    expect(right.text).toBe('\nconst b = 2;');
  });
});

describe('mergeBlocks', () => {
  it('glues texts together', () => {
    const prev = createBlock('p', 'начало');
    const cur = createBlock('p', ' и конец');
    expect(mergeBlocks(prev, cur).text).toBe('начало и конец');
  });
});

describe('history', () => {
  it('undoes and redoes snapshots', () => {
    let h = createHistory('a');
    h = pushHistory(h, 'b');
    h = pushHistory(h, 'c');
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);
    h = undo(h);
    expect(h.stack[h.index]).toBe('b');
    h = redo(h);
    expect(h.stack[h.index]).toBe('c');
  });

  it('drops the redo tail after a new change', () => {
    let h = createHistory('a');
    h = pushHistory(h, 'b');
    h = undo(h);
    h = pushHistory(h, 'x');
    expect(canRedo(h)).toBe(false);
    expect(h.stack).toEqual(['a', 'x']);
  });
});

describe('createPage', () => {
  it('starts with «Без названия» and one empty paragraph', () => {
    const page = createPage();
    expect(page.title).toBe('Без названия');
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0].type).toBe('p');
  });
});
