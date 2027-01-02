import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { newId } from '../core/ids';
import { ConfirmDialog } from './ConfirmDialog';
import type { Sketch, SketchBackground, SketchItem, SketchRect, SketchTool } from '../core/sketch';
import {
  CONNECTOR_STYLES,
  STICKY_NOTE_COLORS,
  STICKY_NOTE_DEFAULT_H,
  STICKY_NOTE_DEFAULT_W,
  SKETCH_GRID,
  addImage,
  addItem,
  addSketchConnector,
  alignItems,
  bringToFront,
  connectorArrowPoints,
  createConnector,
  createStickyNote,
  deleteItems,
  distributeItems,
  drawSelection,
  drawSketch,
  duplicateSelection,
  eraseAt,
  exportSelectionSvg,
  findConnector,
  getBackground,
  hitConnector,
  isItemHit,
  isResizableItem,
  itemBounds,
  isLayerLocked,
  layerName,
  layerOpacity,
  isLayerVisible,
  moveItems,
  paintSelection,
  preloadImages,
  previewConnector,
  pruneConnectors,
  removeSketchConnector,
  renameLayer,
  resizeItems,
  resolvedConnectors,
  selectItems,
  selectItemsLasso,
  SELECTION_PADDING,
  selectionBounds,
  sendToBack,
  setActiveLayer,
  setBackground,
  setImageLoadListener,
  setLayerLocked,
  setLayerOpacity,
  setLayerVisible,
  toSVG,
  toggleLayerVisible,
  updateItemText,
  updateSketchConnector,
  type AlignMode,
  type ConnectorStyle,
} from '../core/sketch';
import {
  RESIZE_HANDLES,
  handlePositions,
  hitResizeHandle,
  resizeRect,
  snapRect,
  snapToGrid,
  type ResizeHandle,
} from '../core/canvasCore';

export interface SketchCanvasProps {
  sketch: Sketch;
  onChange: (next: Sketch) => void;
  /** Полноэкранный режим (доска): канвас занимает всю высоту, доступны панорама и «вписать в окно». */
  fill?: boolean;
}

const TOOLS: { id: SketchTool; label: string; key: string }[] = [
  { id: 'select', label: tr("Выделение"), key: 'v' },
  { id: 'pan', label: tr("Рука (панорама)"), key: 'h' },
  { id: 'pen', label: tr("Перо"), key: 'p' },
  { id: 'marker', label: tr("Маркер"), key: 'm' },
  { id: 'pencil', label: tr("Карандаш"), key: 'b' },
  { id: 'line', label: tr("Линия"), key: 'l' },
  { id: 'rect', label: tr("Прямоугольник"), key: 'r' },
  { id: 'ellipse', label: tr("Окружность"), key: 'o' },
  { id: 'arrow', label: tr("Стрелка"), key: 'a' },
  { id: 'connector', label: tr("Коннектор"), key: 'c' },
  { id: 'text', label: tr("Текст"), key: 't' },
  { id: 'note', label: tr("Заметка"), key: 'n' },
  { id: 'eraser', label: tr("Ластик"), key: 'e' },
];

type ToolIconId =
  | SketchTool
  | 'image'
  | 'lasso'
  | 'lock'
  | 'unlock'
  | 'layers'
  | 'trash'
  | 'png'
  | 'svg'
  | 'copy'
  | 'paste'
  | 'front'
  | 'back'
  | 'undo'
  | 'redo'
  | 'magnet'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'
  | 'align-left'
  | 'align-center'
  | 'align-right'
  | 'align-top'
  | 'align-middle'
  | 'align-bottom'
  | 'distribute-h'
  | 'distribute-v';

const ALIGN_BUTTONS: { id: AlignMode; label: string; icon: ToolIconId }[] = [
  { id: 'left', label: tr("Выровнять по левому краю"), icon: 'align-left' },
  { id: 'center', label: tr("Выровнять по центру"), icon: 'align-center' },
  { id: 'right', label: tr("Выровнять по правому краю"), icon: 'align-right' },
  { id: 'top', label: tr("Выровнять по верху"), icon: 'align-top' },
  { id: 'middle', label: tr("Выровнять по середине"), icon: 'align-middle' },
  { id: 'bottom', label: tr("Выровнять по низу"), icon: 'align-bottom' },
];

const DISTRIBUTE_BUTTONS: { axis: 'h' | 'v'; label: string; icon: ToolIconId }[] = [
  { axis: 'h', label: tr("Распределить по горизонтали"), icon: 'distribute-h' },
  { axis: 'v', label: tr("Распределить по вертикали"), icon: 'distribute-v' },
];

const HANDLE_CURSOR: Record<ResizeHandle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
};

/** Рамка выделения вокруг bounds (с отступом, как для пунктирной обводки). */
function selectionBox(b: SketchRect): SketchRect {
  return { x: b.x - 4.5, y: b.y - 4.5, w: b.w + 9, h: b.h + 9 };
}

/** Иконки тулбара канваса в стиле markboard (тонкие линейные SVG). */
function ToolIcon({ id }: { id: ToolIconId }) {
  const p = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (id) {
    case 'select':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 3l13.5 7.6-6 1.9-2 5.8z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" />
        </svg>
      );
    case 'rect':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" rx="2" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
        </svg>
      );
    case 'arrow':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="12" x2="19" y2="12" />
          <polyline points="13 6 19 12 13 18" />
        </svg>
      );
    case 'connector':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="3" y="8" width="6" height="8" rx="1.5" />
          <rect x="15" y="8" width="6" height="8" rx="1.5" />
          <path d="M9 12h6" />
          <polyline points="12.5 9.5 15 12 12.5 14.5" />
        </svg>
      );
    case 'line':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="12" x2="20" y2="12" />
        </svg>
      );
    case 'pen':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M4 20l4-1 10-10-3-3L5 16z" />
          <line x1="13" y1="6" x2="16" y2="9" />
        </svg>
      );
    case 'marker':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M9 15l7-7 3 3-7 7H9z" />
          <line x1="4" y1="20" x2="20" y2="20" />
        </svg>
      );
    case 'pencil':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
        </svg>
      );
    case 'text':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="5" y1="6" x2="19" y2="6" />
          <line x1="12" y1="6" x2="12" y2="19" />
        </svg>
      );
    case 'eraser':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M9 19l-5-5 8-8 6 6-7 7z" />
          <line x1="9" y1="19" x2="20" y2="19" />
        </svg>
      );
    case 'image':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="8.5" cy="10" r="1.5" />
          <path d="M21 16l-5-5-6 6" />
        </svg>
      );
    case 'lasso':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M12 4c4.4 0 8 2.5 8 5.5S16.4 15 12 15s-8-2.5-8-5.5S7.6 4 12 4z" />
          <path d="M8 14.5c0 2 1.5 3 3 3.5s2 1.3 1.5 2.5" />
        </svg>
      );
    case 'lock':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      );
    case 'unlock':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 7.5-2" />
        </svg>
      );
    case 'layers':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M12 4l8 4-8 4-8-4z" />
          <path d="M4 12l8 4 8-4" />
          <path d="M4 16l8 4 8-4" />
        </svg>
      );
    case 'trash':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M5 7h14" />
          <path d="M9 7V5h6v2" />
          <path d="M7 7l1 13h8l1-13" />
        </svg>
      );
    case 'png':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M12 8v6" />
          <polyline points="9 11 12 14 15 11" />
        </svg>
      );
    case 'svg':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M12 4v10" />
          <polyline points="8 10 12 14 16 10" />
          <path d="M5 18h14" />
        </svg>
      );
    case 'copy':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" />
        </svg>
      );
    case 'paste':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="5" y="5" width="14" height="16" rx="2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
        </svg>
      );
    case 'front':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="8" y="8" width="11" height="11" rx="2" />
          <path d="M5 15V6a1 1 0 0 1 1-1h9" />
        </svg>
      );
    case 'back':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <rect x="5" y="5" width="11" height="11" rx="2" />
          <path d="M19 9v9a1 1 0 0 1-1 1H9" />
        </svg>
      );
    case 'note':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M5 5h14v10l-4 4H5z" />
          <path d="M15 19v-4h4" />
          <line x1="8" y1="9" x2="16" y2="9" />
          <line x1="8" y1="12" x2="13" y2="12" />
        </svg>
      );
    case 'pan':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M8 11V4.5a1.5 1.5 0 0 1 3 0V11" />
          <path d="M11 11V3.5a1.5 1.5 0 0 1 3 0V11" />
          <path d="M14 11V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7L4 15a1.6 1.6 0 0 1 2.7-1.7L8 15" />
        </svg>
      );
    case 'undo':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M9 14L4 9l5-5" />
          <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
        </svg>
      );
    case 'redo':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M15 14l5-5-5-5" />
          <path d="M20 9H10a6 6 0 0 0 0 12h3" />
        </svg>
      );
    case 'magnet':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0z" />
          <line x1="5" y1="8" x2="9" y2="8" />
          <line x1="15" y1="8" x2="19" y2="8" />
        </svg>
      );
    case 'zoom-in':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <circle cx="11" cy="11" r="6" />
          <line x1="20" y1="20" x2="15.5" y2="15.5" />
          <line x1="11" y1="8" x2="11" y2="14" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
      );
    case 'zoom-out':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <circle cx="11" cy="11" r="6" />
          <line x1="20" y1="20" x2="15.5" y2="15.5" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
      );
    case 'fit':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <path d="M4 9V4h5" />
          <path d="M20 9V4h-5" />
          <path d="M4 15v5h5" />
          <path d="M20 15v5h-5" />
        </svg>
      );
    case 'align-left':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="4" x2="4" y2="20" />
          <rect x="7" y="7" width="11" height="4" rx="1" />
          <rect x="7" y="14" width="7" height="4" rx="1" />
        </svg>
      );
    case 'align-center':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="12" y1="3" x2="12" y2="21" />
          <rect x="6" y="7" width="12" height="4" rx="1" />
          <rect x="8" y="14" width="8" height="4" rx="1" />
        </svg>
      );
    case 'align-right':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="20" y1="4" x2="20" y2="20" />
          <rect x="6" y="7" width="11" height="4" rx="1" />
          <rect x="9" y="14" width="8" height="4" rx="1" />
        </svg>
      );
    case 'align-top':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="4" x2="20" y2="4" />
          <rect x="7" y="7" width="4" height="11" rx="1" />
          <rect x="14" y="7" width="4" height="7" rx="1" />
        </svg>
      );
    case 'align-middle':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="3" y1="12" x2="21" y2="12" />
          <rect x="7" y="6" width="4" height="12" rx="1" />
          <rect x="14" y="8" width="4" height="8" rx="1" />
        </svg>
      );
    case 'align-bottom':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="20" x2="20" y2="20" />
          <rect x="7" y="6" width="4" height="11" rx="1" />
          <rect x="14" y="10" width="4" height="7" rx="1" />
        </svg>
      );
    case 'distribute-h':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="4" x2="4" y2="20" />
          <line x1="20" y1="4" x2="20" y2="20" />
          <rect x="9" y="7" width="6" height="10" rx="1" />
        </svg>
      );
    case 'distribute-v':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" {...p} aria-hidden="true">
          <line x1="4" y1="4" x2="20" y2="4" />
          <line x1="4" y1="20" x2="20" y2="20" />
          <rect x="7" y="9" width="10" height="6" rx="1" />
        </svg>
      );
    default:
      return null;
  }
}

