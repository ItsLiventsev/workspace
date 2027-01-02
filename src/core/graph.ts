import { tr } from './i18n';
/**
 * Граф знаний itsnotes (P1-22).
 *
 * Строит детерминированный граф из массива страниц:
 * - узлы-страницы (id/key, заголовок, теги, kind: 'page' | 'board');
 * - узлы-тегов (`tag:<нижний регистр>`, title `#тег`, kind: 'tag');
 * - рёбра wiki-ссылок `[[…]]` ('link'), встраиваний `![[…]]` ('embed'),
 *   тегов ('tag') и обратных ссылок ('backlink').
 *
 * Для разбора ссылок и тегов используются готовые функции из `wiki.ts`
 * (`pageWikiLinks`, `pageEmbeds`, `pageAllTags`, `findPageByTitle`).
 * Модуль чистый: без DOM, сети и случайности вне фиксированного seed.
 */
import type { Page } from './types';
import {
  findPageByTitle,
  pageAllTags,
  pageEmbeds,
  pageWikiLinks,
} from './wiki';

/* ------------------------------------------------------------------ */
/* Типы                                                               */
/* ------------------------------------------------------------------ */

export type GraphNodeKind = 'page' | 'board' | 'tag';

export interface GraphNode {
  /** Уникальный идентификатор узла: page.id для страницы, `tag:<lower>` для тега. */
  id: string;
  /** Стабильный ключ: fileName ?? id для страницы, `tag:<lower>` для тега. */
  key: string;
  /** Заголовок страницы или `#тег`. */
  title: string;
  /** Все теги страницы (свойства + инлайн-теги); у тега — сам тег. */
  tags: string[];
  kind: GraphNodeKind;
  /** Исходная страница (только у узлов-страниц). */
  page?: Page;
  /** Число уникальных соседей по всем рёбрам (заполняется при сборке). */
  degree: number;
}

export type GraphEdgeKind = 'link' | 'embed' | 'tag' | 'backlink';

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  /** Вес связи: embed = 2, остальные = 1. */
  weight: number;
}

export interface GraphTopNode {
  id: string;
  title: string;
  degree: number;
}

export interface GraphStats {
  nodeCount: number;
  pageCount: number;
  tagCount: number;
  edgeCount: number;
  linkCount: number;
  embedCount: number;
  backlinkCount: number;
  tagEdgeCount: number;
  /** Страницы без wiki-связей (link/embed/backlink); рёбра тегов не считаются. */
  orphanPages: number;
  /** Узлы без единого ребра. */
  isolatedNodes: number;
  /** Среднее число уникальных соседей на узел. */
  avgDegree: number;
  /** Плотность графа страниц (уникальные пары страниц), 0..1. */
  density: number;
  /** Пять самых связанных узлов (по degree, затем по id). */
  topNodes: GraphTopNode[];
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  byId: Record<string, GraphNode>;
  /** Обратные ссылки: id цели → id страниц, ссылающихся на неё (link/embed). */
  backlinks: Record<string, string[]>;
  stats: GraphStats;
}

/* ------------------------------------------------------------------ */
/* Вспомогательные функции                                            */
/* ------------------------------------------------------------------ */

/** Детерминированное сравнение строк (без locale-зависимости). */
function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

const TAG_PREFIX = 'tag:';

const EDGE_WEIGHT: Record<GraphEdgeKind, number> = {
  embed: 2,
  link: 1,
  backlink: 1,
  tag: 1,
};

/** Приоритет при нормализации дублей одного направления: embed > link > backlink. */
const EDGE_PRIORITY: Record<GraphEdgeKind, number> = {
  embed: 4,
  link: 3,
  backlink: 2,
  tag: 1,
};

