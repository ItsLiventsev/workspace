import { tr } from './i18n';
/**
 * Каталог (галерея) шаблонов: встроенные метаданные, поиск и фильтры,
 * импорт/экспорт JSON с нормализацией и валидацией, слияние без дублей id.
 * Без внешних зависимостей и без UI.
 */
import { TEMPLATES } from './templates';

/* ------------------------------------------------------------------ */
/* Модель                                                              */
/* ------------------------------------------------------------------ */

export interface GalleryTemplate {
  /** Уникальный идентификатор записи каталога. */
  id: string;
  /** Название шаблона. */
  name: string;
  /** Короткое описание. */
  description: string;
  /** Категория (например, «Работа», «Учёба»). */
  category: string;
  /** Теги (в нижнем регистре, без дублей). */
  tags: string[];
  /** Идентификатор шаблона страницы из `TEMPLATES`. */
  templateId: string;
  /** Встроенная запись каталога. */
  builtin?: boolean;
}

export const GALLERY_CATEGORIES = [tr("Работа"), tr("Учёба"), tr("Планирование"), tr("Личное"), tr("Команда"), tr("Другое")] as const;

export const GALLERY_SCHEMA_VERSION = 1;

/** Встроенные метаданные для готовых шаблонов страниц. */
export const BUILTIN_GALLERY: GalleryTemplate[] = [
  {
    id: 'meeting',
    name: tr("Встреча"),
    description: tr("Цель, повестка, решения и задачи после встречи"),
    category: tr("Работа"),
    tags: [tr("встречи"), tr("работа")],
    templateId: 'meeting',
    builtin: true,
  },
  {
    id: 'notes',
    name: tr("Конспект"),
    description: tr("Тезисы, цитата и вопросы по материалу"),
    category: tr("Учёба"),
    tags: [tr("учёба"), tr("конспект")],
    templateId: 'notes',
    builtin: true,
  },
  {
    id: 'project',
    name: tr("План проекта"),
    description: tr("Цель, этапы, первые задачи и риски"),
    category: tr("Работа"),
    tags: [tr("проекты"), tr("планирование")],
    templateId: 'project',
    builtin: true,
  },
  {
    id: 'checklist',
    name: tr("Чек-лист дня"),
    description: tr("Главные задачи на день и установка на результат"),
    category: tr("Планирование"),
    tags: [tr("планирование"), tr("задачи")],
    templateId: 'checklist',
    builtin: true,
  },
  {
    id: 'diary',
    name: tr("Дневник"),
    description: tr("События дня, настроение и вывод"),
    category: tr("Личное"),
    tags: [tr("дневник"), tr("личное")],
    templateId: 'diary',
    builtin: true,
  },
  {
    id: 'retro',
    name: tr("Ретроспектива"),
    description: tr("Что получилось, что не вышло и действия на следующий цикл"),
    category: tr("Команда"),
    tags: [tr("команда"), tr("ретро")],
    templateId: 'retro',
    builtin: true,
  },
];

/* ------------------------------------------------------------------ */
/* Нормализация и валидация                                            */
/* ------------------------------------------------------------------ */

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeTags(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[,;]/)
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item.trim().toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

function normalizeId(value: unknown): string {
  const text = cleanText(value).toLowerCase();
  return text
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
}

