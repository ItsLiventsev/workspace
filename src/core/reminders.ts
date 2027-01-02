import { tr } from './i18n';
/**
 * Напоминания и задачи (P1-16) для itsnotes.
 *
 * Чистый core-модуль без DOM, сети и таймеров: модель Reminder, разбор
 * дат/времени, выборка просроченных/сегодняшних/ближайших напоминаний,
 * откладывание (snooze), завершение и повторяющиеся задачи (next occurrence),
 * импорт/экспорт ICS (RFC 5545: экранирование, складывание строк, UTC/локальное
 * время) и сводка по задачам. Все функции детерминированы при переданном `now`
 * и не мутируют входные объекты.
 */

import { isValidIsoDate } from './heuristics';

/* ------------------------------------------------------------------ */
/* Модель                                                              */
/* ------------------------------------------------------------------ */

export type ReminderPriority = 'high' | 'med' | 'low';

export type ReminderRecurrence = 'daily' | 'weekly' | 'monthly';

export interface Reminder {
  /** Уникальный id напоминания. */
  id: string;
  /** Страница, к которой привязано напоминание. */
  pageId: string;
  /** Блок страницы (todo/p), если напоминание привязано к блоку. */
  blockId?: string;
  /** Текст задачи. */
  text: string;
  /** Срок в ISO 8601. */
  due: string;
  /** Когда напомнить (ISO 8601); если не задано — используется due. */
  remindAt?: string;
  /** Задача выполнена. */
  done: boolean;
  /** Приоритет задачи. */
  priority?: ReminderPriority;
  /** Повторение; null или отсутствует — задача без повторов. */
  recurrence?: ReminderRecurrence | null;
}

const MS_MINUTE = 60_000;
const MS_DAY = 86_400_000;
/** Час по умолчанию для даты без времени (локальное время). */
export const DEFAULT_REMINDER_HOUR = 9;

/* ------------------------------------------------------------------ */
/* Вспомогательные функции дат                                         */
/* ------------------------------------------------------------------ */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Приводит значение к валидной Date; при неудаче возвращает null. */
export function resolveDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return date;
}

function resolveNow(now: Date | string | number | undefined): Date {
  return resolveDate(now) ?? new Date();
}

/** Локальная ISO-дата `YYYY-MM-DD` для момента `now`. */
export function localIsoDate(now: Date): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return '';
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/* ------------------------------------------------------------------ */
/* Разбор дат и времени                                                */
/* ------------------------------------------------------------------ */

const ISO_FULL_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?(Z|[+-]\d{2}:?\d{2})?$/i;

