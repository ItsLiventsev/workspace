import { tr } from './i18n';
import type { Page } from './types';

/** Тип свойства страницы (влияет на редактор значения в панели «Свойства»). */
export type PropType = 'text' | 'number' | 'date' | 'checkbox' | 'url' | 'select' | 'multi';

export const PROP_TYPE_OPTIONS: { value: PropType; label: string }[] = [
  { value: 'text', label: tr("Текст") },
  { value: 'number', label: tr("Число") },
  { value: 'date', label: tr("Дата") },
  { value: 'checkbox', label: tr("Чекбокс") },
  { value: 'url', label: tr("Ссылка") },
  { value: 'select', label: tr("Выбор") },
  { value: 'multi', label: tr("Мультивыбор") },
];

const PROP_TYPES: PropType[] = ['text', 'number', 'date', 'checkbox', 'url', 'select', 'multi'];
const TYPES_KEY = 'itsnotes.proptypes';

export function isPropType(x: unknown): x is PropType {
  return typeof x === 'string' && (PROP_TYPES as string[]).includes(x);
}

/** Сохранённые пользователем типы свойств (общие для всех страниц). */
export function loadPropTypes(): Record<string, PropType> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(TYPES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, PropType> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (isPropType(v)) out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function savePropTypes(map: Record<string, PropType>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(TYPES_KEY, JSON.stringify(map));
  } catch {
    /* переполнение/недоступность хранилища игнорируем */
  }
}

/** Эвристика типа свойства по его значению (если тип не задан явно). */
export function inferPropType(value: string): PropType {
  const v = (value ?? '').trim();
  if (!v) return 'text';
  if (v === 'true' || v === 'false') return 'checkbox';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'date';
  if (/^https?:\/\/\S+$/i.test(v)) return 'url';
  if (/^-?\d+([.,]\d+)?$/.test(v)) return 'number';
  return 'text';
}

/** Значения мультивыбора: строка «a, b» ↔ список. */
export function parseMulti(value: string): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Собирает мультивыбор без пустых и повторяющихся (без учёта регистра) значений. */
export function serializeMulti(items: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items ?? []) {
    const t = (raw ?? '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.join(', ');
}

/** Добавляет значение в мультивыбор или убирает его, если уже выбрано. */
export function toggleMulti(value: string, option: string): string {
  const opt = (option ?? '').trim();
  if (!opt) return serializeMulti(parseMulti(value));
  const items = parseMulti(value);
  const key = opt.toLowerCase();
  const exists = items.some((i) => i.toLowerCase() === key);
  return serializeMulti(exists ? items.filter((i) => i.toLowerCase() !== key) : [...items, opt]);
}

/** Приводит введённое значение к формату типа (неверное — к пустой строке). */
export function normalizePropValue(type: PropType, raw: string): string {
  const v = (raw ?? '').trim();
  switch (type) {
    case 'checkbox':
      return v === 'true' || v === '1' || v.toLowerCase() === "да" /* i18n-keep */ || v.toLowerCase() === 'yes'
        ? 'true'
        : 'false';
    case 'number': {
      const n = v.replace(/\s/g, '').replace(',', '.');
      if (n === '' || !Number.isFinite(Number(n))) return '';
      return n;
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
    case 'url':
      return v === '' || /^https?:\/\/\S+$/i.test(v) || /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v)
        ? v
        : '';
    case 'multi':
      return serializeMulti(parseMulti(v));
    default:
      return v;
  }
}

/**
 * Общие значения свойства по всем страницам (для подсказок select / multi-select):
 * уникальные значения без учёта регистра, отсортированные по частоте, затем по алфавиту.
 */
export function collectPropValues(
  pages: Page[],
  key: string,
  type: PropType = 'text',
): string[] {
  const map = new Map<string, { value: string; count: number }>();
  for (const p of pages ?? []) {
    const raw = p?.properties?.[key];
    if (raw === undefined || raw === null) continue;
    const values = type === 'multi' ? parseMulti(raw) : [String(raw).trim()];
    const seen = new Set<string>();
    for (const value of values) {
      const v = (value ?? '').trim();
      if (!v) continue;
      const k = v.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const cur = map.get(k);
      if (cur) cur.count += 1;
      else map.set(k, { value: v, count: 1 });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ru'))
    .map((e) => e.value);
}
