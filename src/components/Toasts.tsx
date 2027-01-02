import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Toast, ToastStore } from '../core/toasts';
import { PRESENCE_EXIT_MS } from '../core/motion';
import { usePresence } from './usePresence';

export interface ToastsProps {
  store: ToastStore;
}

/** Длительность анимации исчезновения тоста (совпадает с CSS `m-toast-out`). */
const LEAVE_MS = PRESENCE_EXIT_MS;

export function Toasts({ store }: ToastsProps): JSX.Element | null {
  const [list, setList] = useState<Toast[]>(() => store.list());

  // Следим за стором: тосты приходят и уходят, presence додерживает уходящие.
  useEffect(() => {
    setList(store.list());
    const unsub = store.subscribe((next) => setList(next));
    return () => {
      unsub();
    };
  }, [store]);

  // Вход анимирует CSS (`m-toast-in`), presence отвечает только за выход:
  // убранный из стора тост остаётся в DOM с классом is-leaving до конца анимации.
  const views = usePresence<Toast>(
    list.map((toast) => ({ key: toast.id, item: toast })),
    { enterMs: 0, exitMs: LEAVE_MS },
  );

  if (views.length === 0) return null;

  return (
    <div class="toasts" role="status" aria-live="polite">
      {views.map((view) => {
        const t = view.item;
        if (!t) return null;
        return (
          <div
            class={'toast toast--' + t.kind + (view.leaving ? ' is-leaving' : '')}
            key={view.key}
          >
            <span class="toast__text">{t.text}</span>
            <button
              type="button"
              class="toast__close"
              aria-label={tr("Закрыть уведомление")}
              onClick={() => store.dismiss(t.id)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
