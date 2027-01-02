import { tr } from '../core/i18n';
/**
 * GraphView — самостоятельный Preact-компонент графа знаний (P1-22).
 *
 * Не импортирует app.tsx и не требует правок существующих компонентов:
 * получает страницы через props, строит граф через core/graph.ts и рисует
 * SVG с узлами и рёбрами. Клик по узлу-странице открывает её через onOpen.
 */
import { useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Page } from '../core/types';
import {
  buildGraph,
  filterGraph,
  fitToBox,
  layoutGraph,
} from '../core/graph';
import type { GraphNode, GraphPositions } from '../core/graph';

export interface GraphViewProps {
  /** Все страницы vault для построения графа. */
  pages: Page[];
  /** id текущей открытой страницы (подсвечивается в графе). */
  currentId?: string;
  /** Клик по узлу-странице: открыть страницу. */
  onOpen: (page: Page) => void;
  /** Кнопка закрытия (если не задана — не показывается). */
  onClose?: () => void;
}

const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 700;
const LAYOUT_SEED = 42;
const EDGE_COLOR = 'var(--hn-line, #c9cdd4)';
const NODE_COLOR = 'var(--hn-surface, #ffffff)';
const NODE_STROKE = 'var(--hn-line-strong, #8a94a3)';
const ACCENT = 'var(--ws-accent, #3b6ef5)';
const TAG_FILL = 'var(--ws-accent-soft, #e6edff)';
const TEXT_COLOR = 'var(--hn-text, #1f2430)';
const MUTED = 'var(--hn-muted, #6b7280)';

const UI_FONT = '13px system-ui, -apple-system, "Segoe UI", sans-serif';

