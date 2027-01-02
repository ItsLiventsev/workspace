import { tr } from './i18n';
/**
 * Минимальный парсер и SVG-рендерер диаграмм в духе Mermaid (flowchart).
 *
 * Поддерживается подмножество синтаксиса:
 * - заголовок `graph TD|LR|RL|BT` или `flowchart ...` (TB приводится к TD);
 * - узлы `A`, `A[текст]` (rect), `A(текст)` (round), `A([текст])` (stadium), `A{текст}` (diamond);
 * - связи `-->`, `---`, `-.->`, `-. текст .->`, `-- текст -->`, `-->|текст|`, `==>`, `===`;
 * - цепочки `A --> B --> C`, несколько операторов в строке через `;`;
 * - служебные строки (`%%`, `classDef`, `class`, `style`, `linkStyle`, `click`,
 *   `subgraph`/`end`, `direction`) пропускаются, непонятные строки не приводят к ошибке.
 *
 * Модуль не имеет внешних зависимостей и детерминирован: при одном и том же
 * исходнике SVG получается побайтно одинаковым.
 */

/** Направление раскладки диаграммы. */
export type MermaidDir = 'TD' | 'LR' | 'RL' | 'BT';

/** Узел диаграммы: идентификатор, подпись и форма. */
export interface MermaidNode {
  id: string;
  label: string;
  shape: 'rect' | 'round' | 'stadium' | 'diamond';
}

/** Связь между узлами: от `from` к `to`, с необязательной подписью. */
export interface MermaidEdge {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
}

/** Разобранная диаграмма. */
export interface MermaidGraph {
  dir: MermaidDir;
  nodes: MermaidNode[];
  edges: MermaidEdge[];
}

/** Предел числа узлов графа: всё, что сверх него, игнорируется. */
const MAX_NODES = 200;
/** Предел числа связей графа. */
const MAX_EDGES = 1000;

/** Допустимые направления заголовка (TB — то же, что TD). */
const DIRECTIONS: Record<string, MermaidDir> = {
  TD: 'TD',
  TB: 'TD',
  LR: 'LR',
  RL: 'RL',
  BT: 'BT',
};

type MermaidShape = MermaidNode['shape'];

/** Ссылка на узел внутри одного оператора. */
interface NodeRef {
  id: string;
  /** Явная подпись из скобок; null — узел указан без подписи. */
  label: string | null;
  shape: MermaidShape | null;
}

/** Связь внутри одного оператора. */
interface EdgeRef {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
}

/** Результат разбора одного оператора (цепочки узлов и связей). */
interface Statement {
  nodes: NodeRef[];
  edges: EdgeRef[];
}

/** Идентификатор узла: латиница, кириллица, цифры и подчёркивание. */
const ID_RE = /^[A-Za-zА-Яа-яЁё0-9_]+/;

/** Формы узлов в порядке проверки: сначала двухсимвольная `([ ])`. */
const SHAPES: ReadonlyArray<{ open: string; close: string; shape: MermaidShape }> = [
  { open: '([', close: '])', shape: 'stadium' },
  { open: '[', close: ']', shape: 'rect' },
  { open: '(', close: ')', shape: 'round' },
  { open: '{', close: '}', shape: 'diamond' },
];

/** Служебные операторы, которые не являются узлами и связями. */
const SKIP_RE = /^(?:classDef|class|style|linkStyle|click|subgraph|direction)\b/i;
/** Маркер конца subgraph. */
const END_RE = /^end\b/i;

