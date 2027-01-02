import { tr } from './i18n';
/**
 * Журнал (daily notes): ссылки на даты, токены дат, ежедневные и недельные заметки.
 *
 * Чистые функции без DOM и без скрытого состояния: текущее время (`now`) всегда
 * передаётся параметром, поэтому результат детерминирован. Все даты — локальные
 * `YYYY-MM-DD` (без сдвига из-за UTC): для `Date` берутся локальные компоненты.
 */
import { applyTemplatePlaceholders, type PageTemplate } from './templates';

/* ------------------------------------------------------------------ */
/* Базовые даты                                                        */
/* ------------------------------------------------------------------ */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Локальная дата `YYYY-MM-DD` из Date (без UTC-сдвига). Невалидный Date → ''. */
export function localIsoDate(now: Date): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return '';
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Разбирает `YYYY-MM-DD` в локальную полночь; невалидная/несуществующая дата → null. */
export function parseLocalDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

/** Нормализует строку даты к `YYYY-MM-DD`; невалидная дата → null. */
export function normalizeIsoDate(value: string): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const dt = parseLocalDate(trimmed);
  return dt ? trimmed : null;
}

/** Прибавляет дни к дате `YYYY-MM-DD` (локальный календарь); ошибка → null. */
export function addDays(date: string, days: number): string | null {
  const dt = parseLocalDate(date);
  if (!dt || !Number.isFinite(days)) return null;
  dt.setDate(dt.getDate() + Math.trunc(days));
  return localIsoDate(dt);
}

/* ------------------------------------------------------------------ */
/* Ссылки на даты                                                      */
/* ------------------------------------------------------------------ */

/** Дата из ссылки `[[YYYY-MM-DD]]` (допускается и голая дата). Нет даты → null. */
export function dateFromLink(link: string): string | null {
  if (typeof link !== 'string') return null;
  const trimmed = link.trim();
  const wrapped = /^\[\[\s*(\d{4}-\d{2}-\d{2})\s*\]\]$/.exec(trimmed);
  if (wrapped) return normalizeIsoDate(wrapped[1]);
  return normalizeIsoDate(trimmed);
}

