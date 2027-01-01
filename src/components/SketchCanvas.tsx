import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Sketch, SketchBackground, SketchItem, SketchRect, SketchTool } from '../core/sketch';
import {
  addItem,
  deleteItems,
  drawSketch,
  eraseAt,
  getBackground,
  hitItem,
  layerLocked,
  layerName,
  layerOpacity,
  layerVisible,
  moveItems,
  renameLayer,
  selectItems,
  selectionBounds,
  setActiveLayer,
  setBackground,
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

const TOOLS: { id: SketchTool; label: string }[] = [
  { id: 'select', label: 'Выделение' },
  { id: 'pen', label: 'Перо' },
  { id: 'marker', label: 'Маркер' },
  { id: 'pencil', label: 'Карандаш' },
  { id: 'eraser', label: 'Ластик' },
  { id: 'line', label: 'Линия' },
  { id: 'rect', label: 'Прямоугольник' },
  { id: 'ellipse', label: 'Окружность' },
  { id: 'arrow', label: 'Стрелка' },
  { id: 'text', label: 'Текст' },
];

const BACKGROUNDS: { id: SketchBackground; label: string }[] = [
  { id: 'none', label: 'Нет' },
  { id: 'grid', label: 'Сетка' },
  { id: 'dots', label: 'Точки' },
  { id: 'lines', label: 'Линии' },
];

type SelectDrag =
  | { mode: 'marquee'; startX: number; startY: number }
  | { mode: 'move'; startX: number; startY: number; ids: string[]; base: Sketch };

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

export function SketchCanvas({ sketch, onChange }: SketchCanvasProps) {
  const [tool, setTool] = useState<SketchTool>('pen');
  const [color, setColor] = useState('#161616');
  const [size, setSize] = useState(3);
  const [draft, setDraft] = useState<SketchItem | null>(null);
  const [textEdit, setTextEdit] = useState<{ x: number; y: number; value: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<SketchRect | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const eraserPointsRef = useRef<[number, number][]>([]);
  const draftRef = useRef<SketchItem | null>(null);
  const selectDragRef = useRef<SelectDrag | null>(null);
  const marqueeRef = useRef<SketchRect | null>(null);
  const selectedRef = useRef<string[]>([]);
  const sketchRef = useRef(sketch);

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

  const putDraft = (d: SketchItem | null) => {
    draftRef.current = d;
    setDraft(d);
  };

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
  }, [sketch, draft, selectedIds, marquee]);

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
    if (next === tool) return;
    putSelection([]);
    putMarquee(null);
    selectDragRef.current = null;
    draggingRef.current = false;
    eraserPointsRef.current = [];
    putDraft(null);
    setTool(next);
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

  const exportPng = () => {
    const c = document.createElement('canvas');
    c.width = sketch.width;
    c.height = sketch.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawSketch(ctx, sketch, null, '#ffffff');
    c.toBlob((blob) => {
      if (blob) downloadBlob(blob, 'sketch.png');
    }, 'image/png');
  };

  const exportSvg = () => {
    downloadBlob(new Blob([toSVG(sketch)], { type: 'image/svg+xml' }), 'sketch.svg');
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

  return (
    <div class="sketch">
      <div class="sketch__bar">
        <div class="sketch__tools" role="group" aria-label="Инструменты">
          {TOOLS.map((t) => (
            <button
              type="button"
              key={t.id}
              class={tool === t.id ? 'sketch__tool is-active' : 'sketch__tool'}
              aria-pressed={tool === t.id}
              aria-label={t.label}
              title={t.label}
              onClick={() => chooseTool(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div class="sketch__opts">
          <input
            type="color"
            class="sketch__color"
            aria-label="Цвет"
            value={color}
            onInput={(e) => setColor(e.currentTarget.value)}
          />
          <label class="sketch__size">
            Толщина
            <input
              type="range"
              min="1"
              max="20"
              value={size}
              onInput={(e) => setSize(Number(e.currentTarget.value))}
            />
            <span>{size}</span>
          </label>
          <label class="sk__bg-wrap">
            Фон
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
          </label>
        </div>

        <div class="sketch__layers" role="group" aria-label="Слои">
          {sketch.layers.map((layer, i) => {
            const visible = layerVisible(layer);
            return (
              <span class="sketch__layer" key={layer.id}>
                <button
                  type="button"
                  class={i === sketch.activeLayer ? 'sketch__layer-btn is-active' : 'sketch__layer-btn'}
                  aria-pressed={i === sketch.activeLayer}
                  title={layerName(layer, i)}
                  onClick={() => onChange(setActiveLayer(sketch, i))}
                >
                  {i + 1}
                </button>
                <button
                  type="button"
                  class="sketch__eye"
                  aria-label={visible ? 'Скрыть слой' : 'Показать слой'}
                  title={visible ? 'Скрыть слой' : 'Показать слой'}
                  onClick={() => onChange(toggleLayerVisible(sketch, i))}
                >
                  {visible ? '👁' : '—'}
                </button>
              </span>
            );
          })}
        </div>

        <div class="sketch__export">
          <button type="button" class="sketch__btn" onClick={clearLayer} disabled={activeLocked}>
            Очистить слой
          </button>
          <button type="button" class="sketch__btn" onClick={exportPng}>
            PNG
          </button>
          <button type="button" class="sketch__btn" onClick={exportSvg}>
            SVG
          </button>
        </div>
      </div>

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
