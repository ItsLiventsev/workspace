import { describe, expect, it } from 'vitest';
import {
  EMPTY_SELECTION,
  collapseSelected,
  copySelected,
  cutSelected,
  deleteSelected,
  expandSelected,
  handleBackspace,
  handleEnter,
  hiddenByCollapsed,
  isCollapsed,
  isSelected,
  mergeWithPrevious,
  moveSelected,
  normalizeSelection,
  pasteBlocks,
  selectAll,
  selectRange,
  selectSingle,
  selectedBlocks,
  selectedIndices,
  splitAt,
  toggleCollapsed,
  toggleSelect,
  turnInto,
} from './blockselection';
import type { Block, BlockType } from './types';

const b = (id: string, text: string, type: BlockType = 'p', extra: Partial<Block> = {}): Block => ({
  id,
  type,
  text,
  ...extra,
});

const ids = (blocks: Block[]): string[] => blocks.map((x) => x.id);
const pair = (blocks: Block[]): [string, string][] =>
  blocks.map((x) => [x.type, x.text]);
const sel = (list: string[], anchor: string | null = list[0] ?? null) => ({ ids: list, anchor });

describe('blockselection: выделение', () => {
  const blocks = [b('a', 'A'), b('b', 'B'), b('c', 'C'), b('d', 'D')];

  it('selectSingle выбирает существующий блок и пусто для несуществующего', () => {
    expect(selectSingle(blocks, 'b')).toEqual({ ids: ['b'], anchor: 'b' });
    expect(selectSingle(blocks, 'zzz')).toEqual(EMPTY_SELECTION);
  });

  it('selectRange выделяет диапазон в обе стороны', () => {
    expect(selectRange(blocks, 'a', 'c')).toEqual({ ids: ['a', 'b', 'c'], anchor: 'a' });
    expect(selectRange(blocks, 'd', 'b')).toEqual({ ids: ['b', 'c', 'd'], anchor: 'd' });
    expect(selectRange(blocks, 'b', 'b')).toEqual({ ids: ['b'], anchor: 'b' });
  });

  it('selectRange с отсутствующим якорем/целью деградирует до одного блока', () => {
    expect(selectRange(blocks, 'x', 'c')).toEqual({ ids: ['c'], anchor: 'c' });
    expect(selectRange(blocks, 'b', 'x')).toEqual({ ids: ['b'], anchor: 'b' });
    expect(selectRange(blocks, 'x', 'y')).toEqual(EMPTY_SELECTION);
  });

  it('toggleSelect добавляет и убирает блок, сохраняя порядок страницы', () => {
    let s = toggleSelect(blocks, EMPTY_SELECTION, 'c');
    expect(s).toEqual({ ids: ['c'], anchor: 'c' });
    s = toggleSelect(blocks, s, 'a');
    expect(s).toEqual({ ids: ['a', 'c'], anchor: 'c' });
    s = toggleSelect(blocks, s, 'c');
    expect(s).toEqual({ ids: ['a'], anchor: null });
    expect(toggleSelect(blocks, s, 'нет')).toEqual(s);
  });

  it('selectAll и пустая страница', () => {
    expect(selectAll(blocks)).toEqual({ ids: ['a', 'b', 'c', 'd'], anchor: 'a' });
    expect(selectAll([])).toEqual(EMPTY_SELECTION);
  });

  it('normalizeSelection убирает пропавшие id и сортирует по странице', () => {
    expect(normalizeSelection(blocks, { ids: ['d', 'x', 'b'], anchor: 'x' })).toEqual({
      ids: ['b', 'd'],
      anchor: null,
    });
    expect(normalizeSelection(blocks, { ids: ['c', 'a'], anchor: 'a' })).toEqual({
      ids: ['a', 'c'],
      anchor: 'a',
    });
  });

  it('selectedIndices / selectedBlocks / isSelected', () => {
    const s = sel(['c', 'a']);
    expect(selectedIndices(blocks, s)).toEqual([0, 2]);
    expect(ids(selectedBlocks(blocks, s))).toEqual(['a', 'c']);
    expect(isSelected(s, 'a')).toBe(true);
    expect(isSelected(s, 'b')).toBe(false);
  });
});

