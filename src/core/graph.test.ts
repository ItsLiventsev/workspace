import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  buildGraph,
  clustersByTag,
  filterGraph,
  findPath,
  fitToBox,
  graphBounds,
  layoutGraph,
  neighborsOf,
} from './graph';

/** Страница с блоками-абзацами для тестов. */
const mkPage = (
  id: string,
  title: string,
  texts: string[],
  opts: {
    tags?: string[];
    kind?: 'board';
    fileName?: string;
    edited?: string;
  } = {},
): Page => ({
  id,
  fileName: opts.fileName ?? id,
  title,
  tags: opts.tags ?? [],
  blocks: texts.map((text, i) => ({ id: `${id}-b${i}`, type: 'p', text })),
  ...(opts.kind ? { kind: opts.kind } : {}),
  ...(opts.edited ? { edited: opts.edited } : {}),
});

/** Базовый набор страниц для большинства тестов графа. */
const makePages = (): Page[] => [
  mkPage('alpha', 'Альфа', ['Ссылка на [[Бета]] и тег #работа'], {
    tags: ['проект'],
  }),
  mkPage('beta', 'Бета', ['Встраивание ![[Гамма]]', 'Обратно на [[Альфа]]'], {
    tags: ['проект'],
  }),
  mkPage('gamma', 'Гамма', ['Без ссылок', 'Секретное слово: квазар']),
  mkPage(
    'delta',
    'Дельта',
    [
      'Самоссылка [[Дельта]] и несуществующая [[Нет такой]]',
      'Повтор [[Бета]] [[Бета]]',
    ],
    { tags: ['проект', 'архив'] },
  ),
];

