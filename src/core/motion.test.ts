import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FLIP_DURATION_MS,
  FLIP_EASING,
  FLIP_REST_TRANSFORM,
  FLIP_SAFETY_MS,
  MOTION_STORAGE_KEY,
  PRESENCE_ENTER_MS,
  PRESENCE_EXIT_MS,
  clearFlip,
  commitFlip,
  createPresence,
  createPresenceTimeline,
  flipRects,
  isReducedMotion,
  makeFlipDelta,
  measureRect,
  nextPresence,
  playFlip,
  presenceDelay,
  startViewTransitionSafe,
  toMotionRect,
  updatePresence,
  viewTransitionSupported,
  type FlipDelta,
  type FlipTarget,
  type MotionElement,
  type MotionRect,
  type PresenceState,
  type ViewTransitionCapableDocument,
  type ViewTransitionLike,
} from './motion';

/* ============================ Вспомогательные функции ============================ */

function makeElement(animate?: any): MotionElement & { style: Record<string, string> } {
  const el: MotionElement & { style: Record<string, string> } = { style: {} };
  if (animate !== undefined) el.animate = animate;
  return el;
}

function rect(left: number, top: number, width: number, height: number): MotionRect {
  return { left, top, width, height };
}

async function flushMicrotasks(times = 10): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/* ============================ isReducedMotion ============================ */

describe('isReducedMotion', () => {
  it('в окружении без DOM возвращает false', () => {
    expect(isReducedMotion()).toBe(false);
    expect(isReducedMotion(undefined)).toBe(false);
  });

  it('явное переопределение boolean важнее окружения', () => {
    expect(isReducedMotion(true)).toBe(true);
    expect(isReducedMotion(false)).toBe(false);
  });

  it('принимает строку медиазапроса и объект MediaQueryList', () => {
    expect(isReducedMotion('(prefers-reduced-motion: reduce)')).toBe(true);
    expect(isReducedMotion('(prefers-reduced-motion: no-preference)')).toBe(false);
    expect(isReducedMotion({ matches: true })).toBe(true);
    expect(isReducedMotion({ matches: false })).toBe(false);
  });

  it('учитывает пользовательскую настройку в localStorage', () => {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === MOTION_STORAGE_KEY ? '1' : null),
    });
    expect(isReducedMotion()).toBe(true);

    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === MOTION_STORAGE_KEY ? '0' : null),
    });
    expect(isReducedMotion()).toBe(false);
  });

  it('настройка localStorage имеет приоритет над системным matchMedia', () => {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === MOTION_STORAGE_KEY ? '0' : null),
    });
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true, media: '(prefers-reduced-motion: reduce)' }),
    });
    expect(isReducedMotion()).toBe(false);
  });

  it('читает системный prefers-reduced-motion через matchMedia', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true, media: '(prefers-reduced-motion: reduce)' }),
    });
    expect(isReducedMotion()).toBe(true);
  });

  it('учитывает атрибут data-reduce-motion на <html>', () => {
    vi.stubGlobal('document', {
      documentElement: { dataset: { reduceMotion: 'true' } },
    });
    expect(isReducedMotion()).toBe(true);
  });

  it('не падает, если localStorage выбрасывает исключение', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(isReducedMotion()).toBe(false);
  });
});

/* ============================ toMotionRect / measureRect ============================ */

describe('toMotionRect', () => {
  it('принимает прямоугольник с width/height', () => {
    expect(toMotionRect({ left: 10, top: 20, width: 100, height: 30 })).toEqual({
      left: 10,
      top: 20,
      width: 100,
      height: 30,
    });
  });

  it('вычисляет ширину и высоту из right/bottom', () => {
    expect(toMotionRect({ left: 10, top: 20, right: 110, bottom: 50 })).toEqual({
      left: 10,
      top: 20,
      width: 100,
      height: 30,
    });
  });

  it('отбрасывает невалидные значения', () => {
    expect(toMotionRect(null)).toBeNull();
    expect(toMotionRect(undefined)).toBeNull();
    expect(toMotionRect('nope')).toBeNull();
    expect(toMotionRect({ left: Number.NaN, top: 0, width: 10, height: 10 })).toBeNull();
    expect(toMotionRect({ left: 0, top: 0 })).toBeNull();
  });

  it('отрицательные размеры приводятся к нулю', () => {
    expect(toMotionRect({ left: 0, top: 0, width: -5, height: 10 })).toEqual({
      left: 0,
      top: 0,
      width: 0,
      height: 10,
    });
  });
});

describe('measureRect', () => {
  it('измеряет элемент через getBoundingClientRect', () => {
    const el = { getBoundingClientRect: () => ({ left: 1, top: 2, width: 3, height: 4 }) };
    expect(measureRect(el)).toEqual({ left: 1, top: 2, width: 3, height: 4 });
  });

  it('возвращает null при ошибке измерения и для элемента без метода', () => {
    expect(
      measureRect({
        getBoundingClientRect: () => {
          throw new Error('detached');
        },
      }),
    ).toBeNull();
    expect(measureRect({})).toBeNull();
    expect(measureRect(null)).toBeNull();
  });
});

/* ============================ flipRects ============================ */

