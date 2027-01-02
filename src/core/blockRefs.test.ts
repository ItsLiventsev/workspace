import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  BLOCK_REF_MAX_DEPTH,
  blockExcerpt,
  buildTransclusionTree,
  expandBlockRefs,
  extractBlockRefIds,
  findBlockById,
  flattenTransclusion,
  parseBlockRefs,
  renderBlockTransclusion,
  resolveBlockRef,
  resolveBlockRefs,
  transclusionText,
} from './blockRefs';

const mk = (id: string, title: string, blocks: Page['blocks']): Page => ({
  id,
  title,
  tags: [],
  blocks,
});

const p = (id: string, text: string, type: Page['blocks'][number]['type'] = 'p') => ({
  id,
  type,
  text,
});

describe('blockRefs: разбор ссылок', () => {
  it('parseBlockRefs находит ссылки, подписи и трансклюзии с позициями', () => {
    const text = 'См. ((b1)), ещё ((b2|подпись)) и !((b3)).';
    const refs = parseBlockRefs(text);
    expect(refs).toHaveLength(3);
    expect(refs[0]).toMatchObject({ id: 'b1', embed: false, raw: '((b1))' });
    expect(refs[1]).toMatchObject({ id: 'b2', alias: 'подпись', embed: false });
    expect(refs[2]).toMatchObject({ id: 'b3', embed: true, raw: '!((b3))' });
    expect(text.slice(refs[0].start, refs[0].end)).toBe('((b1))');
  });

  it('parseBlockRefs игнорирует пустые/незакрытые конструкции и многострочный текст', () => {
    expect(parseBlockRefs('(( )) (())')).toEqual([]);
    expect(parseBlockRefs('((b1')).toEqual([]);
    expect(parseBlockRefs('((a\nb))')).toEqual([]);
    expect(parseBlockRefs('обычный текст')).toEqual([]);
    // лишняя закрывающая скобка не мешает найти валидную ссылку внутри
    expect(parseBlockRefs('((b1)))').map((r) => r.id)).toEqual(['b1']);
  });

  it('extractBlockRefIds убирает дубли и умеет фильтровать трансклюзии', () => {
    const text = '((a)) !((b)) ((a)) !((b))';
    expect(extractBlockRefIds(text)).toEqual(['a', 'b']);
    expect(extractBlockRefIds(text, { includeEmbeds: false })).toEqual(['a']);
    expect(extractBlockRefIds(text, { embedsOnly: true })).toEqual(['b']);
  });
});

describe('blockRefs: резолв', () => {
  const pages: Page[] = [
    mk('p1', 'Первая', [p('b1', 'Текст первого'), p('b2', 'Второй блок')]),
    mk('p2', 'Вторая', [p('b3', 'Текст второй'), p('b1x', 'Другой б1')]),
  ];

  it('findBlockById находит блок и страницу, отсутствующий — null', () => {
    expect(findBlockById(pages, 'b3')?.page.id).toBe('p2');
    expect(findBlockById(pages, 'b3')?.block.text).toBe('Текст второй');
    expect(findBlockById(pages, 'нет')).toBeNull();
    expect(findBlockById(pages, '')).toBeNull();
  });

  it('findBlockById поддерживает уточнение pageKey#blockId и заголовок страницы', () => {
    expect(findBlockById(pages, 'p2#b3')?.block.id).toBe('b3');
    expect(findBlockById(pages, 'Вторая#b3')?.block.id).toBe('b3');
    expect(findBlockById(pages, 'p1#b3')).toBeNull();
  });

  it('resolveBlockRef и resolveBlockRefs помечают найденные и ненайденные', () => {
    const [ok, missing] = resolveBlockRefs('((b1)) ((zzz))', pages);
    expect(ok.resolved).toBe(true);
    expect(ok.block?.id).toBe('b1');
    expect(ok.page?.title).toBe('Первая');
    expect(missing.resolved).toBe(false);
    expect(missing.block).toBeUndefined();
    const direct = resolveBlockRef(parseBlockRefs('((b2))')[0], pages);
    expect(direct.resolved).toBe(true);
  });

  it('blockExcerpt сжимает пробелы и обрезает длинный текст', () => {
    expect(blockExcerpt(p('x', '  раз   два  '))).toBe('раз два');
    expect(blockExcerpt(p('x', 'абвгдеёжзийкл', 'divider'), 5)).toBe('абвг…');
    expect(blockExcerpt(p('x', '', 'divider'))).toBe('блок «divider»');
  });
});

