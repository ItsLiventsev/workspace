/**
 * Движение (motion): FLIP-перестановки, безопасные View Transitions и
 * presence-состояние для анимации появления/исчезновения списков и тостов.
 *
 * Модуль не зависит от Preact. DOM используется только через защищённые
 * проверки (`typeof document`, `typeof window`), поэтому функции работают
 * в тестах (node), в браузере, Electron и Capacitor.
 * При `prefers-reduced-motion: reduce` (или пользовательской настройке
 * «Уменьшить движение») все операции сразу приводят элементы к конечному
 * состоянию, не запуская анимаций.
 */
import { REDUCED_MOTION_QUERY, motionDuration, prefersReducedMotion } from './a11y';

/** Ключ localStorage с пользовательской настройкой «Уменьшить движение» ('1' / '0'). */
export const MOTION_STORAGE_KEY = 'itsnotes.reduceMotion';

/** Длительность FLIP-перестановки по умолчанию, мс. */
export const FLIP_DURATION_MS = 180;
/** Кривая FLIP-перестановки (совпадает с --motion-ease-out). */
export const FLIP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** Точка отсчёта масштаба FLIP — левый верхний угол элемента. */
export const FLIP_TRANSFORM_ORIGIN = '0 0';
/** Конечное (нейтральное) преобразование FLIP. */
export const FLIP_REST_TRANSFORM = 'translate3d(0px, 0px, 0) scale(1, 1)';
/** Запас к длительности анимации для страховочного таймера, мс. */
export const FLIP_SAFETY_MS = 60;

/** Длительность появления элемента (presence), мс. */
export const PRESENCE_ENTER_MS = 160;
/** Длительность исчезновения элемента (presence), мс. */
export const PRESENCE_EXIT_MS = 180;

/* ============================ Reduced motion ============================ */

/**
 * Определяет, нужно ли уменьшить движение. Приоритет:
 * 1) явное переопределение (boolean, строка медиазапроса или MediaQueryList);
 * 2) пользовательская настройка в localStorage ('1' — уменьшить, '0' — нет);
 * 3) атрибут `data-reduce-motion="true"` на <html>;
 * 4) системный `prefers-reduced-motion: reduce`.
 * Без DOM (тесты, node) возвращает false.
 */
export function isReducedMotion(override?: unknown): boolean {
  if (typeof override === 'boolean') return override;
  if (override !== undefined && override !== null) {
    if (typeof override === 'string' || typeof override === 'object') {
      return prefersReducedMotion(override);
    }
  }
  try {
    const storage = typeof localStorage !== 'undefined' ? localStorage : null;
    const saved = storage ? storage.getItem(MOTION_STORAGE_KEY) : null;
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    /* localStorage недоступен */
  }
  try {
    if (typeof document !== 'undefined') {
      const attr = document.documentElement?.dataset?.reduceMotion;
      if (attr === 'true' || attr === '1') return true;
    }
  } catch {
    /* document недоступен */
  }
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return prefersReducedMotion(window.matchMedia(REDUCED_MOTION_QUERY));
    }
  } catch {
    /* matchMedia недоступен */
  }
  return false;
}

/* ============================ FLIP ============================ */

export interface MotionRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FlipDelta {
  /** Смещение из конечной позиции в старую (px). */
  dx: number;
  dy: number;
  /** Масштаб относительно конечного размера (1 — без изменения). */
  sx: number;
  sy: number;
  /** CSS transform, возвращающий элемент в старую позицию (инверсия FLIP). */
  transform: string;
  /** Есть ли заметная разница (иначе анимация не нужна). */
  changed: boolean;
}

export interface MotionStyle {
  transform?: string;
  transformOrigin?: string;
  transition?: string;
  willChange?: string;
}

/** Минимальная структурная замена HTMLElement — удобна для тестов и DOM. */
export interface MotionElement {
  style?: MotionStyle | null;
  // Метод (bivariant), чтобы HTMLElement.animate был совместим по типам.
  animate?(keyframes: any, options?: any): any;
  getBoundingClientRect?(): unknown;
  offsetWidth?: number;
}

export interface FlipTarget {
  el: MotionElement | null | undefined;
  delta: FlipDelta | null | undefined;
}

