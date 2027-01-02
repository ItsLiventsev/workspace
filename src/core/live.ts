import { tr } from './i18n';
/**
 * Живые блоки: метрики и логи, подстановка переменных `$key`, TTL-кэш,
 * singleflight, демо-симуляция ряда и inline SVG-графики.
 *
 * Только чистые функции: DOM не используется, SVG собирается строками.
 */
import type { Page } from './types';

/* ------------------------------------------------------------------ */
/* Метрики и логи                                                      */
/* ------------------------------------------------------------------ */

/** Точка временного ряда метрики: время t (мс или порядковый номер) и значение v. */
export interface MetricSeriesPoint {
  t: number;
  v: number;
}

/** Разобранная спецификация живого блока-метрики. */
export interface MetricSpec {
  title: string;
  value: number;
  unit: string;
  /** Время жизни кэша в миллисекундах. */
  ttl: number;
  source: string;
  history: number[];
  series: MetricSeriesPoint[];
}

/** TTL по умолчанию для живой метрики — 60 секунд. */
export const DEFAULT_METRIC_TTL = 60_000;

const MAX_HISTORY_POINTS = 5000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Снимает обрамление ```json ... ```, если спецификация пришла из блока кода. */
function stripCodeFence(input: string): string {
  const text = input.trim();
  if (!text.startsWith('```')) return text;
  const firstLineEnd = text.indexOf('\n');
  if (firstLineEnd === -1) return text.replace(/^```[a-zа-я]*\s*/i, '').replace(/```\s*$/, '').trim();
  const body = text.slice(firstLineEnd + 1);
  return body.replace(/\n?```\s*$/, '').trim();
}

function parseSeriesValue(raw: unknown): MetricSeriesPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: MetricSeriesPoint[] = [];
  for (const item of raw) {
    if (out.length >= MAX_HISTORY_POINTS) break;
    if (!isRecord(item)) continue;
    const v = finiteNumber(item.v);
    if (v === null) continue;
    let t: number | null = null;
    if (typeof item.t === 'number' && Number.isFinite(item.t)) t = item.t;
    else if (typeof item.t === 'string' && item.t.trim() !== '') {
      const asNum = Number(item.t);
      if (Number.isFinite(asNum)) t = asNum;
      else {
        const parsed = Date.parse(item.t);
        if (!Number.isNaN(parsed)) t = parsed;
      }
    }
    if (t === null) continue;
    out.push({ t, v });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * Разбирает JSON-спецификацию метрики: {"title","value","unit","ttl","source",
 * "history":[...]} и/или {"series":[{"t":...,"v":...}]}. Битые данные не бросают
 * исключений: невалидный JSON даёт null, остальное приводится к безопасным значениям.
 */
export function parseMetricSpec(input: string): MetricSpec | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  const text = stripCodeFence(input);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;

  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : tr("Метрика");
  const unit = typeof raw.unit === 'string' ? raw.unit.trim() : '';
  const source = typeof raw.source === 'string' ? raw.source.trim() : '';

  const ttlRaw = finiteNumber(raw.ttl);
  const ttl = ttlRaw !== null && ttlRaw > 0 ? Math.floor(ttlRaw) : DEFAULT_METRIC_TTL;

  const history: number[] = [];
  if (Array.isArray(raw.history)) {
    for (const item of raw.history) {
      if (history.length >= MAX_HISTORY_POINTS) break;
      const n = finiteNumber(item);
      if (n !== null) history.push(n);
    }
  }

  let series = parseSeriesValue(raw.series);
  if (series.length === 0 && history.length > 0) {
    // Без меток времени точки истории нумеруются по порядку.
    series = history.map((v, i) => ({ t: i, v }));
  }
  if (history.length === 0 && series.length > 0) {
    for (const p of series) {
      if (history.length >= MAX_HISTORY_POINTS) break;
      history.push(p.v);
    }
  }

  let value = finiteNumber(raw.value);
  if (value === null) {
    if (history.length > 0) value = history[history.length - 1];
    else if (series.length > 0) value = series[series.length - 1].v;
    else value = 0;
  }

  return { title, value, unit, ttl, source, history, series };
}

/**
 * Разбирает строки лога вида `2027-01-01T10:00:00Z 42` или `t,v` в точки {t,v}.
 * Пустые строки, комментарии и некорректные строки пропускаются.
 */
export function parseLogLines(text: string): MetricSeriesPoint[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const out: MetricSeriesPoint[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    let tPart: string;
    let vPart: string;
    const comma = line.indexOf(',');
    const wsMatch = /\s/.exec(line);
    const ws = wsMatch ? wsMatch.index : -1;
    // CSV-разделитель понимаем только если запятая идёт раньше пробела:
    // иначе «200 7,5» — это разделитель-пробел и десятичная запятая.
    if (comma !== -1 && (ws === -1 || comma < ws)) {
      tPart = line.slice(0, comma).trim();
      vPart = line.slice(comma + 1).trim();
    } else {
      const parts = line.split(/\s+/);
      if (parts.length < 2) continue;
      tPart = parts[0];
      vPart = parts[1];
    }
    if (!tPart || !vPart) continue;
    let t: number;
    if (/^[+-]?\d+(?:\.\d+)?$/.test(tPart)) {
      t = Number(tPart);
    } else {
      t = Date.parse(tPart);
    }
    if (!Number.isFinite(t)) continue;
    const vRaw = vPart.replace(/\s/g, '');
    if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(vRaw)) continue;
    const v = Number(vRaw.replace(',', '.'));
    if (!Number.isFinite(v)) continue;
    out.push({ t, v });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** Подставляет переменные `$key` (и `${key}`) из vars; неизвестные оставляет как есть. */
export function substituteVars(
  template: string,
  vars: Record<string, string | number | boolean | null | undefined>,
): string {
  if (typeof template !== 'string' || template === '') return '';
  const map = isRecord(vars) ? vars : {};
  return template.replace(
    /\$\$|\$\{([^{}]+)\}|\$([\p{L}_][\p{L}\p{N}_]*)/gu,
    (match, braced: string | undefined, plain: string | undefined) => {
      if (match === '$$') return '$';
      const key = (braced ?? plain ?? '').trim();
      if (!key || !Object.prototype.hasOwnProperty.call(map, key)) return match;
      const value = map[key];
      return value === null || value === undefined ? match : String(value);
    },
  );
}

/** Переменные контекста страницы для подстановки `$key` в живых блоках. */
export type PageVars = Record<string, string>;

/**
 * Строит карту переменных `$key` из контекста страницы: заголовок, id,
 * файл, теги, даты и пользовательские свойства frontmatter. Встроенные
 * ключи (`title`, `id`, `file`, `date`, `time`, `datetime`, `year`, `today`)
 * не перезаписываются свойствами. `now` можно подменить для тестов.
 */
export function buildPageVars(page: Page | null | undefined, now: Date = new Date()): PageVars {
  const p = page ?? ({ id: '', title: '', tags: [], blocks: [] } as unknown as Page);
  const dt = Number.isNaN(now.getTime()) ? new Date() : now;
  const pad = (n: number): string => String(n).padStart(2, '0');
  const ymd = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  const hm = `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  const vars: PageVars = {};
  vars.title = p.title ?? '';
  vars.id = p.id ?? '';
  vars.file = p.fileName ?? '';
  vars.fileName = p.fileName ?? '';
  vars.parent = p.parent ?? '';
  vars.created = p.created ?? '';
  vars.edited = p.edited ?? '';
  vars.tags = Array.isArray(p.tags) ? p.tags.join(', ') : '';
  vars.today = ymd;
  vars.date = ymd;
  vars.time = hm;
  vars.datetime = `${ymd} ${hm}`;
  vars.year = String(dt.getFullYear());
  const props = p.properties && typeof p.properties === 'object' ? p.properties : {};
  for (const [rawKey, rawValue] of Object.entries(props)) {
    const key = String(rawKey ?? '').trim();
    if (!key) continue;
    const value = rawValue === null || rawValue === undefined ? '' : String(rawValue);
    if (!Object.prototype.hasOwnProperty.call(vars, key)) vars[key] = value;
    const lower = key.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(vars, lower)) vars[lower] = value;
  }
  return vars;
}