const DAY_FORMS_RE =
  /^(сегодня|завтра|послезавтра|через\s+(\d+)\s+(?:день|дня|дней)|(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\.(\d{1,2})\.(\d{4}))(?:\s+(?:в\s+)?(\d{1,2}):(\d{2}))?$/i;

const TIME_ONLY_RE = /^(?:в\s+)?(\d{1,2}):(\d{2})$/i;

/**
 * Разбирает пользовательскую дату/время и возвращает ISO-строку (UTC) или
 * null, если формат не распознан либо дата не существует.
 *
 * Поддерживаются:
 *  - `2027-01-05T10:30:00Z`, `2027-01-05 10:30`, `2027-01-05T10:30+03:00`;
 *  - `сегодня`, `завтра`, `послезавтра`;
 *  - `через N дней` (N — целое неотрицательное);
 *  - `YYYY-MM-DD` и `DD.MM.YYYY`;
 *  - время `HH:MM` или `в HH:MM` — сегодня в указанное время;
 *  - к любой дневной форме можно добавить `в HH:MM` (или просто `HH:MM`).
 *
 * Время без часового пояса трактуется как локальное; дата без времени
 * получает локальное время DEFAULT_REMINDER_HOUR:00.
 */
export function parseDateTime(input: string, now: Date | string | number = new Date()): string | null {
  if (typeof input !== 'string') return null;
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const base = resolveNow(now);

  const full = ISO_FULL_RE.exec(text);
  if (full) {
    const y = Number(full[1]);
    const mo = Number(full[2]);
    const d = Number(full[3]);
    const hh = Number(full[4]);
    const mm = Number(full[5]);
    const ss = full[6] !== undefined ? Number(full[6]) : 0;
    const ms = full[7] !== undefined ? Number(full[7].padEnd(3, '0')) : 0;
    if (!isValidYmd(y, mo, d)) return null;
    if (hh > 23 || mm > 59 || ss > 59) return null;
    const tz = full[8];
    if (tz) {
      // Нормализуем смещение вида +0300 к +03:00 и пробел к T.
      let tzNorm = tz.toUpperCase();
      if (/^[+-]\d{4}$/.test(tzNorm)) tzNorm = `${tzNorm.slice(0, 3)}:${tzNorm.slice(3)}`;
      const iso = `${full[1]}-${full[2]}-${full[3]}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}.${String(ms).padStart(3, '0')}${tzNorm}`;
      const parsed = new Date(iso);
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    }
    const local = new Date(y, mo - 1, d, hh, mm, ss, ms);
    return Number.isNaN(local.getTime()) ? null : local.toISOString();
  }

  const timeOnly = TIME_ONLY_RE.exec(text);
  if (timeOnly) {
    const hh = Number(timeOnly[1]);
    const mm = Number(timeOnly[2]);
    if (hh > 23 || mm > 59) return null;
    const local = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hh, mm, 0, 0);
    return local.toISOString();
  }

  const dayForm = DAY_FORMS_RE.exec(text);
  if (!dayForm) return null;

  let y: number;
  let m: number;
  let d: number;
  const word = (dayForm[1] ?? '').toLowerCase();

  if (word === "сегодня" /* i18n-keep */) {
    y = base.getFullYear();
    m = base.getMonth() + 1;
    d = base.getDate();
  } else if (word === "завтра" /* i18n-keep */) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
    y = dt.getFullYear();
    m = dt.getMonth() + 1;
    d = dt.getDate();
  } else if (word === "послезавтра" /* i18n-keep */) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 2);
    y = dt.getFullYear();
    m = dt.getMonth() + 1;
    d = dt.getDate();
  } else if (dayForm[2] !== undefined) {
    const days = Number(dayForm[2]);
    if (!Number.isInteger(days) || days < 0 || days > 36500) return null;
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
    y = dt.getFullYear();
    m = dt.getMonth() + 1;
    d = dt.getDate();
  } else if (dayForm[3] !== undefined) {
    y = Number(dayForm[3]);
    m = Number(dayForm[4]);
    d = Number(dayForm[5]);
  } else {
    // DD.MM.YYYY
    d = Number(dayForm[6]);
    m = Number(dayForm[7]);
    y = Number(dayForm[8]);
  }

  if (!isValidYmd(y, m, d)) return null;

  let hh = DEFAULT_REMINDER_HOUR;
  let mm = 0;
  if (dayForm[9] !== undefined) {
    hh = Number(dayForm[9]);
    mm = Number(dayForm[10]);
    if (hh > 23 || mm > 59) return null;
  }
  const local = new Date(y, m - 1, d, hh, mm, 0, 0);
  return local.toISOString();
}

/** Проверяет, что строка — валидная ISO-дата/время (полная либо `YYYY-MM-DD`). */
export function isValidReminderDate(value: string): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (isValidIsoDate(value.trim())) return true;
  const dt = new Date(value);
  return !Number.isNaN(dt.getTime());
}

/* ------------------------------------------------------------------ */
/* Выборка напоминаний                                                 */
/* ------------------------------------------------------------------ */

/** Момент напоминания: remindAt (если валиден), иначе due. */
export function effectiveReminderTime(reminder: Reminder): number | null {
  if (!reminder || typeof reminder !== 'object') return null;
  const remind = resolveDate(reminder.remindAt);
  if (remind) return remind.getTime();
  const due = resolveDate(reminder.due);
  return due ? due.getTime() : null;
}