describe('flipRects', () => {
  it('вычисляет смещение из конечной позиции в старую', () => {
    const delta = flipRects(rect(100, 20, 80, 28), rect(180, 20, 80, 28));
    expect(delta).not.toBeNull();
    expect(delta!.dx).toBe(-80);
    expect(delta!.dy).toBe(0);
    expect(delta!.sx).toBe(1);
    expect(delta!.sy).toBe(1);
    expect(delta!.changed).toBe(true);
    expect(delta!.transform).toBe('translate3d(-80px, 0px, 0) scale(1, 1)');
  });

  it('учитывает изменение размера через масштаб', () => {
    const delta = flipRects(rect(0, 0, 100, 50), rect(0, 0, 80, 25));
    expect(delta!.dx).toBe(0);
    expect(delta!.dy).toBe(0);
    expect(delta!.sx).toBe(1.25);
    expect(delta!.sy).toBe(2);
    expect(delta!.changed).toBe(true);
  });

  it('для одинаковых прямоугольников changed = false', () => {
    const delta = flipRects(rect(10, 10, 50, 20), rect(10, 10, 50, 20));
    expect(delta).not.toBeNull();
    expect(delta!.changed).toBe(false);
    expect(delta!.transform).toBe(FLIP_REST_TRANSFORM);
  });

  it('игнорирует субпиксельный шум', () => {
    const delta = flipRects(rect(10, 10, 50, 20), rect(10.2, 10, 50.1, 20));
    expect(delta!.changed).toBe(false);
  });

  it('возвращает null для невалидных прямоугольников и нулевого конечного размера', () => {
    expect(flipRects(null, rect(0, 0, 10, 10))).toBeNull();
    expect(flipRects(rect(0, 0, 10, 10), null)).toBeNull();
    expect(flipRects(rect(0, 0, 10, 10), rect(0, 0, 0, 10))).toBeNull();
    expect(flipRects(rect(0, 0, 10, 10), { left: 0, top: 0, width: Number.NaN, height: 10 })).toBeNull();
  });

  it('при нулевом старом размере масштаб остаётся 1', () => {
    const delta = flipRects(rect(0, 0, 0, 0), rect(20, 20, 40, 20));
    expect(delta!.dx).toBe(-20);
    expect(delta!.dy).toBe(-20);
    expect(delta!.sx).toBe(1);
    expect(delta!.sy).toBe(1);
  });
});

describe('makeFlipDelta', () => {
  it('собирает дельту вручную', () => {
    const delta = makeFlipDelta({ dy: 6, sx: 0.94, sy: 0.94 });
    expect(delta.dx).toBe(0);
    expect(delta.dy).toBe(6);
    expect(delta.sx).toBe(0.94);
    expect(delta.sy).toBe(0.94);
    expect(delta.changed).toBe(true);
    expect(delta.transform).toBe('translate3d(0px, 6px, 0) scale(0.94, 0.94)');
  });

  it('без аргументов даёт нейтральную дельту', () => {
    const delta = makeFlipDelta();
    expect(delta.changed).toBe(false);
    expect(delta.transform).toBe(FLIP_REST_TRANSFORM);
  });

  it('подставляет значения по умолчанию для нечисловых полей', () => {
    const delta = makeFlipDelta({ dx: Number.NaN, dy: 4, sx: undefined, sy: Infinity });
    expect(delta.dx).toBe(0);
    expect(delta.dy).toBe(4);
    expect(delta.sx).toBe(1);
    expect(delta.sy).toBe(1);
  });
});

/* ============================ commitFlip / clearFlip ============================ */

describe('commitFlip', () => {
  it('записывает инвертированный transform и возвращает true', () => {
    const el = makeElement();
    const delta = makeFlipDelta({ dx: -40, dy: 8 });
    expect(commitFlip(el, delta)).toBe(true);
    expect(el.style.transform).toBe(delta.transform);
    expect(el.style.transformOrigin).toBe('0 0');
    expect(el.style.willChange).toBe('transform');
  });

  it('ничего не делает для пустой/неизменённой дельты', () => {
    const el = makeElement();
    expect(commitFlip(el, null)).toBe(false);
    expect(commitFlip(el, makeFlipDelta({}))).toBe(false);
    expect(el.style.transform).toBeUndefined();
    expect(commitFlip(null, makeFlipDelta({ dy: 5 }))).toBe(false);
  });

  it('при reduced-motion сразу ставит конечное состояние', () => {
    const el = makeElement();
    el.style.transform = 'translate3d(5px, 5px, 0)';
    el.style.willChange = 'transform';
    expect(commitFlip(el, makeFlipDelta({ dy: 20 }), { reduced: true })).toBe(false);
    expect(el.style.transform).toBe('');
    expect(el.style.willChange).toBe('');
  });

  it('уважает disabled и boolean-переопределение', () => {
    const el = makeElement();
    expect(commitFlip(el, makeFlipDelta({ dy: 20 }), { disabled: true })).toBe(false);
    expect(el.style.transform).toBe('');
    expect(commitFlip(el, makeFlipDelta({ dy: 20 }), true)).toBe(false);
    expect(commitFlip(el, makeFlipDelta({ dy: 20 }), false)).toBe(true);
  });

  it('не падает, если элемент запрещает запись стилей', () => {
    const el: MotionElement = {
      style: {
        set transform(_v: string) {
          throw new Error('readonly');
        },
      },
    };
    expect(commitFlip(el, makeFlipDelta({ dy: 10 }))).toBe(false);
  });
});