/** Нормализация тега для сравнения: без #, пробелов по краям, нижний регистр. */
function normalizeTagKey(raw: string | undefined | null): string {
  return (raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase();
}

/** Пересобирает производные структуры графа (степени, индексы, статистику). */
function finalizeGraph(nodes: GraphNode[], edges: GraphEdge[]): KnowledgeGraph {
  const neighborSets = new Map<string, Set<string>>();
  for (const node of nodes) neighborSets.set(node.id, new Set());
  for (const edge of edges) {
    neighborSets.get(edge.source)?.add(edge.target);
    neighborSets.get(edge.target)?.add(edge.source);
  }

  const outNodes: GraphNode[] = nodes.map((node) => ({
    ...node,
    tags: [...node.tags],
    degree: neighborSets.get(node.id)?.size ?? 0,
  }));

  const byId: Record<string, GraphNode> = {};
  for (const node of outNodes) byId[node.id] = node;

  // Обратные ссылки: источники рёбер link/embed, входящих в узел.
  const backlinkSets = new Map<string, Set<string>>();
  for (const node of outNodes) backlinkSets.set(node.id, new Set());
  for (const edge of edges) {
    if (edge.kind !== 'link' && edge.kind !== 'embed') continue;
    backlinkSets.get(edge.target)?.add(edge.source);
  }
  const backlinks: Record<string, string[]> = {};
  for (const node of outNodes) {
    backlinks[node.id] = [...(backlinkSets.get(node.id) ?? [])].sort(cmpStr);
  }

  const pageNodes = outNodes.filter((n) => n.kind !== 'tag');
  const tagNodes = outNodes.filter((n) => n.kind === 'tag');
  const pageIdSet = new Set(pageNodes.map((n) => n.id));

  let linkCount = 0;
  let embedCount = 0;
  let backlinkCount = 0;
  let tagEdgeCount = 0;
  const pagePairs = new Set<string>();
  const pagesWithWikiLinks = new Set<string>();
  for (const edge of edges) {
    switch (edge.kind) {
      case 'link':
        linkCount += 1;
        break;
      case 'embed':
        embedCount += 1;
        break;
      case 'backlink':
        backlinkCount += 1;
        break;
      case 'tag':
        tagEdgeCount += 1;
        break;
    }
    if (edge.kind !== 'tag') {
      if (pageIdSet.has(edge.source)) pagesWithWikiLinks.add(edge.source);
      if (pageIdSet.has(edge.target)) pagesWithWikiLinks.add(edge.target);
      if (pageIdSet.has(edge.source) && pageIdSet.has(edge.target)) {
        const a = edge.source < edge.target ? edge.source : edge.target;
        const b = edge.source < edge.target ? edge.target : edge.source;
        pagePairs.add(`${a}\u0000${b}`);
      }
    }
  }

  const totalDegree = outNodes.reduce((sum, n) => sum + n.degree, 0);
  const avgDegree = outNodes.length > 0 ? round3(totalDegree / outNodes.length) : 0;
  const pageCount = pageNodes.length;
  const density =
    pageCount > 1
      ? round3((2 * pagePairs.size) / (pageCount * (pageCount - 1)))
      : 0;

  const topNodes: GraphTopNode[] = [...outNodes]
    .sort((a, b) => b.degree - a.degree || cmpStr(a.id, b.id))
    .slice(0, 5)
    .map((n) => ({ id: n.id, title: n.title, degree: n.degree }));

  const stats: GraphStats = {
    nodeCount: outNodes.length,
    pageCount,
    tagCount: tagNodes.length,
    edgeCount: edges.length,
    linkCount,
    embedCount,
    backlinkCount,
    tagEdgeCount,
    orphanPages: pageNodes.filter((n) => !pagesWithWikiLinks.has(n.id)).length,
    isolatedNodes: outNodes.filter((n) => n.degree === 0).length,
    avgDegree,
    density,
    topNodes,
  };

  return { nodes: outNodes, edges, byId, backlinks, stats };
}

/* ------------------------------------------------------------------ */
/* Построение графа                                                   */
/* ------------------------------------------------------------------ */

/**
 * Строит граф знаний по массиву страниц.
 *
 * Правила:
 * - Узлы создаются по страницам (в порядке входа) и по тегам (в порядке
 *   первого появления); узел тега получает id `tag:<lower>`.
 * - Ссылка A → B даёт ребро `link`, встраивание — `embed`, при этом
 *   создаётся обратное ребро B → A вида `backlink`. Если обе страницы
 *   ссылаются друг на друга, в обоих направлениях побеждает `link`.
 * - Для одной упорядоченной пары узлов остаётся одно ребро с приоритетом
 *   embed > link > backlink; петли (A → A) и ссылки на несуществующие
 *   страницы отбрасываются.
 * - Тег даёт ребро страница → узел тега вида `tag`.
 */
export function buildGraph(pages: Page[]): KnowledgeGraph {
  const list = Array.isArray(pages)
    ? pages.filter((p): p is Page => p !== null && p !== undefined && typeof p === 'object')
    : [];

  const nodes: GraphNode[] = [];
  const nodeIdByPage = new Map<Page, string>();
  const seenIds = new Set<string>();
  const validPages: Page[] = [];
  const pageTagLists = new Map<string, string[]>();

  list.forEach((page, i) => {
    const rawId = typeof page.id === 'string' && page.id.trim() ? page.id : `page:${i + 1}`;
    if (seenIds.has(rawId)) return;
    seenIds.add(rawId);
    validPages.push(page);
    const tags = pageAllTags(page);
    const nodeId = rawId;
    nodeIdByPage.set(page, nodeId);
    pageTagLists.set(nodeId, tags);
    const node: GraphNode = {
      id: nodeId,
      key: page.fileName ?? rawId,
      title: page.title ?? '',
      tags,
      kind: page.kind === 'board' ? 'board' : 'page',
      page,
      degree: 0,
    };
    nodes.push(node);
  });

  // Узлы тегов: каноническое написание — первое встреченное.
  const tagNodes = new Map<string, GraphNode>();
  const ensureTagNode = (rawTag: string): GraphNode | null => {
    const display = (rawTag ?? '').trim().replace(/^#+/, '').trim();
    if (!display) return null;
    const key = display.toLowerCase();
    let node = tagNodes.get(key);
    if (!node) {
      const id = `${TAG_PREFIX}${key}`;
      node = {
        id,
        key: id,
        title: `#${display}`,
        tags: [display],
        kind: 'tag',
        degree: 0,
      };
      tagNodes.set(key, node);
      nodes.push(node);
    }
    return node;
  };

  // Рёбра: ключ — упорядоченная пара source/target, дубли нормализуются.
  const edgeMap = new Map<string, GraphEdge>();
  const addEdge = (source: string, target: string, kind: GraphEdgeKind): void => {
    if (!source || !target || source === target) return;
    const mapKey = `${source}\u0000${target}`;
    const prev = edgeMap.get(mapKey);
    if (prev && EDGE_PRIORITY[prev.kind] >= EDGE_PRIORITY[kind]) return;
    edgeMap.set(mapKey, {
      id: `${source}->${target}`,
      source,
      target,
      kind,
      weight: EDGE_WEIGHT[kind],
    });
  };

  for (const page of validPages) {
    const sourceId = nodeIdByPage.get(page);
    if (!sourceId) continue;

    const embedTargets = new Set<string>();
    for (const title of pageEmbeds(page)) {
      const target = findPageByTitle(validPages, title);
      const targetId = target ? nodeIdByPage.get(target) : undefined;
      if (!targetId || targetId === sourceId) continue;
      embedTargets.add(targetId);
      addEdge(sourceId, targetId, 'embed');
      addEdge(targetId, sourceId, 'backlink');
    }

    for (const title of pageWikiLinks(page)) {
      const target = findPageByTitle(validPages, title);
      const targetId = target ? nodeIdByPage.get(target) : undefined;
      if (!targetId || targetId === sourceId) continue;
      // pageWikiLinks включает цели ![[…]] — не дублируем их как link.
      if (embedTargets.has(targetId)) continue;
      addEdge(sourceId, targetId, 'link');
      addEdge(targetId, sourceId, 'backlink');
    }

    for (const rawTag of pageTagLists.get(sourceId) ?? []) {
      const tagNode = ensureTagNode(rawTag);
      if (!tagNode) continue;
      addEdge(sourceId, tagNode.id, 'tag');
    }
  }

  const edges = [...edgeMap.values()].sort(
    (a, b) =>
      cmpStr(a.source, b.source) ||
      cmpStr(a.target, b.target) ||
      cmpStr(a.kind, b.kind),
  );

  return finalizeGraph(nodes, edges);
}

/* ------------------------------------------------------------------ */
/* Соседи, путь, фильтрация                                           */
/* ------------------------------------------------------------------ */

/** Построение списков смежности (неориентированно) в порядке узлов графа. */
function buildAdjacency(
  graph: KnowledgeGraph,
  includeTags: boolean,
): Map<string, string[]> {
  const order = new Map<string, number>();
  graph.nodes.forEach((node, i) => order.set(node.id, i));
  const sets = new Map<string, Set<string>>();
  for (const node of graph.nodes) sets.set(node.id, new Set());
  for (const edge of graph.edges) {
    if (!includeTags && edge.kind === 'tag') continue;
    sets.get(edge.source)?.add(edge.target);
    sets.get(edge.target)?.add(edge.source);
  }
  const out = new Map<string, string[]>();
  for (const node of graph.nodes) {
    if (!includeTags && node.kind === 'tag') {
      out.set(node.id, []);
      continue;
    }
    const list = [...(sets.get(node.id) ?? [])].filter(
      (id) => includeTags || graph.byId[id]?.kind !== 'tag',
    );
    list.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    out.set(node.id, list);
  }
  return out;
}

function clampDepth(depth: number | undefined): number {
  if (typeof depth !== 'number' || !Number.isFinite(depth)) return 1;
  return Math.min(50, Math.max(0, Math.floor(depth)));
}

export interface NeighborOptions {
  /** Глубина обхода (по умолчанию 1; 0 — без соседей). */
  depth?: number;
  /** Учитывать ли узлы-теги и рёбра тегов (по умолчанию true). */
  includeTags?: boolean;
}

/**
 * Соседи узла в пределах глубины BFS (сам узел не включается).
 * Порядок результата — как в `graph.nodes`.
 */
export function neighborsOf(
  graph: KnowledgeGraph,
  nodeId: string,
  opts: NeighborOptions = {},
): GraphNode[] {
  if (!graph.byId[nodeId]) return [];
  const includeTags = opts.includeTags !== false;
  const depth = clampDepth(opts.depth ?? 1);
  if (depth === 0) return [];
  const adj = buildAdjacency(graph, includeTags);
  const visited = new Set<string>([nodeId]);
  let frontier: string[] = [nodeId];
  for (let d = 0; d < depth; d += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const nb of adj.get(id) ?? []) {
        if (visited.has(nb)) continue;
        visited.add(nb);
        next.push(nb);
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }
  visited.delete(nodeId);
  return graph.nodes.filter((n) => visited.has(n.id));
}

export interface PathOptions {
  /** Разрешать ли проход через узлы-теги (по умолчанию true). */
  includeTags?: boolean;
}

/**
 * Кратчайший путь между узлами (BFS, рёбра считаются проходимыми в обе стороны).
 * Возвращает массив id узлов от `fromId` до `toId` или `null`, если пути нет.
 */
export function findPath(
  graph: KnowledgeGraph,
  fromId: string,
  toId: string,
  opts: PathOptions = {},
): string[] | null {
  if (!graph.byId[fromId] || !graph.byId[toId]) return null;
  if (fromId === toId) return [fromId];
  const includeTags = opts.includeTags !== false;
  const adj = buildAdjacency(graph, includeTags);
  const prev = new Map<string, string | null>();
  prev.set(fromId, null);
  const queue: string[] = [fromId];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head];
    head += 1;
    for (const nb of adj.get(cur) ?? []) {
      if (prev.has(nb)) continue;
      prev.set(nb, cur);
      if (nb === toId) {
        const path: string[] = [];
        let at: string | null = nb;
        while (at !== null) {
          path.push(at);
          at = prev.get(at) ?? null;
        }
        path.reverse();
        return path;
      }
      queue.push(nb);
    }
  }
  return null;
}

