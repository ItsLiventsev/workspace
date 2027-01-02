import type { ComponentChildren, JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { overlayKeyAction, trapFocusKey, type DialogAriaOptions } from '../core/a11y';
import { MODAL_FOCUSABLE_SELECTOR, isTabKey, modalAria } from '../core/modal';

/** Ссылка на DOM-элемент (совместима с useRef/RefObject Preact). */
export interface ModalElementRef<T extends HTMLElement = HTMLElement> {
  current: T | null;
}

export interface UseModalOptions<T extends HTMLElement = HTMLDivElement> {
  /** Открыто ли окно. Пока false — хук ничего не делает. */
  open: boolean;
  /** Закрытие окна (Escape/программное). Без него Escape игнорируется. */
  onClose?: (() => void) | null;
  /** Доступное имя (aria-label). */
  label?: string | null;
  /** id заголовка для aria-labelledby. */
  labelledBy?: string | null;
  /** id описания для aria-describedby. */
  describedBy?: string | null;
  /** id самого диалога. */
  id?: string | null;
  /** Модальный диалог (aria-modal); по умолчанию true. */
  modal?: boolean;
  /** Готовая группа ARIA-опций; отдельные поля выше имеют приоритет. */
  aria?: DialogAriaOptions | null;
  /** Панель диалога, внутри которой замыкается фокус. */
  panelRef?: ModalElementRef<T>;
  /** Элемент, получающий начальный фокус (например, поле поиска). */
  initialFocusRef?: ModalElementRef<HTMLElement> | null;
  /** Выделить текст поля при начальном фокусе. */
  selectInitial?: boolean;
  /** Автоматически ставить начальный фокус (по умолчанию true). */
  autoFocus?: boolean;
  /** Задержка начального фокуса, мс (по умолчанию 0). */
  focusDelay?: number;
  /** Возвращать фокус на элемент-инициатор после закрытия (по умолчанию true). */
  restoreFocus?: boolean;
  /** Закрывать по Escape (по умолчанию true, если передан onClose). */
  closeOnEscape?: boolean;
  /** Замыкать Tab/Shift+Tab внутри панели (по умолчанию true). */
  trapFocus?: boolean;
  /** Блокировать прокрутку body (по умолчанию true). */
  lockScroll?: boolean;
  /** Помечать фон inert/aria-hidden (по умолчанию true). */
  inertBackground?: boolean;
}

export interface UseModalResult<T extends HTMLElement = HTMLDivElement> {
  /** ref на панель диалога (переданный или созданный хуком). */
  panelRef: ModalElementRef<T>;
  /** ARIA-атрибуты для панели: role="dialog", aria-modal, имя/связи. */
  dialogProps: Record<string, unknown>;
  /** Вручную перевести фокус на начальный элемент/первый интерактивный. */
  focusInitial: () => boolean;
}

interface ModalStackEntry {
  id: number;
  getPanel: () => HTMLElement | null;
}

const modalStack: ModalStackEntry[] = [];
let modalSeq = 0;

let scrollLockCount = 0;
let savedBodyOverflow: string | null = null;

function lockBodyScroll(): void {
  scrollLockCount++;
  if (scrollLockCount !== 1) return;
  if (typeof document === 'undefined' || !document.body) return;
  savedBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
}

function unlockBodyScroll(): void {
  if (scrollLockCount === 0) return;
  scrollLockCount--;
  if (scrollLockCount !== 0) return;
  if (typeof document === 'undefined' || !document.body) return;
  document.body.style.overflow = savedBodyOverflow ?? '';
  savedBodyOverflow = null;
}

function focusableElements(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null,
  );
}

function focusElement(el: HTMLElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    try {
      el.focus();
    } catch {
      /* элемент может быть недоступен в тестовом окружении */
    }
  }
}

interface InertRestore {
  el: HTMLElement;
  inert: boolean;
  ariaHidden: string | null;
}

/**
 * Делает фон недоступным для фокуса и скринридеров: помечает inert и
 * aria-hidden соседей на пути от панели к body, не затрагивая саму панель.
 * Возвращает функцию восстановления исходных атрибутов.
 */