export interface DueBuckets {
  /** Срок раньше начала сегодняшнего локального дня. */
  overdue: Reminder[];
  /** Срок в пределах сегодняшнего локального дня. */
  today: Reminder[];
  /** Срок в ближайшие `soonDays` дней после сегодняшнего. */
  soon: Reminder[];
  /** Срок позже окна `soonDays`. */
  later: Reminder[];
  /** Выполненные напоминания (вне выборки по срокам). */
  done: Reminder[];
}

export interface ComputeDueOptions {
  /** Окно «скоро» в днях после сегодняшнего; по умолчанию 7. */
  soonDays?: number;
}

function compareByTime(a: Reminder, b: Reminder): number {
  const ta = effectiveReminderTime(a) ?? Number.POSITIVE_INFINITY;
  const tb = effectiveReminderTime(b) ?? Number.POSITIVE_INFINITY;
  if (ta !== tb) return ta - tb;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

/**
 * Раскладывает напоминания по корзинам относительно локального дня `now`:
 * просроченные, сегодняшние, ближайшие (в пределах soonDays) и поздние.
 * Выполненные попадают в `done`. Напоминания с невалидной датой пропускаются;
 * корзины отсортированы по времени (затем по id). Вход не мутируется.
 */
export function computeDueReminders(
  reminders: readonly Reminder[],
  now: Date | string | number = new Date(),
  opts: ComputeDueOptions = {},
): DueBuckets {
  const buckets: DueBuckets = { overdue: [], today: [], soon: [], later: [], done: [] };
  const current = resolveNow(now);
  const dayStart = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const dayEnd = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate() + 1,
    0,
    0,
    0,
    0,
  ).getTime();
  const soonDays =
    typeof opts.soonDays === 'number' && Number.isFinite(opts.soonDays)
      ? Math.min(3650, Math.max(0, Math.floor(opts.soonDays)))
      : 7;
  const soonEnd = dayEnd + soonDays * MS_DAY;

  const list = Array.isArray(reminders) ? reminders : [];
  for (const reminder of list) {
    if (!reminder || typeof reminder !== 'object') continue;
    const time = effectiveReminderTime(reminder);
    if (time === null) continue;
    if (reminder.done) {
      buckets.done.push(reminder);
      continue;
    }
    if (time < dayStart) buckets.overdue.push(reminder);
    else if (time < dayEnd) buckets.today.push(reminder);
    else if (time < soonEnd) buckets.soon.push(reminder);
    else buckets.later.push(reminder);
  }

  buckets.overdue.sort(compareByTime);
  buckets.today.sort(compareByTime);
  buckets.soon.sort(compareByTime);
  buckets.later.sort(compareByTime);
  buckets.done.sort(compareByTime);
  return buckets;
}

/* ------------------------------------------------------------------ */
/* Snooze, завершение, повторения                                      */
/* ------------------------------------------------------------------ */

/**
 * Откладывает напоминание: возвращает новую копию с обновлённым remindAt.
 * `delay` — число минут от `now` (отрицательные считаются нулём) либо
 * конкретный момент Date. Вход не мутируется.
 */
export function snooze(
  reminder: Reminder,
  delay: number | Date,
  now: Date | string | number = new Date(),
): Reminder {
  const copy: Reminder = { ...reminder };
  let target: number;
  if (delay instanceof Date) {
    if (Number.isNaN(delay.getTime())) return copy;
    target = delay.getTime();
  } else if (typeof delay === 'number' && Number.isFinite(delay)) {
    const base = resolveNow(now);
    target = base.getTime() + Math.max(0, delay) * MS_MINUTE;
  } else {
    return copy;
  }
  copy.remindAt = new Date(target).toISOString();
  return copy;
}

/** Отмечает напоминание выполненным (новая копия, вход не мутируется). */
export function complete(reminder: Reminder): Reminder {
  return { ...reminder, done: true };
}

