import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Sketch, SketchItem, SketchTool } from '../core/sketch';
import {
  addItem,
  drawSketch,
  eraseAt,
  hitItem,
  setActiveLayer,
  toSVG,
  toggleLayerVisible,
} from '../core/sketch';

export interface SketchCanvasProps {
  sketch: Sketch;
  onChange: (next: Sketch) => void;
}

const TOOLS: { id: SketchTool; label: string }[] = [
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const eraserPointsRef = useRef<[number, number][]>([]);
  const draftRef = useRef<SketchItem | null>(null);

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
  }, [sketch, draft]);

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
    if (tool === 'eraser') {
      eraserPointsRef.current.push([x, y]);
      return;
    }
    const d = draftRef.current;
    if (!d) return;
    if (d.kind === 'stroke') putDraft({ ...d, points: [...d.points, [x, y]] });
    else if (d.kind === 'shape') putDraft({ ...d, x2: x, y2: y });
  };

  const onPointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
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
    if (!layer) return;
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
    const next: Sketch = {
      ...sketch,
      layers: sketch.layers.map((layer, i) =>
        i === sketch.activeLayer ? { ...layer, items: [] } : layer,
      ),
    };
    onChange(next);
  };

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
              onClick={() => setTool(t.id)}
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
        </div>

        <div class="sketch__layers" role="group" aria-label="Слои">
          {sketch.layers.map((layer, i) => (
            <span class="sketch__layer" key={layer.id}>
              <button
                type="button"
                class={i === sketch.activeLayer ? 'sketch__layer-btn is-active' : 'sketch__layer-btn'}
                aria-pressed={i === sketch.activeLayer}
                title={layer.name}
                onClick={() => onChange(setActiveLayer(sketch, i))}
              >
                {i + 1}
              </button>
              <button
                type="button"
                class="sketch__eye"
                aria-label={layer.visible ? 'Скрыть слой' : 'Показать слой'}
                title={layer.visible ? 'Скрыть слой' : 'Показать слой'}
                onClick={() => onChange(toggleLayerVisible(sketch, i))}
              >
                {layer.visible ? '👁' : '—'}
              </button>
            </span>
          ))}
        </div>

        <div class="sketch__export">
          <button type="button" class="sketch__btn" onClick={clearLayer}>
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

      <div class="sketch__stage">
        <canvas
          ref={canvasRef}
          class="sketch__canvas"
          width={sketch.width}
          height={sketch.height}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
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