export interface GraphFilter {
  /** Тег (без #, регистр не важен): остаются страницы с этим тегом. */
  tag?: string;
  /** Подстрока поиска по заголовку, тегам и тексту блоков (без учёта регистра/ё). */
  search?: string;
  /** Центральный узел: остаются он и соседи в пределах `depth`. */
  nodeId?: string;
  /** Глубина соседства для `nodeId` (по умолчанию 1). */
  depth?: number;
  /** Оставлять ли узлы-теги (по умолчанию true). */
  includeTags?: boolean;
}

function normalizeSearch(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/ё/g, 'е' /* i18n-keep */);
}

function nodeMatchesSearch(node: GraphNode, needle: string): boolean {
  const parts: string[] = [node.title, ...node.tags];
  if (node.page) {
    for (const block of node.page.blocks ?? []) {
      if (block && typeof block.text === 'string') parts.push(block.text);
    }
  }
  const hay = parts.join('\n').toLowerCase().replace(/ё/g, 'е' /* i18n-keep */);
  return hay.includes(needle);
}

function intersectSets(current: Set<string> | null, next: Set<string>): Set<string> {
  if (current === null) return next;
  const out = new Set<string>();
  for (const id of current) if (next.has(id)) out.add(id);
  return out;
}

/**
 * Фильтрует граф по тегу, строке поиска и/или соседству узла.
 * Условия объединяются по «И». Узлы-теги остаются, только если связаны
 * с выбранными страницами (и `includeTags !== false`).
 */
