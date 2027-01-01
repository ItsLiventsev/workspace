/**
 * Хранилище всплывающих уведомлений (тостов).
 * Чистая логика без DOM: подходит для браузера, Electron и тестов.
 */

export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: string;
  kind: ToastKind;
  text: string;
  createdAt: number;
}

export interface PushToastOptions {
  kind?: ToastKind;
  durationMs?: number;
  /** если задан — повторный push с тем же id заменяет существующий тост */
  id?: string;
}

/** Длительность показа тоста по умолчанию, мс. */
export const TOAST_DEFAULT_DURATION = 4000;

/** Максимальное число одновременно видимых тостов. */
export const TOAST_MAX = 5;

/** Подписчик на изменения списка тостов. */
export type ToastListener = (list: Toast[]) => void;

let idCounter = 0;

/** Генерирует уникальный идентификатор тоста. */
function nextToastId(): string {
  idCounter += 1;
  return `t-${idCounter}-${Date.now()}`;
}

export class ToastStore {
  private toasts: Toast[] = [];
  private listeners = new Set<ToastListener>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Подписывает на изменения; возвращает функцию отписки. */
  subscribe(fn: ToastListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Показывает тост; возвращает созданный объект тоста. */
  push(text: string, opts?: PushToastOptions): Toast {
    const id = opts?.id ?? nextToastId();
    const toast: Toast = {
      id,
      kind: opts?.kind ?? 'info',
      text,
      createdAt: Date.now(),
    };

    // Старый таймер (при замене по id) больше не нужен.
    this.clearTimer(id);

    const index = this.toasts.findIndex((t) => t.id === id);
    if (index >= 0) {
      this.toasts[index] = toast;
    } else {
      this.toasts.push(toast);
    }

    while (this.toasts.length > TOAST_MAX) {
      const oldest = this.toasts.shift();
      if (oldest) this.clearTimer(oldest.id);
    }

    const duration = opts?.durationMs ?? TOAST_DEFAULT_DURATION;
    // durationMs === 0 — «липкий» тост без автоскрытия.
    if (duration !== 0) {
      const timer = globalThis.setTimeout(() => {
        this.timers.delete(id);
        this.dismiss(id);
      }, duration);
      this.timers.set(id, timer);
    }

    this.notify();
    return toast;
  }

  /** Закрывает тост по id. */
  dismiss(id: string): void {
    const index = this.toasts.findIndex((t) => t.id === id);
    this.clearTimer(id);
    if (index < 0) return;
    this.toasts.splice(index, 1);
    this.notify();
  }

  /** Удаляет все тосты и их таймеры; уведомляет подписчиков один раз. */
  clear(): void {
    for (const timer of this.timers.values()) {
      globalThis.clearTimeout(timer);
    }
    this.timers.clear();
    this.toasts = [];
    this.notify();
  }

  /** Возвращает копию списка тостов. */
  list(): Toast[] {
    return this.toasts.slice();
  }

  private clearTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  private notify(): void {
    for (const fn of Array.from(this.listeners)) {
      fn(this.toasts.slice());
    }
  }
}

export function createToastStore(): ToastStore {
  return new ToastStore();
}