/** Пропускает пробельные символы, начиная с позиции `pos`. */
function skipSpace(s: string, pos: number): number {
  let i = pos;
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

/** Снимает обрамляющие кавычки с подписи (если они есть). */
function unquote(text: string): string {
  const t = text.trim();
  if (
    t.length >= 2 &&
    ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

/**
 * Читает ссылку на узел в позиции `start`: `ID`, `ID[текст]`, `ID(текст)`,
 * `ID([текст])` или `ID{текст}`. Возвращает null, если узел не распознан
 * (например, не закрыта скобка).
 */
function parseNodeAt(s: string, start: number): (NodeRef & { end: number }) | null {
  const pos = skipSpace(s, start);
  const m = ID_RE.exec(s.slice(pos));
  if (!m) return null;
  const id = m[0];
  const afterId = pos + id.length;
  const bracket = skipSpace(s, afterId);
  for (const sh of SHAPES) {
    if (!s.startsWith(sh.open, bracket)) continue;
    const labelStart = bracket + sh.open.length;
    const closeIdx = s.indexOf(sh.close, labelStart);
    if (closeIdx === -1) return null;
    const label = unquote(s.slice(labelStart, closeIdx));
    return { id, label, shape: sh.shape, end: closeIdx + sh.close.length };
  }
  return { id, label: null, shape: null, end: afterId };
}

/**
 * Читает оператор связи в позиции `start`: `-->`, `---`, `-.->`, `-.-`,
 * `==>`, `===`, `-- подпись -->`, `-. подпись .->`, а также подпись после
 * стрелки в форме `-->|подпись|`.
 */
function parseEdgeOp(s: string, start: number): { label: string; dashed: boolean; end: number } | null {
  const pos = skipSpace(s, start);
  let label = '';
  let dashed = false;
  let end: number;

  if (s.startsWith('-.->', pos)) {
    dashed = true;
    end = pos + 4;
  } else if (s.startsWith('-.-', pos)) {
    dashed = true;
    end = pos + 3;
  } else if (s.startsWith('-.', pos)) {
    const idx = s.indexOf('.->', pos + 2);
    if (idx === -1) return null;
    label = unquote(s.slice(pos + 2, idx));
    dashed = true;
    end = idx + 3;
  } else if (s.startsWith('-->', pos)) {
    end = pos + 3;
  } else if (s.startsWith('---', pos)) {
    end = pos + 3;
  } else if (s.startsWith('--', pos)) {
    const idx = s.indexOf('-->', pos + 2);
    if (idx === -1) return null;
    label = unquote(s.slice(pos + 2, idx));
    end = idx + 3;
  } else if (s.startsWith('==>', pos)) {
    end = pos + 3;
  } else if (s.startsWith('===', pos)) {
    end = pos + 3;
  } else {
    return null;
  }

  // Подпись сразу после стрелки: -->|текст|
  const pipeOpen = skipSpace(s, end);
  if (pipeOpen < s.length && s[pipeOpen] === '|') {
    const pipeClose = s.indexOf('|', pipeOpen + 1);
    if (pipeClose === -1) return null;
    label = unquote(s.slice(pipeOpen + 1, pipeClose));
    end = pipeClose + 1;
  }
  return { label, dashed, end };
}

/**
 * Разбирает один оператор: одиночный узел или цепочку `A --> B --> C`.
 * Возвращает null, если оператор не соответствует синтаксису.
 */
function parseStatement(text: string): Statement | null {
  const s = text.trim();
  if (!s) return null;
  const first = parseNodeAt(s, 0);
  if (!first) return null;

  const nodes: NodeRef[] = [{ id: first.id, label: first.label, shape: first.shape }];
  const edges: EdgeRef[] = [];
  let pos = first.end;

  for (;;) {
    const at = skipSpace(s, pos);
    if (at >= s.length) break;
    const op = parseEdgeOp(s, at);
    if (!op) return null;
    const next = parseNodeAt(s, op.end);
    if (!next) return null;
    const prev = nodes[nodes.length - 1];
    edges.push({ from: prev.id, to: next.id, label: op.label, dashed: op.dashed });
    nodes.push({ id: next.id, label: next.label, shape: next.shape });
    pos = next.end;
  }
  return { nodes, edges };
}

/**
 * Делит строку на операторы по `;`, не разрывая то, что находится внутри
 * скобок узла или между вертикальными чертами подписи связи.
 */
function splitStatements(line: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depth = 0;
  let inPipe = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '|') {
      inPipe = !inPipe;
      continue;
    }
    if (inPipe) continue;
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth > 0) depth--;
    } else if (ch === ';' && depth === 0) {
      out.push(line.slice(start, i));
      start = i + 1;
    }
  }
  out.push(line.slice(start));
  return out;
}

/**
 * Разбирает исходник Mermaid-подобной диаграммы.
 * Первая значимая строка обязана быть заголовком `graph <направление>` или
 * `flowchart <направление>`; иначе возвращается null. Непонятные строки
 * пропускаются, исключения не выбрасываются.
 */
