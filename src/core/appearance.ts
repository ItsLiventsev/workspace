import { tr } from './i18n';
/**
 * Настройки внешнего вида: акцентные палитры, шрифты, размер текста и плотность.
 * Отдельный модуль без DOM-зависимостей: применяет значения к любому корню
 * со `style.setProperty` и необязательным `dataset`.
 */

export interface AccentPreset {
  id: string;
  label: string;
  /** Основной цвет акцента для светлой темы. */
  color: string;
  /** Мягкий фон акцента для светлой темы. */
  soft: string;
  /** Основной цвет акцента для тёмной темы. */
  colorDark: string;
  /** Мягкий фон акцента для тёмной темы. */
  softDark: string;
}

export const ACCENTS: AccentPreset[] = [
  { id: 'steel', label: tr("Сталь"), color: '#2f5b74', soft: '#e1ecf1', colorDark: '#96c2da', softDark: '#1d2c36' },
  { id: 'clay', label: tr("Терракота"), color: '#a8421c', soft: '#f7e3d7', colorDark: '#f0a17f', softDark: '#33231c' },
  { id: 'olive', label: tr("Олива"), color: '#5a6a12', soft: '#eef0d2', colorDark: '#cfd47a', softDark: '#2b2f1a' },
  { id: 'plum', label: tr("Слива"), color: '#8b3a62', soft: '#f3e0ea', colorDark: '#eba1c0', softDark: '#34212d' },
  { id: 'violet', label: tr("Фиолет"), color: '#55447a', soft: '#eae5f1', colorDark: '#bfaee0', softDark: '#282338' },
  { id: 'ochre', label: tr("Охра"), color: '#8a5a00', soft: '#f5e8c6', colorDark: '#e8c26a', softDark: '#332e1b' },
  { id: 'green', label: tr("Зелень"), color: '#2c7450', soft: '#e4efe7', colorDark: '#8bd3ae', softDark: '#1a3229' },
];

export interface FontPreset {
  id: string;
  label: string;
  /** Стек шрифтов для основного текста. */
  stack: string;
  /** Стек шрифтов для заголовков; если не задан, используется `stack`. */
  display?: string;
}

/** Доступные офлайн шрифты: Golos Text, Unbounded, JetBrains Mono. */
export const FONTS: FontPreset[] = [
  { id: 'golos', label: tr("Голос"), stack: '"Golos Text", sans-serif' },
  {
    id: 'unbounded',
    label: 'Unbounded',
    stack: '"Golos Text", "Unbounded", sans-serif',
    display: '"Unbounded", "Golos Text", sans-serif',
  },
  { id: 'system', label: tr("Системный"), stack: 'ui-sans-serif, system-ui, "Segoe UI", Arial, sans-serif' },
  { id: 'serif', label: tr("С засечками"), stack: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', label: tr("Моноширинный"), stack: '"JetBrains Mono", monospace' },
];

export type Density = 'compact' | 'normal' | 'comfortable';

export interface AppearanceSettings {
  accent: string;
  font: string;
  fontSize: number;
  density: Density;
  radius: number;
}

export const FONT_SIZE_MIN = 13;
export const FONT_SIZE_MAX = 22;
export const RADIUS_MIN = 0;
export const RADIUS_MAX = 20;

/** Плотность интерфейса: межстрочный интервал и базовый шаг отступов. */
const DENSITY: Record<Density, { line: string; gap: string }> = {
  compact: { line: '1.45', gap: '6px' },
  normal: { line: '1.6', gap: '10px' },
  comfortable: { line: '1.75', gap: '14px' },
};

const DEFAULT_ACCENT = 'steel';
const DEFAULT_FONT = 'golos';
const DEFAULT_FONT_SIZE = 15;
const DEFAULT_DENSITY: Density = 'normal';
const DEFAULT_RADIUS = 10;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isDensity(v: unknown): v is Density {
  return v === 'compact' || v === 'normal' || v === 'comfortable';
}

/** Настройки внешнего вида по умолчанию. */
export function defaultAppearance(): AppearanceSettings {
  return {
    accent: DEFAULT_ACCENT,
    font: DEFAULT_FONT,
    fontSize: DEFAULT_FONT_SIZE,
    density: DEFAULT_DENSITY,
    radius: DEFAULT_RADIUS,
  };
}

/**
 * Нормализует произвольные данные (например, разобранный JSON) в корректные
 * настройки внешнего вида. Неизвестные значения заменяются значениями по умолчанию,
 * числа приводятся к допустимым диапазонам.
 */
export function normalizeAppearance(v: unknown): AppearanceSettings {
  const base = defaultAppearance();
  if (!v || typeof v !== 'object') return base;
  const raw = v as Record<string, unknown>;

  const accent =
    typeof raw.accent === 'string' && ACCENTS.some((a) => a.id === raw.accent) ? raw.accent : base.accent;

  const font = typeof raw.font === 'string' && FONTS.some((f) => f.id === raw.font) ? raw.font : base.font;

  let fontSize = base.fontSize;
  if (typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)) {
    fontSize = clamp(Math.round(raw.fontSize), FONT_SIZE_MIN, FONT_SIZE_MAX);
  }

  const density = isDensity(raw.density) ? raw.density : base.density;

  let radius = base.radius;
  if (typeof raw.radius === 'number' && Number.isFinite(raw.radius)) {
    radius = clamp(Math.round(raw.radius), RADIUS_MIN, RADIUS_MAX);
  }

  return { accent, font, fontSize, density, radius };
}

