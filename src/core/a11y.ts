/**
 * Доступность (a11y): контрастность цветов по WCAG 2.x, нормализация и
 * генерация ARIA-атрибутов, клавиатурные хелперы (ловушка фокуса, roving
 * tabindex, Escape/стрелки), prefers-reduced-motion и масштаб шрифта.
 * Чистые функции без DOM, сети и Electron.
 */

/* ============================ Цвет и контраст ============================ */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export type ColorInput = string | Rgb | null | undefined;

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(255, Math.max(0, Math.round(value)));
}

function parseRgbObject(value: Record<string, unknown>): Rgb | null {
  const r = value.r;
  const g = value.g;
  const b = value.b;
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') return null;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return { r: clampChannel(r), g: clampChannel(g), b: clampChannel(b) };
}

function parseChannelToken(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const num = Number(trimmed.slice(0, -1));
    if (!Number.isFinite(num)) return null;
    return clampChannel((num / 100) * 255);
  }
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return clampChannel(num);
}

/**
 * Разбирает цвет в RGB (каналы 0..255). Поддерживаются #rgb, #rgba, #rrggbb,
 * #rrggbbaa, rgb()/rgba() с запятыми или пробелами, проценты и альфа-канал
 * (альфа игнорируется — цвет считается непрозрачным), а также объект Rgb.
 * Невалидные значения дают null. Именованные цвета не поддерживаются.
 */
export function parseColor(value: unknown): Rgb | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    if (Array.isArray(value)) return null;
    return parseRgbObject(value as Record<string, unknown>);
  }
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  if (!text) return null;

  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return { r, g, b };
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
      };
    }
    return null;
  }

  const match = /^rgba?\(\s*([^)]*?)\s*\)$/.exec(text);
  if (!match) return null;
  let body = match[1];
  if (!body) return null;

  const slashParts = body.split('/');
  if (slashParts.length > 2) return null;
  if (slashParts.length === 2) {
    const alpha = slashParts[1].trim();
    if (!alpha) return null;
    body = slashParts[0].trim();
  }

  const tokens = body.replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 3 || tokens.length > 4) return null;
  const r = parseChannelToken(tokens[0]);
  const g = parseChannelToken(tokens[1]);
  const b = parseChannelToken(tokens[2]);
  if (r === null || g === null || b === null) return null;
  return { r, g, b };
}