describe('blockselection: копирование, вырезание, удаление, вставка', () => {
  const blocks = [b('a', 'A'), b('b', 'B'), b('c', 'C'), b('d', 'D')];

  it('copySelected копирует только выбранные блоки в порядке страницы', () => {
    const copied = copySelected(blocks, sel(['c', 'a']));
    expect(ids(copied)).toEqual(['a', 'c']);
    expect(copied[0]).not.toBe(blocks[0]);
    expect(copied[0]).toEqual(blocks[0]);
    // Исходные блоки не изменены.
    expect(ids(blocks)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('deleteSelected удаляет выбранные блоки и ставит курсор на ближайший оставшийся', () => {
    const res = deleteSelected(blocks, sel(['b', 'c']));
    expect(ids(res.blocks)).toEqual(['a', 'd']);
    expect(res.selection).toEqual(EMPTY_SELECTION);
    expect(res.caret).toEqual({ blockId: 'd', offset: 0 });
    // Исходный массив не мутирован.
    expect(ids(blocks)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('deleteSelected всего списка оставляет один пустой абзац', () => {
    const res = deleteSelected([b('a', 'A'), b('b', 'B')], sel(['a', 'b']));
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]).toMatchObject({ type: 'p', text: '' });
    expect(res.blocks[0].id).toBeTruthy();
    expect(res.caret).toEqual({ blockId: res.blocks[0].id, offset: 0 });
  });

  it('deleteSelected без выделения возвращает тот же массив', () => {
    const res = deleteSelected(blocks, EMPTY_SELECTION);
    expect(res.blocks).toBe(blocks);
  });

  it('cutSelected возвращает копию и новый массив', () => {
    const res = cutSelected(blocks, sel(['b', 'd']));
    expect(ids(res.copied)).toEqual(['b', 'd']);
    expect(ids(res.blocks)).toEqual(['a', 'c']);
    expect(res.copied[0]).not.toBe(blocks[1]);
    expect(ids(blocks)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('cutSelected без выделения — пустая копия и тот же массив', () => {
    const res = cutSelected(blocks, EMPTY_SELECTION);
    expect(res.copied).toEqual([]);
    expect(res.blocks).toBe(blocks);
  });

  it('pasteBlocks вставляет в конец с новыми id и выделяет вставленные', () => {
    const incoming = [b('x', 'X'), b('y', 'Y')];
    const res = pasteBlocks(blocks, incoming);
    expect(ids(res.blocks.slice(0, 4))).toEqual(['a', 'b', 'c', 'd']);
    const pasted = res.blocks.slice(4);
    expect(pasted).toHaveLength(2);
    expect(ids(pasted)).not.toEqual(['x', 'y']);
    expect(pasted.map((p) => p.text)).toEqual(['X', 'Y']);
    expect(res.selection).toEqual({ ids: ids(pasted), anchor: pasted[0].id });
    expect(res.caret).toEqual({ blockId: pasted[1].id, offset: 1 });
  });

  it('pasteBlocks вставляет после afterId и по индексу (с ограничением)', () => {
    const incoming = [b('x', 'X')];
    const after = pasteBlocks(blocks, incoming, { afterId: 'b' });
    expect(after.blocks.map((x) => x.text).slice(0, 4)).toEqual(['A', 'B', 'X', 'C']);
    const afterMissing = pasteBlocks(blocks, incoming, { afterId: 'нет' });
    expect(afterMissing.blocks[afterMissing.blocks.length - 1].text).toBe('X');

    const byIndex = pasteBlocks(blocks, incoming, { index: 0 });
    expect(byIndex.blocks[0].text).toBe('X');
    const clamp = pasteBlocks(blocks, incoming, { index: 999 });
    expect(clamp.blocks[clamp.blocks.length - 1].text).toBe('X');
  });

  it('pasteBlocks: regenerateIds=false и select=false', () => {
    const incoming = [b('x', 'X')];
    const keep = pasteBlocks(blocks, incoming, { index: 1, regenerateIds: false, select: false });
    expect(keep.blocks[1].id).toBe('x');
    expect(keep.selection).toEqual(EMPTY_SELECTION);
  });

  it('pasteBlocks с пустым incoming не меняет блоки', () => {
    const res = pasteBlocks(blocks, []);
    expect(res.blocks).toBe(blocks);
  });
});

describe('blockselection: перемещение и преобразование', () => {
  const blocks = [b('a', 'A'), b('b', 'B'), b('c', 'C'), b('d', 'D')];

  it('moveSelected двигает один блок вверх и вниз', () => {
    const up = moveSelected(blocks, sel(['c']), 'up');
    expect(ids(up.blocks)).toEqual(['a', 'c', 'b', 'd']);
    expect(up.selection.ids).toEqual(['c']);

    const down = moveSelected(blocks, sel(['b']), 'down');
    expect(ids(down.blocks)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('moveSelected двигает группу связанных блоков как единое целое', () => {
    const up = moveSelected(blocks, sel(['b', 'c']), 'up');
    expect(ids(up.blocks)).toEqual(['b', 'c', 'a', 'd']);
    const down = moveSelected(blocks, sel(['b', 'c']), 'down');
    expect(ids(down.blocks)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('moveSelected двигает несвязанные выбранные блоки каждый на шаг', () => {
    const up = moveSelected(blocks, sel(['b', 'd']), 'up');
    expect(ids(up.blocks)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('moveSelected на краю не меняет массив', () => {
    const up = moveSelected(blocks, sel(['a']), 'up');
    expect(up.blocks).toBe(blocks);
    const down = moveSelected(blocks, sel(['d']), 'down');
    expect(down.blocks).toBe(blocks);
    expect(moveSelected(blocks, EMPTY_SELECTION, 'up').blocks).toBe(blocks);
  });

  it('turnInto преобразует выбранные блоки и чистит поля типа', () => {
    const src = [
      b('a', 'A'),
      b('b', 'B', 'todo', { checked: true }),
      b('c', 'C', 'code', { language: 'js' }),
    ];
    const toH1 = turnInto(src, sel(['a', 'b']), 'h1');
    expect(pair(toH1.blocks)).toEqual([
      ['h1', 'A'],
      ['h1', 'B'],
      ['code', 'C'],
    ]);
    expect(toH1.blocks[1].checked).toBeUndefined();
    expect(toH1.selection.ids).toEqual(['a', 'b']);

    const toTodo = turnInto(src, sel(['a']), 'todo');
    expect(toTodo.blocks[0].checked).toBe(false);
    const toTodoChecked = turnInto(src, sel(['a']), 'todo', { checked: true });
    expect(toTodoChecked.blocks[0].checked).toBe(true);

    const fromCode = turnInto(src, sel(['c']), 'p');
    expect(fromCode.blocks[2].language).toBeUndefined();
    expect(fromCode.blocks[2].type).toBe('p');
  });

  it('turnInto без выделения возвращает исходный массив', () => {
    expect(turnInto(blocks, EMPTY_SELECTION, 'h2').blocks).toBe(blocks);
  });
});

describe('blockselection: свернуть/развернуть', () => {
  it('toggleCollapsed, collapseSelected, expandSelected, isCollapsed', () => {
    let c = toggleCollapsed(new Set<string>(), 'a');
    expect(isCollapsed(c, 'a')).toBe(true);
    c = toggleCollapsed(c, 'a');
    expect(isCollapsed(c, 'a')).toBe(false);

    const collapsed = collapseSelected(new Set<string>(), sel(['a', 'b']));
    expect([...collapsed].sort()).toEqual(['a', 'b']);
    const also = collapseSelected(collapsed, ['c']);
    expect([...also].sort()).toEqual(['a', 'b', 'c']);
    // Исходное множество не мутировано.
    expect([...collapsed].sort()).toEqual(['a', 'b']);

    const expanded = expandSelected(also, sel(['a', 'c']));
    expect([...expanded]).toEqual(['b']);
  });

  it('hiddenByCollapsed скрывает блоки под свёрнутым заголовком до следующего того же уровня', () => {
    const blocks = [
      b('h1', 'Заголовок 1', 'h1'),
      b('p1', 'текст'),
      b('h2', 'Подзаголовок', 'h2'),
      b('p2', 'ещё текст'),
      b('h1b', 'Следующий', 'h1'),
      b('p3', 'видим'),
    ];
    expect([...hiddenByCollapsed(blocks, new Set(['h1']))].sort()).toEqual(['h2', 'p1', 'p2']);
    expect([...hiddenByCollapsed(blocks, new Set(['h2']))].sort()).toEqual(['p2']);
    expect(hiddenByCollapsed(blocks, new Set()).size).toBe(0);
    // Свёрнутый вложенный h2 не должен «открывать» секцию h1 раньше времени.
    expect(
      [...hiddenByCollapsed(blocks, new Set(['h1', 'h2']))].sort(),
    ).toEqual(['h2', 'p1', 'p2']);
  });
});

describe('blockselection: склеить и разделить', () => {
  const blocks = [b('a', 'Привет '), b('b', 'мир'), b('c', '!')];

  it('mergeWithPrevious склеивает с предыдущим и ставит курсор в место стыка', () => {
    const res = mergeWithPrevious(blocks, 'b');
    expect(res.blocks.map((x) => [x.id, x.text, x.type])).toEqual([
      ['a', 'Привет мир', 'p'],
      ['c', '!', 'p'],
    ]);
    expect(res.selection).toEqual({ ids: ['a'], anchor: 'a' });
    expect(res.caret).toEqual({ blockId: 'a', offset: 7 });
    expect(blocks[0].text).toBe('Привет ');
  });

  it('mergeWithPrevious для первого или отсутствующего блока ничего не меняет', () => {
    const first = mergeWithPrevious(blocks, 'a');
    expect(first.blocks).toBe(blocks);
    expect(first.caret).toEqual({ blockId: 'a', offset: 0 });
    const missing = mergeWithPrevious(blocks, 'нет');
    expect(missing.blocks).toBe(blocks);
  });

  it('splitAt делит текст по смещению, сохраняя отступ и тип', () => {
    const res = splitAt([b('a', 'Привет мир', 'bullets', { indent: 2 })], 'a', 7);
    expect(res.blocks).toHaveLength(2);
    expect(res.blocks[0]).toMatchObject({ id: 'a', type: 'bullets', text: 'Привет ', indent: 2 });
    expect(res.blocks[1]).toMatchObject({ type: 'bullets', text: 'мир', indent: 2 });
    expect(res.blocks[1].id).not.toBe('a');
    expect(res.selection.ids).toEqual([res.blocks[1].id]);
    expect(res.caret).toEqual({ blockId: res.blocks[1].id, offset: 0 });
  });

  it('splitAt: чек-лист справа неотмечен, код наследует язык, смещение ограничивается', () => {
    const todo = splitAt([b('t', 'купить хлеб', 'todo', { checked: true })], 't', 7);
    expect(todo.blocks[0]).toMatchObject({ type: 'todo', text: 'купить ', checked: true });
    expect(todo.blocks[1]).toMatchObject({ type: 'todo', text: 'хлеб', checked: false });

    const code = splitAt([b('c', 'ab', 'code', { language: 'ts' })], 'c', 99);
    expect(code.blocks[0].text).toBe('ab');
    expect(code.blocks[1]).toMatchObject({ type: 'code', text: '', language: 'ts' });

    const clamped = splitAt([b('x', 'abc')], 'x', -5);
    expect(clamped.blocks[0].text).toBe('');
    expect(clamped.blocks[1].text).toBe('abc');
  });

  it('splitAt с отсутствующим id возвращает исходный массив', () => {
    expect(splitAt(blocks, 'нет', 0).blocks).toBe(blocks);
  });
});

describe('blockselection: умный Enter', () => {
  it('продолжает маркированный список и чек-лист', () => {
    const bullets = handleEnter([b('a', 'один', 'bullets')], 'a', 2);
    expect(bullets.handled).toBe(true);
    expect(pair(bullets.blocks)).toEqual([
      ['bullets', 'од'],
      ['bullets', 'ин'],
    ]);
    expect(bullets.selection.ids).toEqual([bullets.blocks[1].id]);
    expect(bullets.caret).toEqual({ blockId: bullets.blocks[1].id, offset: 0 });

    const todo = handleEnter([b('t', 'дело', 'todo', { checked: true, indent: 1 })], 't', 4);
    expect(todo.blocks[1]).toMatchObject({
      type: 'todo',
      text: '',
      checked: false,
      indent: 1,
    });
  });

  it('продолжает нумерованный список', () => {
    const res = handleEnter([b('o', 'первый', 'ordered')], 'o', 99);
    expect(res.blocks[0].type).toBe('ordered');
    expect(res.blocks[1].type).toBe('ordered');
    expect(res.blocks[0].text).toBe('первый');
    expect(res.blocks[1].text).toBe('');
  });

  it('Enter на пустом пункте списка выходит из списка; с отступом — уменьшает отступ', () => {
    const exit = handleEnter([b('a', '', 'bullets', { indent: 0 })], 'a', 0);
    expect(exit.blocks).toHaveLength(1);
    expect(exit.blocks[0]).toMatchObject({ id: 'a', type: 'p', text: '' });
    expect(exit.blocks[0].checked).toBeUndefined();
    expect(exit.blocks[0].indent).toBeUndefined();

    const outdent = handleEnter([b('t', '  ', 'todo', { checked: true, indent: 2 })], 't', 0);
    expect(outdent.blocks).toHaveLength(1);
    expect(outdent.blocks[0]).toMatchObject({ type: 'todo', indent: 1, checked: true });

    const emptyTodo = handleEnter([b('t', '', 'todo')], 't', 0);
    expect(emptyTodo.blocks[0]).toMatchObject({ type: 'p', text: '' });
  });

  it('Enter в заголовке создаёт справа обычный абзац', () => {
    const res = handleEnter([b('h', 'Заголовок', 'h1')], 'h', 9);
    expect(pair(res.blocks)).toEqual([
      ['h1', 'Заголовок'],
      ['p', ''],
    ]);
    expect(res.blocks[0].id).toBe('h');
  });

  it('Enter в коде вставляет перевод строки с текущим отступом', () => {
    const res = handleEnter([b('c', '  foo', 'code', { language: 'js' })], 'c', 5);
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0].text).toBe('  foo\n  ');
    expect(res.caret).toEqual({ blockId: 'c', offset: 8 });

    const mid = handleEnter([b('c', 'a\n  bc', 'code')], 'c', 4);
    expect(mid.blocks[0].text).toBe('a\n  \n  bc');
    expect(mid.caret).toEqual({ blockId: 'c', offset: 7 });
  });

  it('Enter в атомарном блоке вставляет пустой абзац после него', () => {
    const res = handleEnter([b('d', '', 'divider'), b('p', 'дальше')], 'd', 0);
    expect(res.blocks.map((x) => x.type)).toEqual(['divider', 'p', 'p']);
    expect(res.blocks[1].text).toBe('');
    expect(res.blocks[1].id).not.toBe('p');
    expect(res.blocks[2].id).toBe('p');
    expect(res.selection.ids).toEqual([res.blocks[1].id]);
  });

  it('Enter в обычном абзаце делит его и обрабатывает неизвестный id', () => {
    const res = handleEnter([b('a', 'привет')], 'a', 3);
    expect(pair(res.blocks)).toEqual([
      ['p', 'при'],
      ['p', 'вет'],
    ]);
    const missing = handleEnter([b('a', 'x')], 'нет', 0);
    expect(missing.handled).toBe(false);
  });
});

describe('blockselection: умный Backspace', () => {
  it('не в начале блока — handled: false, массив не меняется', () => {
    const blocks = [b('a', 'abc')];
    const res = handleBackspace(blocks, 'a', 2);
    expect(res.handled).toBe(false);
    expect(res.blocks).toBe(blocks);
  });

  it('в начале блока с отступом уменьшает отступ', () => {
    const res = handleBackspace([b('a', 'x', 'bullets', { indent: 2 })], 'a', 0);
    expect(res.handled).toBe(true);
    expect(res.blocks[0]).toMatchObject({ type: 'bullets', indent: 1, text: 'x' });
  });

  it('в начале списка/чек-листа превращает его в абзац', () => {
    const res = handleBackspace([b('a', 'дело', 'todo', { checked: true })], 'a', 0);
    expect(res.blocks[0]).toMatchObject({ type: 'p', text: 'дело' });
    expect(res.blocks[0].checked).toBeUndefined();
    expect(res.blocks[0].indent).toBeUndefined();
  });

  it('склеивает с предыдущим блоком и ставит курсор на стык', () => {
    const res = handleBackspace([b('a', 'привет '), b('b', 'мир')], 'b', 0);
    expect(res.handled).toBe(true);
    expect(pair(res.blocks)).toEqual([['p', 'привет мир']]);
    expect(res.caret).toEqual({ blockId: 'a', offset: 7 });
    expect(res.selection.ids).toEqual(['a']);
  });

  it('атомарный блок в начале удаляется, курсор на предыдущем', () => {
    const res = handleBackspace([b('a', 'текст'), b('img', '', 'image', { src: 'x.png' })], 'img', 0);
    expect(res.handled).toBe(true);
    expect(ids(res.blocks)).toEqual(['a']);
    expect(res.selection.ids).toEqual(['a']);
    expect(res.caret).toEqual({ blockId: 'a', offset: 5 });
  });

  it('в первом блоке ничего не делает, но помечает handled', () => {
    const blocks = [b('a', 'abc')];
    const res = handleBackspace(blocks, 'a', 0);
    expect(res.handled).toBe(true);
    expect(res.blocks).toBe(blocks);
    expect(res.caret).toEqual({ blockId: 'a', offset: 0 });
  });

  it('неизвестный id — handled: false', () => {
    const blocks = [b('a', 'abc')];
    expect(handleBackspace(blocks, 'нет', 0).handled).toBe(false);
  });
});