function inertOutside(panel: HTMLElement): () => void {
  const restores: InertRestore[] = [];
  if (typeof document === 'undefined' || !document.body) return () => {};
  const body = document.body;
  let node: HTMLElement | null = panel;
  while (node && node !== body) {
    const parent: HTMLElement | null = node.parentElement;
    if (!parent) break;
    for (const child of Array.from(parent.children)) {
      if (child === node || !(child instanceof HTMLElement)) continue;
      const tag = child.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'TEMPLATE') continue;
      restores.push({
        el: child,
        inert: child.inert,
        ariaHidden: child.getAttribute('aria-hidden'),
      });
      try {
        child.inert = true;
      } catch {
        child.setAttribute('inert', '');
      }
      child.setAttribute('aria-hidden', 'true');
    }
    node = parent;
  }
  return () => {
    for (let i = restores.length - 1; i >= 0; i--) {
      const r = restores[i];
      try {
        r.el.inert = r.inert;
      } catch {
        if (!r.inert) r.el.removeAttribute('inert');
      }
      if (r.ariaHidden === null) r.el.removeAttribute('aria-hidden');
      else r.el.setAttribute('aria-hidden', r.ariaHidden);
    }
  };
}

/**
 * Единый хук модального окна:
 * — focus-trap по Tab/Shift+Tab (trapFocusKey из a11y);
 * — закрытие по Escape (overlayKeyAction), не перехватывая уже обработанные события;
 * — сохранение и возврат фокуса на инициатор;
 * — начальный фокус на указанном ref или первом интерактивном элементе;
 * — ARIA role="dialog", aria-modal, доступное имя (dialogAria);
 * — опциональные lockScroll и inert/aria-hidden фона с восстановлением;
 * — стек окон: клавиатуру обрабатывает только верхнее окно.
 */
