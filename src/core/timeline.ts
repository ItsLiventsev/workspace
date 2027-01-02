import { tr } from './i18n';
/**
 * P2-06: лента-таймлайн.
 *
 * Чистые функции без DOM и сети: собирают записи из страниц, группируют по
 * дням (по `edited`/`created` или дате из свойств страницы), сортируют,
 * фильтруют по тегу и периоду, делают короткую выноску и форматируют даты
 * по-русски. Все даты трактуются в UTC, чтобы результат был детерминирован
 * независимо от часового пояса машины.
 */

import type { Page } from './types';

/** Источник даты записи в ленте. */
export type TimelineSource = 'created' | 'edited' | 'auto';

export interface TimelineOptions {
  /** Откуда брать дату: `auto` — edited → created → свойства (по умолчанию 'auto'). */
  source?: TimelineSource;
  /** Фильтр по тегу (регистр и ведущий `#` не важны). */
  tag?: string;
  /** Начало периода включительно: `YYYY-MM-DD` или ISO-строка. */
  from?: string;
  /** Конец периода включительно: `YYYY-MM-DD` или ISO-строка. */
  to?: string;
  /** Длина короткой записи в символах (по умолчанию 140). */
  excerptLength?: number;
  /** Порядок сортировки: `desc` — новые сверху (по умолчанию), `asc` — старые сверху. */
  order?: 'asc' | 'desc';
  /** Ограничить число записей (0 или не задано — без ограничения). */
  limit?: number;
}

/** Одна запись ленты. */
export interface TimelineEntry {
  pageId: string;
  title: string;
  /** Ключ дня `YYYY-MM-DD` (UTC). */
  date: string;
  /** Исходная метка времени (ISO), если её удалось разобрать. */
  timestamp?: string;
  tags: string[];
  /** Короткая выноска из текста страницы. */
  excerpt: string;
  source: 'created' | 'edited';
}

/** День ленты с записями. */
export interface TimelineDay {
  /** `YYYY-MM-DD` (UTC). */
  date: string;
  entries: TimelineEntry[];
}

export interface TimelineStats {
  days: number;
  entries: number;
  firstDate: string | null;
  lastDate: string | null;
}

const DEFAULT_EXCERPT = 140;

const MONTHS_NOMINATIVE = [
  tr("январь"),
  tr("февраль"),
  tr("март"),
  tr("апрель"),
  tr("май"),
  tr("июнь"),
  tr("июль"),
  tr("август"),
  tr("сентябрь"),
  tr("октябрь"),
  tr("ноябрь"),
  tr("декабрь"),
];

const MONTHS_GENITIVE = [
  tr("января"),
  tr("февраля"),
  tr("марта"),
  tr("апреля"),
  tr("мая"),
  tr("июня"),
  tr("июля"),
  tr("августа"),
  tr("сентября"),
  tr("октября"),
  tr("ноября"),
  tr("декабря"),
];

interface ParsedDate {
  date: Date;
  hasTime: boolean;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function validParts(y: number, mo: number, d: number, h: number, mi: number, s: number): boolean {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  if (h < 0 || h > 23 || mi < 0 || mi > 59 || s < 0 || s > 59) return false;
  const check = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === mo - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Разбирает дату из строки: ISO (`2024-05-01`, `2024-05-01T10:20:30Z`,
 * `2024-05-01T10:20:30+03:00`, с пробелом вместо `T`) или `DD.MM.YYYY`.
 * Строки без часового пояса считаются UTC. Возвращает null для мусора.
 */
export function parseTimelineDate(value: string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  // DD.MM.YYYY (возможно с временем)
  const ru = /^(\d{2})\.(\d{2})\.(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
  if (ru) {
    const d = Number(ru[1]);
    const mo = Number(ru[2]);
    const y = Number(ru[3]);
    const h = ru[4] ? Number(ru[4]) : 0;
    const mi = ru[5] ? Number(ru[5]) : 0;
    const s = ru[6] ? Number(ru[6]) : 0;
    if (!validParts(y, mo, d, h, mi, s)) return null;
    return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  }

  // ISO-подобная строка
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      raw,
    );
  if (!iso) return null;
  const y = Number(iso[1]);
  const mo = Number(iso[2]);
  const d = Number(iso[3]);
  const h = iso[4] ? Number(iso[4]) : 0;
  const mi = iso[5] ? Number(iso[5]) : 0;
  const s = iso[6] ? Number(iso[6]) : 0;
  const ms = iso[7] ? Number(iso[7].padEnd(3, '0')) : 0;
  if (!validParts(y, mo, d, h, mi, s)) return null;

  let epoch = Date.UTC(y, mo - 1, d, h, mi, s, ms);
  const tz = iso[8];
  if (tz && tz !== 'Z') {
    const sign = tz.startsWith('-') ? -1 : 1;
    const clean = tz.slice(1).replace(':', '');
    const th = Number(clean.slice(0, 2));
    const tm = Number(clean.slice(2, 4));
    if (!Number.isFinite(th) || !Number.isFinite(tm) || th > 23 || tm > 59) return null;
    epoch -= sign * (th * 60 + tm) * 60_000;
  }
  return new Date(epoch);
}

function parseWithMeta(value: string | null | undefined): ParsedDate | null {
  const date = parseTimelineDate(value);
  if (!date) return null;
  const raw = String(value).trim();
  const hasTime = /[T ]\d{2}:\d{2}/.test(raw);
  return { date, hasTime };
}

function dateKeyFromDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Ключ дня `YYYY-MM-DD` (UTC) для строки/даты; null, если дата не распознана. */
export function timelineDateKey(value: string | Date | null | undefined): string | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return dateKeyFromDate(value);
  }
  const parsed = parseTimelineDate(value);
  return parsed ? dateKeyFromDate(parsed) : null;
}