export function filterGraph(graph: KnowledgeGraph, filter: GraphFilter = {}): KnowledgeGraph {
  const includeTags = filter.includeTags !== false;
  const pageNodes = graph.nodes.filter((n) => n.kind !== 'tag');
  let selected: Set<string> | null = null;

  const tagNeedle = normalizeTagKey(filter.tag);
  if (tagNeedle) {
    const set = new Set<string>();
    for (const node of pageNodes) {
      if (node.tags.some((t) => normalizeTagKey(t) === tagNeedle)) set.add(node.id);
    }
    selected = intersectSets(selected, set);
  }

  const searchNeedle = normalizeSearch(filter.search);
  if (searchNeedle) {
    const set = new Set<string>();
    for (const node of pageNodes) {
      if (nodeMatchesSearch(node, searchNeedle)) set.add(node.id);
    }
    selected = intersectSets(selected, set);
  }

  if (typeof filter.nodeId === 'string' && filter.nodeId !== '') {
    const set = new Set<string>();
    const center = graph.byId[filter.nodeId];
    if (center) {
      const traversalTags = center.kind === 'tag' ? true : includeTags;
      const adj = buildAdjacency(graph, traversalTags);
      const depth = clampDepth(filter.depth ?? 1);
      const visited = new Set<string>([center.id]);
      let frontier: string[] = [center.id];
      for (let d = 0; d < depth; d += 1) {
        const next: string[] = [];
        for (const id of frontier) {
          for (const nb of adj.get(id) ?? []) {
            if (visited.has(nb)) continue;
            visited.add(nb);
            next.push(nb);
          }
        }
        frontier = next;
        if (frontier.length === 0) break;
      }
      for (const id of visited) {
        const node = graph.byId[id];
        if (node && node.kind !== 'tag') set.add(id);
      }
    }
    selected = intersectSets(selected, set);
  }

  const keptPages = pageNodes.filter((n) => (selected === null ? true : selected.has(n.id)));
  const keptPageIds = new Set(keptPages.map((n) => n.id));
  const keptTagIds = new Set<string>();
  if (includeTags) {
    for (const edge of graph.edges) {
      if (edge.kind !== 'tag') continue;
      if (keptPageIds.has(edge.source)) keptTagIds.add(edge.target);
    }
  }

  const keptNodes = graph.nodes.filter(
    (n) => keptPageIds.has(n.id) || (n.kind === 'tag' && keptTagIds.has(n.id)),
  );
  const keepSet = new Set(keptNodes.map((n) => n.id));
  const keptEdges = graph.edges.filter(
    (e) =>
      keepSet.has(e.source) &&
      keepSet.has(e.target) &&
      (includeTags || e.kind !== 'tag'),
  );

  return finalizeGraph(keptNodes, keptEdges);
}