function addMonthsUtc(ms: number, months: number): number {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const total = month + months;
  const targetYear = year + Math.floor(total / 12);
  const targetMonth = ((total % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return Date.UTC(
    targetYear,
    targetMonth,
    Math.min(day, maxDay),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    d.getUTCMilliseconds(),
  );
}

/**
 * Следующее вхождение повторяющейся задачи: сдвигает due на один шаг
 * (daily/weekly/monthly), сбрасывает done и переносит remindAt на тот же
 * интервал относительно due. Для непериодической задачи или невалидного due
 * возвращает null. Вход не мутируется.
 */
export function nextOccurrence(reminder: Reminder): Reminder | null {
  if (!reminder || typeof reminder !== 'object') return null;
  const recurrence = reminder.recurrence ?? null;
  if (recurrence !== 'daily' && recurrence !== 'weekly' && recurrence !== 'monthly') return null;
  const dueDate = resolveDate(reminder.due);
  if (!dueDate) return null;

  const oldDueMs = dueDate.getTime();
  let newDueMs: number;
  if (recurrence === 'daily') newDueMs = oldDueMs + MS_DAY;
  else if (recurrence === 'weekly') newDueMs = oldDueMs + 7 * MS_DAY;
  else newDueMs = addMonthsUtc(oldDueMs, 1);

  const next: Reminder = {
    ...reminder,
    due: new Date(newDueMs).toISOString(),
    done: false,
  };
  const oldRemind = resolveDate(reminder.remindAt);
  if (oldRemind) {
    next.remindAt = new Date(newDueMs + (oldRemind.getTime() - oldDueMs)).toISOString();
  }
  return next;
}

export interface CompleteResult {
  /** Завершённая копия текущего вхождения. */
  completed: Reminder;
  /** Следующее вхождение для повторяющейся задачи либо null. */
  next: Reminder | null;
}

/** Завершает задачу и для повторяющейся возвращает следующее вхождение. */
export function completeAndRepeat(reminder: Reminder): CompleteResult {
  return { completed: complete(reminder), next: nextOccurrence(reminder) };
}

/* ------------------------------------------------------------------ */
/* Сводка                                                              */
/* ------------------------------------------------------------------ */

export interface ReminderSummary {
  total: number;
  open: number;
  done: number;
  overdue: number;
  today: number;
  soon: number;
  later: number;
  byPriority: { high: number; med: number; low: number; none: number };
  /** Ближайшее по времени открытое напоминание (включая просроченные). */
  next?: Reminder;
}

/** Сводные счётчики напоминаний на момент `now`. */
export function summarizeReminders(
  reminders: readonly Reminder[],
  now: Date | string | number = new Date(),
  opts: ComputeDueOptions = {},
): ReminderSummary {
  const list = (Array.isArray(reminders) ? reminders : []).filter(
    (r): r is Reminder => !!r && typeof r === 'object',
  );
  const buckets = computeDueReminders(list, now, opts);
  const summary: ReminderSummary = {
    total: list.length,
    open: list.length - buckets.done.length,
    done: buckets.done.length,
    overdue: buckets.overdue.length,
    today: buckets.today.length,
    soon: buckets.soon.length,
    later: buckets.later.length,
    byPriority: { high: 0, med: 0, low: 0, none: 0 },
  };
  for (const r of list) {
    if (r.priority === 'high') summary.byPriority.high += 1;
    else if (r.priority === 'med') summary.byPriority.med += 1;
    else if (r.priority === 'low') summary.byPriority.low += 1;
    else summary.byPriority.none += 1;
  }
  const openSorted = [
    ...buckets.overdue,
    ...buckets.today,
    ...buckets.soon,
    ...buckets.later,
  ].sort(compareByTime);
  if (openSorted.length > 0) summary.next = openSorted[0];
  return summary;
}

/* ------------------------------------------------------------------ */
/* ICS: экспорт и импорт                                               */
/* ------------------------------------------------------------------ */

/** Экранирует текст для ICS (RFC 5545: \\ ; , и переводы строк). */
export function escapeIcsText(value: string): string {
  const text = typeof value === 'string' ? value : '';
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** Снимает ICS-экранирование текста. */
export function unescapeIcsText(value: string): string {
  const text = typeof value === 'string' ? value : '';
  return text.replace(/\\([\\;,nN])/g, (_m, ch: string) =>
    ch === 'n' || ch === 'N' ? '\n' : ch,
  );
}

function formatIcsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/** Складывает строку ICS на 75 октетах UTF-8 (продолжение начинается с пробела). */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > 75) {
      parts.push(current);
      current = ` ${ch}`;
      bytes = 1 + size;
    } else {
      current += ch;
      bytes += size;
    }
  }
  if (current) parts.push(current);
  return parts.join('\r\n');
}