export interface FlipOptions {
  /** Длительность анимации, мс (по умолчанию FLIP_DURATION_MS). */
  durationMs?: number;
  /** CSS easing. */
  easing?: string;
  /** Задержка старта, мс. */
  delayMs?: number;
  /** Явное переопределение reduced-motion (иначе определяется из окружения). */
  reduced?: unknown;
  /** Принудительно не анимировать. */
  disabled?: boolean;
  /** Вызывается один раз после завершения или отмены всех анимаций. */
  onFinish?: () => void;
  /** Планировщик таймеров (по умолчанию globalThis.setTimeout). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  /** Отмена таймера (по умолчанию globalThis.clearTimeout). */
  clearTimer?: (handle: unknown) => void;
}

export interface FlipController {
  /** Запускались ли анимации (false — reduced-motion, отключено или нет целей). */
  animated: boolean;
  /** Промис завершения всех анимаций; резолвится всегда (в т.ч. после cancel). */
  finished: Promise<void>;
  /** Немедленно остановить анимации и привести элементы к конечному состоянию. */
  cancel(): void;
}

function flipNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function roundFlip(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function buildFlipDelta(dx: number, dy: number, sx: number, sy: number): FlipDelta {
  const rdx = roundFlip(dx);
  const rdy = roundFlip(dy);
  const rsx = roundFlip(sx);
  const rsy = roundFlip(sy);
  const changed =
    Math.abs(rdx) >= 0.5 ||
    Math.abs(rdy) >= 0.5 ||
    Math.abs(rsx - 1) >= 0.005 ||
    Math.abs(rsy - 1) >= 0.005;
  return {
    dx: rdx,
    dy: rdy,
    sx: rsx,
    sy: rsy,
    transform: `translate3d(${rdx}px, ${rdy}px, 0) scale(${rsx}, ${rsy})`,
    changed,
  };
}

/**
 * Создаёт дельту FLIP вручную (например, для «появления» нового элемента:
 * `makeFlipDelta({ dy: 6, sx: 0.94, sy: 0.94 })`).
 */
export function makeFlipDelta(input?: { dx?: number; dy?: number; sx?: number; sy?: number } | null): FlipDelta {
  return buildFlipDelta(
    flipNumber(input?.dx, 0),
    flipNumber(input?.dy, 0),
    flipNumber(input?.sx, 1),
    flipNumber(input?.sy, 1),
  );
}

/** Приводит DOMRect/подобный объект к MotionRect; невалидные значения дают null. */
export function toMotionRect(rect: unknown): MotionRect | null {
  if (!rect || typeof rect !== 'object') return null;
  const r = rect as Record<string, unknown>;
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const left = num(r.left);
  const top = num(r.top);
  if (left === null || top === null) return null;
  let width = num(r.width);
  let height = num(r.height);
  if (width === null) {
    const right = num(r.right);
    if (right !== null) width = right - left;
  }
  if (height === null) {
    const bottom = num(r.bottom);
    if (bottom !== null) height = bottom - top;
  }
  if (width === null || height === null) return null;
  return { left, top, width: Math.max(0, width), height: Math.max(0, height) };
}

/** Безопасно измеряет элемент (getBoundingClientRect); при ошибке — null. */
export function measureRect(el: unknown): MotionRect | null {
  if (!el || typeof el !== 'object') return null;
  const target = el as { getBoundingClientRect?: () => unknown };
  if (typeof target.getBoundingClientRect !== 'function') return null;
  try {
    return toMotionRect(target.getBoundingClientRect());
  } catch {
    return null;
  }
}

/**
 * Вычисляет обратное преобразование FLIP между старым и новым прямоугольником:
 * `transform` переносит элемент из новой позиции в старую (с учётом масштаба).
 * Возвращает null, если прямоугольники невалидны или у конечного нет размера.
 */
export function flipRects(before: unknown, after: unknown): FlipDelta | null {
  const b = toMotionRect(before);
  const a = toMotionRect(after);
  if (!b || !a || a.width <= 0 || a.height <= 0) return null;
  const dx = b.left - a.left;
  const dy = b.top - a.top;
  const sx = b.width > 0 ? b.width / a.width : 1;
  const sy = b.height > 0 ? b.height / a.height : 1;
  return buildFlipDelta(dx, dy, sx, sy);
}

function isFlipDisabled(options?: FlipOptions | boolean): boolean {
  if (typeof options === 'boolean') return options;
  if (!options) return false;
  if (options.disabled) return true;
  return isReducedMotion(options.reduced);
}

/** Полностью сбрасывает inline-стили, выставленные FLIP. */
export function clearFlip(el: MotionElement | null | undefined): void {
  const style = el?.style;
  if (!style) return;
  try {
    style.transform = '';
    style.transformOrigin = '';
    style.transition = '';
    style.willChange = '';
  } catch {
    /* окружение запрещает запись стилей */
  }
}

/**
 * «Фиксирует» инвертированное состояние FLIP: ставит элемент в старую позицию
 * через inline transform. При reduced-motion (или disabled) анимация не нужна —
 * элемент сразу приводится к конечному состоянию, возвращается false.
 */
export function commitFlip(
  el: MotionElement | null | undefined,
  delta: FlipDelta | null | undefined,
  options?: FlipOptions | boolean,
): boolean {
  if (!el || !el.style || !delta || !delta.changed) return false;
  if (isFlipDisabled(options)) {
    clearFlip(el);
    return false;
  }
  try {
    el.style.transformOrigin = FLIP_TRANSFORM_ORIGIN;
    el.style.transform = delta.transform;
    el.style.willChange = 'transform';
    return true;
  } catch {
    return false;
  }
}

function defaultSetTimer(fn: () => void, ms: number): unknown {
  return globalThis.setTimeout(fn, ms);
}

function defaultClearTimer(handle: unknown): void {
  globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
}

function forceReflow(el: MotionElement): void {
  try {
    if (typeof el.getBoundingClientRect === 'function') el.getBoundingClientRect();
    else if (typeof el.offsetWidth === 'number') void el.offsetWidth;
  } catch {
    /* ignore */
  }
}

/**
 * Проигрывает FLIP-анимацию из старой позиции (delta.transform) в конечную.
 * Использует Web Animations API (`el.animate`), а при его отсутствии или ошибке
 * безопасно откатывается на inline transform + CSS transition.
 * При reduced-motion элементы сразу приводятся к конечному состоянию.
 */
export function playFlip(
  targetsInput: FlipTarget | FlipTarget[] | null | undefined,
  options?: FlipOptions,
): FlipController {
  const raw: FlipTarget[] = Array.isArray(targetsInput)
    ? targetsInput
    : targetsInput
      ? [targetsInput]
      : [];
  const optionsObj: FlipOptions = options && typeof options === 'object' ? options : {};
  const reduced = isFlipDisabled(optionsObj);
  const duration = motionDuration(optionsObj.durationMs ?? FLIP_DURATION_MS, reduced);
  const delay = Math.max(0, Math.round(flipNumber(optionsObj.delayMs, 0)));
  const easing =
    typeof optionsObj.easing === 'string' && optionsObj.easing.trim()
      ? optionsObj.easing.trim()
      : FLIP_EASING;
  const setTimer = typeof optionsObj.setTimer === 'function' ? optionsObj.setTimer : defaultSetTimer;
  const clearTimer =
    typeof optionsObj.clearTimer === 'function' ? optionsObj.clearTimer : defaultClearTimer;

  let settled = false;
  let resolveFinished: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });

  const settle = () => {
    if (settled) return;
    settled = true;
    try {
      optionsObj.onFinish?.();
    } catch {
      /* ошибка колбэка не должна ломать завершение */
    }
    resolveFinished();
  };

  const valid = raw.filter(
    (t): t is FlipTarget => !!t && !!t.el && !!t.el.style && !!t.delta && t.delta.changed,
  );

  if (valid.length === 0 || reduced || duration <= 0) {
    for (const t of raw) if (t && t.el) clearFlip(t.el);
    settle();
    return { animated: false, finished, cancel() {} };
  }

  let remaining = valid.length;
  const onDone = () => {
    remaining -= 1;
    if (remaining <= 0) settle();
  };

  const startTarget = (target: FlipTarget, done: () => void): (() => void) => {
    const el = target.el as MotionElement;
    const delta = target.delta as FlipDelta;
    const style = el.style;
    if (!style) {
      done();
      return () => {};
    }
    let isDone = false;
    let anim: any = null;
    let timerOn = false;
    let timerHandle: unknown = null;

    const cleanup = () => {
      if (timerOn) {
        timerOn = false;
        try {
          clearTimer(timerHandle);
        } catch {
          /* ignore */
        }
        timerHandle = null;
      }
      if (anim) {
        const a = anim;
        anim = null;
        try {
          if (typeof a.cancel === 'function') a.cancel();
        } catch {
          /* ignore */
        }
      }
      clearFlip(el);
    };

    const complete = () => {
      if (isDone) return;
      isDone = true;
      cleanup();
      done();
    };

    // Фиксируем инвертированное состояние (для fallback и как исходная точка).
    if (!commitFlip(el, delta, { reduced: false })) {
      complete();
      return () => {};
    }

    // ——— Web Animations API ———
    let started = false;
    if (typeof el.animate === 'function') {
      try {
        // Снимаем inline-инверсию: анимация стартует с неё сама, а после
        // завершения элемент остаётся в естественной конечной позиции.
        style.transform = '';
        const created = el.animate(
          [{ transform: delta.transform }, { transform: FLIP_REST_TRANSFORM }],
          { duration, delay, easing, fill: 'both' },
        );
        if (created && typeof created === 'object') {
          anim = created;
          started = true;
        }
      } catch {
        anim = null;
        started = false;
      }
    }

    if (started) {
      try {
        if (anim.finished && typeof anim.finished.then === 'function') {
          anim.finished.then(complete, complete);
        } else {
          anim.onfinish = complete;
          anim.oncancel = complete;
        }
      } catch {
        /* если не удалось подписаться — сработает страховочный таймер */
      }
      timerOn = true;
      timerHandle = setTimer(complete, duration + delay + FLIP_SAFETY_MS);
      return () => {
        if (isDone) return;
        isDone = true;
        cleanup();
        done();
      };
    }

    // ——— Fallback: inline transform + reflow + CSS transition ———
    try {
      style.transformOrigin = FLIP_TRANSFORM_ORIGIN;
      style.transform = delta.transform;
      style.willChange = 'transform';
      forceReflow(el);
      style.transition = `transform ${duration}ms ${easing}${delay > 0 ? ` ${delay}ms` : ''}`;
      style.transform = FLIP_REST_TRANSFORM;
    } catch {
      complete();
      return () => {};
    }
    timerOn = true;
    timerHandle = setTimer(complete, duration + delay + FLIP_SAFETY_MS);
    return () => {
      if (isDone) return;
      isDone = true;
      cleanup();
      done();
    };
  };

  const stops: Array<() => void> = [];
  for (const target of valid) {
    stops.push(startTarget(target, onDone));
  }

  const cancel = () => {
    for (const stop of stops) {
      try {
        stop();
      } catch {
        /* ignore */
      }
    }
    // Если что-то завершилось не через done, всё равно доводим контроллер.
    if (remaining > 0) {
      remaining = 0;
      settle();
    }
  };

  return { animated: true, finished, cancel };
}