/* ------------------------------------------------------------------ */
/* Кластеры по тегам                                                  */
/* ------------------------------------------------------------------ */

export interface GraphCluster {
  /** Ключ кластера: тег в нижнем регистре или '' для страниц без тегов. */
  id: string;
  /** Отображаемое имя тега ('' для страниц без тегов). */
  tag: string;
  /** Подпись: `#тег` или «Без тега». */
  label: string;
  /** id узлов-страниц кластера (порядок узлов графа). */
  nodeIds: string[];
  size: number;
}

/**
 * Кластеры страниц по тегам: страница входит во все свои теги;
 * страницы без тегов попадают в кластер «Без тега» (всегда последний).
 * Сортировка: по размеру убыв., затем по тегу.
 */
export function clustersByTag(graph: KnowledgeGraph): GraphCluster[] {
  const groups = new Map<string, { tag: string; nodeIds: string[] }>();
  for (const node of graph.nodes) {
    if (node.kind === 'tag') continue;
    const tags = node.tags.length > 0 ? node.tags : [''];
    for (const raw of tags) {
      const display = (raw ?? '').trim();
      const key = display.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = { tag: display, nodeIds: [] };
        groups.set(key, group);
      }
      if (!group.nodeIds.includes(node.id)) group.nodeIds.push(node.id);
    }
  }
  const out: GraphCluster[] = [...groups.entries()].map(([key, group]) => ({
    id: key,
    tag: group.tag,
    label: key === '' ? tr("Без тега") : `#${group.tag}`,
    nodeIds: [...group.nodeIds],
    size: group.nodeIds.length,
  }));
  out.sort((a, b) => {
    if ((a.id === '') !== (b.id === '')) return a.id === '' ? 1 : -1;
    if (b.size !== a.size) return b.size - a.size;
    return cmpStr(a.id, b.id);
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Раскладка и масштабирование                                        */
/* ------------------------------------------------------------------ */

export interface GraphPoint {
  x: number;
  y: number;
}

export type GraphPositions = Record<string, GraphPoint>;

export type LayoutMode = 'force' | 'radial';

export interface LayoutOptions {
  /** Режим раскладки (по умолчанию 'force'). */
  mode?: LayoutMode;
  /** Ширина области (по умолчанию 1000). */
  width?: number;
  /** Высота области (по умолчанию 700). */
  height?: number;
  /** Seed генератора для force-раскладки (по умолчанию 1). */
  seed?: number;
  /** Число итераций force-раскладки (по умолчанию 120). */
  iterations?: number;
  /** Отступ от краёв области (по умолчанию 24). */
  padding?: number;
}

export interface GraphBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegativeOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Детерминированный PRNG mulberry32. */
function mulberry32(seed: number): () => number {
  let a = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Радиальная раскладка: центр — самый связанный узел, кольца по слоям BFS. */
function layoutRadial(
  graph: KnowledgeGraph,
  width: number,
  height: number,
  padding: number,
): GraphPositions {
  const out: GraphPositions = {};
  const n = graph.nodes.length;
  if (n === 0) return out;
  const cx = width / 2;
  const cy = height / 2;
  if (n === 1) {
    out[graph.nodes[0].id] = { x: cx, y: cy };
    return out;
  }

  const order = new Map<string, number>();
  graph.nodes.forEach((node, i) => order.set(node.id, i));
  const adj = buildAdjacency(graph, true);

  let root = graph.nodes[0];
  for (const node of graph.nodes) {
    if (node.degree > root.degree || (node.degree === root.degree && cmpStr(node.id, root.id) < 0)) {
      root = node;
    }
  }

  const level = new Map<string, number>([[root.id, 0]]);
  const queue: string[] = [root.id];
  let head = 0;
  let maxLevel = 0;
  while (head < queue.length) {
    const cur = queue[head];
    head += 1;
    const curLevel = level.get(cur) ?? 0;
    for (const nb of adj.get(cur) ?? []) {
      if (level.has(nb)) continue;
      level.set(nb, curLevel + 1);
      maxLevel = Math.max(maxLevel, curLevel + 1);
      queue.push(nb);
    }
  }

  // Несвязные узлы — на внешнее кольцо.
  const outerLevel = maxLevel + 1;
  let hasOuter = false;
  for (const node of graph.nodes) {
    if (!level.has(node.id)) {
      level.set(node.id, outerLevel);
      hasOuter = true;
    }
  }

  const rings = Math.max(1, maxLevel + (hasOuter ? 1 : 0));
  const maxR = Math.max(10, Math.min(width, height) / 2 - padding);
  const step = maxR / rings;

  const groups = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const l = level.get(node.id) ?? 0;
    const arr = groups.get(l);
    if (arr) arr.push(node.id);
    else groups.set(l, [node.id]);
  }
  for (const [l, ids] of groups) {
    if (l === 0) {
      for (const id of ids) out[id] = { x: cx, y: cy };
      continue;
    }
    const r = Math.min(maxR, step * l);
    const phase = -Math.PI / 2 + (l % 2 === 0 ? Math.PI / Math.max(1, ids.length) : 0);
    ids.forEach((id, i) => {
      const angle = phase + (2 * Math.PI * i) / ids.length;
      out[id] = {
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
      };
    });
  }
  // Сортировка id для стабильного порядка ключей результата.
  const sorted: GraphPositions = {};
  for (const node of graph.nodes) {
    const p = out[node.id];
    if (p) sorted[node.id] = p;
  }
  return sorted;
}

/** Силовая раскладка (упрощённый Fruchterman–Reingold) с фиксированным seed. */
function layoutForce(
  graph: KnowledgeGraph,
  width: number,
  height: number,
  seed: number,
  iterations: number,
  padding: number,
): GraphPositions {
  const n = graph.nodes.length;
  if (n === 0) return {};
  if (n === 1) {
    return { [graph.nodes[0].id]: { x: width / 2, y: height / 2 } };
  }
  const rng = mulberry32(seed);
  const ids = graph.nodes.map((node) => node.id);
  const index = new Map<string, number>();
  ids.forEach((id, i) => index.set(id, i));

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const r0 = Math.min(width, height) * 0.35;
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * i) / n + (rng() - 0.5) * 0.2;
    const rad = r0 * (0.85 + rng() * 0.3);
    xs[i] = width / 2 + Math.cos(angle) * rad;
    ys[i] = height / 2 + Math.sin(angle) * rad;
  }

  const pairs: Array<[number, number]> = [];
  const seenPairs = new Set<string>();
  for (const edge of graph.edges) {
    const a = index.get(edge.source);
    const b = index.get(edge.target);
    if (a === undefined || b === undefined || a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    pairs.push([a, b]);
  }

  const iters = Math.min(2000, Math.max(1, Math.floor(iterations)));
  const area = Math.max(1, width * height);
  const k = Math.sqrt(area / n) * 0.55;
  const maxStep = Math.max(1, Math.min(width, height) / 10);
  let temp = Math.min(width, height) * 0.12;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);

  for (let it = 0; it < iters; it += 1) {
    dx.fill(0);
    dy.fill(0);
    // Отталкивание всех пар.
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        let vx = xs[i] - xs[j];
        let vy = ys[i] - ys[j];
        let dist2 = vx * vx + vy * vy;
        if (dist2 < 0.01) {
          // Детерминированный сдвиг при совпавших координатах.
          vx = (i - j) * 0.01;
          vy = (j - i) * 0.01 + 0.01;
          dist2 = vx * vx + vy * vy;
        }
        const dist = Math.sqrt(dist2);
        const force = (k * k) / dist;
        const fx = (vx / dist) * force;
        const fy = (vy / dist) * force;
        dx[i] += fx;
        dy[i] += fy;
        dx[j] -= fx;
        dy[j] -= fy;
      }
    }
    // Притяжение по рёбрам.
    for (const [a, b] of pairs) {
      const vx = xs[b] - xs[a];
      const vy = ys[b] - ys[a];
      const dist = Math.max(0.01, Math.hypot(vx, vy));
      const force = (dist * dist) / k;
      const fx = (vx / dist) * force;
      const fy = (vy / dist) * force;
      dx[a] += fx;
      dy[a] += fy;
      dx[b] -= fx;
      dy[b] -= fy;
    }
    // Слабое притяжение к центру, чтобы компоненты не разлетались.
    for (let i = 0; i < n; i += 1) {
      dx[i] += (width / 2 - xs[i]) * 0.02;
      dy[i] += (height / 2 - ys[i]) * 0.02;
    }
    for (let i = 0; i < n; i += 1) {
      const len = Math.hypot(dx[i], dy[i]);
      if (len === 0) continue;
      const step = Math.min(len, temp, maxStep);
      xs[i] += (dx[i] / len) * step;
      ys[i] += (dy[i] / len) * step;
    }
    temp *= 0.97;
  }

  const raw: GraphPositions = {};
  for (let i = 0; i < n; i += 1) raw[ids[i]] = { x: xs[i], y: ys[i] };
  return fitToBox(raw, { x: 0, y: 0, width, height }, padding);
}

