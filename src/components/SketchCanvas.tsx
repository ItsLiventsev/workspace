import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { newId } from '../core/ids';
import type { Sketch, SketchBackground, SketchItem, SketchRect, SketchTool } from '../core/sketch';
import {
  addImage,
  addItem,
  bringToFront,
  deleteItems,
  drawSelection,
  drawSketch,
  duplicateSelection,
  eraseAt,
  exportSelectionSvg,
  getBackground,
  hitItem,
  layerLocked,
  layerName,
  layerOpacity,
  layerVisible,
  moveItems,
  preloadImages,
  renameLayer,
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
} from '../core/sketch';

export interface SketchCanvasProps {
  sketch: Sketch;
  onChange: (next: Sketch) => void;
}

const TOOLS: { id: SketchTool; label: string; key: string }[] = [
  { id: 'select', label: 'Выделение', key: 'v' },
  { id: 'rect', label: 'Прямоугольник', key: 'r' },
  { id: 'ellipse', label: 'Окружность', key: 'o' },
  { id: 'arrow', label: 'Стрелка', key: 'a' },
  { id: 'line', label: 'Линия', key: 'l' },
  { id: 'pen', label: 'Перо', key: 'p' },
  { id: 'marker', label: 'Маркер', key: 'm' },
  { id: 'pencil', label: 'Карандаш', key: 'b' },
  { id: 'text', label: 'Текст', key: 't' },
  { id: 'eraser', label: 'Ластик', key: 'e' },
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
  | 'back';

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
    default:
      return null;
  }
}

const BACKGROUNDS: { id: SketchBackground; label: string }[] = [
  { id: 'none', label: 'Нет' },
  { id: 'grid', label: 'Сетка' },
  { id: 'dots', label: 'Точки' },
  { id: 'lines', label: 'Линии' },
];

type CanvasPoint = { x: number; y: number };

type SelectDrag =
  | { mode: 'marquee'; startX: number; startY: number }
  | { mode: 'lasso'; points: CanvasPoint[] }
  | { mode: 'move'; startX: number; startY: number; ids: string[]; base: Sketch };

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
    if (!layerVisible(layer) || layerLocked(layer)) continue;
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