/* ============================ View Transitions ============================ */

export interface ViewTransitionLike {
  finished?: Promise<unknown> | null;
  ready?: Promise<unknown> | null;
  updateCallbackDone?: Promise<unknown> | null;
  skipTransition?: () => void;
}

export interface ViewTransitionCapableDocument {
  startViewTransition?(
    callback: () => void | Promise<void>,
    options?: { types?: string[] },
  ): ViewTransitionLike | null | undefined;
}

export interface ViewTransitionOptions {
  /** Явное переопределение reduced-motion. */
  reduced?: unknown;
  /** Полностью отключить View Transitions. */
  disabled?: boolean;
  /** Типы перехода (view-transition-types), если API их поддерживает. */
  types?: string[];
  /**
   * Подождать следующий тик после update, чтобы Preact успел отрисовать DOM
   * перед снимком «после» (по умолчанию true, как в app.tsx).
   */
  yieldAfterUpdate?: boolean;
  /** Документ (для тестов); null — принудительно без API. */
  doc?: ViewTransitionCapableDocument | null;
}

export interface ViewTransitionResult {
  /** Переход выполнен через View Transitions API. */
  used: boolean;
  /** Завершение перехода; резолвится всегда, даже при ошибке или отмене update. */
  finished: Promise<void>;
  /** Пропустить анимацию перехода (если API использован). */
  skip(): void;
  /** Ошибка update, если она была (не приводит к unhandled rejection). */
  readonly error: unknown;
}

