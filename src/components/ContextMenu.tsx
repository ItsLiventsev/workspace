import { useLayoutEffect, useRef } from 'preact/hooks';
import { focusActionForKey, isEscapeKey, moveFocusIndex } from '../core/a11y';

export interface CtxItem {
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface ContextMenuProps {
  x: number;
  y: number;
  items: CtxItem[];
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLUListElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // useLayoutEffect: обработчик Escape/стрелок и фокус-возврат должны быть активны
  // синхронно с появлением меню в DOM (до отрисовки), иначе под нагрузкой keydown
  // может прийти раньше пассивного useEffect — меню не закроется по Esc.
  useLayoutEffect(() => {
    const previous = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const enabledIndices = items.reduce<number[]>((acc, it, i) => {
      if (!it.disabled) acc.push(i);
      return acc;
    }, []);

    // Фокус на первый доступный пункт сразу после открытия меню.
    const timer = window.setTimeout(() => {
      const first = enabledIndices[0];
      if (first !== undefined) itemRefs.current[first]?.focus();
      else menuRef.current?.focus();
    }, 0);

    const focusAt = (index: number) => {
      const el = itemRefs.current[index];
      if (el && !el.disabled) el.focus();
    };

    const onKey = (e: KeyboardEvent) => {
      if (isEscapeKey(e.key)) {
        e.preventDefault();
        onClose();
        return;
      }
      const action = focusActionForKey(e.key, { orientation: 'vertical' });
      if (!action) return;
      e.preventDefault();
      const active = document.activeElement as HTMLElement | null;
      const current = itemRefs.current.findIndex((el) => el === active);
      const next = moveFocusIndex(enabledIndices, current, action, { loop: true });
      if (next >= 0) focusAt(next);
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      // Возврат фокуса на элемент-инициатор.
      if (previous && previous.isConnected !== false && typeof previous.focus === 'function') {
        try {
          previous.focus();
        } catch {
          /* элемент может быть недоступен */
        }
      }
    };
  }, [items, onClose]);

  const left = Math.max(8, Math.min(x, window.innerWidth - 240));
  const top = Math.max(8, Math.min(y, window.innerHeight - 40 - items.length * 36));

  return (
    <div
      class="ctx-backdrop"
      onMouseDown={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <ul
        ref={menuRef}
        class="ctx"
        role="menu"
        tabIndex={-1}
        style={{ left: `${left}px`, top: `${top}px` }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {items.map((it, i) => (
          <li key={i} role="none">
            <button
              type="button"
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              role="menuitem"
              tabIndex={-1}
              aria-disabled={it.disabled ? true : undefined}
              class={it.danger ? 'ctx__item is-danger' : 'ctx__item'}
              disabled={it.disabled}
              onClick={() => {
                it.onClick();
                onClose();
              }}
            >
              {it.label}
              {it.hint && <span class="ctx__hint">{it.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
