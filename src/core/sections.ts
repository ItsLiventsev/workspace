import { tr } from './i18n';
/**
 * Разделы (коллекции): дерево разделов из страниц, шаблоны по разделу,
 * фильтрация страниц с потомками, переименование и перемещение разделов.
 *
 * Чистые функции над Page-подобными объектами: исходный массив страниц
 * не изменяется, возвращаются новые массивы/объекты.
 */
import type { Page } from './types';

/* ------------------------------------------------------------------ */
/* Модель разделов                                                     */
/* ------------------------------------------------------------------ */

/** Идентификатор корневого псевдо-раздела (все страницы). */
export const ROOT_SECTION = 'root';

export interface Section {
  /** Идентификатор раздела: id страницы-корня (или ROOT_SECTION). */
  id: string;
  /** Заголовок раздела. */
  title: string;
  /** Родительский раздел или null. */
  parent: string | null;
  /** Страница-корень раздела (у корневого псевдо-раздела отсутствует). */
  pageId?: string;
  /** Идентификаторы дочерних разделов. */
  children: string[];
}

/**
 * Строит плоский список разделов по страницам: каждый раздел — это страница,
 * а вложенность задаётся полем `parent`. Если `parent` указывает на отсутствующую
 * страницу, раздел считается корневым. Дочерние разделы идут после родителя.
 */
export function buildSections(pages: Page[]): Section[] {
  const list = (Array.isArray(pages) ? pages : []).filter((p): p is Page => !!p && !!p.id);
  const ids = new Set(list.map((p) => p.id));
  const byId = new Map<string, Section>();
  const order: string[] = [];
  for (const p of list) {
    if (byId.has(p.id)) continue;
    const parent = p.parent && p.parent !== p.id && ids.has(p.parent) ? p.parent : null;
    byId.set(p.id, {
      id: p.id,
      title: p.title || tr("Без названия"),
      parent,
      pageId: p.id,
      children: [],
    });
    order.push(p.id);
  }
  for (const sec of byId.values()) {
    if (sec.parent && byId.has(sec.parent)) {
      byId.get(sec.parent)!.children.push(sec.id);
    }
  }
  // Родители раньше детей, без потери разделов.
  const out: Section[] = [];
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const sec = byId.get(id);
    if (!sec) return;
    out.push(sec);
    for (const child of sec.children) visit(child);
  };
  for (const id of order) {
    const sec = byId.get(id);
    if (sec && sec.parent === null) visit(id);
  }
  for (const id of order) visit(id);
  return out;
}

/** Корневые разделы (parent === null). */
export function rootSections(sections: Section[]): Section[] {
  return (Array.isArray(sections) ? sections : []).filter((s) => !!s && s.parent === null);
}

/** Все идентификаторы раздела и его потомков (включая сам раздел). */
export function sectionDescendantIds(sections: Section[], sectionId: string): Set<string> {
  const result = new Set<string>();
  if (!sectionId) return result;
  const list = Array.isArray(sections) ? sections : [];
  if (!list.some((s) => !!s && s.id === sectionId)) return result;
  const childrenOf = new Map<string, string[]>();
  for (const s of list) {
    if (!s) continue;
    const arr = childrenOf.get(s.parent ?? '') ?? [];
    arr.push(s.id);
    childrenOf.set(s.parent ?? '', arr);
  }
  const stack = [sectionId];
  while (stack.length) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const child of childrenOf.get(id) ?? []) stack.push(child);
  }
  return result;
}

/**
 * Страницы раздела (включая потомков). `sectionId === ROOT_SECTION`,
 * null или пустое значение — все страницы. Если раздел не найден — пустой список.
 */
export function filterPagesBySection(pages: Page[], sectionId?: string | null): Page[] {
  const list = (Array.isArray(pages) ? pages : []).filter((p): p is Page => !!p);
  if (!sectionId || sectionId === ROOT_SECTION) return [...list];
  const sections = buildSections(list);
  if (!sections.some((s) => s.id === sectionId)) return [];
  const ids = sectionDescendantIds(sections, sectionId);
  return list.filter((p) => ids.has(p.id));
}

/* ------------------------------------------------------------------ */
/* Шаблоны по разделу                                                  */
/* ------------------------------------------------------------------ */

/** Карта «раздел → id шаблона страницы». */
export type SectionTemplateMap = Record<string, string | null>;

/** Встроенные назначения шаблонов разделам по ключевым словам заголовка. */
const TITLE_TEMPLATE_RULES: Array<{ re: RegExp; templateId: string }> = [
  { re: /встреч|созвон|совещ/i, templateId: 'meeting' },
  { re: /конспект|учёб|учеб|лекц|курс/i, templateId: 'notes' },
  { re: /проект|инициатив/i, templateId: 'project' },
  { re: /дневник|журнал/i, templateId: 'diary' },
  { re: /ретро/i, templateId: 'retro' },
  { re: /чек-?лист|план|задач/i, templateId: 'checklist' },
];

/**
 * Назначает авто-шаблон разделу (чистая замена карты).
 * `templateId === null` или пустая строка удаляет назначение.
 */