describe('buildGraph: узлы и рёбра', () => {
  it('создаёт узлы страниц и узлы тегов с id, key, title, tags, kind', () => {
    const pages = makePages();
    const graph = buildGraph(pages);

    expect(graph.nodes.map((n) => n.id)).toEqual([
      'alpha',
      'beta',
      'gamma',
      'delta',
      'tag:проект',
      'tag:работа',
      'tag:архив',
    ]);
    expect(graph.stats.nodeCount).toBe(7);
    expect(graph.stats.pageCount).toBe(4);
    expect(graph.stats.tagCount).toBe(3);

    const alpha = graph.byId['alpha'];
    expect(alpha.title).toBe('Альфа');
    expect(alpha.key).toBe('alpha');
    expect(alpha.kind).toBe('page');
    expect(alpha.tags).toEqual(['проект', 'работа']);
    expect(alpha.page).toBe(pages[0]);

    const tag = graph.byId['tag:работа'];
    expect(tag.kind).toBe('tag');
    expect(tag.title).toBe('#работа');
    expect(tag.key).toBe('tag:работа');
  });

  it('поддерживает kind: board и key из fileName', () => {
    const pages = [
      mkPage('p1', 'Доска', [], { kind: 'board', fileName: 'Доска.md' }),
    ];
    const graph = buildGraph(pages);
    const node = graph.byId['p1'];
    expect(node.kind).toBe('board');
    expect(node.key).toBe('Доска.md');
    expect(node.tags).toEqual([]);
  });

  it('строит link, embed, backlink и tag рёбра с нормализацией дублей', () => {
    const graph = buildGraph(makePages());
    // alpha ↔ beta: взаимные ссылки → в обе стороны link, без backlink.
    const ab = graph.edges.find((e) => e.source === 'alpha' && e.target === 'beta');
    const ba = graph.edges.find((e) => e.source === 'beta' && e.target === 'alpha');
    expect(ab?.kind).toBe('link');
    expect(ab?.weight).toBe(1);
    expect(ba?.kind).toBe('link');

    // beta встраивает gamma → embed + обратная ссылка gamma → beta.
    const bg = graph.edges.find((e) => e.source === 'beta' && e.target === 'gamma');
    const gb = graph.edges.find((e) => e.source === 'gamma' && e.target === 'beta');
    expect(bg?.kind).toBe('embed');
    expect(bg?.weight).toBe(2);
    expect(gb?.kind).toBe('backlink');

    // delta → beta: link (повтор [[Бета]] даёт одно ребро) + backlink beta → delta.
    expect(
      graph.edges.filter((e) => e.source === 'delta' && e.target === 'beta'),
    ).toHaveLength(1);
    const db = graph.edges.find((e) => e.source === 'delta' && e.target === 'beta');
    const bd = graph.edges.find((e) => e.source === 'beta' && e.target === 'delta');
    expect(db?.kind).toBe('link');
    expect(bd?.kind).toBe('backlink');

    // Петли и ссылки на несуществующие страницы отброшены.
    expect(graph.edges.some((e) => e.source === e.target)).toBe(false);
    expect(graph.byId['missing']).toBeUndefined();

    // Рёбра тегов.
    const tagEdges = graph.edges.filter((e) => e.kind === 'tag');
    expect(tagEdges).toHaveLength(5);
    expect(tagEdges.map((e) => `${e.source}->${e.target}`).sort()).toEqual([
      'alpha->tag:проект',
      'alpha->tag:работа',
      'beta->tag:проект',
      'delta->tag:архив',
      'delta->tag:проект',
    ]);
  });

  it('встраивание не дублируется ссылкой link (приоритет embed)', () => {
    const pages = [
      mkPage('a', 'A', ['Текст ![[B]] и ещё [[B]]']),
      mkPage('b', 'B', ['Тело']),
    ];
    const graph = buildGraph(pages);
    const forward = graph.edges.filter((e) => e.source === 'a' && e.target === 'b');
    expect(forward).toHaveLength(1);
    expect(forward[0].kind).toBe('embed');
    const reverse = graph.edges.filter((e) => e.source === 'b' && e.target === 'a');
    expect(reverse).toHaveLength(1);
    expect(reverse[0].kind).toBe('backlink');
  });

  it('разрешает ссылки без учёта регистра заголовка', () => {
    const pages = [mkPage('a', 'Альфа', ['[[бета]]']), mkPage('b', 'Бета', [])];
    const graph = buildGraph(pages);
    expect(graph.edges.some((e) => e.source === 'a' && e.target === 'b' && e.kind === 'link')).toBe(
      true,
    );
  });

  it('корректно обрабатывает пустой, null-подобный и некорректный вход', () => {
    const empty = buildGraph([]);
    expect(empty.nodes).toEqual([]);
    expect(empty.edges).toEqual([]);
    expect(empty.stats).toEqual({
      nodeCount: 0,
      pageCount: 0,
      tagCount: 0,
      edgeCount: 0,
      linkCount: 0,
      embedCount: 0,
      backlinkCount: 0,
      tagEdgeCount: 0,
      orphanPages: 0,
      isolatedNodes: 0,
      avgDegree: 0,
      density: 0,
      topNodes: [],
    });
    // @ts-expect-error проверяем устойчивость к некорректному входу
    expect(buildGraph(null).nodes).toEqual([]);
  });

  it('заполняет backlinks и статистику', () => {
    const graph = buildGraph(makePages());
    expect(graph.backlinks['alpha']).toEqual(['beta']);
    expect(graph.backlinks['beta']).toEqual(['alpha', 'delta']);
    expect(graph.backlinks['gamma']).toEqual(['beta']);
    expect(graph.backlinks['delta']).toEqual([]);

    expect(graph.stats.edgeCount).toBe(11);
    expect(graph.stats.linkCount).toBe(3);
    expect(graph.stats.embedCount).toBe(1);
    expect(graph.stats.backlinkCount).toBe(2);
    expect(graph.stats.tagEdgeCount).toBe(5);
    expect(graph.stats.orphanPages).toBe(0);
    expect(graph.stats.isolatedNodes).toBe(0);

    expect(graph.byId['alpha'].degree).toBe(3);
    expect(graph.byId['beta'].degree).toBe(4);
    expect(graph.byId['gamma'].degree).toBe(1);
    expect(graph.byId['tag:проект'].degree).toBe(3);

    expect(graph.stats.topNodes[0]).toEqual({ id: 'beta', title: 'Бета', degree: 4 });
    // Плотность по страницам: пары alpha-beta, beta-gamma, delta-beta → 2*3/(4*3) = 0.5.
    expect(graph.stats.density).toBe(0.5);
    expect(graph.stats.avgDegree).toBeGreaterThan(0);
  });

  it('считает страницы-сироты (только теги считаются без wiki-связей)', () => {
    const pages = [
      mkPage('a', 'A', [], { tags: ['x'] }),
      mkPage('b', 'B', ['Текст без ссылок']),
    ];
    const graph = buildGraph(pages);
    expect(graph.stats.orphanPages).toBe(2);
    expect(graph.stats.linkCount + graph.stats.embedCount + graph.stats.backlinkCount).toBe(0);
    expect(graph.stats.isolatedNodes).toBe(1); // у B нет даже тегов
  });
});