/** Поддерживает ли документ View Transitions API. */
export function viewTransitionSupported(doc?: ViewTransitionCapableDocument | null): boolean {
  const d =
    doc === undefined
      ? typeof document !== 'undefined'
        ? (document as unknown as ViewTransitionCapableDocument)
        : null
      : doc;
  return !!d && typeof d.startViewTransition === 'function';
}

function delayTask(): Promise<void> {
  return new Promise((resolve) => {
    try {
      globalThis.setTimeout(resolve, 0);
    } catch {
      resolve();
    }
  });
}

function runViewUpdateFallback(update: () => void | Promise<void>): ViewTransitionResult {
  let error: unknown = null;
  let finished: Promise<void>;
  try {
    const res = update();
    if (res && typeof (res as Promise<void>).then === 'function') {
      finished = Promise.resolve(res).then(
        () => undefined,
        (e: unknown) => {
          error = e;
          return undefined;
        },
      );
    } else {
      finished = Promise.resolve();
    }
  } catch (e) {
    error = e;
    finished = Promise.resolve();
  }
  return {
    used: false,
    finished,
    skip() {},
    get error() {
      return error;
    },
  };
}

/**
 * Безопасный запуск View Transition:
 * - если `document.startViewTransition` есть, reduced-motion не включён и переход
 *   не отключён — запускает его с колбэком `update` (и ожиданием тика после update,
 *   чтобы Preact успел применить состояние к DOM);
 * - иначе сразу синхронно вызывает `update()` (fallback).
 * Ошибки update не пробрасываются в `finished` — они доступны в `result.error`.
 */