const BACKGROUNDS: { id: SketchBackground; label: string }[] = [
  { id: 'none', label: tr("Нет") },
  { id: 'grid', label: tr("Сетка") },
  { id: 'dots', label: tr("Точки") },
  { id: 'lines', label: tr("Линии") },
];

type CanvasPoint = { x: number; y: number };

type SelectDrag =
  | { mode: 'marquee'; startX: number; startY: number }
  | { mode: 'lasso'; points: CanvasPoint[] }
  | {
      mode: 'move';
      startX: number;
      startY: number;
      /** Экранные координаты pointerdown и коэффициент canvas-пикселей на экранный пиксель:
       *  смещение считается от них, чтобы сдвиг холста (например, перенос строки в баре
       *  при появлении кнопок выделения) не вызывал скачка элемента. */
      clientX: number;
      clientY: number;
      px: number;
      py: number;
      ids: string[];
      base: Sketch;
      pushed?: boolean;
    }
  | {
      mode: 'resize';
      handle: ResizeHandle;
      startX: number;
      startY: number;
      clientX: number;
      clientY: number;
      px: number;
      py: number;
      ids: string[];
      base: Sketch;
      bounds: SketchRect;
      pushed?: boolean;
    };

/** Внутренний буфер обмена холста (сохраняется между экземплярами компонента). */
let clipboardItems: SketchItem[] = [];

function snapshotItem(item: SketchItem): SketchItem {
  if (item.kind === 'stroke') {
    return { ...item, points: item.points.map(([x, y]) => [x, y] as [number, number]) };
  }
  return { ...item };
}

function shiftSnapshot(item: SketchItem, dx: number, dy: number): SketchItem {
  if (item.kind === 'stroke') {
    return {
      ...item,
      points: item.points.map(([x, y]) => [x + dx, y + dy] as [number, number]),
    };
  }
  if (item.kind === 'shape') {
    return { ...item, x1: item.x1 + dx, y1: item.y1 + dy, x2: item.x2 + dx, y2: item.y2 + dy };
  }
  return { ...item, x: item.x + dx, y: item.y + dy };
}

function selectedItemSnapshots(sketch: Sketch, ids: string[]): SketchItem[] {
  const wanted = new Set(ids);
  const out: SketchItem[] = [];
  for (const layer of sketch.layers) {
    if (!isLayerVisible(layer) || isLayerLocked(layer)) continue;
    layer.items.forEach((item, itemIndex) => {
      const key = item.id ?? `~${layer.id}:${itemIndex}`;
      if (!wanted.has(key)) return;
      const snap = snapshotItem(item);
      delete snap.id;
      out.push(snap);
    });
  }
  return out;
}

