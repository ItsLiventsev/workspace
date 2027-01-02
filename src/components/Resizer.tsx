import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import { RESIZE_STEP, clampWidth, resizeWidthFromPointer, type ResizeEdge } from '../core/layout';

export interface ResizerProps {
  /** Край панели, за который тянем: 'right' — правая кромка левой панели, 'left' — левая кромка правой. */
  edge: ResizeEdge;
  width: number;
  min: number;
  max: number;
  /** Ширина при двойном клике / сбросе. */
  defaultWidth: number;
  /** Доступное имя для скринридеров. */
  label: string;
  className?: string;
  /** Необязательный data-атрибут для CSS/тестов. */
  testId?: string;
  onChange: (next: number) => void;
  /** Вызывается при отпускании ручки / шаге с клавиатуры / сбросе — момент сохранения. */
  onCommit: (next: number) => void;
  /** Двойной клик — сброс ширины по умолчанию. */
  onReset: () => void;
  step?: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startWidth: number;
  last: number;
}

export function Resizer({
  edge,
  width,
  min,
  max,
  defaultWidth,
  label,
  className,
  testId,
  onChange,
  onCommit,
  onReset,
  step = RESIZE_STEP,
}: ResizerProps) {
  const dragRef = useRef<DragState | null>(null);

  const safeWidth = clampWidth(width, min, max, defaultWidth);

  const restoreUserSelect = () => {
    if (typeof document !== 'undefined') document.body.style.userSelect = '';
  };

  const onPointerDown = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth: safeWidth,
      last: safeWidth,
    };
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      /* в окружении без pointer capture — перетаскивание всё равно сработает */
    }
    if (typeof document !== 'undefined') document.body.style.userSelect = 'none';
  };

  const onPointerMove = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = resizeWidthFromPointer(
      drag.startWidth,
      drag.startX,
      e.clientX,
      edge,
      min,
      max,
      safeWidth,
    );
    if (next !== drag.last) {
      drag.last = next;
      onChange(next);
    }
  };

  const finish = (e: JSX.TargetedPointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      /* уже отпущено */
    }
    restoreUserSelect();
    if (commit) onCommit(drag.last);
  };

  const onPointerUp = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => finish(e, true);
  const onPointerCancel = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => finish(e, false);

  const onKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (e.key === 'ArrowLeft') {
      next = edge === 'right' ? safeWidth - step : safeWidth + step;
    } else if (e.key === 'ArrowRight') {
      next = edge === 'right' ? safeWidth + step : safeWidth - step;
    } else if (e.key === 'Home') {
      next = min;
    } else if (e.key === 'End') {
      next = max;
    }
    if (next === null) return;
    e.preventDefault();
    const clamped = clampWidth(next, min, max, safeWidth);
    onChange(clamped);
    onCommit(clamped);
  };

  const onDoubleClick = (e: JSX.TargetedMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    onReset();
  };

  const cls = className ? `resizer ${className}` : 'resizer';

  return (
    <div
      class={cls}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={safeWidth}
      title={tr("{0}: перетащите или используйте ←/→, двойной клик — сброс", label)}
      tabIndex={0}
      data-resizer={testId ?? edge}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
      onDblClick={onDoubleClick}
    />
  );
}