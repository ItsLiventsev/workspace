import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/**
 * Ленивая загрузка тяжёлого диалога: модуль импортируется только при первом
 * открытии (open=true), а закрытый диалог не рендерит DOM и не грузит код.
 */
export function lazyNamedWhenOpen<P extends { open?: boolean }>(
  loader: () => Promise<Record<string, unknown>>,
  exportName: string,
  openProp = 'open',
): ComponentType<P> {
  let cached: ComponentType<any> | null = null;
  let pending: Promise<ComponentType<any>> | null = null;

  function LazyDialog(props: P) {
    const open = Boolean((props as Record<string, unknown>)[openProp]);
    const [Comp, setComp] = useState<ComponentType<any> | null>(() => cached);
    useEffect(() => {
      if (!open) return undefined;
      if (cached) {
        setComp(() => cached);
        return undefined;
      }
      let alive = true;
      pending ??= loader().then((mod) => {
        const component = mod[exportName] as ComponentType<any>;
        if (!component) throw new Error(`Lazy component "${exportName}" not found`);
        cached = component;
        return component;
      });
      pending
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