export function useModal<T extends HTMLElement = HTMLDivElement>(
  options: UseModalOptions<T>,
): UseModalResult<T> {
  const { open } = options;
  const ownRef = useRef<T | null>(null);
  const panelRef: ModalElementRef<T> = options.panelRef ?? ownRef;

  const prevOpenRef = useRef(false);
  const savedFocusRef = useRef<HTMLElement | null>(null);

  // Запоминаем инициатор до коммита DOM: autoFocus/начальный фокус ещё не перехватили его.
  if (open && !prevOpenRef.current) {
    if (typeof document !== 'undefined') {
      const active = document.activeElement as HTMLElement | null;
      savedFocusRef.current =
        active && active !== document.body && typeof active.focus === 'function' ? active : null;
    } else {
      savedFocusRef.current = null;
    }
  }
  prevOpenRef.current = open;

  const closeRef = useRef(options.onClose ?? null);
  closeRef.current = options.onClose ?? null;

  const configRef = useRef({
    closeOnEscape: options.closeOnEscape,
    trapFocus: options.trapFocus,
    restoreFocus: options.restoreFocus,
  });
  configRef.current = {
    closeOnEscape: options.closeOnEscape,
    trapFocus: options.trapFocus,
    restoreFocus: options.restoreFocus,
  };

  const initialFocusRef = options.initialFocusRef ?? null;
  const selectInitial = options.selectInitial === true;

  const focusInitial = (): boolean => {
    if (typeof document === 'undefined') return false;
    const panel = panelRef.current;
    if (!panel) return false;
    const preferred = initialFocusRef?.current ?? null;
    const usable =
      preferred &&
      preferred.isConnected !== false &&
      !preferred.hasAttribute('disabled') &&
      !preferred.hasAttribute('hidden') &&
      preferred.getAttribute('aria-hidden') !== 'true';
    let target: HTMLElement | null = usable
      ? preferred
      : focusableElements(panel)[0] ?? null;
    if (!target) target = panel;
    if (target === panel && !panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
    focusElement(target);
    if (
      selectInitial &&
      typeof (target as HTMLInputElement).select === 'function'
    ) {
      try {
        (target as HTMLInputElement).select();
      } catch {
        /* select может быть недоступен */
      }
    }
    return document.activeElement === target || panel.contains(document.activeElement);
  };

  const ariaInput: DialogAriaOptions = {
    ...(options.aria ?? {}),
    ...(options.label !== undefined ? { label: options.label } : {}),
    ...(options.labelledBy !== undefined ? { labelledBy: options.labelledBy } : {}),
    ...(options.describedBy !== undefined ? { describedBy: options.describedBy } : {}),
    ...(options.id !== undefined ? { id: options.id } : {}),
    ...(options.modal !== undefined ? { modal: options.modal } : {}),
  };
  const dialogProps = modalAria(ariaInput) as unknown as Record<string, unknown>;

  const autoFocus = options.autoFocus !== false;
  const focusDelay = typeof options.focusDelay === 'number' && options.focusDelay > 0 ? options.focusDelay : 0;
  const lockScroll = options.lockScroll !== false;
  const inertBackground = options.inertBackground !== false;

  // useLayoutEffect: Escape/Tab-листенер и modalStack должны быть активны
  // синхронно с появлением окна в DOM (до отрисовки), иначе под нагрузкой
  // keydown может прийти раньше пассивного useEffect — окно не закроется.
  useLayoutEffect(() => {
    if (!open) return undefined;

    const entry: ModalStackEntry = {
      id: ++modalSeq,
      getPanel: () => panelRef.current as HTMLElement | null,
    };
    modalStack.push(entry);

    if (lockScroll) lockBodyScroll();

    let releaseBackground: (() => void) | null = null;
    const applyBackgroundInert = () => {
      if (!inertBackground || releaseBackground) return;
      const panel = panelRef.current;
      if (panel) releaseBackground = inertOutside(panel);
    };

    let timer = 0;
    if (autoFocus) {
      const runFocus = () => {
        if (panelRef.current) focusInitial();
      };
      if (focusDelay > 0) {
        timer = window.setTimeout(() => {
          runFocus();
          applyBackgroundInert();
        }, focusDelay);
      } else {
        runFocus();
        const panel = panelRef.current;
        if (!panel || !panel.contains(document.activeElement)) {
          // Одна повторная попытка, если DOM/анимация ещё не готовы.
          timer = window.setTimeout(() => {
            runFocus();
            applyBackgroundInert();
          }, 20);
        } else {
          applyBackgroundInert();
        }
      }
    } else {
      applyBackgroundInert();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (modalStack.length === 0 || modalStack[modalStack.length - 1].id !== entry.id) return;
      if (e.defaultPrevented) return;

      const action = overlayKeyAction(e.key, { shift: e.shiftKey });
      if (action === 'close') {
        if (configRef.current.closeOnEscape === false) return;
        const close = closeRef.current;
        if (!close) return;
        e.preventDefault();
        close();
        return;
      }
      if (action !== 'next' && action !== 'prev') return;
      if (!isTabKey(e.key)) return;
      if (configRef.current.trapFocus === false) return;

      const panel = panelRef.current;
      if (!panel) return;
      const nodes = focusableElements(panel);
      if (nodes.length === 0) {
        e.preventDefault();
        if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
        focusElement(panel);
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const current = active ? nodes.indexOf(active) : -1;
      const indices = nodes.map((_, i) => i);
      const next = trapFocusKey(e.key, current, indices, { shift: e.shiftKey, loop: true });
      if (next >= 0 && nodes[next]) {
        e.preventDefault();
        focusElement(nodes[next]);
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (timer) window.clearTimeout(timer);
      const index = modalStack.indexOf(entry);
      if (index >= 0) modalStack.splice(index, 1);
      if (lockScroll) unlockBodyScroll();
      if (releaseBackground) releaseBackground();
      if (configRef.current.restoreFocus !== false) {
        const previous = savedFocusRef.current;
        savedFocusRef.current = null;
        if (previous && previous.isConnected) {
          const top = modalStack[modalStack.length - 1];
          const active = typeof document !== 'undefined' ? document.activeElement : null;
          const topPanel = top ? top.getPanel() : null;
          // Не перебиваем фокус в другом (например, следующем открытом) окне.
          if (!(topPanel && active && topPanel.contains(active))) {
            focusElement(previous);
          }
        }
      }
    };
  }, [open]);

  return { panelRef, dialogProps, focusInitial };
}

export interface ModalProps extends Omit<UseModalOptions<HTMLDivElement>, 'open' | 'panelRef'> {
  open: boolean;
  children?: ComponentChildren;
  /** Класс панели (по умолчанию 'search'). */
  class?: string;
  /** Класс подложки (по умолчанию 'search-backdrop'). */
  backdropClass?: string;
  /** Закрывать кликом по фону (по умолчанию true). */
  closeOnBackdrop?: boolean;
  style?: string | JSX.CSSProperties;
  /** Доп. обработчик mousedown на панели. */
  onPanelMouseDown?: (e: JSX.TargetedMouseEvent<HTMLDivElement>) => void;
}

/** Готовая обёртка модального окна поверх useModal (подложка + панель с ARIA). */
export function Modal({
  open,
  children,
  class: cls = 'search',
  backdropClass = 'search-backdrop',
  closeOnBackdrop = true,
  style,
  onPanelMouseDown,
  ...rest
}: ModalProps): JSX.Element | null {
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({ ...rest, open });
  if (!open) return null;
  const backdropHandler = closeOnBackdrop && rest.onClose ? () => rest.onClose?.() : undefined;
  return (
    <div class={backdropClass} onMouseDown={backdropHandler}>
      <div
        ref={panelRef}
        class={cls}
        tabIndex={-1}
        style={style}
        {...dialogProps}
        onMouseDown={(e) => {
          e.stopPropagation();
          onPanelMouseDown?.(e);
        }}
      >
        {children}
      </div>
    </div>
  );
}