describe('blockRefs: трансклюзия', () => {
  it('buildTransclusionTree строит дерево вложенных !((…))', () => {
    const pages = [
      mk('p1', 'Стр', [
        p('a', 'A'),
        p('b', 'B !((a))'),
        p('c', 'C !((b))'),
      ]),
    ];
    const tree = buildTransclusionTree('c', pages);
    expect(tree.blockId).toBe('c');
    expect(tree.children).toHaveLength(1);
    expect(tree.children[0].blockId).toBe('b');
    expect(tree.children[0].children[0].blockId).toBe('a');
    expect(flattenTransclusion(tree).map((n) => n.blockId)).toEqual(['c', 'b', 'a']);
    expect(transclusionText(tree)).toBe('C !((b))\n  B !((a))\n    A');
  });

  it('цикл A→B→A обрывается, самоцикл тоже', () => {
    const pages = [
      mk('p', 'П', [p('a', 'A !((b))'), p('b', 'B !((a))'), p('self', 'S !((self))')]),
    ];
    const tree = buildTransclusionTree('a', pages);
    expect(tree.children[0].blockId).toBe('b');
    expect(tree.children[0].children[0]).toMatchObject({ blockId: 'a', cycle: true });
    expect(tree.children[0].children[0].children).toEqual([]);
    expect(transclusionText(tree)).toContain('⟦цикл:');

    const self = buildTransclusionTree('self', pages);
    expect(self.children[0]).toMatchObject({ blockId: 'self', cycle: true });
  });

  it('ancestors защищает от цикла через внешний контекст', () => {
    const pages = [mk('p', 'П', [p('a', 'A'), p('b', 'B !((a))')])];
    const tree = buildTransclusionTree('b', pages, { ancestors: ['a'] });
    expect(tree.cycle).toBeUndefined();
    expect(tree.children[0]).toMatchObject({ blockId: 'a', cycle: true });
    expect(tree.children[0].children).toEqual([]);
    // если сам корень уже в цепочке предков — он сразу помечается циклом
    const rootCycle = buildTransclusionTree('a', pages, { ancestors: ['a'] });
    expect(rootCycle.cycle).toBe(true);
    expect(rootCycle.children).toEqual([]);
  });

  it('глубина ограничивается maxDepth и помечается truncated', () => {
    const pages = [
      mk('p', 'П', [p('1', '1 !((2))'), p('2', '2 !((3))'), p('3', '3 !((4))'), p('4', '4 !((5))'), p('5', '5')]),
    ];
    const tree = buildTransclusionTree('1', pages, { maxDepth: 2 });
    const flat = flattenTransclusion(tree);
    expect(flat.map((n) => n.blockId)).toEqual(['1', '2', '3']);
    expect(flat[2].truncated).toBe(true);
    // по умолчанию глубина — BLOCK_REF_MAX_DEPTH
    const def = flattenTransclusion(buildTransclusionTree('1', pages));
    expect(def.map((n) => n.blockId)).toEqual(['1', '2', '3', '4']);
    expect(BLOCK_REF_MAX_DEPTH).toBe(3);
  });

  it('отсутствующий блок и лимит узлов обрабатываются безопасно', () => {
    const pages = [mk('p', 'П', [p('a', 'A !((нет))'), p('b', 'B !((a))')])];
    const tree = buildTransclusionTree('b', pages);
    expect(tree.children[0].blockId).toBe('a');
    expect(tree.children[0].children[0]).toMatchObject({ blockId: 'нет', missing: true });
    expect(transclusionText(tree)).toContain('⟦блок не найден: нет⟧');

    const missing = buildTransclusionTree('zzz', pages);
    expect(missing.missing).toBe(true);
    expect(transclusionText(missing)).toContain('блок не найден: zzz');

    const limited = buildTransclusionTree('b', pages, { maxNodes: 2 });
    const limitedFlat = flattenTransclusion(limited);
    expect(limitedFlat.length).toBeLessThanOrEqual(2);
    expect(limitedFlat.some((n) => n.truncated)).toBe(true);
  });

  it('renderBlockTransclusion и expandBlockRefs подставляют текст', () => {
    const pages = [
      mk('p', 'П', [p('a', 'Целевой текст'), p('b', 'Ссылка ((a)) и !((a))')]),
    ];
    expect(renderBlockTransclusion('a', pages)).toBe('Целевой текст');
    expect(expandBlockRefs('См. ((a|тут))', pages)).toBe('См. тут');
    expect(expandBlockRefs('См. ((a))', pages)).toBe('См. Целевой текст');
    expect(expandBlockRefs('До !((a)) После', pages)).toBe('До Целевой текст После');
    expect(expandBlockRefs('((нет))', pages)).toBe('⟦блок не найден: нет⟧');
  });
});