/** Приводит сырую запись к GalleryTemplate; невалидная запись → null. */
export function normalizeGalleryTemplate(raw: unknown): GalleryTemplate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = cleanText(r.name ?? r.title);
  const templateId = cleanText(r.templateId ?? r.template ?? r.id);
  let id = normalizeId(r.id) || normalizeId(name) || normalizeId(templateId);
  if (!id || !name || !templateId) return null;
  const description = cleanText(r.description ?? r.hint);
  const category = cleanText(r.category) || tr("Другое");
  const tags = normalizeTags(r.tags);
  return {
    id,
    name,
    description,
    category,
    tags,
    templateId,
    ...(r.builtin === true ? { builtin: true } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Поиск и фильтры                                                     */
/* ------------------------------------------------------------------ */

/** Поиск по названию, описанию, категории и тегам (без учёта регистра). */
export function searchTemplates(catalog: GalleryTemplate[], query: string): GalleryTemplate[] {
  const list = (Array.isArray(catalog) ? catalog : []).filter((t): t is GalleryTemplate => !!t);
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return [...list];
  const words = q.split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    const haystack = [t.name, t.description, t.category, ...(t.tags ?? [])]
      .join(' ')
      .toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/** Фильтр по категории (без учёта регистра); пустая категория — все. */
export function filterByCategory(catalog: GalleryTemplate[], category: string): GalleryTemplate[] {
  const list = (Array.isArray(catalog) ? catalog : []).filter((t): t is GalleryTemplate => !!t);
  const c = (category ?? '').trim().toLowerCase();
  if (!c || c === "все" /* i18n-keep */ || c === 'all') return [...list];
  return list.filter((t) => (t.category ?? '').trim().toLowerCase() === c);
}

/** Фильтр по тегу (без учёта регистра); пустой тег — все. */
export function filterByTag(catalog: GalleryTemplate[], tag: string): GalleryTemplate[] {
  const list = (Array.isArray(catalog) ? catalog : []).filter((t): t is GalleryTemplate => !!t);
  const needle = (tag ?? '').trim().toLowerCase().replace(/^#/, '');
  if (!needle) return [...list];
  return list.filter((t) => (t.tags ?? []).some((x) => x.toLowerCase() === needle));
}

/* ------------------------------------------------------------------ */
/* Экспорт / импорт JSON                                               */
/* ------------------------------------------------------------------ */

/** Экспортирует каталог в JSON-конверт с версией формата. */
export function exportCatalog(catalog: GalleryTemplate[]): string {
  const items = (Array.isArray(catalog) ? catalog : [])
    .map((t) => normalizeGalleryTemplate(t))
    .filter((t): t is GalleryTemplate => !!t);
  return JSON.stringify({ version: GALLERY_SCHEMA_VERSION, templates: items }, null, 2);
}

export interface ImportCatalogResult {
  /** Успешно разобранные записи. */
  templates: GalleryTemplate[];
  /** Ошибки разбора/валидации (человекочитаемые). */
  errors: string[];
  /** JSON не удалось разобрать как конверт/массив. */
  ok: boolean;
}

/**
 * Разбирает JSON каталога (конверт `{ version, templates }` или просто массив).
 * Нормализует записи, отбрасывает невалидные с пояснением в `errors`.
 */
export function parseCatalog(json: string): ImportCatalogResult {
  const errors: string[] = [];
  if (typeof json !== 'string' || !json.trim()) {
    return { templates: [], errors: [tr("Пустой JSON")], ok: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { templates: [], errors: [tr("Некорректный JSON")], ok: false };
  }
  let rawList: unknown[];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.version === 'number' && obj.version > GALLERY_SCHEMA_VERSION) {
      return { templates: [], errors: [tr("Версия каталога не поддерживается")], ok: false };
    }
    if (!Array.isArray(obj.templates)) {
      return { templates: [], errors: [tr("В JSON нет массива templates")], ok: false };
    }
    rawList = obj.templates;
  } else {
    return { templates: [], errors: [tr("Ожидался объект или массив")], ok: false };
  }
  const templates: GalleryTemplate[] = [];
  const seen = new Set<string>();
  rawList.forEach((raw, index) => {
    const tpl = normalizeGalleryTemplate(raw);
    if (!tpl) {
      errors.push(tr("Запись {0}: не хватает id, названия или templateId", index + 1));
      return;
    }
    if (seen.has(tpl.id)) {
      errors.push(tr("Запись {0}: дубль id «{1}»", index + 1, tpl.id));
      return;
    }
    seen.add(tpl.id);
    templates.push(tpl);
  });
  return { templates, errors, ok: errors.length === 0 || templates.length > 0 };
}

/** Импортирует каталог из JSON; при ошибке разбора возвращает пустой список. */
export function importCatalog(json: string): GalleryTemplate[] {
  return parseCatalog(json).templates;
}

/**
 * Объединяет каталоги без дублей id: записи из `local` сохраняются первыми,
 * импортированные добавляются только с новыми id. Результат нормализован.
 */
export function mergeCatalogs(
  local: GalleryTemplate[],
  imported: GalleryTemplate[],
): GalleryTemplate[] {
  const out: GalleryTemplate[] = [];
  const seen = new Set<string>();
  for (const source of [local, imported]) {
    for (const raw of Array.isArray(source) ? source : []) {
      const tpl = normalizeGalleryTemplate(raw);
      if (!tpl || seen.has(tpl.id)) continue;
      seen.add(tpl.id);
      out.push(tpl);
    }
  }
  return out;
}

/** Все встроенные записи, у которых есть соответствующий шаблон страницы. */
export function availableBuiltinTemplates(): GalleryTemplate[] {
  const ids = new Set(TEMPLATES.map((t) => t.id));
  return BUILTIN_GALLERY.filter((t) => ids.has(t.templateId));
}