function truncateTitle(title: string, max = 22): string {
  const s = (title ?? '').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

function nodeRadius(node: GraphNode, isCurrent: boolean): number {
  const base = node.kind === 'tag' ? 5 : 6 + Math.min(8, node.degree * 1.2);
  return isCurrent ? base + 2.5 : base;
}

export function GraphView({ pages, currentId, onOpen, onClose }: GraphViewProps) {
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');

  const graph = useMemo(() => buildGraph(pages), [pages]);

  const tagOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const node of graph.nodes) {
      if (node.kind === 'tag') continue;
      for (const raw of node.tags) {
        const display = (raw ?? '').trim();
        if (!display) continue;
        const key = display.toLowerCase();
        if (!seen.has(key)) seen.set(key, display);
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [graph]);

  const filtered = useMemo(
    () => filterGraph(graph, { search, tag }),
    [graph, search, tag],
  );

  const positions = useMemo<GraphPositions>(() => {
    if (filtered.nodes.length === 0) return {};
    const raw = layoutGraph(filtered, {
      mode: 'force',
      seed: LAYOUT_SEED,
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      padding: 0,
    });
    return fitToBox(
      raw,
      { x: 0, y: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT },
      36,
    );
  }, [filtered]);

  const currentNodeId = useMemo(() => {
    if (!currentId) return '';
    for (const node of graph.nodes) {
      if (node.kind === 'tag') continue;
      if (node.id === currentId || node.key === currentId || node.page?.id === currentId) {
        return node.id;
      }
    }
    return '';
  }, [graph, currentId]);

  const openNode = (node: GraphNode): void => {
    if (node.kind === 'tag') return;
    if (node.page) onOpen(node.page);
  };

  const handleNodeKeyDown = (
    e: JSX.TargetedKeyboardEvent<SVGGElement>,
    node: GraphNode,
  ): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openNode(node);
    }
  };

  const totalPages = filtered.stats.pageCount;
  const totalEdges = filtered.stats.edgeCount;

  return (
    <div
      class="graph-view"
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
        background: 'var(--hn-bg, #ffffff)',
        color: TEXT_COLOR,
        borderRadius: 'var(--hn-r-md, 10px)',
        border: '1px solid var(--hn-line, #d9dde4)',
        overflow: 'hidden',
        font: UI_FONT,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          padding: '8px 12px',
          borderBottom: '1px solid var(--hn-line, #d9dde4)',
        }}
      >
        <strong style={{ fontSize: '14px', whiteSpace: 'nowrap' }}>{tr("Граф знаний")}</strong>
        <input
          type="search"
          value={search}
          placeholder={tr("Поиск по страницам…")}
          aria-label={tr("Поиск по графу")}
          onInput={(e) => setSearch((e.currentTarget as HTMLInputElement).value)}
          style={{
            flex: '1 1 180px',
            minWidth: '140px',
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid var(--hn-line, #d9dde4)',
            background: 'var(--hn-surface, #ffffff)',
            color: 'inherit',
            font: 'inherit',
          }}
        />
        <select
          value={tag}
          aria-label={tr("Фильтр по тегу")}
          onChange={(e) => setTag((e.currentTarget as HTMLSelectElement).value)}
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid var(--hn-line, #d9dde4)',
            background: 'var(--hn-surface, #ffffff)',
            color: 'inherit',
            font: 'inherit',
            maxWidth: '200px',
          }}
        >
          <option value="">{tr("Все теги")}</option>
          {tagOptions.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </select>
        <span style={{ color: MUTED, fontSize: '12px', whiteSpace: 'nowrap' }}>
          {totalPages} {tr("стр. ·")} {totalEdges} {tr("связей")} </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Закрыть граф")}
            title={tr("Закрыть")}
            style={{
              marginLeft: 'auto',
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid var(--hn-line, #d9dde4)',
              background: 'transparent',
              color: 'inherit',
              cursor: 'pointer',
              font: 'inherit',
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        )}
      </header>

      {filtered.nodes.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: MUTED,
            padding: '24px',
          }}
        >
          {tr("Ничего не найдено")} </div>
      ) : (
        <svg
          role="img"
          aria-label={tr("Граф знаний")}
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          style={{
            flex: 1,
            width: '100%',
            minHeight: 0,
            display: 'block',
            touchAction: 'none',
          }}
        >
          <g aria-hidden="true">
            {filtered.edges.map((edge) => {
              const a = positions[edge.source];
              const b = positions[edge.target];
              if (!a || !b) return null;
              const isTag = edge.kind === 'tag';
              const touchesCurrent =
                currentNodeId !== '' &&
                (edge.source === currentNodeId || edge.target === currentNodeId);
              return (
                <line
                  key={edge.id}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={touchesCurrent ? ACCENT : EDGE_COLOR}
                  stroke-width={touchesCurrent ? 1.6 : isTag ? 0.8 : 1.2}
                  stroke-opacity={touchesCurrent ? 0.75 : isTag ? 0.35 : 0.55}
                  stroke-dasharray={isTag ? '3 3' : undefined}
                />
              );
            })}
          </g>
          <g>
            {filtered.nodes.map((node) => {
              const p = positions[node.id];
              if (!p) return null;
              const isCurrent = node.id === currentNodeId;
              const isTagNode = node.kind === 'tag';
              const r = nodeRadius(node, isCurrent);
              const label = isTagNode ? node.title : truncateTitle(node.title || tr("Без названия"));
              const clickable = !isTagNode && Boolean(node.page);
              return (
                <g
                  key={node.id}
                  role={clickable ? 'button' : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  aria-label={clickable ? tr("Открыть страницу {0}", node.title) : node.title}
                  onClick={clickable ? () => openNode(node) : undefined}
                  onKeyDown={
                    clickable ? (e) => handleNodeKeyDown(e, node) : undefined
                  }
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                >
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={r}
                    fill={
                      isTagNode
                        ? TAG_FILL
                        : isCurrent
                          ? ACCENT
                          : node.kind === 'board'
                            ? 'var(--hn-sunk, #f1f3f6)'
                            : NODE_COLOR
                    }
                    stroke={isCurrent ? ACCENT : isTagNode ? ACCENT : NODE_STROKE}
                    stroke-width={isCurrent ? 3 : node.kind === 'board' ? 2 : 1.4}
                  />
                  <text
                    x={p.x}
                    y={p.y + r + 12}
                    text-anchor="middle"
                    fill={isCurrent ? ACCENT : isTagNode ? MUTED : TEXT_COLOR}
                    font-size={isTagNode ? '10px' : '11px'}
                    font-weight={isCurrent ? 600 : 400}
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {label}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      )}
    </div>
  );
}

export default GraphView;