/**
 * Детерминированная раскладка узлов графа.
 * Одинаковые граф и параметры (включая seed) дают одинаковые координаты.
 */
export function layoutGraph(graph: KnowledgeGraph, opts: LayoutOptions = {}): GraphPositions {
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) return {};
  const width = positiveOr(opts.width, 1000);
  const height = positiveOr(opts.height, 700);
  const padding = nonNegativeOr(opts.padding, 24);
  const seed = typeof opts.seed === 'number' && Number.isFinite(opts.seed) ? opts.seed : 1;
  const iterations = positiveOr(opts.iterations, 120);
  if (opts.mode === 'radial') return layoutRadial(graph, width, height, padding);
  return layoutForce(graph, width, height, seed, iterations, padding);
}

/** Границы набора точек; для пустого набора возвращает нули. */
export function graphBounds(positions: GraphPositions): GraphBounds {
  const pts = Object.values(positions ?? {});
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    const x = Number.isFinite(p?.x) ? p.x : 0;
    const y = Number.isFinite(p?.y) ? p.y : 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (pts.length === 0 || !Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Масштабирует и центрирует точки так, чтобы они помещались в прямоугольник
 * `box` с отступами `padding`, сохраняя пропорции. Одна точка (или все
 * совпавшие) помещается в центр рамки.
 */
export function fitToBox(
  positions: GraphPositions,
  box: Box,
  padding = 0,
): GraphPositions {
  const entries = Object.entries(positions ?? {});
  if (entries.length === 0) return {};
  const bounds = graphBounds(positions);
  const pad = Number.isFinite(padding) && padding > 0 ? padding : 0;
  const bw = nonNegativeOr(box?.width, 0);
  const bh = nonNegativeOr(box?.height, 0);
  const bx = Number.isFinite(box?.x) ? box.x : 0;
  const by = Number.isFinite(box?.y) ? box.y : 0;
  const availW = Math.max(0, bw - pad * 2);
  const availH = Math.max(0, bh - pad * 2);

  const sx = bounds.width > 0 ? availW / bounds.width : Infinity;
  const sy = bounds.height > 0 ? availH / bounds.height : Infinity;
  let scale: number;
  if (!Number.isFinite(sx) && !Number.isFinite(sy)) scale = 1;
  else scale = Math.min(sx, sy);
  if (!Number.isFinite(scale) || scale < 0) scale = 0;

  const scaledW = bounds.width * scale;
  const scaledH = bounds.height * scale;
  const ox = bx + (bw - scaledW) / 2;
  const oy = by + (bh - scaledH) / 2;

  const out: GraphPositions = {};
  for (const [id, p] of entries) {
    const px = Number.isFinite(p?.x) ? p.x : 0;
    const py = Number.isFinite(p?.y) ? p.y : 0;
    out[id] = {
      x: ox + (px - bounds.minX) * scale,
      y: oy + (py - bounds.minY) * scale,
    };
  }
  return out;
}