export function startViewTransitionSafe(
  update: () => void | Promise<void>,
  options?: ViewTransitionOptions,
): ViewTransitionResult {
  const opts = options ?? {};
  const doc =
    opts.doc !== undefined
      ? opts.doc
      : typeof document !== 'undefined'
        ? (document as unknown as ViewTransitionCapableDocument)
        : null;
  const reduced = isReducedMotion(opts.reduced);
  if (opts.disabled || reduced || !doc || typeof doc.startViewTransition !== 'function') {
    return runViewUpdateFallback(update);
  }

  let error: unknown = null;
  let transition: ViewTransitionLike | null = null;
  let callbackStarted = false;
  let resolved = false;
  let resolveFinished: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });
  const resolveOnce = () => {
    if (resolved) return;
    resolved = true;
    resolveFinished();
  };

  const runCallback = async (): Promise<void> => {
    callbackStarted = true;
    try {
      await update();
    } catch (e) {
      error = e;
    }
    if (opts.yieldAfterUpdate !== false) {
      try {
        await delayTask();
      } catch {
        /* ignore */
      }
    }
    // Если у перехода нет finished — завершением считаем конец колбэка.
    if (!transition || typeof transition.finished?.then !== 'function') resolveOnce();
  };

  const start = doc.startViewTransition;
  try {
    const callback = () => {
      void runCallback();
    };
    transition =
      (opts.types && opts.types.length
        ? start.call(doc, callback, { types: opts.types })
        : start.call(doc, callback)) ?? null;
  } catch {
    // API не принял вызов (например, types) — обычное обновление без перехода.
    if (!callbackStarted) return runViewUpdateFallback(update);
    resolveOnce();
    return {
      used: false,
      finished,
      skip() {},
      get error() {
        return error;
      },
    };
  }

  if (!transition || typeof transition !== 'object') {
    if (!callbackStarted) return runViewUpdateFallback(update);
    resolveOnce();
    return {
      used: false,
      finished,
      skip() {},
      get error() {
        return error;
      },
    };
  }

  const tr = transition;
  if (typeof tr.finished?.then === 'function') {
    Promise.resolve(tr.finished).then(resolveOnce, resolveOnce);
  }

  const skip = () => {
    try {
      if (typeof tr.skipTransition === 'function') tr.skipTransition();
    } catch {
      /* ignore */
    }
    resolveOnce();
  };

  return {
    used: true,
    finished,
    skip,
    get error() {
      return error;
    },
  };
}