export function setSectionTemplate(
  templates: SectionTemplateMap | undefined,
  sectionId: string,
  templateId: string | null,
): SectionTemplateMap {
  const next: SectionTemplateMap = { ...(templates ?? {}) };
  if (!sectionId) return next;
  if (templateId === null || templateId === '') delete next[sectionId];
  else next[sectionId] = templateId;
  return next;
}

/** Шаблон по заголовку раздела (эвристика по ключевым словам) или null. */
export function defaultTemplateForTitle(title: string): string | null {
  const t = (title ?? '').trim();
  if (!t) return null;
  for (const rule of TITLE_TEMPLATE_RULES) {
    if (rule.re.test(t)) return rule.templateId;
  }
  return null;
}

/**
 * Шаблон раздела: из явной карты `templates`, иначе — эвристика по заголовку
 * ближайшего раздела. Если `pages` переданы, поиск поднимается по `parent`
 * к родительским разделам. Шаблон не найден → null.
 */
export function sectionTemplate(
  sectionId: string | null | undefined,
  templates?: SectionTemplateMap,
  pages?: Page[],
): string | null {
  if (!sectionId || sectionId === ROOT_SECTION) return null;
  const list = (Array.isArray(pages) ? pages : []).filter((p): p is Page => !!p);
  const byId = new Map(list.map((p) => [p.id, p]));
  const seen = new Set<string>();
  let current: string | null = sectionId;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (templates && Object.prototype.hasOwnProperty.call(templates, current)) {
      const explicit = templates[current];
      if (explicit) return explicit;
    }
    const page: Page | undefined = byId.get(current);
    if (page) {
      const guessed = defaultTemplateForTitle(page.title);
      if (guessed) return guessed;
      current = page.parent && byId.has(page.parent) ? page.parent : null;
    } else {
      current = null;
    }
  }
  return null;
}

/** Выбор шаблона для новой страницы в разделе (алиас sectionTemplate). */
export function templateForNewPage(
  sectionId: string | null | undefined,
  templates?: SectionTemplateMap,
  pages?: Page[],
): string | null {
  return sectionTemplate(sectionId, templates, pages);
}

/* ------------------------------------------------------------------ */
/* Переименование и перемещение разделов                               */
/* ------------------------------------------------------------------ */

/** Переименовывает раздел (заголовок страницы-корня), не теряя страниц. */
export function renameSection(pages: Page[], sectionId: string, newTitle: string): Page[] {
  if (!Array.isArray(pages) || !sectionId) return Array.isArray(pages) ? pages : [];
  const title = (newTitle ?? '').trim();
  if (!title) return pages;
  let changed = false;
  const next = pages.map((p) => {
    if (!p || p.id !== sectionId) return p;
    if (p.title === title) return p;
    changed = true;
    return { ...p, title };
  });
  return changed ? next : pages;
}

/**
 * Перемещает раздел в другой раздел (меняет `parent` у страницы-корня).
 * `targetSectionId === null` — в корень. Перемещение в самого себя или
 * в собственного потомка отклоняется (возвращается исходный массив).
 */
export function moveSection(
  pages: Page[],
  sectionId: string,
  targetSectionId: string | null,
): Page[] {
  if (!Array.isArray(pages) || !sectionId) return Array.isArray(pages) ? pages : [];
  const list = pages.filter((p): p is Page => !!p);
  if (!list.some((p) => p.id === sectionId)) return pages;
  if (targetSectionId === sectionId) return pages;
  if (targetSectionId !== null) {
    if (!list.some((p) => p.id === targetSectionId)) return pages;
    const sections = buildSections(list);
    const descendants = sectionDescendantIds(sections, sectionId);
    if (descendants.has(targetSectionId)) return pages;
  }
  const targetParent = targetSectionId ?? undefined;
  let changed = false;
  const next = pages.map((p) => {
    if (!p || p.id !== sectionId) return p;
    if ((p.parent ?? undefined) === targetParent) return p;
    changed = true;
    const copy: Page = { ...p };
    if (targetParent === undefined) delete copy.parent;
    else copy.parent = targetParent;
    return copy;
  });
  return changed ? next : pages;
}

/** Перемещает страницу в раздел (меняет её `parent`), проверяя отсутствие цикла. */
export function movePageToSection(
  pages: Page[],
  pageId: string,
  sectionId: string | null,
): Page[] {
  if (!Array.isArray(pages) || !pageId) return Array.isArray(pages) ? pages : [];
  const list = pages.filter((p): p is Page => !!p);
  const page = list.find((p) => p.id === pageId);
  if (!page) return pages;
  if (sectionId === pageId) return pages;
  if (sectionId !== null) {
    if (!list.some((p) => p.id === sectionId)) return pages;
    const sections = buildSections(list);
    if (sectionDescendantIds(sections, pageId).has(sectionId)) return pages;
  }
  const targetParent = sectionId ?? undefined;
  let changed = false;
  const next = pages.map((p) => {
    if (!p || p.id !== pageId) return p;
    if ((p.parent ?? undefined) === targetParent) return p;
    changed = true;
    const copy: Page = { ...p };
    if (targetParent === undefined) delete copy.parent;
    else copy.parent = targetParent;
    return copy;
  });
  return changed ? next : pages;
}
