import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Toast, ToastStore } from '../core/toasts';

export interface ToastsProps {
  store: ToastStore;
}

interface ToastItem {
  toast: Toast;
  leaving?: boolean;
}

/** Длительность анимации исчезновения тоста (совпадает с CSS `m-toast-out`). */
const LEAVE_MS = 180;

export function Toasts({ store }: ToastsProps): JSX.Element | null {
  const [items, setItems] = useState<ToastItem[]>(() => store.list().map((toast) => ({ toast })));
  const timersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;

    const sync = (list: Toast[]) => {
      setItems((prev) => {
        // Актуальные тосты (если тост «вернулся» — отменяем его исчезновение).
        const next: ToastItem[] = list.map((toast) => {
          const timer = timers.get(toast.id);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            timers.delete(toast.id);
          }
          return { toast };
        });

        // Тосты, которых больше нет в сторе: оставляем на мгновение в классе is-leaving.
        const leaving: ToastItem[] = prev
          .filter((p) => !list.some((t) => t.id === p.toast.id))
          .map((p) => {
            if (p.leaving) return p;
            if (!timers.has(p.toast.id)) {
              const timer = window.setTimeout(() => {
                timers.delete(p.toast.id);
                setItems((cur) => cur.filter((c) => c.toast.id !== p.toast.id));
              }, LEAVE_MS);
              timers.set(p.toast.id, timer);
            }
            return { toast: p.toast, leaving: true };
          });

        return [...next, ...leaving];
      });
    };

    sync(store.list());
    const unsub = store.subscribe(sync);
    return () => {
      unsub();
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, [store]);

  if (items.length === 0) return null;

  return (
    <div class="toasts" role="status" aria-live="polite">
      {items.map(({ toast: t, leaving }) => (
        <div class={'toast toast--' + t.kind + (leaving ? ' is-leaving' : '')} key={t.id}>
          <span class="toast__text">{t.text}</span>
          <button
            type="button"
            class="toast__close"
            aria-label="Закрыть уведомление"
            onClick={() => store.dismiss(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
