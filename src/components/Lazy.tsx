import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';

export interface LazyLoader<C = ComponentType<any>> {
  /** Уже загруженный компонент или null, если загрузка ещё не завершилась. */
  peek(): C | null;
  /** Запускает загрузку (или возвращает уже идущую/готовую) и кэширует результат. */
  load(): Promise<C>;
}

/**
 * Чистая фабрика ленивого загрузчика: кэширует компонент и дедуплицирует
 * параллельные загрузки. Неудачный импорт не кэшируется — следующая попытка
 * повторит загрузку. Вынесено отдельно, чтобы тестировать без DOM.
 */
export function createLazyLoader<C = ComponentType<any>>(
  importer: () => Promise<Record<string, unknown>>,
  exportName: string,
): LazyLoader<C> {
  let cached: C | null = null;
  let pending: Promise<C> | null = null;
  return {
    peek: () => cached,
    load(): Promise<C> {
      if (cached) return Promise.resolve(cached);
      if (!pending) {
        pending = importer()
          .then((mod) => {
            const component = mod[exportName] as C | undefined;
            if (!component) throw new Error(`Lazy component "${exportName}" not found`);
            cached = component;
            return component;
          })
          .catch((err) => {
            pending = null;
            throw err;
          });
      }
      return pending;
    },
  };
}

/**
 * Ленивая загрузка тяжёлого диалога: модуль импортируется только при первом
 * открытии (open=true), а закрытый диалог не рендерит DOM и не грузит код.
 */
export function lazyNamedWhenOpen<P extends { open?: boolean }>(
  loader: () => Promise<Record<string, unknown>>,
  exportName: string,
  openProp = 'open',
): ComponentType<P> {
  const lazy = createLazyLoader<ComponentType<any>>(loader, exportName);

  function LazyDialog(props: P) {
    const open = Boolean((props as Record<string, unknown>)[openProp]);
    const [Comp, setComp] = useState<ComponentType<any> | null>(() => lazy.peek());
    useEffect(() => {
      if (!open) return undefined;
      if (lazy.peek()) {
        setComp(() => lazy.peek());
        return undefined;
      }
      let alive = true;
      lazy
        .load()
        .then((component) => {
          if (alive) setComp(() => component);
        })
        .catch(() => {
          if (alive) setComp(null);
        });
      return () => {
        alive = false;
      };
    }, [open]);
    if (!open) return null;
    return Comp ? <Comp {...(props as any)} /> : null;
  }

  return LazyDialog as ComponentType<P>;
}

/**
 * Ленивая загрузка условно рендерящегося компонента (блоки, панели, доска,
 * граф). Пока predicate (если задан) возвращает false — рендерится null и
 * модуль не грузится. При первом показе асинхронно выполняет import() и
 * рендерит компонент; ошибка загрузки не роняет приложение (рендерится null).
 */
export function lazyWhen<P>(
  loader: () => Promise<Record<string, unknown>>,
  exportName: string,
  predicate?: (props: P) => boolean,
): ComponentType<P> {
  const lazy = createLazyLoader<ComponentType<any>>(loader, exportName);

  function LazyWhen(props: P) {
    const visible = predicate ? Boolean(predicate(props)) : true;
    const [Comp, setComp] = useState<ComponentType<any> | null>(() => lazy.peek());
    useEffect(() => {
      if (!visible) return undefined;
      if (lazy.peek()) {
        setComp(() => lazy.peek());
        return undefined;
      }
      let alive = true;
      lazy
        .load()
        .then((component) => {
          if (alive) setComp(() => component);
        })
        .catch(() => {
          if (alive) setComp(null);
        });
      return () => {
        alive = false;
      };
    }, [visible]);
    if (!visible) return null;
    return Comp ? <Comp {...(props as any)} /> : null;
  }

  return LazyWhen as ComponentType<P>;
}