/* ============================ Presence ============================ */

export type PresencePhase = 'entering' | 'present' | 'leaving';

export interface PresenceSourceItem<T = unknown> {
  key: string;
  item?: T;
}

/** Источник элемента для presence: ключ или объект с ключом и данными. */
export type PresenceSource<T = unknown> = string | PresenceSourceItem<T>;

export interface PresenceEntry<T = unknown> {
  key: string;
  /** Последние данные элемента (сохраняются, пока элемент уходит). */
  item: T | undefined;
  phase: PresencePhase;
  /**
   * Время (мс), когда фаза завершается: entering → present, leaving → удаление.
   * null — бессрочно (фаза present).
   */
  until: number | null;
}

export interface PresenceState<T = unknown> {
  entries: PresenceEntry<T>[];
}

export interface PresenceOptions {
  /** Длительность входа новых элементов, мс (по умолчанию PRESENCE_ENTER_MS). */
  enterMs?: number;
  /** Длительность исчезновения удаляемых элементов, мс (по умолчанию PRESENCE_EXIT_MS). */
  exitMs?: number;
  /** Reduced-motion: длительности 0, состояние меняется сразу. */
  reduced?: boolean;
  /** Часы для расчёта дедлайнов (по умолчанию Date.now). */
  now?: () => number;
}

interface ResolvedPresenceOptions {
  enterMs: number;
  exitMs: number;
  reduced: boolean;
  now: () => number;
}

function resolvePresenceOptions(options?: PresenceOptions | null): ResolvedPresenceOptions {
  const reduced = options?.reduced === true;
  const now = typeof options?.now === 'function' ? options.now : () => Date.now();
  let enterMs =
    typeof options?.enterMs === 'number' && Number.isFinite(options.enterMs)
      ? Math.max(0, options.enterMs)
      : PRESENCE_ENTER_MS;
  let exitMs =
    typeof options?.exitMs === 'number' && Number.isFinite(options.exitMs)
      ? Math.max(0, options.exitMs)
      : PRESENCE_EXIT_MS;
  if (reduced) {
    enterMs = 0;
    exitMs = 0;
  }
  return { enterMs, exitMs, reduced, now };
}

function normalizePresenceSources<T>(
  input: readonly PresenceSource<T>[] | null | undefined,
): PresenceSourceItem<T>[] {
  const out: PresenceSourceItem<T>[] = [];
  if (!Array.isArray(input)) return out;
  const seen = new Set<string>();
  for (const raw of input) {
    let key = '';
    let item: T | undefined;
    if (typeof raw === 'string') {
      key = raw;
    } else if (raw && typeof raw === 'object' && typeof raw.key === 'string') {
      key = raw.key;
      item = raw.item;
    }
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, item });
  }
  return out;
}

function samePresenceEntries<T>(
  a: readonly PresenceEntry<T>[],
  b: readonly PresenceEntry<T>[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (!x || !y) return false;
    if (
      x.key !== y.key ||
      x.phase !== y.phase ||
      x.until !== y.until ||
      !Object.is(x.item, y.item)
    ) {
      return false;
    }
  }
  return true;
}

/** Создаёт начальное presence-состояние; стартовые элементы считаются present (без анимации входа). */
export function createPresence<T = unknown>(
  initial?: readonly PresenceSource<T>[] | null,
  options?: PresenceOptions,
): PresenceState<T> {
  const list = normalizePresenceSources<T>(initial);
  // options оставлены для единообразия сигнатуры и будущих флагов.
  void options;
  return {
    entries: list.map(({ key, item }) => ({ key, item, phase: 'present' as const, until: null })),
  };
}