export function SketchCanvas({ sketch, onChange }: SketchCanvasProps) {
  const [tool, setTool] = useState<SketchTool>('pen');
  const [color, setColor] = useState('#161616');
  const [size, setSize] = useState(3);
  const [draft, setDraft] = useState<SketchItem | null>(null);
  const [textEdit, setTextEdit] = useState<{ x: number; y: number; value: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<SketchRect | null>(null);
  const [lasso, setLasso] = useState<CanvasPoint[] | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hoveredRef = useRef(false);
  const [lassoMode, setLassoMode] = useState(false);
  const [hasClipboard, setHasClipboard] = useState(clipboardItems.length > 0);
  const [imageTick, setImageTick] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draggingRef = useRef(false);
  const eraserPointsRef = useRef<[number, number][]>([]);
  const draftRef = useRef<SketchItem | null>(null);
  const selectDragRef = useRef<SelectDrag | null>(null);
  const marqueeRef = useRef<SketchRect | null>(null);
  const lassoRef = useRef<CanvasPoint[] | null>(null);
  const selectedRef = useRef<string[]>([]);
  const sketchRef = useRef(sketch);
  const copyRef = useRef<() => void>(() => {});
  const pasteRef = useRef<() => void>(() => {});
  const duplicateRef = useRef<() => void>(() => {});

  sketchRef.current = sketch;
  selectedRef.current = selectedIds;

  const putSelection = (ids: string[]) => {
    selectedRef.current = ids;
    setSelectedIds(ids);
  };

  const putMarquee = (rect: SketchRect | null) => {
    marqueeRef.current = rect;
    setMarquee(rect);
  };

  const putLasso = (pts: CanvasPoint[] | null) => {
    lassoRef.current = pts;
    setLasso(pts);
  };

  const putDraft = (d: SketchItem | null) => {
    draftRef.current = d;
    setDraft(d);
  };

  useEffect(() => {
    setImageLoadListener(() => setImageTick((v) => v + 1));
    return () => setImageLoadListener(null);
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawSketch(ctx, sketch, draft);
    if (selectedIds.length) {
      const b = selectionBounds(sketch, selectedIds);
      if (b) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#3b6cf6';
        ctx.strokeRect(Math.round(b.x) - 4.5, Math.round(b.y) - 4.5, Math.round(b.w) + 9, Math.round(b.h) + 9);
        ctx.restore();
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
  }, [sketch, draft, selectedIds, marquee, lasso, imageTick]);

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
        if (selectedRef.current.length) putSelection([]);
        putMarquee(null);
        putLasso(null);
        selectDragRef.current = null;
        draggingRef.current = false;
        return;
      }
      if (typing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRef.current.length) {
        e.preventDefault();
        const ids = selectedRef.current;
        onChange(deleteItems(sketchRef.current, ids));
        putSelection([]);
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
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      c.setPointerCapture(e.pointerId);
    } catch {
      /* не критично */
    }
    const [x, y] = toCanvas(e);
    const current = sketchRef.current;

    if (tool === 'select') {
      const ids = selectedRef.current;
      const b = ids.length ? selectionBounds(current, ids) : null;
      if (b && x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6) {
        selectDragRef.current = { mode: 'move', startX: x, startY: y, ids: [...ids], base: current };
      } else if (lassoMode) {
        if (ids.length) putSelection([]);
        selectDragRef.current = { mode: 'lasso', points: [{ x, y }] };
        putLasso([{ x, y }]);
      } else {
        if (ids.length) putSelection([]);
        selectDragRef.current = { mode: 'marquee', startX: x, startY: y };
        putMarquee({ x, y, w: 0, h: 0 });
      }
      draggingRef.current = true;
      return;
    }

    const activeLayer = current.layers[current.activeLayer];
    if (activeLayer && layerLocked(activeLayer)) return;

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
    } else {
      putDraft({ kind: 'shape', shape: tool, x1: x, y1: y, x2: x, y2: y, color, size });
    }
  };

  const onPointerMove = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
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
      } else {
        const dx = x - drag.startX;
        const dy = y - drag.startY;
        if (dx === 0 && dy === 0) return;
        onChange(moveItems(drag.base, drag.ids, dx, dy));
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
      if (e) {
        const [x, y] = toCanvas(e);
        const dx = x - drag.startX;
        const dy = y - drag.startY;
        if (dx !== 0 || dy !== 0) onChange(moveItems(drag.base, drag.ids, dx, dy));
      }
      return;
    }
    if (tool === 'eraser') {
      const pts = eraserPointsRef.current;
      eraserPointsRef.current = [];
      if (pts.length) onChange(eraseAt(sketch, pts, 12));
      return;
    }
    const d = draftRef.current;
    putDraft(null);
    if (!d) return;
    if (d.kind === 'stroke' && d.points.length === 0) return;
    if (d.kind === 'shape' && Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < 3) return;
    onChange(addItem(sketch, d));
  };

  const commitText = () => {
    if (!textEdit) return;
    const value = textEdit.value.trim();
    if (value) {
      const fontSize = Math.max(16, size * 4);
      onChange(addItem(sketch, { kind: 'text', x: textEdit.x, y: textEdit.y, text: value, color, size: fontSize }));
    }
    setTextEdit(null);
  };

  const onDoubleClick = (e: JSX.TargetedMouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) * c.width) / rect.width);
    const y = Math.round(((e.clientY - rect.top) * c.height) / rect.height);
    const layer = sketch.layers[sketch.activeLayer];
    if (!layer || layerLocked(layer)) return;
    for (let i = layer.items.length - 1; i >= 0; i--) {
      const it = layer.items[i];
      if (it.kind === 'text' && hitItem(it, x, y)) {
        setTextEdit({ x: it.x, y: it.y, value: it.text });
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
    if (!active || layerLocked(active)) return;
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
    sketchRef.current = next;
    onChange(next);
    putSelection(newIds);
  };

  const duplicateCurrentSelection = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const res = duplicateSelection(sketchRef.current, ids);
    if (res.sketch === sketchRef.current) return;
    sketchRef.current = res.sketch;
    onChange(res.sketch);
    putSelection(res.ids);
  };

  const bringSelectionToFront = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const next = bringToFront(sketchRef.current, ids);
    if (next === sketchRef.current) return;
    sketchRef.current = next;
    onChange(next);
  };

  const sendSelectionToBack = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const next = sendToBack(sketchRef.current, ids);
    if (next === sketchRef.current) return;
    sketchRef.current = next;
    onChange(next);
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
        if (layer && layerLocked(layer)) return;
        const nw = probe.naturalWidth || 1;
        const nh = probe.naturalHeight || 1;
        const boxW = Math.max(16, current.width / 2);
        const boxH = Math.max(16, current.height / 2);
        const scale = Math.min(1, boxW / nw, boxH / nh);
        const w = Math.max(16, Math.round(nw * scale));
        const h = Math.max(16, Math.round(nh * scale));
        const x = Math.round((current.width - w) / 2);
        const y = Math.round((current.height - h) / 2);
        onChange(addImage(current, { x, y, w, h, src, layer: current.activeLayer }));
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
    const next: Sketch = {
      ...sketch,
      layers: sketch.layers.map((layer, i) =>
        i === sketch.activeLayer ? { ...layer, items: [] } : layer,
      ),
    };
    onChange(next);
  };

  const activeLayer = sketch.layers[sketch.activeLayer];
  const activeLocked = activeLayer ? layerLocked(activeLayer) : false;
  const bg = getBackground(sketch);
  const canvasCursor = activeLocked && tool !== 'select' ? 'not-allowed' : tool === 'select' ? 'default' : 'crosshair';

  const toggleActiveLock = () => {
    const layer = sketch.layers[sketch.activeLayer];
    if (!layer) return;
    onChange(setLayerLocked(sketch, layer.id, !layerLocked(layer)));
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
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRef.current.length) {
        e.preventDefault();
        onChange(deleteItems(sketch, selectedRef.current));
        selectedRef.current = [];
        setSelectedIds([]);
        return;
      }
      if (e.key === 'Escape') {
        selectedRef.current = [];
        setSelectedIds([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sketch, onChange]);

  return (
    <div
      class="sketch"
      ref={rootRef}
      onPointerEnter={() => {
        hoveredRef.current = true;
      }}
      onPointerLeave={() => {
        hoveredRef.current = false;
      }}
    >
      <div class="sketch__bar">
        <div class="sketch__tools" role="group" aria-label="Инструменты">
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

        <div class="sketch__opts">
          <input
            type="color"
            class="sketch__color"
            aria-label="Цвет"
            title="Цвет"
            value={color}
            onInput={(e) => setColor(e.currentTarget.value)}
          />
          <label class="sketch__size" title={`Толщина: ${size}`}>
            <input
              type="range"
              min="1"
              max="20"
              aria-label="Толщина"
              value={size}
              onInput={(e) => setSize(Number(e.currentTarget.value))}
            />
            <span class="sketch__size-val">{size}</span>
          </label>
          <select
            class="sk__bg"
            aria-label="Фон"
            title="Фон холста"
            value={bg}
            onChange={(e) => onChange(setBackground(sketch, e.currentTarget.value as SketchBackground))}
          >
            {BACKGROUNDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>

        <span class="sketch__sep" aria-hidden="true" />

        <div class="sketch__export" role="group" aria-label="Холст и слои">
          <button
            type="button"
            class="sketch__btn sk__img-btn"
            aria-label="Вставить картинку на холст"
            title="Вставить картинку на холст"
            disabled={activeLocked}
            onClick={openImageDialog}
          >
            <ToolIcon id="image" />
          </button>
          <button
            type="button"
            class={lassoMode ? 'sketch__btn sk__lasso-btn is-active' : 'sketch__btn sk__lasso-btn'}
            aria-label="Лассо"
            aria-pressed={lassoMode}
            title="Выделение лассо"
            onClick={toggleLasso}
          >
            <ToolIcon id="lasso" />
          </button>
          <button
            type="button"
            class={activeLocked ? 'sketch__btn is-active' : 'sketch__btn'}
            aria-label={activeLocked ? 'Разблокировать слой' : 'Заблокировать слой'}
            aria-pressed={activeLocked}
            title={activeLocked ? 'Разблокировать слой' : 'Заблокировать слой'}
            onClick={toggleActiveLock}
          >
            <ToolIcon id={activeLocked ? 'lock' : 'unlock'} />
          </button>
          <button
            type="button"
            class={layersOpen ? 'sketch__btn is-active' : 'sketch__btn'}
            aria-label="Слои"
            aria-pressed={layersOpen}
            title="Слои"
            onClick={() => setLayersOpen((v) => !v)}
          >
            <ToolIcon id="layers" />
          </button>
          <button
            type="button"
            class="sketch__btn"
            aria-label="Очистить слой"
            title="Очистить слой"
            disabled={activeLocked}
            onClick={clearLayer}
          >
            <ToolIcon id="trash" />
          </button>
          <button
            type="button"
            class="sketch__btn"
            aria-label="Скачать PNG"
            title="Скачать PNG"
            onClick={exportPng}
          >
            <ToolIcon id="png" />
          </button>
          <button
            type="button"
            class="sketch__btn"
            aria-label="Скачать SVG"
            title="Скачать SVG"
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
            <div class="sketch__export" role="group" aria-label="Выделение">
              <button
                type="button"
                class="sketch__btn sk__export-sel-png"
                aria-label="Экспортировать выделение в PNG"
                title="Скачать выделение в PNG"
                onClick={exportSelectionPngFile}
              >
                <ToolIcon id="png" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__export-sel-svg"
                aria-label="Экспортировать выделение в SVG"
                title="Скачать выделение в SVG"
                onClick={exportSelectionSvgFile}
              >
                <ToolIcon id="svg" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__copy-btn"
                aria-label="Копировать выделение"
                title="Копировать (Ctrl+C)"
                onClick={copySelection}
              >
                <ToolIcon id="copy" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__z-front"
                aria-label="На передний план"
                title="На передний план"
                onClick={bringSelectionToFront}
              >
                <ToolIcon id="front" />
              </button>
              <button
                type="button"
                class="sketch__btn sk__z-back"
                aria-label="На задний план"
                title="На задний план"
                onClick={sendSelectionToBack}
              >
                <ToolIcon id="back" />
              </button>
            </div>
          </>
        )}

        {(selectedIds.length > 0 || hasClipboard) && (
          <button
            type="button"
            class="sketch__btn sk__paste-btn"
            aria-label="Вставить"
            title="Вставить (Ctrl+V)"
            disabled={!hasClipboard || activeLocked}
            onClick={pasteFromClipboard}
          >
            <ToolIcon id="paste" />
          </button>
        )}
      </div>

      {layersOpen && (
      <div class="sk__layers" role="group" aria-label="Слои">
        {sketch.layers.map((layer, i) => {
          const active = i === sketch.activeLayer;
          const locked = layerLocked(layer);
          const visible = layerVisible(layer);
          const opacity = layerOpacity(layer);
          const displayName = layer.name ?? layerName(layer, i);
          return (
            <div
              key={layer.id}
              class={
                'sk__layer-row' + (active ? ' is-active' : '') + (locked ? ' is-locked' : '') + (visible ? '' : ' is-hidden')
              }
              onClick={() => {
                if (!active) onChange(setActiveLayer(sketch, i));
              }}
            >
              <span class="sk__layer-num" aria-hidden="true">
                {i + 1}
              </span>
              <input
                type="text"
                class="sk__layer-name"
                aria-label={`Имя слоя ${i + 1}`}
                placeholder={`Слой ${i + 1}`}
                title={layerName(layer, i)}
                value={displayName}
                onInput={(e) => onChange(renameLayer(sketch, layer.id, e.currentTarget.value))}
              />
              <input
                type="range"
                class="sk__layer-opacity"
                min="0"
                max="1"
                step="0.05"
                value={opacity}
                aria-label={`Прозрачность слоя ${i + 1}`}
                title={`Прозрачность: ${Math.round(opacity * 100)}%`}
                onInput={(e) => onChange(setLayerOpacity(sketch, layer.id, Number(e.currentTarget.value)))}
              />
              <span class="sk__layer-opacity-val" aria-hidden="true">
                {Math.round(opacity * 100)}%
              </span>
              <button
                type="button"
                class={locked ? 'sk__layer-lock is-active' : 'sk__layer-lock'}
                aria-pressed={locked}
                aria-label={locked ? 'Разблокировать слой' : 'Заблокировать слой'}
                title={locked ? 'Разблокировать слой' : 'Заблокировать слой'}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(setLayerLocked(sketch, layer.id, !locked));
                }}
              >
                {locked ? '🔒' : '🔓'}
              </button>
              <button
                type="button"
                class={visible ? 'sk__layer-eye' : 'sk__layer-eye is-off'}
                aria-pressed={visible}
                aria-label={visible ? 'Скрыть слой' : 'Показать слой'}
                title={visible ? 'Скрыть слой' : 'Показать слой'}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(setLayerVisible(sketch, layer.id, !visible));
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
          Слой заблокирован — рисование на нём недоступно. Выберите другой слой или снимите блокировку.
        </div>
      )}

      <div class="sketch__stage">
        <canvas
          ref={canvasRef}
          class="sketch__canvas"
          style={{ cursor: canvasCursor }}
          width={sketch.width}
          height={sketch.height}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => onPointerUp(e)}
          onPointerCancel={() => onPointerUp()}
          onDblClick={onDoubleClick}
        />
        {textEdit && (
          <input
            class="sketch__text-input"
            style={{
              left: `${(textEdit.x / sketch.width) * 100}%`,
              top: `${(textEdit.y / sketch.height) * 100}%`,
            }}
            value={textEdit.value}
            autoFocus
            placeholder="Текст…"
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
  );
}