function sanitizeIcsUid(id: string): string {
  const clean = String(id ?? '').replace(/[\r\n\s]+/g, '-').trim();
  if (!clean) return '';
  return clean.includes('@') ? clean : `${clean}@itsnotes`;
}

function buildDescriptionMeta(reminder: Reminder): string {
  const parts: string[] = [];
  if (reminder.pageId) parts.push(`page=${encodeURIComponent(reminder.pageId)}`);
  if (reminder.blockId) parts.push(`block=${encodeURIComponent(reminder.blockId)}`);
  if (reminder.priority) parts.push(`priority=${reminder.priority}`);
  if (reminder.recurrence) parts.push(`recurrence=${reminder.recurrence}`);
  return parts.length > 0 ? `itsnotes:${parts.join(';')}` : '';
}

interface IcsMeta {
  pageId?: string;
  blockId?: string;
  priority?: ReminderPriority;
  recurrence?: ReminderRecurrence;
}

function parseDescriptionMeta(value: string): IcsMeta {
  const meta: IcsMeta = {};
  if (!value.startsWith('itsnotes:')) return meta;
  for (const part of value.slice('itsnotes:'.length).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    if (!raw) continue;
    try {
      if (key === 'page') meta.pageId = decodeURIComponent(raw);
      else if (key === 'block') meta.blockId = decodeURIComponent(raw);
      else if (key === 'priority' && (raw === 'high' || raw === 'med' || raw === 'low')) {
        meta.priority = raw;
      } else if (key === 'recurrence' && (raw === 'daily' || raw === 'weekly' || raw === 'monthly')) {
        meta.recurrence = raw;
      }
    } catch {
      // Некорректное percent-кодирование в метаданных игнорируется.
    }
  }
  return meta;
}

function parseIcsDateValue(value: string): string | null {
  const v = value.trim();
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(v);
  if (dt) {
    const y = Number(dt[1]);
    const mo = Number(dt[2]);
    const d = Number(dt[3]);
    const hh = Number(dt[4]);
    const mm = Number(dt[5]);
    const ss = Number(dt[6]);
    if (!isValidYmd(y, mo, d) || hh > 23 || mm > 59 || ss > 59) return null;
    const ms = dt[7]
      ? Date.UTC(y, mo - 1, d, hh, mm, ss)
      : new Date(y, mo - 1, d, hh, mm, ss, 0).getTime();
    return new Date(ms).toISOString();
  }
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const mo = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    if (!isValidYmd(y, mo, d)) return null;
    return `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}T00:00:00.000Z`;
  }
  return null;
}

export interface BuildIcsOptions {
  /** Название календаря (X-WR-CALNAME). */
  calendarName?: string;
  /** Момент DTSTAMP; по умолчанию — текущее время. */
  now?: Date | string | number;
}

/**
 * Собирает ICS-календарь из напоминаний. В VEVENT пишутся только нужные поля:
 * UID, DTSTAMP, DTSTART, SUMMARY и DESCRIPTION (метаданные привязки и повтора).
 * Даты выводятся в UTC (базовый формат `YYYYMMDDTHHMMSSZ`), текст экранируется
 * и складывается по 75 октетов. Напоминания с невалидным due пропускаются.
 */