export function parseMermaid(src: string): MermaidGraph | null {
  if (typeof src !== 'string') return null;
  const text = src.replace(/^\uFEFF/, '');
  const lines = text.split(/\r\n|\r|\n/);

  // Первая значимая строка (не пустая и не комментарий) — заголовок.
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith('%%')) continue;
    headerIdx = i;
    break;
  }
  if (headerIdx === -1) return null;

  const headerLine = lines[headerIdx].trim();
  const hm = /^(?:graph|flowchart)\s+([A-Za-z]+)\b/i.exec(headerLine);
  if (!hm) return null;
  const dir = DIRECTIONS[hm[1].toUpperCase()];
  if (!dir) return null;

  const graph: MermaidGraph = { dir, nodes: [], edges: [] };
  const states = new Map<string, { node: MermaidNode; explicit: boolean }>();

  /** Регистрирует узел: первая явная подпись побеждает, «голое» имя даёт подпись = id. */
  const ensureNode = (ref: NodeRef): MermaidNode | null => {
    const existing = states.get(ref.id);
    const hasLabel = ref.label !== null && ref.label !== '';
    if (existing) {
      if (!existing.explicit && hasLabel) {
        existing.node.label = ref.label as string;
        existing.node.shape = ref.shape ?? 'rect';
        existing.explicit = true;
      }
      return existing.node;
    }
    if (graph.nodes.length >= MAX_NODES) return null;
    const node: MermaidNode = {
      id: ref.id,
      label: hasLabel ? (ref.label as string) : ref.id,
      shape: ref.shape ?? 'rect',
    };
    states.set(ref.id, { node, explicit: hasLabel });
    graph.nodes.push(node);
    return node;
  };

  /** Обрабатывает один оператор (часть строки). */
  const consume = (chunk: string): void => {
    const stmt = chunk.trim();
    if (!stmt || stmt.startsWith('%%')) return;
    if (SKIP_RE.test(stmt) || END_RE.test(stmt)) return;
    const parsed = parseStatement(stmt);
    if (!parsed) return;

    const resolved = new Map<string, MermaidNode | null>();
    for (const ref of parsed.nodes) {
      resolved.set(ref.id, ensureNode(ref));
    }
    for (const e of parsed.edges) {
      if (graph.edges.length >= MAX_EDGES) break;
      const a = resolved.get(e.from);
      const b = resolved.get(e.to);
      if (!a || !b) continue;
      graph.edges.push({ from: a.id, to: b.id, label: e.label, dashed: e.dashed });
    }
  };

  // Хвост строки заголовка: `graph TD; A --> B`.
  const rest = headerLine.slice(hm[0].length);
  if (rest.trim() && !rest.trim().startsWith('%%')) {
    for (const part of splitStatements(rest)) consume(part);
  }
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('%%')) continue;
    for (const part of splitStatements(line)) consume(part);
  }

  if (graph.nodes.length === 0) return null;
  return graph;
}
/* ------------------------------------------------------------------ */
/* Раскладка и отрисовка                                               */
/* ------------------------------------------------------------------ */

/** Средняя ширина символа подписи, px. */
const CHAR_W = 7.5;
/** Горизонтальные поля подписи внутри узла, px. */
const NODE_PAD_X = 24;
const MIN_W = 70;
const MAX_W = 220;
const NODE_H = 36;
/** Высота и добавочная ширина узла-ромба. */
const DIAMOND_H = 46;
const DIAMOND_EXTRA_W = 20;
/** Зазор между соседними узлами одного слоя, px. */
const GAP = 24;
/** Поля вокруг всей диаграммы, px. */
const CANVAS_PAD = 16;
/** Максимум символов подписи узла до обрезки с многоточием. */
const MAX_LABEL = 28;
/** Подъём подписи связи над её серединой, px. */
const EDGE_LABEL_OFFSET = 6;

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Экранирует текст для XML/SVG. */
function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch] ?? ch);
}

/** Число для атрибутов SVG: не более одного знака после запятой, без «-0». */
function fmt(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
}

/** Подпись узла для показа: не длиннее MAX_LABEL символов, с «…» в конце. */
function displayLabel(label: string): string {
  return label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label;
}

/** Оценка размеров узла по длине подписи. */
function measureNode(node: MermaidNode, shown: string): { w: number; h: number } {
  let w = Math.round(shown.length * CHAR_W + NODE_PAD_X);
  w = Math.max(MIN_W, Math.min(MAX_W, w));
  if (node.shape === 'diamond') return { w: w + DIAMOND_EXTRA_W, h: DIAMOND_H };
  return { w, h: NODE_H };
}

