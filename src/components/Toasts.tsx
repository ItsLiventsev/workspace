import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Toast, ToastStore } from '../core/toasts';

export interface ToastsProps {
  store: ToastStore;
}

export function Toasts({ store }: ToastsProps): JSX.Element | null {
  const [list, setList] = useState<Toast[]>(() => store.list());

  useEffect(() => {
    setList(store.list());
    return store.subscribe(setList);
  }, [store]);

  if (list.length === 0) return null;

  return (
    <div class="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div class={'toast toast--' + t.kind} key={t.id}>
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