/** Возвращает цвет в формате #rrggbb или null для невалидного значения. */
export function toHex(color: ColorInput): string | null {
  const rgb = parseColor(color);
  if (!rgb) return null;
  const part = (v: number) => v.toString(16).padStart(2, '0');
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`;
}

function linearizeChannel(channel8: number): number {
  const c = channel8 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Относительная яркость цвета по WCAG 2.x (0 — чёрный, 1 — белый).
 * Невалидный цвет даёт NaN.
 */
export function relativeLuminance(color: ColorInput): number {
  const rgb = parseColor(color);
  if (!rgb) return NaN;
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  );
}

/**
 * Коэффициент контрастности двух цветов по WCAG (от 1 до 21).
 * Порядок аргументов не важен; невалидный цвет даёт NaN.
 */
export function contrastRatio(a: ColorInput, b: ColorInput): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (!Number.isFinite(la) || !Number.isFinite(lb)) return NaN;
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export type WcagLevel = 'AA' | 'AAA';
export type TextSize = 'normal' | 'large';

/** Пороговые значения контрастности WCAG 2.x. */
export const WCAG_THRESHOLDS = Object.freeze({
  AA: Object.freeze({ normal: 4.5, large: 3 }),
  AAA: Object.freeze({ normal: 7, large: 4.5 }),
});

/** Порог контрастности для уровня и размера текста; неизвестные значения дают AA/normal. */
export function wcagThreshold(level: unknown, size: unknown = 'normal'): number {
  const l: WcagLevel = level === 'AAA' ? 'AAA' : 'AA';
  const s: TextSize = size === 'large' ? 'large' : 'normal';
  return WCAG_THRESHOLDS[l][s];
}

export interface ContrastReport {
  /** Цвета разобраны успешно. */
  valid: boolean;
  /** Коэффициент контрастности; NaN для невалидных цветов. */
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  aaaLarge: boolean;
}

/** Полная проверка пары цветов по всем порогам WCAG AA/AAA для обычного и крупного текста. */
export function evaluateContrast(fg: ColorInput, bg: ColorInput): ContrastReport {
  const ratio = contrastRatio(fg, bg);
  const valid = Number.isFinite(ratio);
  return {
    valid,
    ratio,
    aaNormal: valid && ratio >= WCAG_THRESHOLDS.AA.normal,
    aaLarge: valid && ratio >= WCAG_THRESHOLDS.AA.large,
    aaaNormal: valid && ratio >= WCAG_THRESHOLDS.AAA.normal,
    aaaLarge: valid && ratio >= WCAG_THRESHOLDS.AAA.large,
  };
}

/** Соответствует ли пара цветов уровню WCAG; невалидные цвета всегда false. */
export function meetsContrast(
  fg: ColorInput,
  bg: ColorInput,
  level: unknown = 'AA',
  size: unknown = 'normal',
): boolean {
  const ratio = contrastRatio(fg, bg);
  if (!Number.isFinite(ratio)) return false;
  return ratio >= wcagThreshold(level, size);
}

export interface SuggestTextColorOptions {
  /** Тёмный вариант текста (по умолчанию #000000). */
  dark?: string;
  /** Светлый вариант текста (по умолчанию #ffffff). */
  light?: string;
}

/**
 * Рекомендует цвет текста на фоне: выбирает из тёмного и светлого вариантов
 * тот, что даёт больший контраст (при равенстве — тёмный).
 * Невалидный фон даёт тёмный вариант по умолчанию.
 */
export function suggestTextColor(background: ColorInput, options?: SuggestTextColorOptions | null): string {
  const opts = options && typeof options === 'object' && !Array.isArray(options)
    ? (options as Record<string, unknown>)
    : {};
  const dark = typeof opts.dark === 'string' && parseColor(opts.dark) ? opts.dark : '#000000';
  const light = typeof opts.light === 'string' && parseColor(opts.light) ? opts.light : '#ffffff';
  if (!parseColor(background)) return dark;
  const darkRatio = contrastRatio(dark, background);
  const lightRatio = contrastRatio(light, background);
  if (Number.isFinite(darkRatio) && (!Number.isFinite(lightRatio) || darkRatio >= lightRatio)) return dark;
  return light;
}

/* ============================ ARIA-атрибуты ============================ */

export type AriaValue = string | boolean | number;
export type AriaAttrs = Record<string, AriaValue>;

const POPUP_TYPES = new Set(['menu', 'listbox', 'tree', 'grid', 'dialog']);

const BOOLEAN_ARIA = new Set([
  'aria-selected',
  'aria-expanded',
  'aria-modal',
  'aria-hidden',
  'aria-disabled',
  'aria-busy',
  'aria-multiselectable',
  'aria-required',
  'aria-readonly',
]);

const TRI_STATE_ARIA = new Set(['aria-pressed', 'aria-checked']);

function normalizeAriaKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  const low = trimmed.toLowerCase();
  if (low === 'role' || low === 'id' || low === 'tabindex' || low === 'hidden') return low;
  return trimmed.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function isSupportedAriaKey(key: string): boolean {
  if (key === 'role' || key === 'id' || key === 'tabindex' || key === 'hidden') return true;
  if (!/^aria-[a-z][a-z0-9-]*$/.test(key)) return false;
  if (key.includes('--') || key.endsWith('-')) return false;
  return true;
}

/**
 * Нормализует набор атрибутов доступности: приводит имена к kebab-case
 * (ariaLabel → aria-label), отбрасывает неизвестные и пустые значения,
 * приводит булевы ARIA-строки к boolean. Возвращает новый объект.
 */
export function normalizeAria(input: unknown): AriaAttrs {
  const out: AriaAttrs = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  const source = input as Record<string, unknown>;

  for (const rawKey of Object.keys(source)) {
    const key = normalizeAriaKey(rawKey);
    if (!key || !isSupportedAriaKey(key)) continue;
    const value = source[rawKey];
    if (value === null || value === undefined) continue;

    if (key === 'role') {
      if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v) out.role = v;
      }
      continue;
    }

    if (key === 'id') {
      if (typeof value === 'string') {
        const v = value.trim();
        if (v) out.id = v;
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        out.id = String(value);
      }
      continue;
    }

    if (key === 'tabindex') {
      if (typeof value === 'number' && Number.isFinite(value)) out.tabindex = Math.trunc(value);
      else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) out.tabindex = Number(value.trim());
      continue;
    }

    if (key === 'hidden') {
      if (typeof value === 'boolean') out.hidden = value;
      else if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v === 'true') out.hidden = true;
        else if (v === 'false') out.hidden = false;
      } else if (value === '') out.hidden = true;
      continue;
    }

    if (TRI_STATE_ARIA.has(key)) {
      if (typeof value === 'boolean') out[key] = value;
      else if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v === 'true') out[key] = true;
        else if (v === 'false') out[key] = false;
        else if (v === 'mixed') out[key] = 'mixed';
      }
      continue;
    }

    if (BOOLEAN_ARIA.has(key)) {
      if (typeof value === 'boolean') out[key] = value;
      else if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v === 'true') out[key] = true;
        else if (v === 'false') out[key] = false;
      }
      continue;
    }

    if (typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'string') {
      const v = value.trim();
      if (v) out[key] = v;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = String(value);
    }
  }

  return out;
}

function pickString(source: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * Проверяет, что у элемента есть доступное имя: непустой текст, aria-label,
 * aria-labelledby или title. Пустые строки и пробелы не считаются именем.
 */
export function hasAccessibleName(attrs: unknown, text?: unknown): boolean {
  if (typeof text === 'string' && text.trim().length > 0) return true;
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return false;
  const source = attrs as Record<string, unknown>;
  if (pickString(source, ['aria-label', 'ariaLabel']).length > 0) return true;
  if (pickString(source, ['aria-labelledby', 'ariaLabelledBy']).length > 0) return true;
  if (pickString(source, ['title']).length > 0) return true;
  return false;
}

export interface ButtonAriaOptions {
  label?: string | null;
  /** Состояние кнопки-переключателя; 'mixed' — частично нажата. */
  pressed?: boolean | 'mixed' | null;
  /** Раскрывает ли кнопка управляемый элемент. */
  expanded?: boolean | null;
  /** id управляемого элемента. */
  controls?: string | null;
  hasPopup?: boolean | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | null;
  disabled?: boolean;
  describedBy?: string | null;
  role?: string | null;
}

/** Генерирует ARIA-атрибуты кнопки; строка — сокращение для label. */
export function buttonAria(options?: ButtonAriaOptions | string | null): AriaAttrs {
  const opts: Record<string, unknown> =
    typeof options === 'string'
      ? { label: options }
      : options && typeof options === 'object' && !Array.isArray(options)
        ? (options as Record<string, unknown>)
        : {};

  const out: AriaAttrs = {};
  const role = typeof opts.role === 'string' && opts.role.trim() ? opts.role.trim().toLowerCase() : 'button';
  out.role = role;

  if (typeof opts.label === 'string' && opts.label.trim()) out['aria-label'] = opts.label.trim();
  if (opts.pressed === true || opts.pressed === false) out['aria-pressed'] = opts.pressed;
  else if (opts.pressed === 'mixed') out['aria-pressed'] = 'mixed';
  if (typeof opts.expanded === 'boolean') out['aria-expanded'] = opts.expanded;
  if (typeof opts.controls === 'string' && opts.controls.trim()) out['aria-controls'] = opts.controls.trim();
  if (opts.hasPopup === true) out['aria-haspopup'] = true;
  else if (typeof opts.hasPopup === 'string') {
    const popup = opts.hasPopup.trim().toLowerCase();
    if (POPUP_TYPES.has(popup)) out['aria-haspopup'] = popup;
  }
  if (opts.disabled === true) out['aria-disabled'] = true;
  if (typeof opts.describedBy === 'string' && opts.describedBy.trim()) {
    out['aria-describedby'] = opts.describedBy.trim();
  }
  return out;
}

export interface DialogAriaOptions {
  label?: string | null;
  labelledBy?: string | null;
  describedBy?: string | null;
  /** Модальный диалог; по умолчанию true. */
  modal?: boolean;
  id?: string | null;
}

/** Генерирует ARIA-атрибуты диалога; строка — сокращение для label. */
export function dialogAria(options?: DialogAriaOptions | string | null): AriaAttrs {
  const opts: Record<string, unknown> =
    typeof options === 'string'
      ? { label: options }
      : options && typeof options === 'object' && !Array.isArray(options)
        ? (options as Record<string, unknown>)
        : {};

  const out: AriaAttrs = { role: 'dialog' };
  out['aria-modal'] = typeof opts.modal === 'boolean' ? opts.modal : true;
  if (typeof opts.label === 'string' && opts.label.trim()) out['aria-label'] = opts.label.trim();
  if (typeof opts.labelledBy === 'string' && opts.labelledBy.trim()) {
    out['aria-labelledby'] = opts.labelledBy.trim();
  }
  if (typeof opts.describedBy === 'string' && opts.describedBy.trim()) {
    out['aria-describedby'] = opts.describedBy.trim();
  }
  if (typeof opts.id === 'string' && opts.id.trim()) out.id = opts.id.trim();
  return out;
}

export interface TabAriaOptions {
  label?: string | null;
  selected?: boolean;
  controls?: string | null;
  id?: string | null;
  disabled?: boolean;
}

/** Генерирует ARIA-атрибуты вкладки; строка — сокращение для label. */
export function tabAria(options?: TabAriaOptions | string | null): AriaAttrs {
  const opts: Record<string, unknown> =
    typeof options === 'string'
      ? { label: options }
      : options && typeof options === 'object' && !Array.isArray(options)
        ? (options as Record<string, unknown>)
        : {};

  const out: AriaAttrs = { role: 'tab', 'aria-selected': opts.selected === true };
  if (typeof opts.label === 'string' && opts.label.trim()) out['aria-label'] = opts.label.trim();
  if (typeof opts.id === 'string' && opts.id.trim()) out.id = opts.id.trim();
  if (typeof opts.controls === 'string' && opts.controls.trim()) out['aria-controls'] = opts.controls.trim();
  if (opts.disabled === true) out['aria-disabled'] = true;
  return out;
}

export interface TablistAriaOptions {
  label?: string | null;
  orientation?: 'horizontal' | 'vertical' | null;
  id?: string | null;
}

/** Генерирует ARIA-атрибуты списка вкладок; строка — сокращение для label. */
export function tablistAria(options?: TablistAriaOptions | string | null): AriaAttrs {
  const opts: Record<string, unknown> =
    typeof options === 'string'
      ? { label: options }
      : options && typeof options === 'object' && !Array.isArray(options)
        ? (options as Record<string, unknown>)
        : {};

  const out: AriaAttrs = { role: 'tablist' };
  if (typeof opts.label === 'string' && opts.label.trim()) out['aria-label'] = opts.label.trim();
  if (opts.orientation === 'horizontal' || opts.orientation === 'vertical') {
    out['aria-orientation'] = opts.orientation;
  }
  if (typeof opts.id === 'string' && opts.id.trim()) out.id = opts.id.trim();
  return out;
}

export interface TabpanelAriaOptions {
  label?: string | null;
  labelledBy?: string | null;
  id?: string | null;
  hidden?: boolean;
  /** tabindex панели; по умолчанию 0, чтобы панель была достижима с клавиатуры. */
  tabIndex?: number;
}

/** Генерирует ARIA-атрибуты панели вкладки; строка — сокращение для label. */
export function tabpanelAria(options?: TabpanelAriaOptions | string | null): AriaAttrs {
  const opts: Record<string, unknown> =
    typeof options === 'string'
      ? { label: options }
      : options && typeof options === 'object' && !Array.isArray(options)
        ? (options as Record<string, unknown>)
        : {};

  const out: AriaAttrs = { role: 'tabpanel' };
  if (typeof opts.label === 'string' && opts.label.trim()) out['aria-label'] = opts.label.trim();
  if (typeof opts.labelledBy === 'string' && opts.labelledBy.trim()) {
    out['aria-labelledby'] = opts.labelledBy.trim();
  }
  if (typeof opts.id === 'string' && opts.id.trim()) out.id = opts.id.trim();
  if (typeof opts.hidden === 'boolean') out.hidden = opts.hidden;
  out.tabindex =
    typeof opts.tabIndex === 'number' && Number.isFinite(opts.tabIndex) ? Math.trunc(opts.tabIndex) : 0;
  return out;
}

/* ============================ Клавиатура и фокус ============================ */

const KEY_ALIASES: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  tab: 'Tab',
  enter: 'Enter',
  return: 'Enter',
  space: 'Space',
  spacebar: 'Space',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  ins: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pgup: 'PageUp',
  pagedown: 'PageDown',
  pgdn: 'PageDown',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
};

const NUMPAD_KEYS: Record<string, string> = {
  enter: 'Enter',
  add: '+',
  subtract: '-',
  multiply: '*',
  divide: '/',
  decimal: '.',
};

/**
 * Приводит нажатие клавиши к каноническому имени: принимает строку или
 * событие с полями key/code. Известные клавиши получают стандартные имена
 * (Esc → Escape, Up → ArrowUp, ' ' → Space), буквы — нижний регистр,
 * KeyA → 'a', Digit5 → '5'. Мусорные значения дают ''.
 */
export function normalizeKey(input: unknown): string {
  let raw: unknown = input;
  if (input && typeof input === 'object') {
    const event = input as { key?: unknown; code?: unknown };
    if (typeof event.key === 'string') raw = event.key;
    else if (typeof event.code === 'string') raw = event.code;
    else return '';
  }
  if (typeof raw !== 'string') return '';
  if (raw === ' ') return 'Space';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  const alias = KEY_ALIASES[lower];
  if (alias) return alias;

  const keyCode = /^key([a-z])$/i.exec(trimmed);
  if (keyCode) return keyCode[1].toLowerCase();
  const digitCode = /^digit(\d)$/i.exec(trimmed);
  if (digitCode) return digitCode[1];
  const numpad = /^numpad([a-z]+)$/i.exec(trimmed);
  if (numpad) {
    const mapped = NUMPAD_KEYS[numpad[1].toLowerCase()];
    if (mapped) return mapped;
  }

  if (trimmed.length === 1) return lower;
  return trimmed;
}

/** Является ли нажатие клавишей Escape (с учётом алиасов и события). */
export function isEscapeKey(key: unknown): boolean {
  return normalizeKey(key) === 'Escape';
}

export type ArrowDirection = 'up' | 'down' | 'left' | 'right';

/** Направление стрелки или null для остальных клавиш. */
export function arrowDirection(key: unknown): ArrowDirection | null {
  const normalized = normalizeKey(key);
  if (normalized === 'ArrowUp') return 'up';
  if (normalized === 'ArrowDown') return 'down';
  if (normalized === 'ArrowLeft') return 'left';
  if (normalized === 'ArrowRight') return 'right';
  return null;
}

/** Является ли клавиша стрелкой направления. */
export function isArrowKey(key: unknown): boolean {
  return arrowDirection(key) !== null;
}

export type FocusAction = 'next' | 'prev' | 'first' | 'last';
export type OverlayKeyAction = 'close' | FocusAction;
export type Orientation = 'vertical' | 'horizontal' | 'both';

export interface KeyActionOptions {
  /** Shift+Tab — движение назад. */
  shift?: boolean;
  /** Какие стрелки обрабатывать: vertical, horizontal или both (по умолчанию both). */
  orientation?: Orientation | null;
}

/**
 * Преобразует клавишу в действие перемещения фокуса:
 * Tab/Shift+Tab — next/prev, стрелки по ориентации, Home/End — first/last.
 * Escape и остальные клавиши дают null.
 */
export function focusActionForKey(key: unknown, options?: KeyActionOptions | null): FocusAction | null {
  const normalized = normalizeKey(key);
  if (!normalized) return null;
  const shift = options?.shift === true;
  const orientation: Orientation =
    options?.orientation === 'vertical' || options?.orientation === 'horizontal'
      ? options.orientation
      : 'both';

  if (normalized === 'Tab') return shift ? 'prev' : 'next';
  if (normalized === 'Home') return 'first';
  if (normalized === 'End') return 'last';
  if (normalized === 'ArrowDown') return orientation === 'horizontal' ? null : 'next';
  if (normalized === 'ArrowUp') return orientation === 'horizontal' ? null : 'prev';
  if (normalized === 'ArrowRight') return orientation === 'vertical' ? null : 'next';
  if (normalized === 'ArrowLeft') return orientation === 'vertical' ? null : 'prev';
  return null;
}

/**
 * Действие оверлея/диалога по клавише: Escape — 'close',
 * остальное — действие перемещения фокуса или null.
 */
export function overlayKeyAction(key: unknown, options?: KeyActionOptions | null): OverlayKeyAction | null {
  if (isEscapeKey(key)) return 'close';
  return focusActionForKey(key, options);
}

function sanitizeIndices(indices: unknown): number[] {
  if (!Array.isArray(indices)) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of indices) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

/**
 * Перемещает фокус по списку доступных индексов (например, только включённые
 * элементы) согласно действию. Поддерживает цикл (loop, по умолчанию true),
 * Home/End и текущий индекс вне списка. Пустой список даёт -1.
 */
export function moveFocusIndex(
  indices: readonly number[],
  current: number,
  action: FocusAction,
  options?: { loop?: boolean } | null,
): number {
  const list = sanitizeIndices(indices);
  if (list.length === 0) return -1;
  if (action === 'first') return list[0];
  if (action === 'last') return list[list.length - 1];
  if (action !== 'next' && action !== 'prev') return -1;

  const loop = options?.loop !== false;
  const cur = typeof current === 'number' && Number.isFinite(current) ? Math.trunc(current) : NaN;
  const pos = list.indexOf(cur);
  if (pos === -1) return action === 'next' ? list[0] : list[list.length - 1];

  if (action === 'next') {
    if (pos + 1 < list.length) return list[pos + 1];
    return loop ? list[0] : list[pos];
  }
  if (pos - 1 >= 0) return list[pos - 1];
  return loop ? list[list.length - 1] : list[pos];
}

export interface FocusTrapOptions extends KeyActionOptions {
  /** Замыкать ли фокус по кругу; по умолчанию true. */
  loop?: boolean;
}

/**
 * Ловушка фокуса для диалога/списка: по клавише возвращает целевой индекс
 * из списка indices или -1, если клавиша не относится к перемещению фокуса
 * (Escape, Enter, буквы и т.п.) либо список пуст.
 */
export function trapFocusKey(
  key: unknown,
  current: number,
  indices: readonly number[],
  options?: FocusTrapOptions | null,
): number {
  const action = focusActionForKey(key, options);
  if (!action) return -1;
  return moveFocusIndex(indices, current, action, { loop: options?.loop });
}

/** tabindex элемента roving-группы: 0 у активного, -1 у остальных. */
export function rovingTabIndex(index: number, activeIndex: number): 0 | -1 {
  if (typeof index !== 'number' || !Number.isFinite(index)) return -1;
  const i = Math.trunc(index);
  if (i < 0) return -1;
  let active =
    typeof activeIndex === 'number' && Number.isFinite(activeIndex) ? Math.trunc(activeIndex) : 0;
  if (active < 0) active = 0;
  return i === active ? 0 : -1;
}

/**
 * Следующий индекс roving-группы (вкладки, пункты меню, опции списка) по
 * клавише: стрелки с учётом ориентации, Home/End, с необязательным циклом.
 * Возвращает -1, если клавиша не относится к навигации или группа пуста.
 */
export function rovingIndexForKey(
  key: unknown,
  current: number,
  count: number,
  options?: FocusTrapOptions | null,
): number {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return -1;
  const total = Math.min(MAX_ROVING_COUNT, Math.trunc(count));
  const action = focusActionForKey(key, options);
  if (!action) return -1;
  const indices: number[] = [];
  for (let i = 0; i < total; i++) indices.push(i);
  return moveFocusIndex(indices, current, action, { loop: options?.loop });
}

/** Максимальное число элементов для rovingTabIndexes (защита от огромных значений). */
export const MAX_ROVING_COUNT = 100000;

/** Массив tabindex для roving-группы из count элементов; активный индекс ограничивается диапазоном. */
export function rovingTabIndexes(count: number, activeIndex: number): Array<0 | -1> {
  const total =
    typeof count === 'number' && Number.isFinite(count)
      ? Math.min(MAX_ROVING_COUNT, Math.max(0, Math.trunc(count)))
      : 0;
  if (total === 0) return [];
  let active =
    typeof activeIndex === 'number' && Number.isFinite(activeIndex) ? Math.trunc(activeIndex) : 0;
  if (active < 0) active = 0;
  if (active >= total) active = total - 1;

  const out: Array<0 | -1> = [];
  for (let i = 0; i < total; i++) out.push(i === active ? 0 : -1);
  return out;
}

/* ============================ Движение и масштаб ============================ */

/** Медиазапрос уменьшенного движения. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Определяет предпочтение уменьшенного движения из boolean, MediaQueryList
 * ({ matches }) или строки медиазапроса. Неизвестные значения дают false.
 */
export function prefersReducedMotion(input: unknown): boolean {
  if (typeof input === 'boolean') return input;
  if (input && typeof input === 'object') {
    const obj = input as { matches?: unknown; media?: unknown };
    if (typeof obj.matches === 'boolean') return obj.matches;
    if (typeof obj.media === 'string') return prefersReducedMotion(obj.media);
    return false;
  }
  if (typeof input === 'string') {
    const normalized = input.toLowerCase().replace(/\s+/g, '');
    if (normalized.includes('prefers-reduced-motion')) {
      return normalized.includes('reduce') && !normalized.includes('no-preference');
    }
    return normalized === 'reduce';
  }
  return false;
}

/** Верхняя граница длительности анимации, мс. */
export const MAX_MOTION_MS = 10000;

/**
 * Безопасная длительность перехода: при уменьшенном движении — 0,
 * отрицательные и нечисловые значения — 0, слишком большие ограничиваются maxMs.
 */
export function motionDuration(ms: number, reduced?: unknown, maxMs: number = MAX_MOTION_MS): number {
  if (prefersReducedMotion(reduced)) return 0;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return 0;
  const limit = typeof maxMs === 'number' && Number.isFinite(maxMs) && maxMs > 0 ? maxMs : MAX_MOTION_MS;
  return Math.min(ms, limit);
}

/** Минимальный и максимальный безопасный масштаб шрифта. */
export const FONT_SCALE_MIN = 0.5;
export const FONT_SCALE_MAX = 3;
export const DEFAULT_FONT_SCALE = 1;

/**
 * Ограничивает масштаб шрифта безопасными порогами.
 * Нечисловые значения (NaN, Infinity, не number) дают 1; отрицательные и нулевые — минимум.
 */
export function clampScale(value: number, min: number = FONT_SCALE_MIN, max: number = FONT_SCALE_MAX): number {
  const raw = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(raw)) return DEFAULT_FONT_SCALE;

  let lo = typeof min === 'number' && Number.isFinite(min) && min > 0 ? min : FONT_SCALE_MIN;
  let hi = typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : FONT_SCALE_MAX;
  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }
  if (raw <= 0) return lo;
  return Math.min(hi, Math.max(lo, raw));
}

/** Безопасные границы размера шрифта в пикселях для scaledFontSize. */
export const FONT_PX_MIN = 8;
export const FONT_PX_MAX = 96;

/**
 * Вычисляет размер шрифта basePx × масштаб с ограничением безопасными
 * границами в пикселях (по умолчанию 8..96). Нечисловые значения дают
 * базовый размер 16 и масштаб 1, результат округляется до сотых.
 */
export function scaledFontSize(
  basePx: number,
  scale: number,
  bounds?: { minPx?: number; maxPx?: number } | null,
): number {
  const base = typeof basePx === 'number' && Number.isFinite(basePx) && basePx > 0 ? basePx : 16;
  const s = clampScale(scale);
  let minPx = FONT_PX_MIN;
  let maxPx = FONT_PX_MAX;
  if (bounds && typeof bounds === 'object' && !Array.isArray(bounds)) {
    const b = bounds as { minPx?: unknown; maxPx?: unknown };
    if (typeof b.minPx === 'number' && Number.isFinite(b.minPx) && b.minPx > 0) minPx = b.minPx;
    if (typeof b.maxPx === 'number' && Number.isFinite(b.maxPx) && b.maxPx > 0) maxPx = b.maxPx;
  }
  if (minPx > maxPx) {
    const tmp = minPx;
    minPx = maxPx;
    maxPx = tmp;
  }
  const result = base * s;
  if (!Number.isFinite(result)) return minPx;
  return Math.min(maxPx, Math.max(minPx, Math.round(result * 100) / 100));
}