describe('filterGraph и neighborsOf', () => {
  it('фильтрует по тегу без учёта регистра и #', () => {
    const graph = buildGraph(makePages());
    const byTag = filterGraph(graph, { tag: '#ПРОЕКТ' });
    expect(byTag.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'alpha',
      'beta',
      'delta',
    ]);
    expect(byTag.stats.tagCount).toBe(3);
    expect(byTag.stats.embedCount).toBe(0);
    expect(byTag.stats.linkCount).toBe(3);
    expect(byTag.stats.backlinkCount).toBe(1);

    const withoutTags = filterGraph(graph, { tag: 'проект', includeTags: false });
    expect(withoutTags.nodes.map((n) => n.id)).toEqual(['alpha', 'beta', 'delta']);
    expect(withoutTags.stats.edgeCount).toBe(4);
    expect(withoutTags.stats.tagEdgeCount).toBe(0);
  });

  it('фильтрует по поиску в заголовке, тегах и тексте блоков', () => {
    const graph = buildGraph(makePages());
    // «гамма» встречается в заголовке gamma и в ссылке ![[Гамма]] на странице beta.
    const byTitle = filterGraph(graph, { search: 'гамма' });
    expect(byTitle.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'beta',
      'gamma',
    ]);

    const byText = filterGraph(graph, { search: 'квазар' });
    expect(byText.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'gamma',
    ]);

    const byTagText = filterGraph(graph, { search: 'архив' });
    expect(byTagText.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'delta',
    ]);

    const nothing = filterGraph(graph, { search: 'такого-слова-нет' });
    expect(nothing.nodes).toEqual([]);
    expect(nothing.stats.nodeCount).toBe(0);
  });

  it('поиск устойчив к «ё»/«е»', () => {
    const pages = [mkPage('e', 'Ёлка', ['Тёплый текст'])];
    const graph = buildGraph(pages);
    expect(
      filterGraph(graph, { search: 'елка' }).nodes.filter((n) => n.kind !== 'tag'),
    ).toHaveLength(1);
    expect(
      filterGraph(graph, { search: 'ТЕПЛЫЙ' }).nodes.filter((n) => n.kind !== 'tag'),
    ).toHaveLength(1);
  });

  it('объединяет фильтры по «И»', () => {
    const graph = buildGraph(makePages());
    const combo = filterGraph(graph, { tag: 'проект', search: 'архив' });
    expect(combo.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'delta',
    ]);
    // Теги выбранной страницы остаются.
    expect(combo.nodes.filter((n) => n.kind === 'tag').map((n) => n.id)).toEqual([
      'tag:проект',
      'tag:архив',
    ]);

    const empty = filterGraph(graph, { tag: 'проект', search: 'квазар' });
    expect(empty.nodes).toEqual([]);
  });

  it('фильтрует по соседям узла с глубиной', () => {
    const graph = buildGraph(makePages());
    const depth1 = filterGraph(graph, { nodeId: 'gamma', depth: 1 });
    expect(depth1.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'beta',
      'gamma',
    ]);
    expect(depth1.nodes.filter((n) => n.kind === 'tag').map((n) => n.id)).toEqual([
      'tag:проект',
    ]);

    const depth2 = filterGraph(graph, { nodeId: 'gamma', depth: 2 });
    expect(depth2.nodes.filter((n) => n.kind !== 'tag').map((n) => n.id)).toEqual([
      'alpha',
      'beta',
      'gamma',
      'delta',
    ]);

    const noTags = filterGraph(graph, {
      nodeId: 'gamma',
      depth: 1,
      includeTags: false,
    });
    expect(noTags.nodes.map((n) => n.id)).toEqual(['beta', 'gamma']);
    // embed beta → gamma и backlink gamma → beta.
    expect(noTags.stats.edgeCount).toBe(2);

    const missing = filterGraph(graph, { nodeId: 'нет-такого' });
    expect(missing.nodes).toEqual([]);
  });

  it('neighborsOf возвращает соседей без самого узла в порядке графа', () => {
    const graph = buildGraph(makePages());
    expect(neighborsOf(graph, 'beta').map((n) => n.id)).toEqual([
      'alpha',
      'gamma',
      'delta',
      'tag:проект',
    ]);
    expect(neighborsOf(graph, 'beta', { includeTags: false }).map((n) => n.id)).toEqual([
      'alpha',
      'gamma',
      'delta',
    ]);
    expect(neighborsOf(graph, 'beta', { depth: 0 })).toEqual([]);
    // gamma → beta (1) → alpha, delta, tag:проект (2); теги alpha/delta — на глубине 3.
    expect(neighborsOf(graph, 'gamma', { depth: 2 }).map((n) => n.id)).toEqual([
      'alpha',
      'beta',
      'delta',
      'tag:проект',
    ]);
    expect(neighborsOf(graph, 'gamma', { depth: 3 }).map((n) => n.id)).toEqual([
      'alpha',
      'beta',
      'delta',
      'tag:проект',
      'tag:работа',
      'tag:архив',
    ]);
    expect(neighborsOf(graph, 'missing')).toEqual([]);
  });
});