/**
 * Распределяет узлы по слоям: самый длинный путь от узлов без входящих связей
 * (алгоритм Кана). Узлы, оставшиеся в циклах, получают слой на единицу больше
 * максимального обработанного (или 0, если не обработан никто).
 */
function computeLayers(nodes: MermaidNode[], edges: MermaidEdge[]): Map<string, number> {
  const n = nodes.length;
  const index = new Map<string, number>();
  for (let i = 0; i < n; i++) index.set(nodes[i].id, i);

  const out: number[][] = [];
  for (let i = 0; i < n; i++) out.push([]);
  const indeg: number[] = [];
  for (let i = 0; i < n; i++) indeg.push(0);

  for (const e of edges) {
    const a = index.get(e.from);
    const b = index.get(e.to);
    if (a === undefined || b === undefined) continue;
    out[a].push(b);
    indeg[b]++;
  }

  const layer: number[] = [];
  for (let i = 0; i < n; i++) layer.push(0);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) if (indeg[i] === 0) queue.push(i);

  let processed = 0;
  let maxLayer = -1;
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    processed++;
    if (layer[u] > maxLayer) maxLayer = layer[u];
    for (const v of out[u]) {
      if (layer[v] < layer[u] + 1) layer[v] = layer[u] + 1;
      indeg[v]--;
      if (indeg[v] === 0) queue.push(v);
    }
  }

  const base = processed === 0 ? 0 : maxLayer + 1;
  const result = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    // Узел не обработан, если его входящая степень так и не обнулилась (цикл).
    result.set(nodes[i].id, indeg[i] > 0 ? base : layer[i]);
  }
  return result;
}

interface Point {
  x: number;
  y: number;
}

/** Узел с вычисленными размерами и положением. */
interface Box {
  node: MermaidNode;
  shown: string;
  layer: number;
  w: number;
  h: number;
  x: number;
  y: number;
}

/**
 * Точка на границе узла `box` (с центром `center`) в направлении точки `toward`.
 * Для ромба используется его настоящее ребро, для остальных форм — прямоугольник.
 */
function rayToBoundary(center: Point, toward: Point, box: Box): Point {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  if (dx === 0 && dy === 0) return { x: center.x, y: center.y };
  const hw = box.w / 2;
  const hh = box.h / 2;
  let t: number;
  if (box.node.shape === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    const tx = Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Number.POSITIVE_INFINITY;
    const ty = Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Number.POSITIVE_INFINITY;
    t = Math.min(tx, ty);
  }
  // Если узлы перекрываются, не выходим за середину отрезка между центрами.
  t = Math.min(t, 0.5);
  return { x: center.x + dx * t, y: center.y + dy * t };
}

/** SVG-фигура узла с классом `mermaid__shape`. */
function shapeSvg(b: Box, cx: number, cy: number): string {
  const x = fmt(b.x);
  const y = fmt(b.y);
  const w = fmt(b.w);
  const h = fmt(b.h);
  switch (b.node.shape) {
    case 'round':
      return `<rect class="mermaid__shape" x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>`;
    case 'stadium':
      return `<rect class="mermaid__shape" x="${x}" y="${y}" width="${w}" height="${h}" rx="${fmt(b.h / 2)}"/>`;
    case 'diamond':
      return `<polygon class="mermaid__shape" points="${fmt(cx)},${fmt(b.y)} ${fmt(b.x)},${fmt(cy)} ${fmt(cx)},${fmt(b.y + b.h)} ${fmt(b.x + b.w)},${fmt(cy)}"/>`;
    case 'rect':
    default:
      return `<rect class="mermaid__shape" x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/>`;
  }
}

/**
 * Строит SVG-разметку диаграммы. Возвращает пустую строку, если исходник
 * не удалось разобрать (нет заголовка или узлов).
 *
 * Раскладка слоистая: для TD/BT слои идут сверху вниз, для LR/RL — слева
 * направо; для BT/RL соответствующая ось зеркалируется. Внутри слоя узлы
 * располагаются в порядке первого появления с зазором GAP и центрируются.
 */