/** Все валидные ссылки `[[YYYY-MM-DD]]` из текста: уникальные, в порядке появления. */
export function extractDateLinks(text: string): string[] {
  if (typeof text !== 'string' || !text) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /\[\[\s*(\d{4}-\d{2}-\d{2})\s*\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const iso = normalizeIsoDate(m[1]);
    if (iso && !seen.has(iso)) {
      seen.add(iso);
      out.push(iso);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Токены дат: @today, @вчера, @завтра                                 */
/* ------------------------------------------------------------------ */

export interface DateTokenValue {
  /** Значение токена в нижнем регистре. */
  token: string;
  /** Смещение в днях от `now`. */
  offset: number;
}

const DATE_TOKENS: Record<string, number> = {
  today: 0,
  сегодня: 0,
  вчера: -1,
  завтра: 1,
};

/** Значение токена даты (`@today`, `@вчера`, `@завтра` и др.) или null. */
export function dateTokenValue(token: string): DateTokenValue | null {
  const key = (token ?? '').replace(/^@/, '').trim().toLowerCase();
  if (!(key in DATE_TOKENS)) return null;
  return { token: key, offset: DATE_TOKENS[key] };
}

/**
 * Заменяет токены `@today`, `@вчера`, `@завтра` (и `@сегодня`) на ссылки
 * `[[YYYY-MM-DD]]` относительно локальной даты `now`. Токены внутри слов
 * и после `@` не трогаются, регистр не важен.
 */
export function replaceDateTokens(text: string, now: Date = new Date()): string {
  if (typeof text !== 'string' || !text) return '';
  const base = localIsoDate(now);
  if (!base) return text;
  return text.replace(
    /(^|[^\p{L}\p{N}_@])@(today|сегодня|вчера|завтра)(?![\p{L}\p{N}_])/giu,
    (whole, prefix: string, token: string) => {
      const value = dateTokenValue(token);
      if (!value) return whole;
      const iso = addDays(base, value.offset);
      return iso ? `${prefix}[[${iso}]]` : whole;
    },
  );
}

/* ------------------------------------------------------------------ */
/* Ежедневные заметки                                                  */
/* ------------------------------------------------------------------ */

/** Заголовок ежедневной заметки — ISO-дата `YYYY-MM-DD`. Невалидная дата → ''. */
export function dailyPageTitle(date: string): string {
  return normalizeIsoDate(date) ?? '';
}

/** Дни недели: ключи шаблонов (Пн–Вс). */
export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

const WEEKDAY_KEYS: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Ключ дня недели для даты `YYYY-MM-DD`; невалидная дата → null. */
export function weekdayKey(date: string): WeekdayKey | null {
  const dt = parseLocalDate(date);
  if (!dt) return null;
  return WEEKDAY_KEYS[dt.getDay()];
}

/** Встроенные шаблоны ежедневных заметок по дню недели. */
function defaultDailyTemplates(): Record<WeekdayKey, PageTemplate> {
  const workday: PageTemplate = {
    id: 'daily-workday',
    title: tr("Дневник {{date}}"),
    hint: tr("План и итоги рабочего дня"),
    tags: [tr("дневник")],
    blocks: [
      { type: 'h1', text: tr("Дневник {{date}}") },
      { type: 'h2', text: tr("Главное на день") },
      { type: 'todo', text: tr("Первая задача"), checked: false },
      { type: 'todo', text: tr("Вторая задача"), checked: false },
      { type: 'h2', text: tr("События и мысли") },
      { type: 'p', text: tr("Что произошло и что важно запомнить.") },
    ],
  };
  const weekend: PageTemplate = {
    id: 'daily-weekend',
    title: tr("Дневник {{date}}"),
    hint: tr("Спокойные заметки выходного дня"),
    tags: [tr("дневник")],
    blocks: [
      { type: 'h1', text: tr("Дневник {{date}}") },
      { type: 'h2', text: tr("Как прошёл день") },
      { type: 'p', text: tr("Впечатления, отдых, встречи.") },
      { type: 'h2', text: tr("Итоги недели") },
      { type: 'callout', text: tr("Что получилось и что хочу изменить.") },
    ],
  };
  return {
    mon: workday,
    tue: workday,
    wed: workday,
    thu: workday,
    fri: workday,
    sat: weekend,
    sun: weekend,
  };
}

/**
 * Шаблон ежедневной заметки по дню недели.
 * `templates` позволяет переопределить шаблоны для отдельных дней (Пн–Вс);
 * остальные дни берутся из встроенного набора. Плейсхолдеры `{{date}}`/`{{title}}`
 * подставляются по переданной дате. Невалидная дата → шаблон рабочего дня без подстановки.
 */
export function dailyPageTemplate(
  date: string,
  templates?: Partial<Record<WeekdayKey, PageTemplate>>,
): PageTemplate {
  const iso = normalizeIsoDate(date);
  const defaults = defaultDailyTemplates();
  if (!iso) {
    // Невалидная дата: шаблон рабочего дня без подстановки плейсхолдеров.
    const fallback = defaults.mon;
    return {
      ...fallback,
      tags: [...fallback.tags],
      blocks: fallback.blocks.map((b) => ({ ...b })),
    };
  }
  const key = weekdayKey(iso) ?? 'mon';
  const source = templates?.[key] || defaults[key];
  const dt = parseLocalDate(iso)!;
  const title = dailyPageTitle(iso);
  return {
    ...source,
    title: applyTemplatePlaceholders(source.title, { now: dt, title }),
    tags: [...source.tags],
    blocks: source.blocks.map((b) => ({
      ...b,
      text: applyTemplatePlaceholders(b.text ?? '', { now: dt, title }),
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Диапазоны недели и месяца                                           */
/* ------------------------------------------------------------------ */

export interface DateRange {
  /** Первый день диапазона включительно (`YYYY-MM-DD`). */
  start: string;
  /** Последний день диапазона включительно (`YYYY-MM-DD`). */
  end: string;
}

/** Неделя (понедельник–воскресенье), содержащая дату. Невалидная дата → null. */
export function getWeekRange(date: string): DateRange | null {
  const dt = parseLocalDate(date);
  if (!dt) return null;
  const offset = (dt.getDay() + 6) % 7;
  const start = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - offset);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return { start: localIsoDate(start), end: localIsoDate(end) };
}

/** Месяц, содержащий дату: с первого по последнее число. Невалидная дата → null. */
export function getMonthRange(date: string): DateRange | null {
  const dt = parseLocalDate(date);
  if (!dt) return null;
  const start = new Date(dt.getFullYear(), dt.getMonth(), 1);
  const end = new Date(dt.getFullYear(), dt.getMonth() + 1, 0);
  return { start: localIsoDate(start), end: localIsoDate(end) };
}

/** Заголовок недельной заметки по дате начала недели: «Неделя YYYY-MM-DD». */
export function weekPageTitle(date: string): string {
  const range = getWeekRange(date);
  return range ? tr("Неделя {0}", range.start) : '';
}