/**
 * Сверяет presence-состояние с новым списком:
 * - новые ключи получают фазу 'entering' (или сразу 'present' при reduced/enterMs=0);
 * - пропавшие ключи получают фазу 'leaving' и удаляются через exitMs
 *   (или сразу при reduced/exitMs=0);
 * - вернувшийся во время выхода ключ снова входит ('entering'), отменяя удаление;
 * - порядок берётся из нового списка, уходящие элементы добавляются в конец.
 * Если ничего не изменилось, возвращается тот же объект состояния.
 */
export function updatePresence<T = unknown>(
  state: PresenceState<T> | null | undefined,
  next: readonly PresenceSource<T>[] | null | undefined,
  options?: PresenceOptions,
): PresenceState<T> {
  const opts = resolvePresenceOptions(options);
  const now = opts.now();
  const prevEntries = state && Array.isArray(state.entries) ? state.entries : [];
  const prevByKey = new Map<string, PresenceEntry<T>>();
  for (const entry of prevEntries) prevByKey.set(entry.key, entry);

  const sources = normalizePresenceSources<T>(next);
  const nextKeys = new Set(sources.map((s) => s.key));
  const entries: PresenceEntry<T>[] = [];

  for (const src of sources) {
    const prev = prevByKey.get(src.key);
    if (!prev || prev.phase === 'leaving') {
      // Новый элемент или повторное открытие во время исчезновения.
      const entering = opts.enterMs > 0;
      entries.push({
        key: src.key,
        item: src.item,
        phase: entering ? 'entering' : 'present',
        until: entering ? now + opts.enterMs : null,
      });
      continue;
    }
    if (Object.is(prev.item, src.item)) {
      entries.push(prev);
    } else {
      entries.push({ ...prev, item: src.item });
    }
  }

  for (const prev of prevEntries) {
    if (nextKeys.has(prev.key)) continue;
    if (prev.phase === 'leaving') {
      // Уже уходит: оставляем, пока не вышел срок.
      if (opts.exitMs <= 0 || (prev.until !== null && prev.until <= now)) continue;
      entries.push(prev);
      continue;
    }
    if (opts.exitMs > 0) {
      entries.push({
        key: prev.key,
        item: prev.item,
        phase: 'leaving',
        until: now + opts.exitMs,
      });
    }
  }

  if (state && samePresenceEntries(prevEntries, entries)) return state;
  return { entries };
}

/**
 * Продвигает presence-состояние по часам: завершившиеся фазы 'entering'
 * становятся 'present', завершившиеся 'leaving' удаляются. При reduced-motion
 * все переходные фазы завершаются немедленно. Без изменений возвращает тот же объект.
 */
export function nextPresence<T = unknown>(
  state: PresenceState<T> | null | undefined,
  options?: PresenceOptions,
): PresenceState<T> {
  const opts = resolvePresenceOptions(options);
  const now = opts.now();
  const prevEntries = state && Array.isArray(state.entries) ? state.entries : [];
  const entries: PresenceEntry<T>[] = [];
  let changed = false;

  for (const entry of prevEntries) {
    if (entry.phase === 'entering') {
      const finished =
        opts.reduced ||
        opts.enterMs <= 0 ||
        (entry.until !== null && entry.until <= now);
      if (finished) {
        entries.push({ ...entry, phase: 'present', until: null });
        changed = true;
      } else {
        entries.push(entry);
      }
    } else if (entry.phase === 'leaving') {
      const finished =
        opts.reduced ||
        opts.exitMs <= 0 ||
        (entry.until !== null && entry.until <= now);
      if (finished) {
        changed = true; // элемент удаляется
      } else {
        entries.push(entry);
      }
    } else {
      entries.push(entry);
    }
  }

  if (!changed) return state ?? { entries };
  if (state && samePresenceEntries(prevEntries, entries)) return state;
  return { entries };
}

/**
 * Сколько миллисекунд до ближайшего завершения переходной фазы (для таймера).
 * null — незавершённых фаз нет; 0 — фазу можно завершить прямо сейчас.
 */