/**
 * Форматирует дату по-русски:
 * - `short`: `01.05.2024`;
 * - `long`: `1 мая 2024`;
 * - `month`: `Май 2024`.
 */
export function formatTimelineDate(
  value: string | Date | null | undefined,
  style: 'short' | 'long' | 'month' = 'short',
): string {
  const date =
    value instanceof Date ? (Number.isNaN(value.getTime()) ? null : value) : parseTimelineDate(value);
  if (!date) return '';
  const y = date.getUTCFullYear();
  const mo = date.getUTCMonth();
  const d = date.getUTCDate();
  if (style === 'short') return `${pad2(d)}.${pad2(mo + 1)}.${y}`;
  if (style === 'month') {
    const name = MONTHS_NOMINATIVE[mo] ?? '';
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
  }
  return `${d} ${MONTHS_GENITIVE[mo] ?? ''} ${y}`;
}

function normalizeTag(tag: string): string {
  return (tag ?? '').trim().replace(/^#+/, '').trim().toLowerCase();
}

function pickDate(
  page: Page,
  source: TimelineSource,
): { raw: string; kind: 'created' | 'edited' } | null {
  const props = page.properties ?? {};
  const candidates: Array<{ raw: string | undefined; kind: 'created' | 'edited' }> =
    source === 'created'
      ? [{ raw: page.created, kind: 'created' }]
      : source === 'edited'
        ? [{ raw: page.edited, kind: 'edited' }]
        : [
            { raw: page.edited, kind: 'edited' },
            { raw: page.created, kind: 'created' },
            { raw: props.updated, kind: 'edited' },
            { raw: props.created, kind: 'created' },
            { raw: props.date, kind: 'created' },
          ];
  for (const c of candidates) {
    if (c.raw && parseTimelineDate(c.raw)) return { raw: c.raw, kind: c.kind };
  }
  return null;
}

function blockPlainText(page: Page): string {
  const parts: string[] = [];
  for (const b of page.blocks ?? []) {
    if (b.type === 'children' || b.type === 'tags' || b.type === 'divider' || b.type === 'pagebreak') {
      continue;
    }
    const text = (b.text ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    if (text.trim()) parts.push(text);
    if (b.caption && b.type !== 'callout' && b.type !== 'code') parts.push(b.caption);
  }
  return parts.join(' ');
}

/** Короткая выноска страницы: первый осмысленный текст, сжатые пробелы, многоточие. */
export function pageExcerpt(page: Page, maxLength: number = DEFAULT_EXCERPT): string {
  const limit =
    Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : DEFAULT_EXCERPT;
  const text = blockPlainText(page).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  if (limit <= 1) return '…'.slice(0, Math.max(0, limit));
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}

/** Превращает страницу в запись ленты (или null, если даты нет / не проходит фильтр тега). */
export function toTimelineEntry(page: Page, opts: TimelineOptions = {}): TimelineEntry | null {
  const picked = pickDate(page, opts.source ?? 'auto');
  if (!picked) return null;
  const parsed = parseTimelineDate(picked.raw);
  if (!parsed) return null;

  const tags = (page.tags ?? []).map((t) => String(t)).filter(Boolean);
  if (opts.tag !== undefined && normalizeTag(opts.tag)) {
    const wanted = normalizeTag(opts.tag);
    const has = tags.some((t) => normalizeTag(t) === wanted);
    if (!has) return null;
  }

  const key = dateKeyFromDate(parsed);
  if (opts.from !== undefined) {
    const fromKey = timelineDateKey(opts.from);
    if (fromKey !== null && key < fromKey) return null;
  }
  if (opts.to !== undefined) {
    const toKey = timelineDateKey(opts.to);
    if (toKey !== null && key > toKey) return null;
  }

  return {
    pageId: page.id,
    title: (page.title ?? '').trim() || tr("Без названия"),
    date: key,
    timestamp: parsed.toISOString(),
    tags,
    excerpt: pageExcerpt(page, opts.excerptLength ?? DEFAULT_EXCERPT),
    source: picked.kind,
  };
}

/** Группирует готовые записи по дням; пустые дни отсутствуют. */
export function groupEntriesByDay(
  entries: TimelineEntry[],
  order: 'asc' | 'desc' = 'desc',
): TimelineDay[] {
  const map = new Map<string, TimelineEntry[]>();
  for (const e of entries ?? []) {
    const arr = map.get(e.date);
    if (arr) arr.push(e);
    else map.set(e.date, [e]);
  }
  const dates = [...map.keys()].sort((a, b) => (order === 'asc' ? a.localeCompare(b) : b.localeCompare(a)));
  return dates.map((date) => {
    const list = [...(map.get(date) ?? [])].sort((a, b) => {
      const ta = a.timestamp ?? `${a.date}T00:00:00.000Z`;
      const tb = b.timestamp ?? `${b.date}T00:00:00.000Z`;
      if (ta !== tb) return order === 'asc' ? ta.localeCompare(tb) : tb.localeCompare(ta);
      if (a.title !== b.title) return a.title.localeCompare(b.title, 'ru');
      return a.pageId.localeCompare(b.pageId);
    });
    return { date, entries: list };
  });
}

/** Строит ленту по страницам: фильтр по тегу/периоду, сортировка, группировка по дням. */
export function buildTimeline(pages: Page[], opts: TimelineOptions = {}): TimelineDay[] {
  const order = opts.order ?? 'desc';
  const entries: TimelineEntry[] = [];
  for (const page of pages ?? []) {
    const entry = toTimelineEntry(page, opts);
    if (entry) entries.push(entry);
  }
  entries.sort((a, b) => {
    const ta = a.timestamp ?? `${a.date}T00:00:00.000Z`;
    const tb = b.timestamp ?? `${b.date}T00:00:00.000Z`;
    if (ta !== tb) return order === 'asc' ? ta.localeCompare(tb) : tb.localeCompare(ta);
    if (a.title !== b.title) return a.title.localeCompare(b.title, 'ru');
    return a.pageId.localeCompare(b.pageId);
  });
  const limited =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit) && opts.limit > 0
      ? entries.slice(0, Math.floor(opts.limit))
      : entries;
  return groupEntriesByDay(limited, order);
}

/** Все записи ленты плоским списком (в порядке дней). */
export function flattenTimeline(days: TimelineDay[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  for (const day of days ?? []) out.push(...day.entries);
  return out;
}

/** Фильтр уже собранных дней по тегу/периоду (повторное применение без страниц). */
export function filterTimeline(
  days: TimelineDay[],
  filter: { tag?: string; from?: string; to?: string },
): TimelineDay[] {
  const wantedTag = filter.tag !== undefined ? normalizeTag(filter.tag) : '';
  const fromKey = filter.from !== undefined ? timelineDateKey(filter.from) : null;
  const toKey = filter.to !== undefined ? timelineDateKey(filter.to) : null;
  const out: TimelineDay[] = [];
  for (const day of days ?? []) {
    if (fromKey !== null && day.date < fromKey) continue;
    if (toKey !== null && day.date > toKey) continue;
    const entries = day.entries.filter((e) =>
      wantedTag ? e.tags.some((t) => normalizeTag(t) === wantedTag) : true,
    );
    if (entries.length) out.push({ date: day.date, entries });
  }
  return out;
}

/** Статистика ленты: число дней/записей и крайние даты. */
export function timelineStats(days: TimelineDay[]): TimelineStats {
  const flat = flattenTimeline(days);
  const dates = (days ?? []).map((d) => d.date).sort();
  return {
    days: (days ?? []).length,
    entries: flat.length,
    firstDate: dates.length ? (dates[0] ?? null) : null,
    lastDate: dates.length ? (dates[dates.length - 1] ?? null) : null,
  };
}