/* ------------------------------------------------------------------ */
/* TTL-кэш и singleflight                                              */
/* ------------------------------------------------------------------ */

/** Кэш с временем жизни записей. */
export interface TtlCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  /** Удаляет устаревшие записи; возвращает число удалённых. */
  prune(): number;
  /** Число живых записей (устаревшие отбрасываются). */
  size(): number;
  has(key: string): boolean;
  clear(): void;
}

/** Создаёт TTL-кэш; now можно подменить для тестов. */
export function createTtlCache<T>(
  ttlMs: number,
  now: () => number = () => Date.now(),
): TtlCache<T> {
  const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 0;
  const clock = typeof now === 'function' ? now : () => Date.now();
  const map = new Map<string, { value: T; expiresAt: number }>();

  const prune = (): number => {
    const t = clock();
    let removed = 0;
    for (const [key, entry] of map) {
      if (t >= entry.expiresAt) {
        map.delete(key);
        removed++;
      }
    }
    return removed;
  };

  return {
    get(key: string): T | undefined {
      const entry = map.get(key);
      if (!entry) return undefined;
      if (clock() >= entry.expiresAt) {
        map.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key: string, value: T): void {
      map.set(key, { value, expiresAt: clock() + ttl });
    },
    prune,
    size(): number {
      prune();
      return map.size;
    },
    has(key: string): boolean {
      const entry = map.get(key);
      if (!entry) return false;
      if (clock() >= entry.expiresAt) {
        map.delete(key);
        return false;
      }
      return true;
    },
    clear(): void {
      map.clear();
    },
  };
}

/** Группировка одновременных вызовов с одним ключом. */
export interface Singleflight {
  run<T>(key: string, fn: () => Promise<T> | T): Promise<T>;
  size(): number;
  has(key: string): boolean;
}

/** Создаёт singleflight: одновременные вызовы с одним ключом получают один промис. */
export function createSingleflight(): Singleflight {
  const inflight = new Map<string, Promise<unknown>>();

  const cleanup = (key: string, promise: Promise<unknown>): void => {
    if (inflight.get(key) === promise) inflight.delete(key);
  };

  return {
    run<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
      const existing = inflight.get(key);
      if (existing) return existing as Promise<T>;
      let promise: Promise<T>;
      try {
        promise = Promise.resolve(fn());
      } catch (err) {
        promise = Promise.reject(err);
      }
      inflight.set(key, promise);
      // Ошибки пробрасываются вызывающим и не «залипают» в карте.
      promise.then(
        () => cleanup(key, promise),
        () => cleanup(key, promise),
      );
      return promise;
    },
    size(): number {
      return inflight.size;
    },
    has(key: string): boolean {
      return inflight.has(key);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Демо-симуляция ряда                                                 */
/* ------------------------------------------------------------------ */

/** Параметры детерминированной симуляции ряда. */
export interface SimulateOptions {
  min?: number;
  max?: number;
  base?: number;
  amplitude?: number;
  /** Общий тренд за весь ряд (прибавляется линейно). */
  trend?: number;
  stepMs?: number;
  start?: number;
  integer?: boolean;
  decimals?: number;
}

/** Mulberry32: быстрый детерминированный ГПСЧ без Math.random. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Детерминированный псевдослучайный ряд: одинаковые seed и параметры
 * дают побайтно одинаковый результат. Значения ограничены диапазоном min..max.
 */
export function simulateSeries(
  seed: number,
  points: number,
  opts: SimulateOptions = {},
): MetricSeriesPoint[] {
  const count = Number.isFinite(points) ? Math.max(0, Math.min(5000, Math.floor(points))) : 0;
  if (count === 0) return [];

  let lo = Number.isFinite(opts.min) ? (opts.min as number) : 0;
  let hi = Number.isFinite(opts.max) ? (opts.max as number) : 100;
  if (lo > hi) [lo, hi] = [hi, lo];
  const base = Number.isFinite(opts.base) ? (opts.base as number) : (lo + hi) / 2;
  const amplitude = Number.isFinite(opts.amplitude)
    ? Math.abs(opts.amplitude as number)
    : (hi - lo) * 0.2;
  const trend = Number.isFinite(opts.trend) ? (opts.trend as number) : 0;
  const stepMs = Number.isFinite(opts.stepMs) ? (opts.stepMs as number) : 60_000;
  const start = Number.isFinite(opts.start) ? (opts.start as number) : 0;
  const decimals = opts.integer
    ? 0
    : typeof opts.decimals === 'number' && Number.isFinite(opts.decimals)
      ? Math.max(0, Math.min(6, Math.round(opts.decimals)))
      : 1;

  const rng = mulberry32(Number.isFinite(seed) ? seed : 1);
  const out: MetricSeriesPoint[] = [];
  const k = 10 ** decimals;
  for (let i = 0; i < count; i++) {
    const progress = count <= 1 ? 0 : i / (count - 1);
    const noise = (rng() * 2 - 1) * amplitude;
    let v = base + trend * progress + noise;
    v = Math.max(lo, Math.min(hi, v));
    const rounded = Math.round(v * k) / k;
    out.push({ t: start + i * stepMs, v: Object.is(rounded, -0) ? 0 : rounded });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Inline SVG-графики                                                  */
/* ------------------------------------------------------------------ */

const SVG_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Экранирует текст для XML/SVG. */
function escSvg(text: string): string {
  return String(text).replace(/[&<>"']/g, (ch) => SVG_ESCAPES[ch] ?? ch);
}

/** Число для атрибутов SVG: конечное, округлённое, без «-0». */
function svgNum(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '0';
  const k = 10 ** digits;
  const r = Math.round(n * k) / k;
  return Object.is(r, -0) ? '0' : String(r);
}

function safeSize(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** Параметры sparkline-графика. */
export interface SparklineOptions {
  width?: number;
  height?: number;
  padding?: number;
  className?: string;
  stroke?: string;
  strokeWidth?: number;
  min?: number;
  max?: number;
  showLastDot?: boolean;
  ariaLabel?: string;
  title?: string;
}

/**
 * Строит компактный inline SVG-sparkline по массиву чисел.
 * Пустой ряд даёт валидный SVG без линии (без исключений и NaN).
 */
export function renderSparklineSvg(values: number[], opts: SparklineOptions = {}): string {
  const width = safeSize(opts.width, 120, 8, 2000);
  const height = safeSize(opts.height, 32, 8, 2000);
  const requestedPad =
    typeof opts.padding === 'number' && Number.isFinite(opts.padding) ? opts.padding : 2;
  const pad = Math.max(0, Math.min(Math.min(width, height) / 2 - 1, requestedPad));
  const className = opts.className ?? 'itsnotes-sparkline';
  const stroke = opts.stroke ?? 'currentColor';
  const strokeWidth =
    typeof opts.strokeWidth === 'number' && Number.isFinite(opts.strokeWidth) && opts.strokeWidth > 0
      ? opts.strokeWidth
      : 1.5;
  const label = opts.ariaLabel ?? opts.title ?? tr("График");
  const nums = (Array.isArray(values) ? values : []).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v),
  );

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" class="${escSvg(className)}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escSvg(label)}">`,
  );
  if (opts.title) parts.push(`<title>${escSvg(opts.title)}</title>`);

  if (nums.length === 0) {
    parts.push(
      `<line class="sparkline__empty" x1="${svgNum(pad)}" y1="${svgNum(height - pad)}" x2="${svgNum(width - pad)}" y2="${svgNum(height - pad)}" stroke="${escSvg(stroke)}" stroke-width="1" stroke-dasharray="2 2" opacity="0.4"/>`,
    );
    parts.push('</svg>');
    return parts.join('');
  }

  let lo = typeof opts.min === 'number' && Number.isFinite(opts.min) ? opts.min : Math.min(...nums);
  let hi = typeof opts.max === 'number' && Number.isFinite(opts.max) ? opts.max : Math.max(...nums);
  if (lo > hi) [lo, hi] = [hi, lo];
  const innerW = Math.max(0, width - pad * 2);
  const innerH = Math.max(0, height - pad * 2);
  const coords = nums.map((v, i) => {
    const x = nums.length === 1 ? width / 2 : pad + (innerW * i) / (nums.length - 1);
    const y = hi === lo ? height / 2 : pad + (1 - (v - lo) / (hi - lo)) * innerH;
    return { x, y };
  });
  const points = coords.map((p) => `${svgNum(p.x)},${svgNum(p.y)}`).join(' ');
  parts.push(
    `<polyline class="sparkline__line" fill="none" stroke="${escSvg(stroke)}" stroke-width="${svgNum(strokeWidth)}" stroke-linecap="round" stroke-linejoin="round" points="${points}"/>`,
  );
  const last = coords[coords.length - 1];
  if (opts.showLastDot || nums.length === 1) {
    parts.push(
      `<circle class="sparkline__dot" cx="${svgNum(last.x)}" cy="${svgNum(last.y)}" r="${svgNum(Math.max(1.5, strokeWidth))}" fill="${escSvg(stroke)}"/>`,
    );
  }
  parts.push('</svg>');
  return parts.join('');
}

/** Параметры линейного графика. */
export interface LineChartOptions {
  width?: number;
  height?: number;
  padding?: number;
  className?: string;
  stroke?: string;
  strokeWidth?: number;
  /** Рисовать оси (по умолчанию да). */
  axes?: boolean;
  /** Подписывать минимум/максимум и крайние значения по X. */
  labels?: boolean;
  title?: string;
  unit?: string;
  min?: number;
  max?: number;
  decimals?: number;
  showDots?: boolean;
  ariaLabel?: string;
}

function formatTick(n: number, decimals: number, unit: string): string {
  const k = 10 ** decimals;
  const r = Math.round(n * k) / k;
  const text = Object.is(r, -0) ? '0' : String(r);
  return unit ? `${text}${unit}` : text;
}

function formatTimeTick(t: number): string {
  if (Math.abs(t) >= 1e11) {
    const d = new Date(t);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(11, 16);
  }
  return svgNum(t, 2);
}

/**
 * Строит inline SVG-линейный график по точкам {t,v} с опциональными осями и
 * подписями. Подписи экранируются, пустой ряд даёт валидный SVG без падений.
 */
export function renderLineChartSvg(
  series: MetricSeriesPoint[],
  opts: LineChartOptions = {},
): string {
  const width = safeSize(opts.width, 360, 16, 4000);
  const height = safeSize(opts.height, 140, 16, 4000);
  const requestedPad =
    typeof opts.padding === 'number' && Number.isFinite(opts.padding) ? opts.padding : 24;
  const pad = Math.max(0, Math.min(Math.min(width, height) / 2 - 1, requestedPad));
  const className = opts.className ?? 'itsnotes-chart';
  const stroke = opts.stroke ?? 'currentColor';
  const strokeWidth =
    typeof opts.strokeWidth === 'number' && Number.isFinite(opts.strokeWidth) && opts.strokeWidth > 0
      ? opts.strokeWidth
      : 2;
  const showAxes = opts.axes !== false;
  const showLabels = opts.labels === true;
  const decimals =
    typeof opts.decimals === 'number' && Number.isFinite(opts.decimals)
      ? Math.max(0, Math.min(6, Math.round(opts.decimals)))
      : 1;
  const unit = typeof opts.unit === 'string' ? opts.unit : '';
  const label = opts.ariaLabel ?? opts.title ?? tr("Линейный график");

  const points = (Array.isArray(series) ? series : [])
    .filter(
      (p): p is MetricSeriesPoint =>
        isRecord(p) &&
        typeof p.t === 'number' &&
        Number.isFinite(p.t) &&
        typeof p.v === 'number' &&
        Number.isFinite(p.v),
    )
    .slice()
    .sort((a, b) => a.t - b.t);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" class="${escSvg(className)}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escSvg(label)}">`,
  );
  if (opts.title) {
    parts.push(`<title>${escSvg(opts.title)}</title>`);
    parts.push(
      `<text class="chart__title" x="${svgNum(pad)}" y="${svgNum(Math.max(12, pad * 0.6))}" font-size="11">${escSvg(opts.title)}</text>`,
    );
  }

  const innerW = Math.max(0, width - pad * 2);
  const innerH = Math.max(0, height - pad * 2);

  if (showAxes) {
    const axisColor = 'currentColor';
    parts.push(
      `<line class="chart__axis" x1="${svgNum(pad)}" y1="${svgNum(pad)}" x2="${svgNum(pad)}" y2="${svgNum(height - pad)}" stroke="${axisColor}" stroke-width="1" opacity="0.35"/>`,
    );
    parts.push(
      `<line class="chart__axis" x1="${svgNum(pad)}" y1="${svgNum(height - pad)}" x2="${svgNum(width - pad)}" y2="${svgNum(height - pad)}" stroke="${axisColor}" stroke-width="1" opacity="0.35"/>`,
    );
  }

  if (points.length === 0) {
    if (showLabels) {
      parts.push(
        tr("<text class=\"chart__label chart__empty\" x=\"{0}\" y=\"{1}\" text-anchor=\"middle\" font-size=\"11\">Нет данных</text>", svgNum(width / 2), svgNum(height / 2)),
      );
    }
    parts.push('</svg>');
    return parts.join('');
  }

  let lo =
    typeof opts.min === 'number' && Number.isFinite(opts.min)
      ? opts.min
      : Math.min(...points.map((p) => p.v));
  let hi =
    typeof opts.max === 'number' && Number.isFinite(opts.max)
      ? opts.max
      : Math.max(...points.map((p) => p.v));
  if (lo > hi) [lo, hi] = [hi, lo];
  const tMin = points[0].t;
  const tMax = points[points.length - 1].t;
  const tRange = tMax - tMin;

  const coords = points.map((p) => {
    const x =
      points.length === 1 || tRange === 0
        ? pad + innerW / 2
        : pad + ((p.t - tMin) / tRange) * innerW;
    const y = hi === lo ? pad + innerH / 2 : pad + (1 - (p.v - lo) / (hi - lo)) * innerH;
    return { x, y };
  });

  const pointsAttr = coords.map((p) => `${svgNum(p.x)},${svgNum(p.y)}`).join(' ');
  parts.push(
    `<polyline class="chart__line" fill="none" stroke="${escSvg(stroke)}" stroke-width="${svgNum(strokeWidth)}" stroke-linecap="round" stroke-linejoin="round" points="${pointsAttr}"/>`,
  );

  if (opts.showDots || points.length === 1) {
    const step = Math.max(1, Math.ceil(coords.length / 100));
    for (let i = 0; i < coords.length; i += step) {
      const c = coords[i];
      parts.push(
        `<circle class="chart__dot" cx="${svgNum(c.x)}" cy="${svgNum(c.y)}" r="${svgNum(strokeWidth)}" fill="${escSvg(stroke)}"/>`,
      );
    }
  }

  if (showLabels) {
    parts.push(
      `<text class="chart__label chart__label--max" x="${svgNum(pad + 2)}" y="${svgNum(Math.max(9, pad - 4))}" font-size="9">${escSvg(formatTick(hi, decimals, unit))}</text>`,
    );
    parts.push(
      `<text class="chart__label chart__label--min" x="${svgNum(pad + 2)}" y="${svgNum(height - pad > 9 ? height - pad - 3 : height - 2)}" font-size="9">${escSvg(formatTick(lo, decimals, unit))}</text>`,
    );
    parts.push(
      `<text class="chart__label chart__label--start" x="${svgNum(pad)}" y="${svgNum(height - Math.max(2, pad - 13))}" font-size="9">${escSvg(formatTimeTick(tMin))}</text>`,
    );
    parts.push(
      `<text class="chart__label chart__label--end" x="${svgNum(width - pad)}" y="${svgNum(height - Math.max(2, pad - 13))}" text-anchor="end" font-size="9">${escSvg(formatTimeTick(tMax))}</text>`,
    );
  }

  parts.push('</svg>');
  return parts.join('');
}
