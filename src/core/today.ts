import { tr } from './i18n';
/**
 * Данные для дашборда «Сегодня».
 *
 * Чистые функции без DOM: задачи на сегодня / просроченные / выполненные
 * (через heuristics.daySummary и parseTodoMeta), недавние, избранные и
 * страницы с тегами, облако тегов и агрегаты по всем страницам.
 * Все функции устойчивы к пустым и некорректным входам.
 */
import {
  daySummary,
  isValidIsoDate,
  parseTodoMeta,
  type DaySummary,
  type DayTask,
} from './heuristics';
import { keyOf } from './pages';
import { collectTagIndex, type TagInfo } from './tagSync';
import { pageAllTags } from './wiki';
import type { Page } from './types';

/* ------------------------------------------------------------------ */
/* Даты                                                                */
/* ------------------------------------------------------------------ */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Локальная дата `YYYY-MM-DD` (без сдвига из-за UTC). */
export function todayIso(now: Date = new Date()): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return '';
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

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

const WEEKDAYS = [
  tr("воскресенье"),
  tr("понедельник"),
  tr("вторник"),
  tr("среда"),
  tr("четверг"),
  tr("пятница"),
  tr("суббота"),
];

/** Подпись даты для шапки: «2 января 2027, суббота». Невалидная дата → ''. */
export function formatTodayLabel(date: string): string {
  if (!isValidIsoDate(date)) return '';
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${d} ${MONTHS_GENITIVE[m - 1]} ${y}, ${WEEKDAYS[dt.getUTCDay()]}`;
}

function utcDay(iso: string): number | null {
  if (!isValidIsoDate(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

/** Разница в днях между датами `YYYY-MM-DD` (to − from); null при невалидной дате. */
export function daysBetween(from: string, to: string): number | null {
  const a = utcDay(from);
  const b = utcDay(to);
  if (a === null || b === null) return null;
  return Math.round(b - a);
}

/** Сколько дней задача просрочена относительно даты `today` (0 — не просрочена). */
export function daysOverdue(due: string, today: string): number {
  const diff = daysBetween(today, due);
  if (diff === null || diff >= 0) return 0;
  return -diff;
}

/** Подпись срока задачи относительно выбранной даты. */
export function dueLabel(due: string, today: string): string {
  const diff = daysBetween(today, due);
  if (diff === null) return '';
  if (diff < 0) return tr("просрочено на {0} дн.", -diff);
  if (diff === 0) return tr("сегодня");
  if (diff === 1) return tr("завтра");
  return tr("через {0} дн.", diff);
}

/** Понедельник — начало недели: ключ недели `YYYY-MM-DD` для группировки. */
export function weekStart(date: string): string {
  const day = utcDay(date);
  if (day === null) return '';
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const offset = (dt.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(y, m - 1, d - offset));
  return `${monday.getUTCFullYear()}-${pad2(monday.getUTCMonth() + 1)}-${pad2(monday.getUTCDate())}`;
}

/* ------------------------------------------------------------------ */
/* Агрегаты задач                                                      */
/* ------------------------------------------------------------------ */

export interface TaskTotals {
  /** Всего todo-блоков на всех страницах. */
  total: number;
  /** Невыполненные. */
  open: number;
  /** Выполненные. */
  done: number;
  /** С датой `@YYYY-MM-DD`. */
  withDue: number;
  /** Без даты. */
  withoutDue: number;
  /** Невыполненные со сроком на выбранную дату. */
  today: number;
  /** Невыполненные со сроком раньше выбранной даты. */
  overdue: number;
  /** Распределение всех задач по приоритетам (без приоритета — `none`). */
  byPriority: { high: number; med: number; low: number; none: number };
}

/** Сводные счётчики задач по всем страницам на дату `date`. */
export function collectTaskTotals(pages: Page[], date: string): TaskTotals {
  const totals: TaskTotals = {
    total: 0,
    open: 0,
    done: 0,
    withDue: 0,
    withoutDue: 0,
    today: 0,
    overdue: 0,
    byPriority: { high: 0, med: 0, low: 0, none: 0 },
  };
  const day = typeof date === 'string' && isValidIsoDate(date.trim()) ? date.trim() : '';
  const list = Array.isArray(pages) ? pages : [];
  for (const page of list) {
    if (!page) continue;
    for (const b of page.blocks ?? []) {
      if (!b || b.type !== 'todo') continue;
      const meta = parseTodoMeta(b.text ?? '');
      totals.total += 1;
      if (b.checked) totals.done += 1;
      else totals.open += 1;
      if (meta.due) {
        totals.withDue += 1;
        if (!b.checked && day) {
          if (meta.due === day) totals.today += 1;
          else if (meta.due < day) totals.overdue += 1;
        }
      } else {
        totals.withoutDue += 1;
      }
      if (meta.priority === 'high') totals.byPriority.high += 1;
      else if (meta.priority === 'med') totals.byPriority.med += 1;
      else if (meta.priority === 'low') totals.byPriority.low += 1;
      else totals.byPriority.none += 1;
    }
  }
  return totals;
}

/* ------------------------------------------------------------------ */
/* Страницы: недавние, избранные, с тегами, теги                        */
/* ------------------------------------------------------------------ */

function normalizeLimit(limit: number | undefined, fallback: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return fallback;
  return Math.max(0, Math.floor(limit));
}

/** Порядок «свежие сверху»: edited, затем created, затем заголовок и ключ. */
function byEditedDesc(a: Page, b: Page): number {
  const ae = a.edited ?? '';
  const be = b.edited ?? '';
  if (ae !== be) return be.localeCompare(ae);
  const ac = a.created ?? '';
  const bc = b.created ?? '';
  if (ac !== bc) return bc.localeCompare(ac);
  return (a.title ?? '').localeCompare(b.title ?? '', 'ru') || keyOf(a).localeCompare(keyOf(b));
}

/**
 * Недавние страницы: сначала совпавшие с `recentKeys` (ключи `keyOf` или id)
 * в порядке переданного списка, затем — свежие по `edited` до лимита.
 */
export function collectRecentPages(
  pages: Page[],
  recentKeys: string[] = [],
  limit = 6,
): Page[] {
  const lim = normalizeLimit(limit, 6);
  if (lim === 0) return [];
  const list = (Array.isArray(pages) ? pages : []).filter((p): p is Page => !!p);
  if (list.length === 0) return [];

  const byKey = new Map<string, Page>();
  const byId = new Map<string, Page>();
  for (const p of list) {
    byKey.set(keyOf(p), p);
    if (p.id) byId.set(p.id, p);
  }
  const out: Page[] = [];
  const seen = new Set<Page>();
  for (const key of Array.isArray(recentKeys) ? recentKeys : []) {
    if (out.length >= lim) break;
    if (typeof key !== 'string' || !key) continue;
    const page = byKey.get(key) ?? byId.get(key);
    if (!page || seen.has(page)) continue;
    seen.add(page);
    out.push(page);
  }
  if (out.length < lim) {
    const rest = list.filter((p) => !seen.has(p)).sort(byEditedDesc);
    for (const p of rest) {
      if (out.length >= lim) break;
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}

/** Избранные страницы (`pinned`), свежие сверху. */
export function collectPinnedPages(pages: Page[], limit = 6): Page[] {
  const lim = normalizeLimit(limit, 6);
  if (lim === 0) return [];
  return (Array.isArray(pages) ? pages : [])
    .filter((p): p is Page => !!p && p.pinned === true)
    .sort(byEditedDesc)
    .slice(0, lim);
}

/** Страницы, у которых есть теги (свойство `tags` или инлайн `#теги`). */
export function collectTaggedPages(pages: Page[], limit = 6): Page[] {
  const lim = normalizeLimit(limit, 6);
  if (lim === 0) return [];
  return (Array.isArray(pages) ? pages : [])
    .filter((p): p is Page => !!p && pageAllTags(p).length > 0)
    .sort(byEditedDesc)
    .slice(0, lim);
}

/** Облако тегов по всем страницам (частота убыв., затем алфавит). */
export function collectTodayTags(pages: Page[], limit = 8): TagInfo[] {
  const lim = normalizeLimit(limit, 8);
  if (lim === 0) return [];
  return collectTagIndex(Array.isArray(pages) ? pages : []).slice(0, lim);
}

/* ------------------------------------------------------------------ */
/* Сборка дашборда                                                     */
/* ------------------------------------------------------------------ */

export interface TodayOptions {
  /** Дата `YYYY-MM-DD`; по умолчанию — сегодня по локальному времени `now`. */
  date?: string;
  /** Ключи недавних страниц (`keyOf`: fileName ?? id) в порядке открытия. */
  recentKeys?: string[];
  recentLimit?: number;
  pinnedLimit?: number;
  taggedLimit?: number;
  tagsLimit?: number;
  now?: Date;
}

export interface TodayData {
  /** Выбранная дата `YYYY-MM-DD`. */
  date: string;
  /** Подпись даты «2 января 2027, суббота». */
  label: string;
  /** Задачи на дату: open / overdue / done + counts (heuristics.daySummary). */
  tasks: DaySummary;
  /** Агрегаты по всем todo-блокам всех страниц. */
  totals: TaskTotals;
  recent: Page[];
  pinned: Page[];
  tagged: Page[];
  tags: TagInfo[];
  /** Нет ни страниц, ни задач — дашборд показывает пустое состояние. */
  empty: boolean;
}

/** Собирает все данные дашборда «Сегодня» одним вызовом. */
export function buildTodayData(pages: Page[], opts: TodayOptions = {}): TodayData {
  const list = (Array.isArray(pages) ? pages : []).filter((p): p is Page => !!p);
  const rawDate = typeof opts.date === 'string' ? opts.date.trim() : '';
  const date = isValidIsoDate(rawDate) ? rawDate : todayIso(opts.now ?? new Date());
  const tasks = daySummary(list, date);
  const totals = collectTaskTotals(list, date);
  const recent = collectRecentPages(list, opts.recentKeys ?? [], opts.recentLimit ?? 6);
  const pinned = collectPinnedPages(list, opts.pinnedLimit ?? 6);
  const tagged = collectTaggedPages(list, opts.taggedLimit ?? 6);
  const tags = collectTodayTags(list, opts.tagsLimit ?? 8);
  return {
    date,
    label: formatTodayLabel(date),
    tasks,
    totals,
    recent,
    pinned,
    tagged,
    tags,
    empty: list.length === 0 && totals.total === 0,
  };
}

/** Страница, к которой относится задача сводки. */
export function pageForTask(pages: Page[], task: DayTask | null | undefined): Page | undefined {
  if (!task || !Array.isArray(pages)) return undefined;
  return pages.find((p) => p && p.id === task.pageId);
}

/**
 * Отмечает todo-блок выполненным/невыполненным (чистая замена страницы).
 * Возвращает новый массив, если что-то изменилось, иначе — исходный.
 */
export function setTodoChecked(
  pages: Page[],
  pageId: string,
  blockId: string,
  checked: boolean,
): Page[] {
  if (!Array.isArray(pages) || !pageId || !blockId) return Array.isArray(pages) ? pages : [];
  let changed = false;
  const next = pages.map((page) => {
    if (!page || page.id !== pageId) return page;
    let blockChanged = false;
    const blocks = (page.blocks ?? []).map((b) => {
      if (!b || b.id !== blockId || b.type !== 'todo') return b;
      if (Boolean(b.checked) === checked) return b;
      blockChanged = true;
      return { ...b, checked };
    });
    if (!blockChanged) return page;
    changed = true;
    return { ...page, blocks };
  });
  return changed ? next : pages;
}