export function presenceDelay<T = unknown>(
  state: PresenceState<T> | null | undefined,
  options?: PresenceOptions,
): number | null {
  const opts = resolvePresenceOptions(options);
  const entries = state?.entries ?? [];
  const now = opts.now();
  let min: number | null = null;
  for (const entry of entries) {
    if (entry.phase === 'present') continue;
    if (opts.reduced) return 0;
    if (entry.phase === 'entering' && opts.enterMs <= 0) return 0;
    if (entry.phase === 'leaving' && opts.exitMs <= 0) return 0;
    if (entry.until === null) continue;
    const delay = Math.max(0, entry.until - now);
    if (min === null || delay < min) min = delay;
  }
  return min;
}

/* ============================ Presence timeline (таймеры) ============================ */

export interface PresenceTimelineOptions extends PresenceOptions {
  /** Планировщик таймеров (по умолчанию globalThis.setTimeout). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  /** Отмена таймера (по умолчанию globalThis.clearTimeout). */
  clearTimer?: (handle: unknown) => void;
}

export interface PresenceTimeline<T = unknown> {
  /** Текущее состояние. */
  state(): PresenceState<T>;
  /** Сверяет список с состоянием; при изменениях уведомляет подписчиков. */
  update(next: readonly PresenceSource<T>[] | null | undefined): PresenceState<T>;
  /** Обновляет настройки (длительности, reduced-motion) и пересчитывает таймер. */
  configure(options?: PresenceOptions): PresenceState<T>;
  /** Подписка на изменения; возвращает функцию отписки. */
  subscribe(listener: (state: PresenceState<T>) => void): () => void;
  /** Досрочно завершает все переходы (вход → present, выход → удаление). */
  flush(): PresenceState<T>;
  /** Останавливает таймер и отписывает всех слушателей. */
  dispose(): void;
}

/**
 * Presence-состояние с собственным таймером: само переводит entering → present
 * и удаляет leaving по истечении enterMs/exitMs. Основа хука usePresence.
 */
export function createPresenceTimeline<T = unknown>(
  initial?: readonly PresenceSource<T>[] | null,
  options?: PresenceTimelineOptions,
): PresenceTimeline<T> {
  const initialOptions: PresenceTimelineOptions = { ...(options ?? {}) };
  let opts: PresenceTimelineOptions = { ...initialOptions };
  let state: PresenceState<T> = createPresence<T>(initial, opts);
  let disposed = false;
  let timerOn = false;
  let timerHandle: unknown = null;
  const listeners = new Set<(state: PresenceState<T>) => void>();

  const setTimer =
    typeof initialOptions.setTimer === 'function'
      ? initialOptions.setTimer
      : (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms);
  const clearTimer =
    typeof initialOptions.clearTimer === 'function'
      ? initialOptions.clearTimer
      : (h: unknown) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>);

  const cancelTimer = () => {
    if (!timerOn) return;
    timerOn = false;
    const handle = timerHandle;
    timerHandle = null;
    try {
      clearTimer(handle);
    } catch {
      /* ignore */
    }
  };

  const notify = () => {
    for (const listener of Array.from(listeners)) {
      try {
        listener(state);
      } catch {
        /* ошибка подписчика не должна ломать таймеры */
      }
    }
  };

  const schedule = () => {
    cancelTimer();
    if (disposed) return;
    const delay = presenceDelay(state, opts);
    if (delay === null) return;
    timerOn = true;
    timerHandle = setTimer(() => {
      timerOn = false;
      timerHandle = null;
      if (disposed) return;
      const next = nextPresence(state, opts);
      if (next !== state) {
        state = next;
        notify();
      }
      schedule();
    }, delay);
  };

  const apply = (next: PresenceState<T>): PresenceState<T> => {
    if (next === state) return state;
    state = next;
    schedule();
    notify();
    return state;
  };

  return {
    state: () => state,
    update(next) {
      return apply(updatePresence(state, next, opts));
    },
    configure(nextOptions) {
      opts = { ...opts, ...(nextOptions ?? {}) };
      return apply(nextPresence(state, opts));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    flush() {
      cancelTimer();
      return apply(nextPresence(state, { ...opts, reduced: true }));
    },
    dispose() {
      disposed = true;
      cancelTimer();
      listeners.clear();
    },
  };
}