export function renderMermaidSvg(src: string): string {
  const graph = parseMermaid(src);
  if (!graph) return '';

  const layers = computeLayers(graph.nodes, graph.edges);
  const boxes: Box[] = graph.nodes.map((node) => {
    const shown = displayLabel(node.label);
    const { w, h } = measureNode(node, shown);
    return { node, shown, layer: layers.get(node.id) ?? 0, w, h, x: 0, y: 0 };
  });

  let layerCount = 0;
  for (const b of boxes) layerCount = Math.max(layerCount, b.layer + 1);
  const byLayer: Box[][] = [];
  for (let l = 0; l < layerCount; l++) byLayer.push([]);
  for (const b of boxes) byLayer[b.layer].push(b);
  const groups = byLayer.filter((g) => g.length > 0);

  const vertical = graph.dir === 'TD' || graph.dir === 'BT';
  let totalW = 0;
  let totalH = 0;

  if (vertical) {
    const rowWidths = groups.map((g) => g.reduce((sum, b) => sum + b.w, 0) + GAP * (g.length - 1));
    const rowHeights = groups.map((g) => g.reduce((m, b) => Math.max(m, b.h), 0));
    const maxRowW = rowWidths.reduce((m, w) => Math.max(m, w), 0);
    let y = CANVAS_PAD;
    groups.forEach((g, gi) => {
      let x = CANVAS_PAD + (maxRowW - rowWidths[gi]) / 2;
      const rowH = rowHeights[gi];
      for (const b of g) {
        b.x = x;
        b.y = y + (rowH - b.h) / 2;
        x += b.w + GAP;
      }
      y += rowH + GAP;
    });
    totalW = maxRowW + CANVAS_PAD * 2;
    totalH = y - GAP + CANVAS_PAD;
  } else {
    const colWidths = groups.map((g) => g.reduce((m, b) => Math.max(m, b.w), 0));
    const colHeights = groups.map((g) => g.reduce((sum, b) => sum + b.h, 0) + GAP * (g.length - 1));
    const maxColH = colHeights.reduce((m, h) => Math.max(m, h), 0);
    let x = CANVAS_PAD;
    groups.forEach((g, gi) => {
      let y = CANVAS_PAD + (maxColH - colHeights[gi]) / 2;
      const colW = colWidths[gi];
      for (const b of g) {
        b.x = x + (colW - b.w) / 2;
        b.y = y;
        y += b.h + GAP;
      }
      x += colW + GAP;
    });
    totalH = maxColH + CANVAS_PAD * 2;
    totalW = x - GAP + CANVAS_PAD;
  }

  if (graph.dir === 'BT') {
    for (const b of boxes) b.y = totalH - b.y - b.h;
  } else if (graph.dir === 'RL') {
    for (const b of boxes) b.x = totalW - b.x - b.w;
  }

  const byId = new Map<string, Box>();
  for (const b of boxes) byId.set(b.node.id, b);

  const out: string[] = [];
  out.push(
    tr("<svg xmlns=\"http://www.w3.org/2000/svg\" class=\"mermaid__svg\" viewBox=\"0 0 {0} {1}\" role=\"img\" aria-label=\"Диаграмма\">", fmt(totalW), fmt(totalH)),
  );
  out.push(
    '<defs><marker id="mermaid-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="mermaid__arrowhead"/></marker></defs>',
  );

  const edgeLabels: string[] = [];
  for (const edge of graph.edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) continue;
    const ac: Point = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc: Point = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const p1 = rayToBoundary(ac, bc, a);
    const p2 = rayToBoundary(bc, ac, b);
    const dash = edge.dashed ? ' stroke-dasharray="5 4"' : '';
    out.push(
      `<path class="mermaid__edge" data-edge-from="${esc(edge.from)}" data-edge-to="${esc(edge.to)}" d="M ${fmt(p1.x)} ${fmt(p1.y)} L ${fmt(p2.x)} ${fmt(p2.y)}"${dash} marker-end="url(#mermaid-arrow)"/>`,
    );
    if (edge.label) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2 - EDGE_LABEL_OFFSET;
      edgeLabels.push(
        `<text class="mermaid__edge-label" x="${fmt(mx)}" y="${fmt(my)}" text-anchor="middle">${esc(edge.label)}</text>`,
      );
    }
  }

  for (const b of boxes) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    out.push(`<g class="mermaid__node" data-node-id="${esc(b.node.id)}">`);
    out.push(shapeSvg(b, cx, cy));
    out.push(
      `<text class="mermaid__label" x="${fmt(cx)}" y="${fmt(cy)}" text-anchor="middle" dominant-baseline="central">${esc(b.shown)}</text>`,
    );
    out.push('</g>');
  }

  // Подписи связей рисуются поверх всего, чтобы их не перекрывали фигуры.
  for (const label of edgeLabels) out.push(label);

  out.push('</svg>');
  return out.join('\n');
}