function rectFromPoints(x1: number, y1: number, x2: number, y2: number): SketchRect {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const head = comma >= 0 ? dataUrl.slice(0, comma) : '';
  const body = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const mime = /^data:([^;,]+)/.exec(head)?.[1] || 'application/octet-stream';
  if (/;base64/i.test(head)) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

export function SketchCanvas({ sketch, onChange, fill }: SketchCanvasProps) {
  const [tool, setTool] = useState<SketchTool>('pen');
  const [color, setColor] = useState('#161616');
  const [size, setSize] = useState(3);
  const [draft, setDraft] = useState<SketchItem | null>(null);
  const [textEdit, setTextEdit] = useState<{
    x: number;
    y: number;
    value: string;
    itemId?: string;
    kind?: 'text' | 'note';
    w?: number;
    h?: number;
  } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedConnector, setSelectedConnector] = useState<string | null>(null);
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const [connectorPreview, setConnectorPreview] = useState<{
    fromId: string;
    x: number;
    y: number;
    targetId: string | null;
  } | null>(null);
  const [connectorStyle, setConnectorStyle] = useState<ConnectorStyle>('straight');
  const [marquee, setMarquee] = useState<SketchRect | null>(null);
  const [lasso, setLasso] = useState<CanvasPoint[] | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hoveredRef = useRef(false);
  const [lassoMode, setLassoMode] = useState(false);
  const [hasClipboard, setHasClipboard] = useState(clipboardItems.length > 0);
  const [imageTick, setImageTick] = useState(0);
  const [noteColor, setNoteColor] = useState<string>(STICKY_NOTE_COLORS[0]);
  const [confirmClearLayer, setConfirmClearLayer] = useState(false);
  const [snap, setSnap] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [, setHistoryTick] = useState(0);
  const [hoverResize, setHoverResize] = useState<ResizeHandle | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draggingRef = useRef(false);
  const eraserPointsRef = useRef<[number, number][]>([]);
  const draftRef = useRef<SketchItem | null>(null);
  const selectDragRef = useRef<SelectDrag | null>(null);
  const marqueeRef = useRef<SketchRect | null>(null);
  const lassoRef = useRef<CanvasPoint[] | null>(null);
  const selectedRef = useRef<string[]>([]);
  const selectedConnectorRef = useRef<string | null>(null);
  const pendingFromRef = useRef<string | null>(null);
  const sketchRef = useRef(sketch);
  const copyRef = useRef<() => void>(() => {});
  const pasteRef = useRef<() => void>(() => {});
  const duplicateRef = useRef<() => void>(() => {});
  const deleteRef = useRef<() => void>(() => {});
  const undoStackRef = useRef<Sketch[]>([]);
  const redoStackRef = useRef<Sketch[]>([]);
  const undoActionRef = useRef<() => void>(() => {});
  const redoActionRef = useRef<() => void>(() => {});
  const panRef = useRef<{ startX: number; startY: number; left: number; top: number } | null>(null);
  const scaleRef = useRef(1);
  const pendingZoomRef = useRef<{ px: number; py: number; clientX: number; clientY: number } | null>(null);
  const pendingCenterRef = useRef(false);
  const autoFitRef = useRef(false);
  const zoomAtRef = useRef<(factor: number, clientX: number, clientY: number) => void>(() => {});

  sketchRef.current = sketch;
  selectedRef.current = selectedIds;
  selectedConnectorRef.current = selectedConnector;
  pendingFromRef.current = pendingFrom;

  const clampZoom = (z: number) => Math.max(0.1, Math.min(5, z));
  const baseScale = fill ? 1 : stageSize.w > 0 ? stageSize.w / sketch.width : 1;
  const scale = Math.max(0.05, baseScale * zoom);
  scaleRef.current = scale;

  const putMarquee = (rect: SketchRect | null) => {
    marqueeRef.current = rect;
    setMarquee(rect);
  };

  const putLasso = (pts: CanvasPoint[] | null) => {
    lassoRef.current = pts;
    setLasso(pts);
  };

  const putConnectorSelection = (id: string | null) => {
    selectedConnectorRef.current = id;
    setSelectedConnector(id);
    if (id !== null) {
      if (selectedRef.current.length) {
        selectedRef.current = [];
        setSelectedIds([]);
      }
      putMarquee(null);
      putLasso(null);
    }
  };

  const putPendingFrom = (id: string | null) => {
    pendingFromRef.current = id;
    setPendingFrom(id);
    if (id === null) setConnectorPreview(null);
  };

  const cancelConnectorDraft = () => {
    putPendingFrom(null);
    setConnectorPreview(null);
  };

  const putSelection = (ids: string[]) => {
    selectedRef.current = ids;
    setSelectedIds(ids);
    if (selectedConnectorRef.current !== null) {
      selectedConnectorRef.current = null;
      setSelectedConnector(null);
    }
  };

  const putDraft = (d: SketchItem | null) => {
    draftRef.current = d;
    setDraft(d);
  };

  /** Запоминает предыдущее состояние для undo и сбрасывает ветку redo. */
  const pushUndo = (prev: Sketch) => {
    undoStackRef.current.push(prev);
    if (undoStackRef.current.length > 80) undoStackRef.current.shift();
    redoStackRef.current = [];
    setHistoryTick((v) => v + 1);
  };

  /** Проводит изменение через историю канваса (undo/redo). */
  const commit = (next: Sketch, base?: Sketch) => {
    if (next === sketchRef.current) return;
    pushUndo(base ?? sketchRef.current);
    sketchRef.current = next;
    onChange(next);
  };

  /** Живое обновление во время перетаскивания — без новой записи в историю. */
  const live = (next: Sketch) => {
    sketchRef.current = next;
    onChange(next);
  };

  const undoCanvas = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(sketchRef.current);
    sketchRef.current = prev;
    putSelection([]);
    putConnectorSelection(null);
    putPendingFrom(null);
    setConnectorPreview(null);
    putMarquee(null);
    putLasso(null);
    putDraft(null);
    setTextEdit(null);
    setHistoryTick((v) => v + 1);
    onChange(prev);
  };

  const redoCanvas = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(sketchRef.current);
    sketchRef.current = next;
    putSelection([]);
    putConnectorSelection(null);
    putPendingFrom(null);
    setConnectorPreview(null);
    setHistoryTick((v) => v + 1);
    onChange(next);
  };
  undoActionRef.current = undoCanvas;
  redoActionRef.current = redoCanvas;

  /** Одиночный выделенный элемент, который можно растягивать маркерами, и его bounds. */
  const singleResizable = (s: Sketch, ids: string[]): SketchRect | null => {
    if (ids.length !== 1) return null;
    const id = ids[0];
    for (const layer of s.layers) {
      if (isLayerLocked(layer) || !isLayerVisible(layer)) continue;
      for (let i = 0; i < layer.items.length; i++) {
        const it = layer.items[i];
        const key = it.id ?? `~${layer.id}:${i}`;
        if (key === id && isResizableItem(it)) return selectionBounds(s, ids);
      }
    }
    return null;
  };

  /** Верхний элемент под точкой (для выбора кликом в инструменте «Выделение»). */
  const hitItemAt = (s: Sketch, x: number, y: number): string | null => {
    const r = 10 / Math.max(0.2, scaleRef.current);
    for (let li = s.layers.length - 1; li >= 0; li--) {
      const layer = s.layers[li];
      if (!isLayerVisible(layer) || isLayerLocked(layer)) continue;
      for (let i = layer.items.length - 1; i >= 0; i--) {
        const it = layer.items[i];
        if (it.kind === 'stroke' && it.points.length === 0) continue;
        if (isItemHit(it, x, y, r)) return it.id ?? `~${layer.id}:${i}`;
      }
    }
    return null;
  };

  const applyNoteColor = (c: string) => {
    setNoteColor(c);
    const ids = selectedRef.current;
    if (ids.length) commit(paintSelection(sketchRef.current, ids, c));
  };

  /** Удаляет выделенный коннектор либо выделенные объекты (с очисткой висячих коннекторов). */
  const deleteCurrent = () => {
    const connId = selectedConnectorRef.current;
    if (connId) {
      const next = removeSketchConnector(sketchRef.current, connId);
      if (next !== sketchRef.current) commit(next);
      putConnectorSelection(null);
      return;
    }
    const ids = selectedRef.current;
    if (!ids.length) return;
    commit(deleteItems(sketchRef.current, ids));
    putSelection([]);
  };
  deleteRef.current = deleteCurrent;

  useEffect(() => {
    setImageLoadListener(() => setImageTick((v) => v + 1));
    return () => setImageLoadListener(null);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      setStageSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(stage);
    }
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  const zoomAt = (factor: number, clientX: number, clientY: number) => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const next = clampZoom(zoom * factor);
    if (next === zoom) return;
    const rect = canvas.getBoundingClientRect();
    pendingZoomRef.current = {
      px: (clientX - rect.left) / Math.max(1, rect.width),
      py: (clientY - rect.top) / Math.max(1, rect.height),
      clientX,
      clientY,
    };
    pendingCenterRef.current = false;
    setZoom(next);
  };
  zoomAtRef.current = zoomAt;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      zoomAtRef.current(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const pf = pendingZoomRef.current;
    if (pf) {
      pendingZoomRef.current = null;
      const cr = canvas.getBoundingClientRect();
      stage.scrollLeft += cr.left + pf.px * cr.width - pf.clientX;
      stage.scrollTop += cr.top + pf.py * cr.height - pf.clientY;
    } else if (pendingCenterRef.current) {
      pendingCenterRef.current = false;
      stage.scrollLeft = Math.max(0, Math.round((canvas.offsetWidth - stage.clientWidth) / 2));
      stage.scrollTop = Math.max(0, Math.round((canvas.offsetHeight - stage.clientHeight) / 2));
    }
  }, [zoom, stageSize.w, stageSize.h]);

  const fitView = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (!fill) {
      setZoom(1);
      return;
    }
    const z = Math.min((stage.clientWidth - 16) / sketch.width, (stage.clientHeight - 16) / sketch.height);
    setZoom(clampZoom(z));
    pendingZoomRef.current = null;
    pendingCenterRef.current = true;
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!fill || autoFitRef.current || !stage || stageSize.w <= 0 || stageSize.h <= 0) return;
    autoFitRef.current = true;
    const z = Math.min((stageSize.w - 16) / sketch.width, (stageSize.h - 16) / sketch.height);
    setZoom(clampZoom(z));
    pendingCenterRef.current = true;
  }, [fill, stageSize.w, stageSize.h]);

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y на наведённом холсте: отмена/повтор канваса.
  // Capture-фаза нужна, чтобы глобальная отмена страницы в app.tsx не сработала дважды.
  useEffect(() => {
    const onHistKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (!hoveredRef.current) return;
      const ae = document.activeElement as HTMLElement | null;
      if (
        ae &&
        (ae.tagName === 'INPUT' ||
          ae.tagName === 'TEXTAREA' ||
          ae.tagName === 'SELECT' ||
          ae.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'KeyZ') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) redoActionRef.current();
        else undoActionRef.current();
      } else if (e.code === 'KeyY') {
        e.preventDefault();
        e.stopPropagation();
        redoActionRef.current();
      }
    };
    window.addEventListener('keydown', onHistKey, true);
    return () => window.removeEventListener('keydown', onHistKey, true);
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawSketch(ctx, sketch, draft, undefined, { connectors: false });
    if (selectedIds.length) {
      const b = selectionBounds(sketch, selectedIds);
      if (b) {
        const box = selectionBox(b);
        const sc = Math.max(0.35, scaleRef.current);
        ctx.save();
        ctx.setLineDash([6 / sc, 4 / sc]);
        ctx.lineWidth = 1.5 / sc;
        ctx.strokeStyle = '#3b6cf6';
        ctx.strokeRect(Math.round(box.x), Math.round(box.y), Math.round(box.w), Math.round(box.h));
        ctx.restore();
        const rsz = selectedIds.length === 1 ? singleResizable(sketch, selectedIds) : null;
        if (rsz) {
          const hs = 9 / sc;
          const pos = handlePositions(selectionBox(rsz));
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#3b6cf6';
          ctx.lineWidth = 1.5 / sc;
          for (const h of RESIZE_HANDLES) {
            const pt = pos[h];
            ctx.beginPath();
            ctx.rect(pt.x - hs / 2, pt.y - hs / 2, hs, hs);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }
    if (marquee) {
      ctx.save();
      ctx.fillStyle = 'rgba(59, 108, 246, 0.10)';
      ctx.strokeStyle = 'rgba(59, 108, 246, 0.9)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 3]);
      ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.strokeRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.restore();
    }
    if (lasso && lasso.length) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(lasso[0].x, lasso[0].y);
      for (let i = 1; i < lasso.length; i++) ctx.lineTo(lasso[i].x, lasso[i].y);
      if (lasso.length >= 3) {
        ctx.closePath();
        ctx.fillStyle = 'rgba(59, 108, 246, 0.08)';
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(59, 108, 246, 0.9)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.restore();
    }
  }, [sketch, draft, selectedIds, marquee, lasso, imageTick, scale]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape') {
        if (pendingFromRef.current) {
          pendingFromRef.current = null;
          setPendingFrom(null);
          setConnectorPreview(null);
        } else if (selectedConnectorRef.current) {
          putConnectorSelection(null);
        } else if (selectedRef.current.length) {
          putSelection([]);
        }
        putMarquee(null);
        putLasso(null);
        selectDragRef.current = null;
        draggingRef.current = false;
        return;
      }
      if (typing) return;
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        (selectedRef.current.length || selectedConnectorRef.current)
      ) {
        e.preventDefault();
        deleteRef.current();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.code === 'KeyC' && selectedRef.current.length) {
          e.preventDefault();
          copyRef.current();
          return;
        }
        if (e.code === 'KeyV' && clipboardItems.length) {
          e.preventDefault();
          pasteRef.current();
          return;
        }
        if (e.code === 'KeyD' && selectedRef.current.length) {
          e.preventDefault();
          duplicateRef.current();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onChange]);

  const toCanvas = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>): [number, number] => {
    const c = canvasRef.current;
    if (!c) return [0, 0];
    const rect = c.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) * c.width) / rect.width);
    const y = Math.round(((e.clientY - rect.top) * c.height) / rect.height);
    return [x, y];
  };

  const strokeSize = (): number => {
    if (tool === 'marker') return size * 2.5;
    if (tool === 'pencil') return Math.max(1, size * 0.8);
    return size;
  };

  const chooseTool = (next: SketchTool) => {
    if (next === 'select' && lassoMode) {
      // Повторное нажатие «Выделение» возвращает прямоугольное выделение.
      setLassoMode(false);
      putLasso(null);
      return;
    }
    if (next === tool) return;
    putSelection([]);
    putConnectorSelection(null);
    cancelConnectorDraft();
    putMarquee(null);
    putLasso(null);
    selectDragRef.current = null;
    draggingRef.current = false;
    eraserPointsRef.current = [];
    putDraft(null);
    setLassoMode(false);
    setTool(next);
  };

  const toggleLasso = () => {
    const next = !lassoMode;
    if (tool !== 'select') {
      putSelection([]);
      putConnectorSelection(null);
      cancelConnectorDraft();
      putMarquee(null);
      selectDragRef.current = null;
      draggingRef.current = false;
      eraserPointsRef.current = [];
      putDraft(null);
      setTool('select');
    }
    putLasso(null);
    setLassoMode(next);
  };

  const onPointerDown = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    try {
      c.setPointerCapture(e.pointerId);
    } catch {
      /* не критично */
    }

    // Панорама: инструмент «Рука» или средняя кнопка мыши.
    const stage = stageRef.current;
    if (stage && (tool === 'pan' || (e.pointerType === 'mouse' && e.button === 1))) {
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        left: stage.scrollLeft,
        top: stage.scrollTop,
      };
      draggingRef.current = true;
      return;
    }

    const [x, y] = toCanvas(e);
    const current = sketchRef.current;

    if (tool === 'select') {
      const ids = selectedRef.current;
      const rsz = ids.length ? singleResizable(current, ids) : null;
      const handle = rsz ? hitResizeHandle(selectionBox(rsz), { x, y }, 14 / scaleRef.current) : null;
      const b = ids.length ? selectionBounds(current, ids) : null;
      const cRect = c.getBoundingClientRect();
      const px = c.width / Math.max(1, cRect.width);
      const py = c.height / Math.max(1, cRect.height);
      const dragFrom = { clientX: e.clientX, clientY: e.clientY, px, py };
      if (rsz && handle) {
        selectDragRef.current = {
          mode: 'resize',
          handle,
          startX: x,
          startY: y,
          ...dragFrom,
          ids: [...ids],
          base: current,
          bounds: rsz,
        };
      } else if (b && x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6) {
        selectDragRef.current = { mode: 'move', startX: x, startY: y, ...dragFrom, ids: [...ids], base: current };
      } else if (lassoMode) {
        if (ids.length) putSelection([]);
        if (selectedConnectorRef.current) putConnectorSelection(null);
        selectDragRef.current = { mode: 'lasso', points: [{ x, y }] };
        putLasso([{ x, y }]);
      } else {
        // Клик по элементу — выбрать его и начать перемещение; по коннектору — выделить его; иначе — рамка.
        const hit = hitItemAt(current, x, y);
        if (hit) {
          putSelection([hit]);
          selectDragRef.current = { mode: 'move', startX: x, startY: y, ...dragFrom, ids: [hit], base: current };
        } else {
          const connHit = hitConnector(current, x, y, 9 / Math.max(0.2, scaleRef.current));
          if (connHit) {
            selectDragRef.current = null;
            putConnectorSelection(connHit);
            putMarquee(null);
            return;
          }
          if (ids.length) putSelection([]);
          if (selectedConnectorRef.current) putConnectorSelection(null);
          selectDragRef.current = { mode: 'marquee', startX: x, startY: y };
          putMarquee({ x, y, w: 0, h: 0 });
        }
      }
      draggingRef.current = true;
      return;
    }

    if (tool === 'connector') {
      const hit = hitItemAt(current, x, y);
      const fromId = pendingFromRef.current;
      if (!fromId) {
        if (hit) {
          putSelection([]);
          putPendingFrom(hit);
          setConnectorPreview({ fromId: hit, x, y, targetId: null });
        } else {
          putSelection([]);
        }
      } else if (hit && hit !== fromId) {
        const connector = createConnector(fromId, hit, { style: connectorStyle });
        const next = addSketchConnector(current, connector);
        if (next !== current) commit(next, current);
        cancelConnectorDraft();
        putConnectorSelection(connector.id);
      } else if (!hit) {
        cancelConnectorDraft();
      }
      return;
    }

    const activeLayer = current.layers[current.activeLayer];
    if (activeLayer && isLayerLocked(activeLayer)) return;

    if (tool === 'note') {
      const id = newId('i');
      const note = { ...createStickyNote(x, y, noteColor), id };
      commit(addItem(current, note), current);
      putSelection([id]);
      putMarquee(null);
      putLasso(null);
      setTextEdit({
        x: note.x,
        y: note.y,
        w: note.w,
        h: note.h,
        value: '',
        itemId: id,
        kind: 'note',
      });
      return;
    }

    if (tool === 'text') {
      setTextEdit({ x, y, value: '' });
      return;
    }

    draggingRef.current = true;
    if (tool === 'eraser') {
      eraserPointsRef.current = [[x, y]];
      return;
    }
    if (tool === 'pen' || tool === 'marker' || tool === 'pencil') {
      putDraft({ kind: 'stroke', color, size: strokeSize(), points: [[x, y]] });
    } else if (tool === 'line' || tool === 'rect' || tool === 'ellipse' || tool === 'arrow') {
      putDraft({ kind: 'shape', shape: tool, x1: x, y1: y, x2: x, y2: y, color, size });
    }
  };

  const onPointerMove = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) {
      if (tool === 'connector') {
        const fromId = pendingFromRef.current;
        if (fromId) {
          const [mx, my] = toCanvas(e);
          const hit = hitItemAt(sketchRef.current, mx, my);
          const targetId = hit && hit !== fromId ? hit : null;
          const px = snap ? snapToGrid(mx, SKETCH_GRID) : mx;
          const py = snap ? snapToGrid(my, SKETCH_GRID) : my;
          setConnectorPreview((prev) => {
            if (
              prev &&
              prev.fromId === fromId &&
              prev.x === px &&
              prev.y === py &&
              prev.targetId === targetId
            ) {
              return prev;
            }
            return { fromId, x: px, y: py, targetId };
          });
        } else if (connectorPreview) {
          setConnectorPreview(null);
        }
        return;
      }
      // Подсветка курсора над resize-маркерами (без перетаскивания).
      if (tool === 'select') {
        const ids = selectedRef.current;
        const rb = ids.length === 1 ? singleResizable(sketchRef.current, ids) : null;
        if (rb) {
          const [hx, hy] = toCanvas(e);
          const h = hitResizeHandle(selectionBox(rb), { x: hx, y: hy }, 14 / scaleRef.current);
          if (h !== hoverResize) setHoverResize(h);
          return;
        }
      }
      if (hoverResize !== null) setHoverResize(null);
      return;
    }
    const pan = panRef.current;
    if (pan) {
      const stage = stageRef.current;
      if (stage) {
        stage.scrollLeft = pan.left - (e.clientX - pan.startX);
        stage.scrollTop = pan.top - (e.clientY - pan.startY);
      }
      return;
    }
    const [x, y] = toCanvas(e);
    if (tool === 'select') {
      const drag = selectDragRef.current;
      if (!drag) return;
      if (drag.mode === 'marquee') {
        putMarquee(rectFromPoints(drag.startX, drag.startY, x, y));
      } else if (drag.mode === 'lasso') {
        const last = drag.points[drag.points.length - 1];
        if (last && last.x === x && last.y === y) return;
        drag.points.push({ x, y });
        putLasso([...drag.points]);
      } else if (drag.mode === 'resize') {
        const dx = Math.round((e.clientX - drag.clientX) * drag.px);
        const dy = Math.round((e.clientY - drag.clientY) * drag.py);
        let nextRect = resizeRect(drag.bounds, drag.handle, dx, dy, {
          minW: 16,
          minH: 16,
          keepAspect: e.shiftKey,
        });
        if (snap) nextRect = snapRect(nextRect, SKETCH_GRID, true);
        const same =
          Math.round(nextRect.x) === Math.round(drag.bounds.x) &&
          Math.round(nextRect.y) === Math.round(drag.bounds.y) &&
          Math.round(nextRect.w) === Math.round(drag.bounds.w) &&
          Math.round(nextRect.h) === Math.round(drag.bounds.h);
        if (same && !drag.pushed) return;
        if (!drag.pushed) {
          drag.pushed = true;
          pushUndo(drag.base);
        }
        live(resizeItems(drag.base, drag.ids, drag.bounds, nextRect));
      } else {
        let dx = Math.round((e.clientX - drag.clientX) * drag.px);
        let dy = Math.round((e.clientY - drag.clientY) * drag.py);
        if (snap) {
          const bb = selectionBounds(drag.base, drag.ids);
          if (bb) {
            dx = snapToGrid(bb.x + dx, SKETCH_GRID) - bb.x;
            dy = snapToGrid(bb.y + dy, SKETCH_GRID) - bb.y;
          }
        }
        if (dx === 0 && dy === 0) return;
        if (!drag.pushed) {
          drag.pushed = true;
          pushUndo(drag.base);
        }
        live(moveItems(drag.base, drag.ids, dx, dy));
      }
      return;
    }
    if (tool === 'eraser') {
      eraserPointsRef.current.push([x, y]);
      return;
    }
    const d = draftRef.current;
    if (!d) return;
    if (d.kind === 'stroke') putDraft({ ...d, points: [...d.points, [x, y]] });
    else if (d.kind === 'shape') putDraft({ ...d, x2: x, y2: y });
  };

  const onPointerUp = (e?: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (panRef.current) {
      panRef.current = null;
      return;
    }
    if (tool === 'select') {
      const drag = selectDragRef.current;
      selectDragRef.current = null;
      if (!drag) {
        putMarquee(null);
        return;
      }
      if (drag.mode === 'marquee') {
        const rect = e
          ? (() => {
              const [x, y] = toCanvas(e);
              return rectFromPoints(drag.startX, drag.startY, x, y);
            })()
          : marqueeRef.current ?? { x: drag.startX, y: drag.startY, w: 0, h: 0 };
        putMarquee(null);
        if (rect.w >= 3 || rect.h >= 3) {
          putSelection(selectItems(sketchRef.current, rect));
        }
        return;
      }
      if (drag.mode === 'lasso') {
        const pts = [...drag.points];
        if (e) {
          const [x, y] = toCanvas(e);
          const last = pts[pts.length - 1];
          if (!last || last.x !== x || last.y !== y) pts.push({ x, y });
        }
        putLasso(null);
        if (pts.length >= 3) {
          putSelection(selectItemsLasso(sketchRef.current, pts));
        }
        return;
      }
      if (drag.mode === 'resize') return;
      if (e) {
        let dx = Math.round((e.clientX - drag.clientX) * drag.px);
        let dy = Math.round((e.clientY - drag.clientY) * drag.py);
        if (snap) {
          const bb = selectionBounds(drag.base, drag.ids);
          if (bb) {
            dx = snapToGrid(bb.x + dx, SKETCH_GRID) - bb.x;
            dy = snapToGrid(bb.y + dy, SKETCH_GRID) - bb.y;
          }
        }
        if (dx !== 0 || dy !== 0) {
          if (drag.pushed) live(moveItems(drag.base, drag.ids, dx, dy));
          else commit(moveItems(drag.base, drag.ids, dx, dy), drag.base);
        }
      }
      return;
    }
    if (tool === 'eraser') {
      const pts = eraserPointsRef.current;
      eraserPointsRef.current = [];
      if (pts.length) commit(eraseAt(sketchRef.current, pts, 12));
      return;
    }
    const d = draftRef.current;
    putDraft(null);
    if (!d) return;
    if (d.kind === 'stroke' && d.points.length === 0) return;
    if (d.kind === 'shape' && Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < 3) return;
    commit(addItem(sketchRef.current, d));
  };

  const commitText = () => {
    if (!textEdit) return;
    const te = textEdit;
    setTextEdit(null);
    const cur = sketchRef.current;
    if (te.kind === 'note' && te.itemId) {
      commit(updateItemText(cur, te.itemId, te.value));
      return;
    }
    const value = te.value.trim();
    if (!value) return;
    if (te.itemId) {
      commit(updateItemText(cur, te.itemId, value));
      return;
    }
    const fontSize = Math.max(16, size * 4);
    commit(addItem(cur, { kind: 'text', x: te.x, y: te.y, text: value, color, size: fontSize }));
  };

  const onDoubleClick = (e: JSX.TargetedMouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) * c.width) / rect.width);
    const y = Math.round(((e.clientY - rect.top) * c.height) / rect.height);
    const layer = sketch.layers[sketch.activeLayer];
    if (!layer || isLayerLocked(layer)) return;
    for (let i = layer.items.length - 1; i >= 0; i--) {
      const it = layer.items[i];
      if (!isItemHit(it, x, y)) continue;
      if (it.kind === 'text') {
        setTextEdit({ x: it.x, y: it.y, value: it.text, itemId: it.id, kind: 'text' });
        return;
      }
      if (it.kind === 'note') {
        if (it.id) putSelection([it.id]);
        setTextEdit({
          x: it.x,
          y: it.y,
          w: it.w,
          h: it.h,
          value: it.text,
          itemId: it.id,
          kind: 'note',
        });
        return;
      }
    }
  };

  const exportPng = async () => {
    const current = sketchRef.current;
    await preloadImages(current);
    const c = document.createElement('canvas');
    c.width = current.width;
    c.height = current.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawSketch(ctx, current, null, '#ffffff');
    c.toBlob((blob) => {
      if (blob) downloadBlob(blob, 'sketch.png');
    }, 'image/png');
  };

  const exportSvg = () => {
    downloadBlob(new Blob([toSVG(sketch)], { type: 'image/svg+xml' }), 'sketch.svg');
  };

  const renderSelectionPng = async (current: Sketch, ids: string[]): Promise<string> => {
    const bounds = selectionBounds(current, ids);
    if (!bounds) return '';
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(bounds.w + SELECTION_PADDING * 2));
    c.height = Math.max(1, Math.ceil(bounds.h + SELECTION_PADDING * 2));
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    await preloadImages(current);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, c.width, c.height);
    ctx.clip();
    ctx.translate(-(bounds.x - SELECTION_PADDING), -(bounds.y - SELECTION_PADDING));
    drawSelection(ctx, current, ids);
    ctx.restore();
    return c.toDataURL('image/png');
  };

  const exportSelectionPngFile = async () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const dataUrl = await renderSelectionPng(sketchRef.current, ids);
    if (!dataUrl) return;
    downloadBlob(dataUrlToBlob(dataUrl), 'sketch-selection.png');
  };

  const exportSelectionSvgFile = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const svg = exportSelectionSvg(sketchRef.current, ids);
    if (!svg) return;
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), 'sketch-selection.svg');
  };

  const copySelection = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const snaps = selectedItemSnapshots(sketchRef.current, ids);
    if (!snaps.length) return;
    clipboardItems = snaps;
    setHasClipboard(true);
  };

  const pasteFromClipboard = () => {
    if (!clipboardItems.length) return;
    const current = sketchRef.current;
    const active = current.layers[current.activeLayer];
    if (!active || isLayerLocked(active)) return;
    let next = current;
    const newIds: string[] = [];
    const pastedSnapshots: SketchItem[] = [];
    for (const src of clipboardItems) {
      const base = shiftSnapshot(src, 16, 16);
      const id = newId('i');
      next = addItem(next, { ...base, id } as SketchItem);
      newIds.push(id);
      pastedSnapshots.push(base);
    }
    clipboardItems = pastedSnapshots;
    commit(next, current);
    putSelection(newIds);
  };

  const duplicateCurrentSelection = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const res = duplicateSelection(sketchRef.current, ids);
    if (res.sketch === sketchRef.current) return;
    commit(res.sketch);
    putSelection(res.ids);
  };

  const bringSelectionToFront = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    commit(bringToFront(sketchRef.current, ids));
  };

  const sendSelectionToBack = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    commit(sendToBack(sketchRef.current, ids));
  };

  copyRef.current = copySelection;
  pasteRef.current = pasteFromClipboard;
  duplicateRef.current = duplicateCurrentSelection;

  const openImageDialog = () => {
    if (activeLocked) return;
    fileInputRef.current?.click();
  };

  const onImageFileChange = (e: JSX.TargetedEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files && input.files[0];
    if (!file) {
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      input.value = '';
      if (!src) return;
      const probe = new Image();
      probe.onload = () => {
        const current = sketchRef.current;
        const layer = current.layers[current.activeLayer];
        if (layer && isLayerLocked(layer)) return;
        const nw = probe.naturalWidth || 1;
        const nh = probe.naturalHeight || 1;
        const boxW = Math.max(16, current.width / 2);
        const boxH = Math.max(16, current.height / 2);
        const scale = Math.min(1, boxW / nw, boxH / nh);
        const w = Math.max(16, Math.round(nw * scale));
        const h = Math.max(16, Math.round(nh * scale));
        const x = Math.round((current.width - w) / 2);
        const y = Math.round((current.height - h) / 2);
        commit(addImage(current, { x, y, w, h, src, layer: current.activeLayer }), current);
      };
      probe.onerror = () => {
        /* файл не удалось прочитать как изображение */
      };
      probe.src = src;
    };
    reader.onerror = () => {
      input.value = '';
    };
    reader.readAsDataURL(file);
  };

  const clearLayer = () => {
    if (activeLocked) return;
    const next = pruneConnectors({
      ...sketch,
      layers: sketch.layers.map((layer, i) =>
        i === sketch.activeLayer ? { ...layer, items: [] } : layer,
      ),
    });
    commit(next);
    const connId = selectedConnectorRef.current;
    if (connId && !findConnector(next, connId)) putConnectorSelection(null);
  };

  const changeConnectorStyle = (style: ConnectorStyle) => {
    setConnectorStyle(style);
    const id = selectedConnectorRef.current;
    if (id) commit(updateSketchConnector(sketchRef.current, id, { style }));
  };

  const changeConnectorLabel = (label: string) => {
    const id = selectedConnectorRef.current;
    if (!id) return;
    commit(updateSketchConnector(sketchRef.current, id, { label }));
  };

  const activeLayer = sketch.layers[sketch.activeLayer];
  const activeLocked = activeLayer ? isLayerLocked(activeLayer) : false;
  const bg = getBackground(sketch);
  const selectedConnectorObj = selectedConnector ? findConnector(sketch, selectedConnector) : null;
  const activeConnectorStyle: ConnectorStyle = selectedConnectorObj?.style ?? connectorStyle;
  const resolved = resolvedConnectors(sketch);
  const preview =
    tool === 'connector' && connectorPreview
      ? previewConnector(sketch, {
          fromId: connectorPreview.fromId,
          toId: connectorPreview.targetId,
          point: { x: connectorPreview.x, y: connectorPreview.y },
          style: connectorStyle,
        })
      : null;
  const canvasCursor =
    activeLocked && tool !== 'select' && tool !== 'pan' && tool !== 'connector'
      ? 'not-allowed'
      : tool === 'pan'
        ? panRef.current
          ? 'grabbing'
          : 'grab'
        : tool === 'select'
          ? hoverResize
            ? HANDLE_CURSOR[hoverResize]
            : 'default'
          : 'crosshair';

  const toggleActiveLock = () => {
    const layer = sketchRef.current.layers[sketchRef.current.activeLayer];
    if (!layer) return;
    commit(setLayerLocked(sketchRef.current, layer.id, !isLayerLocked(layer)));
  };

  // Горячие клавиши инструментов (когда курсор над холстом и фокус не в поле ввода).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!hoveredRef.current) return;
      const ae = document.activeElement as HTMLElement | null;
      if (
        ae &&
        (ae.tagName === 'INPUT' ||
          ae.tagName === 'TEXTAREA' ||
          ae.tagName === 'SELECT' ||
          ae.isContentEditable)
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      const t = TOOLS.find((x) => x.key === k);
      if (t) {
        e.preventDefault();
        chooseTool(t.id);
        return;
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        (selectedRef.current.length || selectedConnectorRef.current)
      ) {
        e.preventDefault();
        deleteRef.current();
        return;
      }
      if (e.key === 'Escape') {
        if (pendingFromRef.current) {
          pendingFromRef.current = null;
          setPendingFrom(null);
          setConnectorPreview(null);
        } else if (selectedConnectorRef.current) {
          selectedConnectorRef.current = null;
          setSelectedConnector(null);
        } else {
          selectedRef.current = [];
          setSelectedIds([]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sketch, onChange]);

  return (
    <div
      class={fill ? 'sketch sketch--fill' : 'sketch'}
      ref={rootRef}
      onPointerEnter={() => {
        hoveredRef.current = true;
      }}
      onPointerLeave={() => {
        hoveredRef.current = false;
      }}
    >
      <div class="sketch__bar">
        <div class="sketch__tools" role="group" aria-label={tr("Инструменты")}>
          {TOOLS.map((t) => (
            <button
              type="button"
              key={t.id}
              class={tool === t.id ? 'sketch__tool is-active' : 'sketch__tool'}
              aria-pressed={tool === t.id}
              aria-label={t.label}
              title={`${t.label} (${t.key.toUpperCase()})`}
              onClick={() => chooseTool(t.id)}
            >
              <ToolIcon id={t.id} />
              <span class="sketch__kbd" aria-hidden="true">
                {t.key.toUpperCase()}
              </span>
            </button>
          ))}
        </div>

        <span class="sketch__sep" aria-hidden="true" />

        <div class="sketch__export" role="group" aria-label={tr("История")}>
          <button
            type="button"
            class="sketch__btn sk__undo"
            aria-label={tr("Отменить")}
            title={tr("Отменить (Ctrl+Z)")}
            disabled={undoStackRef.current.length === 0}
            onClick={undoCanvas}
          >
            <ToolIcon id="undo" />
          </button>
          <button
            type="button"
            class="sketch__btn sk__redo"
            aria-label={tr("Повторить")}
            title={tr("Повторить (Ctrl+Shift+Z)")}
            disabled={redoStackRef.current.length === 0}
            onClick={redoCanvas}
          >
            <ToolIcon id="redo" />
          </button>
        </div>

        <span class="sketch__sep" aria-hidden="true" />

        <div class="sketch__opts">
          <input
            type="color"
            class="sketch__color"
            aria-label={tr("Цвет")}
            title={tr("Цвет")}
            value={color}
            onInput={(e) => setColor(e.currentTarget.value)}
          />
          <label class="sketch__size" title={tr("Толщина: {0}", size)}>
            <input
              type="range"
              min="1"
              max="20"
              aria-label={tr("Толщина")}
              value={size}
              onInput={(e) => setSize(Number(e.currentTarget.value))}
            />
            <span class="sketch__size-val">{size}</span>
          </label>
          {tool === 'note' && (
            <div class="sk__swatches" role="group" aria-label={tr("Цвет заметки")}>
              {STICKY_NOTE_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  class={noteColor === c ? 'sk__swatch is-active' : 'sk__swatch'}
                  style={{ background: c }}
                  aria-label={tr("Цвет заметки {0}", c)}
                  aria-pressed={noteColor === c}
                  title={tr("Цвет заметки (при выделении — перекрасить выделенное)")}
                  onClick={() => applyNoteColor(c)}
                />
              ))}
            </div>
          )}
          <select
            class="sk__bg"
            aria-label={tr("Фон")}
            title={tr("Фон холста")}
            value={bg}
            onChange={(e) => commit(setBackground(sketch, e.currentTarget.value as SketchBackground))}
          >
            {BACKGROUNDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            class={snap ? 'sketch__btn is-active' : 'sketch__btn'}
            aria-label={tr("Привязка к сетке")}
            aria-pressed={snap}
            title={tr("Привязка к сетке (шаг 24)")}
            onClick={() => setSnap((v) => !v)}
          >
            <ToolIcon id="magnet" />
          </button>
          {(tool === 'connector' || selectedConnectorObj) && (
            <div class="sketch__connector-opts" role="group" aria-label={tr("Коннектор")}>
              <select
                class="sketch__connector-style"
                aria-label={tr("Стиль коннектора")}
                title={tr("Стиль коннектора")}
                value={activeConnectorStyle}
                onChange={(e) => changeConnectorStyle(e.currentTarget.value as ConnectorStyle)}
              >
                {CONNECTOR_STYLES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
              {selectedConnectorObj && (
                <input
                  type="text"
                  class="sketch__connector-label-input"
                  aria-label={tr("Подпись коннектора")}
                  placeholder={tr("Подпись…")}
                  title={tr("Подпись коннектора")}
                  value={selectedConnectorObj.label ?? ''}
                  onInput={(e) => changeConnectorLabel(e.currentTarget.value)}
                />
              )}
            </div>
          )}
        </div>

        <span class="sketch__sep" aria-hidden="true" />

        <div class="sketch__export" role="group" aria-label={tr("Холст и слои")}>
          <button
            type="button"
            class="sketch__btn sk__img-btn"
            aria-label={tr("Вставить картинку на холст")}
            title={tr("Вставить картинку на холст")}
            disabled={activeLocked}
            onClick={openImageDialog}
          >
            <ToolIcon id="image" />
          </button>
          <button
            type="button"
            class={lassoMode ? 'sketch__btn sk__lasso-btn is-active' : 'sketch__btn sk__lasso-btn'}
            aria-label={tr("Лассо")}
            aria-pressed={lassoMode}
            title={tr("Выделение лассо")}
            onClick={toggleLasso}
          >
            <ToolIcon id="lasso" />
          </button>
          <button
            type="button"
            class={activeLocked ? 'sketch__btn is-active' : 'sketch__btn'}
            aria-label={activeLocked ? tr("Разблокировать слой") : tr("Заблокировать слой")}
            aria-pressed={activeLocked}
            title={activeLocked ? tr("Разблокировать слой") : tr("Заблокировать слой")}
            onClick={toggleActiveLock}
          >
            <ToolIcon id={activeLocked ? 'lock' : 'unlock'} />
          </button>
          <button
            type="button"
            class={layersOpen ? 'sketch__btn is-active' : 'sketch__btn'}
            aria-label={tr("Слои")}
            aria-pressed={layersOpen}
            title={tr("Слои")}
            onClick={() => setLayersOpen((v) => !v)}
          >
            <ToolIcon id="layers" />
          </button>
          <button
            type="button"
            class="sketch__btn"
            aria-label={tr("Очистить слой")}
            title={tr("Очистить слой")}
            disabled={activeLocked}
            onClick={() => {
              if (activeLocked) return;
              setConfirmClearLayer(true);
            }}
          >
            <ToolIcon id="trash" />
          </button>
          <button
            type="button"
            class="sketch__btn"
            aria-label={tr("Скачать PNG")}
            title={tr("Скачать PNG")}
            onClick={exportPng}
          >
            <ToolIcon id="png" />
          </button>
          <button
            type="button"
            class="sketch__btn"
            aria-label={tr("Скачать SVG")}
            title={tr("Скачать SVG")}
            onClick={exportSvg}
          >
            <ToolIcon id="svg" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            aria-hidden="true"
            tabIndex={-1}
            onChange={onImageFileChange}
          />
        </div>

        {selectedIds.length > 0 && (
          <>
            <span class="sketch__sep" aria-hidden="true" />
            <div class="sketch__export" role="group" aria-label={tr("Выделение")}>
              <button
                type="button"
                class="sketch__btn sk__export-sel-png"
                aria-label={tr("Экспортировать выделение в PNG")}
                title={tr("Скачать выделение в PNG")}
                onClick={exportSelectionPngFile}
              >
                <ToolIcon id="png" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__export-sel-svg"
                aria-label={tr("Экспортировать выделение в SVG")}
                title={tr("Скачать выделение в SVG")}
                onClick={exportSelectionSvgFile}
              >
                <ToolIcon id="svg" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__copy-btn"
                aria-label={tr("Копировать выделение")}
                title={tr("Копировать (Ctrl+C)")}
                onClick={copySelection}
              >
                <ToolIcon id="copy" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__z-front"
                aria-label={tr("На передний план")}
                title={tr("На передний план")}
                onClick={bringSelectionToFront}
              >
                <ToolIcon id="front" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__z-back"
                aria-label={tr("На задний план")}
                title={tr("На задний план")}
                onClick={sendSelectionToBack}
              >
                <ToolIcon id="back" />
              </button>
              {selectedIds.length >= 2 &&
                ALIGN_BUTTONS.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    class={`sketch__btn sk__align sk__align-${a.id}`}
                    aria-label={a.label}
                    title={a.label}
                    onClick={() => commit(alignItems(sketchRef.current, selectedRef.current, a.id))}
                  >
                    <ToolIcon id={a.icon} />
                  </button>
                ))}
              {selectedIds.length >= 3 &&
                DISTRIBUTE_BUTTONS.map((b) => (
                  <button
                    type="button"
                    key={b.axis}
                    class={`sketch__btn sk__dist sk__dist-${b.axis}`}
                    aria-label={b.label}
                    title={b.label}
                    onClick={() => commit(distributeItems(sketchRef.current, selectedRef.current, b.axis))}
                  >
                    <ToolIcon id={b.icon} />
                  </button>
                ))}
            </div>
          </>
        )}

        {selectedConnector && (
          <>
            <span class="sketch__sep" aria-hidden="true" />
            <div class="sketch__export" role="group" aria-label={tr("Коннектор")}>
              <button
                type="button"
                class="sketch__btn sk__connector-delete"
                aria-label={tr("Удалить коннектор")}
                title={tr("Удалить коннектор (Delete)")}
                onClick={() => deleteRef.current()}
              >
                <ToolIcon id="trash" />
              </button>
            </div>
          </>
        )}

        {(selectedIds.length > 0 || hasClipboard) && (
          <button
            type="button"
            class="sketch__btn sk__paste-btn"
            aria-label={tr("Вставить")}
            title={tr("Вставить (Ctrl+V)")}
            disabled={!hasClipboard || activeLocked}
            onClick={pasteFromClipboard}
          >
            <ToolIcon id="paste" />
          </button>
        )}

        <span class="sketch__sep" aria-hidden="true" />

        <div class="sketch__export sk__zoom" role="group" aria-label={tr("Масштаб")}>
          <button
            type="button"
            class="sketch__btn sk__zoom-out"
            aria-label={tr("Уменьшить масштаб")}
            title={tr("Уменьшить масштаб")}
            onClick={() => {
              const st = stageRef.current;
              if (!st) return;
              const r = st.getBoundingClientRect();
              zoomAt(1 / 1.25, r.left + r.width / 2, r.top + r.height / 2);
            }}
          >
            <ToolIcon id="zoom-out" />
          </button>
          <button
            type="button"
            class="sk__zoomval"
            aria-label={tr("Масштаб")}
            title={tr("Сбросить масштаб (100%)")}
            onClick={() => setZoom(1)}
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            class="sketch__btn sk__zoom-in"
            aria-label={tr("Увеличить масштаб")}
            title={tr("Увеличить масштаб")}
            onClick={() => {
              const st = stageRef.current;
              if (!st) return;
              const r = st.getBoundingClientRect();
              zoomAt(1.25, r.left + r.width / 2, r.top + r.height / 2);
            }}
          >
            <ToolIcon id="zoom-in" />
          </button>
          <button
            type="button"
            class="sketch__btn sk__fit"
            aria-label={tr("Вписать в окно")}
            title={tr("Вписать в окно")}
            onClick={fitView}
          >
            <ToolIcon id="fit" />
          </button>
        </div>
      </div>

      {layersOpen && (
      <div class="sk__layers" role="group" aria-label={tr("Слои")}>
        {sketch.layers.map((layer, i) => {
          const active = i === sketch.activeLayer;
          const locked = isLayerLocked(layer);
          const visible = isLayerVisible(layer);
          const opacity = layerOpacity(layer);
          const displayName = layer.name ?? layerName(layer, i);
          return (
            <div
              key={layer.id}
              class={
                'sk__layer-row' + (active ? ' is-active' : '') + (locked ? ' is-locked' : '') + (visible ? '' : ' is-hidden')
              }
              onClick={() => {
                if (!active) commit(setActiveLayer(sketch, i));
              }}
            >
              <span class="sk__layer-num" aria-hidden="true">
                {i + 1}
              </span>
              <input
                type="text"
                class="sk__layer-name"
                aria-label={tr("Имя слоя {0}", i + 1)}
                placeholder={tr("Слой {0}", i + 1)}
                title={layerName(layer, i)}
                value={displayName}
                onInput={(e) => commit(renameLayer(sketch, layer.id, e.currentTarget.value))}
              />
              <input
                type="range"
                class="sk__layer-opacity"
                min="0"
                max="1"
                step="0.05"
                value={opacity}
                aria-label={tr("Прозрачность слоя {0}", i + 1)}
                title={tr("Прозрачность: {0}%", Math.round(opacity * 100))}
                onInput={(e) => commit(setLayerOpacity(sketch, layer.id, Number(e.currentTarget.value)))}
              />
              <span class="sk__layer-opacity-val" aria-hidden="true">
                {Math.round(opacity * 100)}%
              </span>
              <button
                type="button"
                class={locked ? 'sk__layer-lock is-active' : 'sk__layer-lock'}
                aria-pressed={locked}
                aria-label={locked ? tr("Разблокировать слой") : tr("Заблокировать слой")}
                title={locked ? tr("Разблокировать слой") : tr("Заблокировать слой")}
                onClick={(e) => {
                  e.stopPropagation();
                  commit(setLayerLocked(sketch, layer.id, !locked));
                }}
              >
                {locked ? '🔒' : '🔓'}
              </button>
              <button
                type="button"
                class={visible ? 'sk__layer-eye' : 'sk__layer-eye is-off'}
                aria-pressed={visible}
                aria-label={visible ? tr("Скрыть слой") : tr("Показать слой")}
                title={visible ? tr("Скрыть слой") : tr("Показать слой")}
                onClick={(e) => {
                  e.stopPropagation();
                  commit(setLayerVisible(sketch, layer.id, !visible));
                }}
              >
                {visible ? '👁' : '—'}
              </button>
            </div>
          );
        })}
      </div>
      )}

      {activeLocked && (
        <div class="sk__hint" role="status">
          {tr("Слой заблокирован — рисование на нём недоступно. Выберите другой слой или снимите блокировку.")} </div>
      )}

      {tool === 'connector' && (
        <div class="sketch__connector-hint" role="status">
          {pendingFrom
            ? tr("Коннектор: кликните объект-цель (Esc — отмена)")
            : tr("Коннектор: кликните объект-источник, затем объект-цель (Esc — отмена)")}
        </div>
      )}

      <div class="sketch__stage" ref={stageRef}>
        <div
          class="sketch__viewport"
          style={{
            width: `${Math.max(1, Math.round(sketch.width * scale))}px`,
            height: `${Math.max(1, Math.round(sketch.height * scale))}px`,
          }}
        >
          <canvas
            ref={canvasRef}
            class="sketch__canvas"
            style={{
              width: `${Math.max(1, Math.round(sketch.width * scale))}px`,
              height: `${Math.max(1, Math.round(sketch.height * scale))}px`,
              cursor: canvasCursor,
            }}
            width={sketch.width}
            height={sketch.height}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => onPointerUp(e)}
            onPointerCancel={() => onPointerUp()}
            onDblClick={onDoubleClick}
          />
          <svg
            class="sketch__connector-layer"
            viewBox={`0 0 ${sketch.width} ${sketch.height}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {resolved.map((rc) => {
              const selected = selectedConnector === rc.connector.id;
              const label = (rc.connector.label ?? '').trim();
              const mid = rc.route.mid;
              return (
                <g
                  key={rc.connector.id}
                  class={selected ? 'sketch__connector is-selected' : 'sketch__connector'}
                  data-connector-id={rc.connector.id}
                  style={rc.opacity < 1 ? { opacity: rc.opacity } : undefined}
                >
                  <path class="sketch__connector-line" d={rc.route.d} />
                  <polygon class="sketch__connector-arrow" points={connectorArrowPoints(rc.route)} />
                  {selected && (
                    <>
                      <circle
                        class="sketch__connector-handle"
                        cx={rc.route.start.x}
                        cy={rc.route.start.y}
                        r={4 / Math.max(0.35, scale)}
                      />
                      <circle
                        class="sketch__connector-handle"
                        cx={rc.route.end.x}
                        cy={rc.route.end.y}
                        r={4 / Math.max(0.35, scale)}
                      />
                    </>
                  )}
                  {label && (
                    <text
                      class="sketch__connector-label"
                      x={mid.x}
                      y={mid.y}
                      text-anchor="middle"
                      dominant-baseline="middle"
                    >
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            {preview && (
              <g
                class={
                  preview.to
                    ? 'sketch__connector sketch__connector--preview is-valid'
                    : 'sketch__connector sketch__connector--preview'
                }
              >
                {(() => {
                  const fb = itemBounds(preview.from.item);
                  return (
                    <rect
                      class="sketch__connector-source"
                      x={fb.x}
                      y={fb.y}
                      width={fb.w}
                      height={fb.h}
                      vector-effect="non-scaling-stroke"
                    />
                  );
                })()}
                {preview.to &&
                  (() => {
                    const tb = itemBounds(preview.to.item);
                    return (
                      <rect
                        class="sketch__connector-target"
                        x={tb.x}
                        y={tb.y}
                        width={tb.w}
                        height={tb.h}
                        vector-effect="non-scaling-stroke"
                      />
                    );
                  })()}
                <path class="sketch__connector-line" d={preview.route.d} />
                <polygon class="sketch__connector-arrow" points={connectorArrowPoints(preview.route)} />
              </g>
            )}
          </svg>
          {textEdit && textEdit.kind === 'note' && (
            <textarea
              class="sketch__note-input"
              aria-label={tr("Текст заметки")}
              style={{
                left: `${textEdit.x * scale}px`,
                top: `${textEdit.y * scale}px`,
                width: `${Math.max(120, (textEdit.w ?? STICKY_NOTE_DEFAULT_W) * scale)}px`,
                height: `${Math.max(56, (textEdit.h ?? STICKY_NOTE_DEFAULT_H) * scale)}px`,
              }}
              value={textEdit.value}
              autoFocus
              placeholder={tr("Текст заметки…")}
              onInput={(e) => setTextEdit({ ...textEdit, value: e.currentTarget.value })}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setTextEdit(null);
                } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  commitText();
                }
              }}
            />
          )}
          {confirmClearLayer && (
            <ConfirmDialog
              open={confirmClearLayer}
              title={tr("Очистить слой")}
              message={tr("Слой будет очищен без возможности отмены. Продолжить?")}
              confirmLabel={tr("Очистить слой")}
              onConfirm={() => {
                setConfirmClearLayer(false);
                clearLayer();
              }}
              onCancel={() => setConfirmClearLayer(false)}
            />
          )}
          {textEdit && textEdit.kind !== 'note' && (
            <input
              class="sketch__text-input"
              style={{
                left: `${textEdit.x * scale}px`,
                top: `${textEdit.y * scale}px`,
              }}
              value={textEdit.value}
              autoFocus
              placeholder={tr("Текст…")}
              onInput={(e) => setTextEdit({ ...textEdit, value: e.currentTarget.value })}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitText();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setTextEdit(null);
                }
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