/** Возвращает палитру по идентификатору; при неизвестном значении — первую (Сталь). */
export function accentPreset(id: string): AccentPreset {
  return ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
}

/** Возвращает набор шрифтов по идентификатору; при неизвестном значении — Golos Text. */
function fontPreset(id: string): FontPreset {
  return FONTS.find((f) => f.id === id) ?? FONTS[0];
}

/**
 * Преобразует настройки внешнего вида в CSS-переменные для выбранной темы.
 */
export function appearanceToCssVars(a: AppearanceSettings, theme: 'light' | 'dark'): Record<string, string> {
  const accent = accentPreset(a.accent);
  const font = fontPreset(a.font);
  const d = DENSITY[isDensity(a.density) ? a.density : DEFAULT_DENSITY];
  return {
    '--ws-accent': theme === 'dark' ? accent.colorDark : accent.color,
    '--ws-accent-soft': theme === 'dark' ? accent.softDark : accent.soft,
    '--hn-font': font.stack,
    '--hn-display': font.display ?? font.stack,
    '--app-fs': `${a.fontSize}px`,
    '--app-line': d.line,
    '--app-radius': `${a.radius}px`,
    '--app-gap': d.gap,
  };
}

/** Атрибуты `data-*` для корня документа. */
export function appearanceToDataset(a: AppearanceSettings): Record<string, string> {
  return { density: a.density, font: a.font, accent: a.accent };
}

/** Минимальный интерфейс корня, к которому применяются настройки внешнего вида. */
export interface StyleRoot {
  style: { setProperty(name: string, value: string): void };
  dataset?: Record<string, string | undefined>;
}

const CSS_VAR_NAMES = [
  '--ws-accent',
  '--ws-accent-soft',
  '--hn-font',
  '--hn-display',
  '--app-fs',
  '--app-line',
  '--app-radius',
  '--app-gap',
];

const DATASET_KEYS = ['density', 'font', 'accent'];

/**
 * Применяет настройки внешнего вида к корню документа: записывает CSS-переменные
 * и `data-*`-атрибуты. По умолчанию используется `document.documentElement`.
 * Если корень недоступен (например, в тестовом окружении без DOM), ничего не делает.
 */
export function applyAppearance(a: AppearanceSettings, theme: 'light' | 'dark', root?: StyleRoot | null): void {
  const target: StyleRoot | null = root === undefined
    ? (typeof document !== 'undefined' ? (document.documentElement as unknown as StyleRoot) : null)
    : root;
  if (!target) return;

  const vars = appearanceToCssVars(a, theme);
  for (const name of CSS_VAR_NAMES) {
    if (name in vars) target.style.setProperty(name, vars[name]);
  }

  if (target.dataset) {
    const data = appearanceToDataset(a);
    for (const key of DATASET_KEYS) {
      if (key in data) target.dataset[key] = data[key];
    }
  }
}

/** Сбрасывает настроенные ранее CSS-переменные и `data-*`-атрибуты. */
export function clearAppearance(root?: StyleRoot | null): void {
  const target: StyleRoot | null = root === undefined
    ? (typeof document !== 'undefined' ? (document.documentElement as unknown as StyleRoot) : null)
    : root;
  if (!target) return;

  const style = target.style as { setProperty(name: string, value: string): void; removeProperty?: (name: string) => void };
  if (typeof style.removeProperty === 'function') {
    for (const name of CSS_VAR_NAMES) style.removeProperty(name);
  }

  if (target.dataset) {
    for (const key of DATASET_KEYS) delete target.dataset[key];
  }
}