export function buildIcs(reminders: readonly Reminder[], opts: BuildIcsOptions = {}): string {
  const stampDate = resolveDate(opts.now) ?? new Date();
  const dtstamp = formatIcsUtc(stampDate);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//itsnotes//Reminders//RU',
    'CALSCALE:GREGORIAN',
  ];
  if (typeof opts.calendarName === 'string' && opts.calendarName.trim()) {
    lines.push(`X-WR-CALNAME:${escapeIcsText(opts.calendarName.trim())}`);
  }
  const list = Array.isArray(reminders) ? reminders : [];
  for (let i = 0; i < list.length; i += 1) {
    const reminder = list[i];
    if (!reminder || typeof reminder !== 'object') continue;
    const due = resolveDate(reminder.due);
    if (!due) continue;
    const uid = sanitizeIcsUid(reminder.id) || `reminder-${i + 1}@itsnotes`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART:${formatIcsUtc(due)}`);
    lines.push(`SUMMARY:${escapeIcsText(reminder.text || tr("Без названия"))}`);
    const meta = buildDescriptionMeta(reminder);
    if (meta) lines.push(`DESCRIPTION:${escapeIcsText(meta)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

interface RawIcsProp {
  name: string;
  value: string;
}

function unfoldIcs(text: string): string[] {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
}

function parseProperty(line: string): RawIcsProp | null {
  if (!line || line.startsWith(' ')) return null;
  const colon = line.indexOf(':');
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const name = head.split(';')[0].trim().toUpperCase();
  if (!name) return null;
  return { name, value: line.slice(colon + 1) };
}

/**
 * Разбирает ICS-календарь и возвращает напоминания. Поддерживаются VEVENT с
 * UID, DTSTART (UTC `Z`, плавающее локальное время или дата `YYYYMMDD`),
 * SUMMARY и DESCRIPTION (метаданные itsnotes восстанавливают pageId, blockId,
 * priority и recurrence). Экранирование снимается, строки разворачиваются.
 * События без валидного DTSTART и дубли UID пропускаются; вход не мутируется.
 */
export function parseIcs(text: string): Reminder[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const lines = unfoldIcs(text);
  const reminders: Reminder[] = [];
  const seenIds = new Set<string>();
  let inEvent = false;
  let props: RawIcsProp[] = [];
  let eventIndex = 0;

  const flush = (): void => {
    eventIndex += 1;
    const byName = new Map<string, RawIcsProp>();
    for (const p of props) {
      if (!byName.has(p.name)) byName.set(p.name, p);
    }
    const dtstart = byName.get('DTSTART');
    const due = dtstart ? parseIcsDateValue(dtstart.value) : null;
    if (!due) {
      props = [];
      return;
    }
    const rawUid = byName.get('UID')?.value.trim() ?? '';
    let uid = rawUid.replace(/@itsnotes$/i, '').trim();
    if (!uid) uid = `ics-${eventIndex}`;
    if (seenIds.has(uid)) {
      props = [];
      return;
    }
    const summary = byName.get('SUMMARY');
    const description = byName.get('DESCRIPTION');
    const meta = description ? parseDescriptionMeta(unescapeIcsText(description.value)) : {};
    const reminder: Reminder = {
      id: uid,
      pageId: meta.pageId ?? '',
      text: summary ? unescapeIcsText(summary.value).replace(/\\n/g, '\n') : '',
      due,
      done: false,
    };
    if (meta.blockId) reminder.blockId = meta.blockId;
    if (meta.priority) reminder.priority = meta.priority;
    if (meta.recurrence) reminder.recurrence = meta.recurrence;
    seenIds.add(uid);
    reminders.push(reminder);
    props = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      props = [];
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (inEvent) flush();
      inEvent = false;
      props = [];
      continue;
    }
    if (!inEvent) continue;
    const prop = parseProperty(line);
    if (prop) props.push(prop);
  }
  return reminders;
}