describe('clustersByTag', () => {
  it('группирует страницы по тегам, «Без тега» — последним', () => {
    const graph = buildGraph(makePages());
    const clusters = clustersByTag(graph);
    expect(clusters.map((c) => c.id)).toEqual(['проект', 'архив', 'работа', '']);
    expect(clusters[0]).toEqual({
      id: 'проект',
      tag: 'проект',
      label: '#проект',
      nodeIds: ['alpha', 'beta', 'delta'],
      size: 3,
    });
    expect(clusters[1].nodeIds).toEqual(['delta']);
    expect(clusters[2].nodeIds).toEqual(['alpha']);
    expect(clusters[3]).toMatchObject({
      id: '',
      tag: '',
      label: 'Без тега',
      nodeIds: ['gamma'],
      size: 1,
    });
  });

  it('пустой граф → пустой список кластеров', () => {
    expect(clustersByTag(buildGraph([]))).toEqual([]);
  });
});

describe('findPath (BFS)', () => {
  it('находит кратчайший путь по ссылкам и встраиваниям', () => {
    const graph = buildGraph(makePages());
    expect(findPath(graph, 'alpha', 'gamma')).toEqual(['alpha', 'beta', 'gamma']);
    expect(findPath(graph, 'alpha', 'delta')).toEqual(['alpha', 'beta', 'delta']);
    expect(findPath(graph, 'alpha', 'alpha')).toEqual(['alpha']);
  });

  it('возвращает null для несвязанных и отсутствующих узлов', () => {
    const graph = buildGraph(makePages());
    expect(findPath(graph, 'alpha', 'missing')).toBeNull();
    expect(findPath(graph, 'missing', 'alpha')).toBeNull();

    const disconnected = buildGraph([mkPage('x', 'X', []), mkPage('y', 'Y', [])]);
    expect(findPath(disconnected, 'x', 'y')).toBeNull();
  });

  it('умеет ходить через общий тег и отключать теги опцией', () => {
    const graph = buildGraph([
      mkPage('m', 'M', [], { tags: ['общий'] }),
      mkPage('n', 'N', [], { tags: ['общий'] }),
    ]);
    expect(findPath(graph, 'm', 'n')).toEqual(['m', 'tag:общий', 'n']);
    expect(findPath(graph, 'm', 'n', { includeTags: false })).toBeNull();
  });
});

