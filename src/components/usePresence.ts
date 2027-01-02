/**
 * usePresence — Preact-хук presence-анимаций поверх core/motion.
 *
 * Держит элементы в дереве, пока идёт анимация исчезновения (leaving),
 * и помечает новые элементы фазой entering на время анимации появления.
 * Возвращает элементы в порядке исходного списка, а уходящие — в конце.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  PRESENCE_ENTER_MS,
  PRESENCE_EXIT_MS,
  createPresenceTimeline,
  isReducedMotion,
  type PresencePhase,
  type PresenceSource,
  type PresenceTimeline,
} from '../core/motion';

export interface UsePresenceOptions {
  /** Длительность входа новых элементов, мс (по умолчанию PRESENCE_ENTER_MS). */
  enterMs?: number;
  /** Длительность исчезновения удалённых элементов, мс (по умолчанию PRESENCE_EXIT_MS). */
  exitMs?: number;
  /** Явное переопределение reduced-motion; по умолчанию — isReducedMotion(). */
  reduced?: boolean;
}

export interface PresenceView<T = unknown> {
  key: string;
  /** Последние данные элемента (сохраняются, пока элемент уходит). */
  item: T | undefined;
  phase: PresencePhase;
  entering: boolean;
  leaving: boolean;
}

/**
 * Пример:
 *   const views = usePresence(list.map((t) => ({ key: t.id, item: t })), { exitMs: 180 });
 *   views.map((v) => <Row key={v.key} class={v.leaving ? 'is-leaving' : ''} data={v.item} />);
 */
export function usePresence<T = unknown>(
  items: readonly PresenceSource<T>[],
  options?: UsePresenceOptions,
): PresenceView<T>[] {
  const enterMs =
    typeof options?.enterMs === 'number' && Number.isFinite(options.enterMs)
      ? Math.max(0, options.enterMs)
      : PRESENCE_ENTER_MS;
  const exitMs =
    typeof options?.exitMs === 'number' && Number.isFinite(options.exitMs)
      ? Math.max(0, options.exitMs)
      : PRESENCE_EXIT_MS;
  const reduced = typeof options?.reduced === 'boolean' ? options.reduced : isReducedMotion();

  const timelineRef = useRef<PresenceTimeline<T> | null>(null);
  if (!timelineRef.current) {
    timelineRef.current = createPresenceTimeline<T>(items, { enterMs, exitMs, reduced });
  }
  const timeline = timelineRef.current;
  const [, bump] = useState(0);

  // Подписка на изменения presence-состояния (таймеры входа/выхода).
  useEffect(() => {
    const unsubscribe = timeline.subscribe(() => bump((v) => v + 1));
    return () => {
      unsubscribe();
      timeline.dispose();
      if (timelineRef.current === timeline) timelineRef.current = null;
    };
  }, [timeline]);

  // Настройки могли измениться (например, переключили «Уменьшить движение»).
  useLayoutEffect(() => {
    timeline.configure({ enterMs, exitMs, reduced });
  }, [timeline, enterMs, exitMs, reduced]);

  // Сверяем список после каждого рендера: update идемпотентен и не уведомляет без изменений.
  useLayoutEffect(() => {
    timeline.update(items);
  });

  const state = timeline.state();
  return state.entries.map((entry) => ({
    key: entry.key,
    item: entry.item as T | undefined,
    phase: entry.phase,
    entering: entry.phase === 'entering',
    leaving: entry.phase === 'leaving',
  }));
}

export default usePresence;