describe('clearFlip', () => {
  it('сбрасывает все выставленные inline-стили', () => {
    const el = makeElement();
    el.style.transform = 'translate3d(1px, 1px, 0)';
    el.style.transformOrigin = '0 0';
    el.style.transition = 'transform 100ms linear';
    el.style.willChange = 'transform';
    clearFlip(el);
    expect(el.style).toEqual({ transform: '', transformOrigin: '', transition: '', willChange: '' });
  });

  it('безопасно игнорирует отсутствие элемента', () => {
    expect(() => clearFlip(null)).not.toThrow();
    expect(() => clearFlip(undefined)).not.toThrow();
  });
});

/* ============================ playFlip ============================ */

describe('playFlip', () => {
  it('использует Web Animations API и очищает стили после завершения', async () => {
    const cancel = vi.fn();
    const animate = vi.fn((_frames: any, _options: any) => ({
      finished: Promise.resolve(),
      cancel,
    }));
    const el = makeElement(animate);
    const delta = makeFlipDelta({ dx: -40, dy: 6 });
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const clearTimer = vi.fn();

    const controller = playFlip(
      { el, delta },
      {
        durationMs: 150,
        easing: 'linear',
        setTimer: (fn, ms) => {
          timers.push({ fn, ms });
          return timers.length - 1;
        },
        clearTimer,
      },
    );

    expect(controller.animated).toBe(true);
    expect(animate).toHaveBeenCalledTimes(1);
    const frames = animate.mock.calls[0][0];
    const opts = animate.mock.calls[0][1];
    expect(frames).toEqual([{ transform: delta.transform }, { transform: FLIP_REST_TRANSFORM }]);
    expect(opts).toMatchObject({ duration: 150, easing: 'linear', fill: 'both', delay: 0 });
    // Инверсия снята с inline-стиля перед запуском анимации.
    expect(el.style.transform).toBe('');
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(150 + FLIP_SAFETY_MS);

    await controller.finished;
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(clearTimer).toHaveBeenCalled();
    expect(el.style.transform).toBe('');
    expect(el.style.willChange).toBe('');
    expect(el.style.transformOrigin).toBe('');
  });

  it('использует длительность и easing по умолчанию', async () => {
    const animate = vi.fn((_frames: any, _options: any) => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }));
    const el = makeElement(animate);
    const controller = playFlip({ el, delta: makeFlipDelta({ dy: 10 }) });
    expect(FLIP_DURATION_MS).toBe(180);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: FLIP_DURATION_MS, easing: FLIP_EASING });
    await controller.finished;
  });

  it('без WAAPI использует transition и завершает по таймеру', async () => {
    const el = makeElement();
    let pending: { fn: () => void; ms: number } | null = null;
    const clearTimer = vi.fn();
    const delta = makeFlipDelta({ dy: 10 });
    const controller = playFlip(
      { el, delta },
      {
        durationMs: 200,
        delayMs: 50,
        easing: 'linear',
        setTimer: (fn, ms) => {
          pending = { fn, ms };
          return 7;
        },
        clearTimer,
      },
    );

    expect(controller.animated).toBe(true);
    expect(el.style.transformOrigin).toBe('0 0');
    expect(el.style.transition).toBe('transform 200ms linear 50ms');
    expect(el.style.transform).toBe(FLIP_REST_TRANSFORM);
    expect(pending).not.toBeNull();
    expect(pending!.ms).toBe(200 + 50 + FLIP_SAFETY_MS);

    pending!.fn();
    await controller.finished;
    expect(clearTimer).toHaveBeenCalledWith(7);
    expect(el.style.transition).toBe('');
    expect(el.style.transform).toBe('');
    expect(el.style.transformOrigin).toBe('');
    expect(el.style.willChange).toBe('');
  });

  it('при ошибке el.animate откатывается на transition', async () => {
    const animate = vi.fn(() => {
      throw new Error('WAAPI недоступен');
    });
    const el = makeElement(animate);
    let fire: (() => void) | null = null;
    const controller = playFlip(
      { el, delta: makeFlipDelta({ dy: 12 }) },
      {
        durationMs: 100,
        setTimer: (fn) => {
          fire = fn;
          return 1;
        },
        clearTimer: vi.fn(),
      },
    );

    expect(controller.animated).toBe(true);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(el.style.transition).toBe(`transform 100ms ${FLIP_EASING}`);
    expect(el.style.transform).toBe(FLIP_REST_TRANSFORM);
    fire!();
    await controller.finished;
    expect(el.style.transition).toBe('');
    expect(el.style.transform).toBe('');
  });

  it('при запущенной анимации вызывает getBoundingClientRect для reflow в fallback', () => {
    const getBoundingClientRect = vi.fn(() => ({ left: 0, top: 0, width: 10, height: 10 }));
    const el: MotionElement = { style: {}, getBoundingClientRect };
    playFlip({ el, delta: makeFlipDelta({ dy: 8 }) }, { setTimer: () => 1, clearTimer: vi.fn() });
    expect(getBoundingClientRect).toHaveBeenCalledTimes(1);
  });

  it('при reduced-motion сразу приводит элементы к конечному состоянию', async () => {
    const animate = vi.fn();
    const el = makeElement(animate);
    el.style.transform = 'translate3d(9px, 9px, 0)';
    el.style.willChange = 'transform';

    const controller = playFlip(
      { el, delta: makeFlipDelta({ dy: 20 }) },
      { reduced: true, setTimer: vi.fn(), clearTimer: vi.fn() },
    );

    expect(controller.animated).toBe(false);
    expect(animate).not.toHaveBeenCalled();
    expect(el.style.transform).toBe('');
    expect(el.style.willChange).toBe('');
    await controller.finished;
  });

  it('при reduced через окружение (matchMedia) не анимирует', async () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true, media: '(prefers-reduced-motion: reduce)' }),
    });
    const animate = vi.fn();
    const el = makeElement(animate);
    const controller = playFlip({ el, delta: makeFlipDelta({ dy: 20 }) });
    expect(controller.animated).toBe(false);
    expect(animate).not.toHaveBeenCalled();
    await controller.finished;
  });

  it('при disabled не анимирует', async () => {
    const animate = vi.fn();
    const el = makeElement(animate);
    const controller = playFlip({ el, delta: makeFlipDelta({ dy: 20 }) }, { disabled: true });
    expect(controller.animated).toBe(false);
    expect(animate).not.toHaveBeenCalled();
    await controller.finished;
  });

  it('пропускает цели без изменений, без стиля и с пустой дельтой', async () => {
    const animate = vi.fn((_frames: any, _options: any) => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }));
    const unchanged = makeElement(animate);
    const changed = makeElement(animate);
    const targets: FlipTarget[] = [
      { el: unchanged, delta: makeFlipDelta({}) },
      { el: null, delta: makeFlipDelta({ dy: 10 }) },
      { el: { style: null }, delta: makeFlipDelta({ dy: 10 }) },
      { el: changed, delta: makeFlipDelta({ dy: 10 }) },
    ];
    const controller = playFlip(targets, { setTimer: () => 1, clearTimer: vi.fn() });
    expect(controller.animated).toBe(true);
    expect(animate).toHaveBeenCalledTimes(1);
    // Первый элемент не анимируется и его стиль не трогается.
    expect(unchanged.style.transform).toBeUndefined();
    await controller.finished;
  });

  it('возвращает animated: false, если нет валидных целей', async () => {
    const el = makeElement();
    const controller = playFlip(
      [{ el, delta: makeFlipDelta({}) }, { el: null, delta: null }],
      { setTimer: vi.fn(), clearTimer: vi.fn() },
    );
    expect(controller.animated).toBe(false);
    await controller.finished;
    expect(() => controller.cancel()).not.toThrow();
  });

  it('cancel() останавливает анимацию, очищает стили и резолвит finished', async () => {
    const cancelAnim = vi.fn();
    let resolveAnim: () => void = () => {};
    const animate = vi.fn((_frames: any, _options: any) => ({
      finished: new Promise<void>((r) => {
        resolveAnim = r;
      }),
      cancel: cancelAnim,
    }));
    const el = makeElement(animate);
    const clearTimer = vi.fn();
    const onFinish = vi.fn();
    const controller = playFlip(
      { el, delta: makeFlipDelta({ dx: 30 }) },
      { setTimer: () => 42, clearTimer, onFinish },
    );

    controller.cancel();
    await controller.finished;
    expect(cancelAnim).toHaveBeenCalledTimes(1);
    expect(clearTimer).toHaveBeenCalledWith(42);
    expect(el.style.transform).toBe('');
    expect(el.style.willChange).toBe('');
    expect(onFinish).toHaveBeenCalledTimes(1);

    // Повторная отмена безопасна.
    controller.cancel();
    resolveAnim();
    await flushMicrotasks();
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('onFinish вызывается один раз после завершения всех целей', async () => {
    const resolvers: Array<() => void> = [];
    const animate = vi.fn((_frames: any, _options: any) => ({
      finished: new Promise<void>((r) => {
        resolvers.push(r);
      }),
      cancel: vi.fn(),
    }));
    const first = makeElement(animate);
    const second = makeElement(animate);
    const onFinish = vi.fn();
    const controller = playFlip(
      [
        { el: first, delta: makeFlipDelta({ dx: 20 }) },
        { el: second, delta: makeFlipDelta({ dx: 40 }) },
      ],
      { setTimer: () => 1, clearTimer: vi.fn(), onFinish },
    );

    let done = false;
    void controller.finished.then(() => {
      done = true;
    });
    resolvers[0]();
    await flushMicrotasks();
    expect(done).toBe(false);
    expect(onFinish).not.toHaveBeenCalled();

    resolvers[1]();
    await controller.finished;
    expect(done).toBe(true);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('страховочный таймер завершает анимацию, если WAAPI не сообщил о финише', async () => {
    let fire: (() => void) | null = null;
    const animate = vi.fn((_frames: any, _options: any) => ({ cancel: vi.fn() }));
    const el = makeElement(animate);
    const onFinish = vi.fn();
    const controller = playFlip(
      { el, delta: makeFlipDelta({ dx: 20 }) },
      {
        durationMs: 120,
        setTimer: (fn, ms) => {
          fire = fn;
          expect(ms).toBe(120 + FLIP_SAFETY_MS);
          return 5;
        },
        clearTimer: vi.fn(),
        onFinish,
      },
    );
    expect(fire).not.toBeNull();
    let done = false;
    void controller.finished.then(() => {
      done = true;
    });
    await flushMicrotasks();
    expect(done).toBe(false);
    fire!();
    await controller.finished;
    expect(done).toBe(true);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(el.style.transform).toBe('');
  });

  it('подписывается на onfinish, если у анимации нет finished', async () => {
    let finishCb: (() => void) | null = null;
    const animate = vi.fn((_frames: any, _options: any) => ({
      set onfinish(fn: () => void) {
        finishCb = fn;
      },
      cancel: vi.fn(),
    }));
    const el = makeElement(animate);
    const controller = playFlip(
      { el, delta: makeFlipDelta({ dx: 20 }) },
      { setTimer: () => 1, clearTimer: vi.fn() },
    );
    expect(finishCb).not.toBeNull();
    finishCb!();
    await controller.finished;
    expect(el.style.transform).toBe('');
  });

  it('пустой список целей сразу завершается', async () => {
    const controller = playFlip(null, { reduced: false });
    expect(controller.animated).toBe(false);
    await controller.finished;
  });
});

/* ============================ View Transitions ============================ */

describe('viewTransitionSupported', () => {
  it('проверяет наличие startViewTransition в документе', () => {
    expect(viewTransitionSupported({ startViewTransition: () => ({}) })).toBe(true);
    expect(viewTransitionSupported({})).toBe(false);
    expect(viewTransitionSupported(null)).toBe(false);
    expect(viewTransitionSupported()).toBe(false);
  });
});

describe('startViewTransitionSafe', () => {
  it('без API вызывает update синхронно (fallback)', async () => {
    const update = vi.fn();
    const res = startViewTransitionSafe(update, { doc: null });
    expect(res.used).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(res.error).toBeNull();
    await res.finished;
    expect(() => res.skip()).not.toThrow();
  });

  it('в окружении без document работает через fallback', () => {
    const update = vi.fn();
    const res = startViewTransitionSafe(update);
    expect(res.used).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('использует View Transitions API, передаёт types и поддерживает skip', async () => {
    const update = vi.fn();
    const skipTransition = vi.fn();
    let cb: (() => void | Promise<void>) | null = null;
    const startViewTransition = vi.fn(
      (callback: () => void | Promise<void>, _options?: { types?: string[] }): ViewTransitionLike => {
        cb = callback;
        return { finished: Promise.resolve(), skipTransition };
      },
    );
    const doc: ViewTransitionCapableDocument = { startViewTransition };
    const res = startViewTransitionSafe(update, {
      doc,
      types: ['page'],
      yieldAfterUpdate: false,
    });

    expect(res.used).toBe(true);
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(startViewTransition.mock.calls[0][1]).toEqual({ types: ['page'] });

    await cb!();
    expect(update).toHaveBeenCalledTimes(1);
    await res.finished;
    expect(res.error).toBeNull();

    res.skip();
    expect(skipTransition).toHaveBeenCalledTimes(1);
  });

  it('без types вызывает API с одним аргументом', () => {
    const startViewTransition = vi.fn(
      (_cb: () => void | Promise<void>, _options?: { types?: string[] }): ViewTransitionLike => ({
        finished: Promise.resolve(),
      }),
    );
    startViewTransitionSafe(() => {}, { doc: { startViewTransition } });
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(startViewTransition.mock.calls[0].length).toBe(1);
  });

  it('при reduced-motion не трогает API и вызывает update сразу', () => {
    const startViewTransition = vi.fn();
    const update = vi.fn();
    const res = startViewTransitionSafe(update, {
      doc: { startViewTransition },
      reduced: true,
    });
    expect(res.used).toBe(false);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('учитывает системный prefers-reduced-motion', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true, media: '(prefers-reduced-motion: reduce)' }),
    });
    const startViewTransition = vi.fn();
    const update = vi.fn();
    const res = startViewTransitionSafe(update, { doc: { startViewTransition } });
    expect(res.used).toBe(false);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('при disabled выполняет update без API', () => {
    const startViewTransition = vi.fn();
    const update = vi.fn();
    const res = startViewTransitionSafe(update, {
      doc: { startViewTransition },
      disabled: true,
    });
    expect(res.used).toBe(false);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('finished ждёт завершения перехода, а не только update', async () => {
    let finish: () => void = () => {};
    const update = vi.fn();
    const startViewTransition = vi.fn((cb: () => void | Promise<void>): ViewTransitionLike => {
      Promise.resolve().then(() => cb());
      return {
        finished: new Promise<void>((r) => {
          finish = r;
        }),
      };
    });
    const res = startViewTransitionSafe(update, {
      doc: { startViewTransition },
      yieldAfterUpdate: false,
    });
    let done = false;
    void res.finished.then(() => {
      done = true;
    });
    await flushMicrotasks();
    expect(update).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);

    finish();
    await res.finished;
    expect(done).toBe(true);
  });

  it('ошибка update попадает в error, а finished резолвится', async () => {
    const boom = new Error('boom');
    let cb: (() => void | Promise<void>) | null = null;
    const startViewTransition = vi.fn((callback: () => void | Promise<void>): ViewTransitionLike => {
      cb = callback;
      return {};
    });
    const res = startViewTransitionSafe(
      () => {
        throw boom;
      },
      { doc: { startViewTransition }, yieldAfterUpdate: false },
    );
    let done = false;
    void res.finished.then(() => {
      done = true;
    });
    await cb!();
    await res.finished;
    expect(done).toBe(true);
    expect(res.error).toBe(boom);
  });

  it('асинхронная ошибка update не приводит к unhandled rejection', async () => {
    const boom = new Error('async boom');
    const startViewTransition = vi.fn((callback: () => void | Promise<void>): ViewTransitionLike => {
      void callback();
      return { finished: Promise.resolve() };
    });
    const res = startViewTransitionSafe(
      async () => {
        throw boom;
      },
      { doc: { startViewTransition }, yieldAfterUpdate: false },
    );
    await res.finished;
    expect(res.error).toBe(boom);
  });

  it('ошибка update в fallback не пробрасывается, а видна в error', async () => {
    const boom = new Error('sync boom');
    const res = startViewTransitionSafe(
      () => {
        throw boom;
      },
      { doc: null },
    );
    expect(res.used).toBe(false);
    expect(res.error).toBe(boom);
    await res.finished;
  });

  it('отклонённый асинхронный update в fallback обрабатывается', async () => {
    const boom = new Error('rejected');
    const res = startViewTransitionSafe(
      async () => {
        throw boom;
      },
      { doc: null },
    );
    await res.finished;
    expect(res.error).toBe(boom);
  });

  it('если startViewTransition бросил исключение — откатывается к update', () => {
    const update = vi.fn();
    const startViewTransition = vi.fn(() => {
      throw new Error('unsupported types');
    });
    const res = startViewTransitionSafe(update, { doc: { startViewTransition } });
    expect(res.used).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('без transition.finished завершается после тика yieldAfterUpdate', async () => {
    vi.useFakeTimers();
    const update = vi.fn();
    let cb: (() => void | Promise<void>) | null = null;
    const startViewTransition = vi.fn((callback: () => void | Promise<void>): ViewTransitionLike => {
      cb = callback;
      return {};
    });
    const res = startViewTransitionSafe(update, { doc: { startViewTransition } });
    let done = false;
    void res.finished.then(() => {
      done = true;
    });
    cb!();
    await flushMicrotasks();
    expect(update).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(0);
    await res.finished;
    expect(done).toBe(true);
  });
});

/* ============================ Presence: чистые функции ============================ */

describe('createPresence', () => {
  it('стартовые элементы считаются present', () => {
    const state = createPresence(['a', 'b']);
    expect(state.entries).toEqual([
      { key: 'a', item: undefined, phase: 'present', until: null },
      { key: 'b', item: undefined, phase: 'present', until: null },
    ]);
  });

  it('принимает объекты с данными и отбрасывает дубликаты и пустые ключи', () => {
    const item = { id: 1 };
    const state = createPresence([
      { key: 'a', item },
      { key: 'a', item: { id: 2 } },
      { key: '' },
      'b',
    ]);
    expect(state.entries).toHaveLength(2);
    expect(state.entries[0]).toEqual({ key: 'a', item, phase: 'present', until: null });
    expect(state.entries[1]).toEqual({ key: 'b', item: undefined, phase: 'present', until: null });
  });

  it('без аргументов возвращает пустое состояние', () => {
    expect(createPresence()).toEqual({ entries: [] });
    expect(createPresence(null)).toEqual({ entries: [] });
  });
});

describe('updatePresence / nextPresence / presenceDelay', () => {
  const now = () => 1000;

  it('новый элемент получает фазу entering с дедлайном входа', () => {
    const state = updatePresence(createPresence([], { now }), ['a'], { now });
    expect(state.entries).toEqual([
      { key: 'a', item: undefined, phase: 'entering', until: 1000 + PRESENCE_ENTER_MS },
    ]);
    expect(presenceDelay(state, { now })).toBe(PRESENCE_ENTER_MS);
  });

  it('по истечении enterMs элемент становится present', () => {
    let state = updatePresence(createPresence([], { now }), ['a'], { now });
    expect(nextPresence(state, { now: () => 1000 + PRESENCE_ENTER_MS - 1 }).entries[0].phase).toBe(
      'entering',
    );
    state = nextPresence(state, { now: () => 1000 + PRESENCE_ENTER_MS });
    expect(state.entries).toEqual([{ key: 'a', item: undefined, phase: 'present', until: null }]);
    expect(presenceDelay(state, { now })).toBeNull();
  });

  it('исчезнувший элемент переходит в leaving и удаляется по таймеру', () => {
    const present = updatePresence(createPresence(['a'], { now }), ['a'], { now });
    let state = updatePresence(present, [], { now });
    expect(state.entries).toEqual([
      { key: 'a', item: undefined, phase: 'leaving', until: 1000 + PRESENCE_EXIT_MS },
    ]);
    expect(presenceDelay(state, { now })).toBe(PRESENCE_EXIT_MS);

    const before = nextPresence(state, { now: () => 1000 + PRESENCE_EXIT_MS - 1 });
    expect(before.entries).toHaveLength(1);
    expect(before.entries[0].phase).toBe('leaving');

    state = nextPresence(state, { now: () => 1000 + PRESENCE_EXIT_MS });
    expect(state.entries).toEqual([]);
    expect(presenceDelay(state, { now })).toBeNull();
  });

  it('во время leaving данные элемента сохраняются', () => {
    const item = { text: 'Тост' };
    const present = updatePresence(createPresence([{ key: 'a', item }], { now }), [{ key: 'a', item }], { now });
    const leaving = updatePresence(present, [], { now });
    expect(leaving.entries[0]).toEqual({
      key: 'a',
      item,
      phase: 'leaving',
      until: 1000 + PRESENCE_EXIT_MS,
    });
  });

  it('без изменений возвращает тот же объект состояния', () => {
    const state = createPresence(['a', 'b'], { now });
    const next = updatePresence(state, ['a', 'b'], { now });
    expect(next).toBe(state);
    expect(nextPresence(state, { now })).toBe(state);
  });

  it('обновляет данные элемента, не меняя фазу', () => {
    const first = { text: '1' };
    const second = { text: '2' };
    const state = createPresence([{ key: 'a', item: first }], { now });
    const next = updatePresence(state, [{ key: 'a', item: second }], { now });
    expect(next.entries[0]).toEqual({ key: 'a', item: second, phase: 'present', until: null });
    expect(next).not.toBe(state);
  });

  it('учитывает порядок нового списка, уходящие элементы идут в конец', () => {
    const state = createPresence(['a', 'b', 'c'], { now });
    const next = updatePresence(state, ['c', 'a', 'd'], { now });
    expect(next.entries.map((e) => [e.key, e.phase])).toEqual([
      ['c', 'present'],
      ['a', 'present'],
      ['d', 'entering'],
      ['b', 'leaving'],
    ]);
  });

  it('повторное открытие во время выхода отменяет удаление', () => {
    const present = createPresence(['a'], { now });
    let state = updatePresence(present, [], { now });
    expect(state.entries[0].phase).toBe('leaving');

    // Через 50 мс элемент снова появился в списке.
    state = updatePresence(state, ['a'], { now: () => 1050 });
    expect(state.entries).toEqual([
      { key: 'a', item: undefined, phase: 'entering', until: 1050 + PRESENCE_ENTER_MS },
    ]);

    // Спустя много времени (больше exitMs) элемент не удаляется.
    state = nextPresence(state, { now: () => 5000 });
    expect(state.entries).toEqual([{ key: 'a', item: undefined, phase: 'present', until: null }]);
  });

  it('уже уходящий элемент ждёт своего срока и удаляется при следующей сверке', () => {
    const state = updatePresence(createPresence(['a'], { now }), [], { now });
    // Сверка после истечения срока: leaving-элемент убирается.
    const pruned = updatePresence(state, [], { now: () => 1000 + PRESENCE_EXIT_MS });
    expect(pruned.entries).toEqual([]);
  });

  it('уходящий элемент не дублируется при повторной сверке', () => {
    const leaving = updatePresence(createPresence(['a', 'b'], { now }), ['a'], { now });
    const again = updatePresence(leaving, ['a'], { now: () => 1010 });
    expect(again).toBe(leaving);
    expect(again.entries.map((e) => [e.key, e.phase])).toEqual([
      ['a', 'present'],
      ['b', 'leaving'],
    ]);
  });

  it('reduced-motion: вход сразу present, удаление мгновенное', () => {
    const state = updatePresence(createPresence([], { reduced: true }), ['a'], { reduced: true });
    expect(state.entries).toEqual([{ key: 'a', item: undefined, phase: 'present', until: null }]);
    expect(presenceDelay(state, { reduced: true })).toBeNull();

    const removed = updatePresence(state, [], { reduced: true });
    expect(removed.entries).toEqual([]);
  });

  it('reduced-motion завершает уже начатые переходы в nextPresence', () => {
    const entering = updatePresence<string>(createPresence<string>([], { now }), ['a'], { now });
    const leaving = updatePresence<string>(createPresence<string>(['b'], { now }), [], { now });
    const combined: PresenceState<string> = { entries: [...entering.entries, ...leaving.entries] };

    expect(nextPresence(combined, { reduced: true, now }).entries).toEqual([
      { key: 'a', item: undefined, phase: 'present', until: null },
    ]);
    expect(presenceDelay(combined, { reduced: true, now })).toBe(0);
  });

  it('enterMs = 0 и exitMs = 0 работают как мгновенные переходы', () => {
    const added = updatePresence(createPresence([], { now }), ['a'], { enterMs: 0, now });
    expect(added.entries[0]).toEqual({ key: 'a', item: undefined, phase: 'present', until: null });
    const removed = updatePresence(added, [], { exitMs: 0, now });
    expect(removed.entries).toEqual([]);
  });

  it('presenceDelay возвращает 0 для просроченного дедлайна', () => {
    const state = updatePresence(createPresence([], { now }), ['a'], { now });
    expect(presenceDelay(state, { now: () => 99999 })).toBe(0);
  });

  it('presenceDelay выбирает ближайший дедлайн среди нескольких фаз', () => {
    const entering = updatePresence<string>(
      createPresence<string>([], { now }),
      ['a'],
      { now, enterMs: 300, exitMs: 500 },
    );
    const leaving = updatePresence<string>(
      createPresence<string>(['b'], { now }),
      [],
      { now, enterMs: 300, exitMs: 500 },
    );
    const combined: PresenceState<string> = { entries: [...entering.entries, ...leaving.entries] };
    expect(presenceDelay(combined, { now, enterMs: 300, exitMs: 500 })).toBe(300);
  });

  it('работает с fake timers и Date.now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 2, 12, 0, 0));
    let state = updatePresence(createPresence([]), ['a']);
    expect(state.entries[0].phase).toBe('entering');

    vi.advanceTimersByTime(PRESENCE_ENTER_MS - 1);
    expect(nextPresence(state).entries[0].phase).toBe('entering');

    vi.advanceTimersByTime(1);
    state = nextPresence(state);
    expect(state.entries[0].phase).toBe('present');

    state = updatePresence(state, []);
    expect(state.entries[0].phase).toBe('leaving');
    vi.advanceTimersByTime(PRESENCE_EXIT_MS);
    expect(nextPresence(state).entries).toEqual([]);
  });
});

/* ============================ Presence timeline (таймеры) ============================ */

describe('createPresenceTimeline', () => {
  it('само переводит entering → present по таймеру', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline<string>([]);
    const seen: string[] = [];
    timeline.subscribe((state) => seen.push(state.entries.map((e) => e.phase).join(',')));

    timeline.update(['a']);
    expect(timeline.state().entries[0].phase).toBe('entering');
    expect(seen).toEqual(['entering']);

    vi.advanceTimersByTime(PRESENCE_ENTER_MS);
    expect(timeline.state().entries[0].phase).toBe('present');
    expect(seen).toEqual(['entering', 'present']);

    // После present таймеров больше нет.
    vi.advanceTimersByTime(10000);
    expect(seen).toHaveLength(2);
    timeline.dispose();
  });

  it('оставляет уходящий элемент на exitMs, затем удаляет', () => {
    vi.useFakeTimers();
    const item = { text: 'Тост' };
    const timeline = createPresenceTimeline([{ key: 't1', item }], { enterMs: 0 });
    const seen: number[] = [];
    timeline.subscribe((state) => seen.push(state.entries.length));

    timeline.update([]);
    expect(timeline.state().entries).toEqual([
      { key: 't1', item, phase: 'leaving', until: Date.now() + PRESENCE_EXIT_MS },
    ]);

    vi.advanceTimersByTime(PRESENCE_EXIT_MS - 1);
    expect(timeline.state().entries).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(timeline.state().entries).toEqual([]);
    expect(seen).toEqual([1, 0]);
    timeline.dispose();
  });

  it('повторное открытие во время выхода отменяет таймер удаления', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline([{ key: 't1', item: 'старое' }], { enterMs: 0 });

    timeline.update([]);
    expect(timeline.state().entries[0].phase).toBe('leaving');

    vi.advanceTimersByTime(PRESENCE_EXIT_MS - 10);
    timeline.update([{ key: 't1', item: 'новое' }]);
    expect(timeline.state().entries).toEqual([
      { key: 't1', item: 'новое', phase: 'present', until: null },
    ]);

    vi.advanceTimersByTime(PRESENCE_EXIT_MS * 3);
    expect(timeline.state().entries).toHaveLength(1);
    expect(timeline.state().entries[0].item).toBe('новое');
    timeline.dispose();
  });

  it('не уведомляет подписчиков без изменений', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline(['a'], { enterMs: 0 });
    const listener = vi.fn();
    timeline.subscribe(listener);

    timeline.update(['a']);
    timeline.configure({ enterMs: 0 });
    expect(listener).not.toHaveBeenCalled();

    timeline.update(['a', 'b']);
    expect(listener).toHaveBeenCalledTimes(1);
    timeline.dispose();
  });

  it('configure включает reduced-motion и сразу завершает переходы', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline(['a'], { enterMs: 200 });
    timeline.update([]);
    expect(timeline.state().entries[0].phase).toBe('leaving');

    timeline.configure({ reduced: true });
    expect(timeline.state().entries).toEqual([]);
    timeline.dispose();
  });

  it('при reduced-motion с самого начала не запускает таймеры', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline<string>([], { reduced: true });
    timeline.update(['a']);
    expect(timeline.state().entries).toEqual([{ key: 'a', item: undefined, phase: 'present', until: null }]);
    timeline.update([]);
    expect(timeline.state().entries).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    timeline.dispose();
  });

  it('flush досрочно завершает вход и выход', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline<string>([], { enterMs: 500, exitMs: 500 });
    timeline.update(['a']);
    const entering = timeline.state();
    expect(entering.entries[0].phase).toBe('entering');

    const flushed = timeline.flush();
    expect(flushed.entries[0].phase).toBe('present');

    timeline.update([]);
    expect(timeline.state().entries[0].phase).toBe('leaving');
    expect(timeline.flush().entries).toEqual([]);
    timeline.dispose();
  });

  it('dispose останавливает таймеры и отписывает слушателей', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline(['a']);
    const listener = vi.fn();
    timeline.subscribe(listener);
    timeline.update([]);
    expect(listener).toHaveBeenCalledTimes(1);
    timeline.dispose();

    vi.advanceTimersByTime(PRESENCE_EXIT_MS + 100);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ошибка подписчика не ломает таймеры', () => {
    vi.useFakeTimers();
    const timeline = createPresenceTimeline<string>([]);
    timeline.subscribe(() => {
      throw new Error('listener failed');
    });
    const second = vi.fn();
    timeline.subscribe(second);
    timeline.update(['a']);
    expect(second).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(PRESENCE_ENTER_MS);
    expect(second).toHaveBeenCalledTimes(2);
    expect(timeline.state().entries[0].phase).toBe('present');
    timeline.dispose();
  });
});