describe('layoutGraph: детерминированная раскладка', () => {
  it('force-раскладка детерминирована и укладывается в область', () => {
    const graph = buildGraph(makePages());
    const opts = { mode: 'force' as const, seed: 42, width: 1000, height: 700 };
    const first = layoutGraph(graph, opts);
    const second = layoutGraph(graph, opts);
    expect(second).toEqual(first);
    expect(Object.keys(first).sort()).toEqual(graph.nodes.map((n) => n.id).sort());
    for (const p of Object.values(first)) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1000);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(700);
    }
  });

  it('разные seed дают разные координаты', () => {
    const graph = buildGraph(makePages());
    const a = layoutGraph(graph, { mode: 'force', seed: 1 });
    const b = layoutGraph(graph, { mode: 'force', seed: 2 });
    expect(a).not.toEqual(b);
  });

  it('radial-раскладка детерминирована, все точки конечны и внутри области', () => {
    const graph = buildGraph(makePages());
    const first = layoutGraph(graph, { mode: 'radial', width: 800, height: 600 });
    const second = layoutGraph(graph, { mode: 'radial', width: 800, height: 600 });
    expect(second).toEqual(first);
    expect(Object.keys(first)).toHaveLength(graph.nodes.length);
    for (const p of Object.values(first)) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(800);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(600);
    }
  });

  it('одиночный и пустой граф обрабатываются корректно', () => {
    const single = buildGraph([mkPage('only', 'Один', [])]);
    expect(layoutGraph(single)).toEqual({ only: { x: 500, y: 350 } });
    expect(layoutGraph(buildGraph([]))).toEqual({});
  });

  it('несвязные узлы тоже получают конечные координаты', () => {
    const graph = buildGraph([mkPage('a', 'A', []), mkPage('b', 'B', [])]);
    const pos = layoutGraph(graph, { mode: 'force', seed: 7 });
    expect(Object.keys(pos)).toHaveLength(2);
    for (const p of Object.values(pos)) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
    expect(pos.a).not.toEqual(pos.b);
  });
});

describe('graphBounds и fitToBox', () => {
  it('graphBounds считает границы и пустой набор', () => {
    expect(graphBounds({})).toEqual({
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      width: 0,
      height: 0,
    });
    const bounds = graphBounds({ a: { x: 0, y: 0 }, b: { x: 10, y: 20 } });
    expect(bounds).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 20,
      width: 10,
      height: 20,
    });
  });

  it('одна точка помещается в центр рамки', () => {
    const fitted = fitToBox(
      { a: { x: 5, y: 5 } },
      { x: 100, y: 50, width: 200, height: 100 },
    );
    expect(fitted).toEqual({ a: { x: 200, y: 100 } });
  });

  it('масштабирует с сохранением пропорций и центрирует', () => {
    const input = { a: { x: 0, y: 0 }, b: { x: 100, y: 50 } };
    const fitted = fitToBox(input, { x: 0, y: 0, width: 400, height: 400 }, 20);
    expect(fitted.a.x).toBeCloseTo(20, 6);
    expect(fitted.a.y).toBeCloseTo(110, 6);
    expect(fitted.b.x).toBeCloseTo(380, 6);
    expect(fitted.b.y).toBeCloseTo(290, 6);
    const ratio = (fitted.b.x - fitted.a.x) / (fitted.b.y - fitted.a.y);
    expect(ratio).toBeCloseTo(2, 6);
    // Исходный объект не мутирует.
    expect(input).toEqual({ a: { x: 0, y: 0 }, b: { x: 100, y: 50 } });
  });

  it('все точки попадают в рамку с учётом отступа', () => {
    const raw = layoutGraph(buildGraph(makePages()), { seed: 3 });
    const box = { x: 15, y: 25, width: 500, height: 300 };
    const padding = 30;
    const fitted = fitToBox(raw, box, padding);
    for (const p of Object.values(fitted)) {
      expect(p.x).toBeGreaterThanOrEqual(box.x + padding - 1e-6);
      expect(p.x).toBeLessThanOrEqual(box.x + box.width - padding + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(box.y + padding - 1e-6);
      expect(p.y).toBeLessThanOrEqual(box.y + box.height - padding + 1e-6);
    }
  });

  it('пустой набор → пустой результат', () => {
    expect(fitToBox({}, { x: 0, y: 0, width: 100, height: 100 })).toEqual({});
  });
});
