import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './templates';
import {
  BUILTIN_GALLERY,
  GALLERY_CATEGORIES,
  GALLERY_SCHEMA_VERSION,
  availableBuiltinTemplates,
  exportCatalog,
  filterByCategory,
  filterByTag,
  importCatalog,
  mergeCatalogs,
  normalizeGalleryTemplate,
  parseCatalog,
  searchTemplates,
  type GalleryTemplate,
} from './templateGallery';

function tpl(id: string, name: string, category: string, tags: string[], templateId = id): GalleryTemplate {
  return { id, name, description: `${name} — описание`, category, tags, templateId };
}

describe('templateGallery: встроенный каталог', () => {
  it('встроенные записи уникальны и ссылаются на существующие шаблоны', () => {
    const ids = new Set(BUILTIN_GALLERY.map((t) => t.id));
    expect(ids.size).toBe(BUILTIN_GALLERY.length);
    expect(BUILTIN_GALLERY.length).toBeGreaterThanOrEqual(6);
    const templateIds = new Set(TEMPLATES.map((t) => t.id));
    for (const entry of BUILTIN_GALLERY) {
      expect(entry.name.trim().length).toBeGreaterThan(0);
      expect(entry.description.trim().length).toBeGreaterThan(0);
      expect(entry.category.trim().length).toBeGreaterThan(0);
      expect(entry.tags.length).toBeGreaterThan(0);
      expect(entry.builtin).toBe(true);
      expect(templateIds.has(entry.templateId)).toBe(true);
    }
    expect(availableBuiltinTemplates().length).toBe(BUILTIN_GALLERY.length);
  });

  it('GALLERY_CATEGORIES не содержит дублей и покрывает все встроенные категории', () => {
    const categories = [...GALLERY_CATEGORIES];
    expect(categories.length).toBeGreaterThan(0);
    expect(new Set(categories).size).toBe(categories.length);
    expect(categories).toContain('Другое');
    for (const entry of BUILTIN_GALLERY) {
      expect(categories).toContain(entry.category);
    }
  });
});

describe('templateGallery: поиск и фильтры', () => {
  const catalog: GalleryTemplate[] = [
    tpl('meeting', 'Встреча', 'Работа', ['встречи', 'команда']),
    tpl('notes', 'Конспект', 'Учёба', ['учёба', 'конспект']),
    tpl('project', 'План проекта', 'Работа', ['проекты', 'планирование']),
  ];

  it('searchTemplates ищет по названию, описанию, категории и тегам', () => {
    expect(searchTemplates(catalog, 'встреча').map((t) => t.id)).toEqual(['meeting']);
    expect(searchTemplates(catalog, 'КОНСПЕКТ').map((t) => t.id)).toEqual(['notes']);
    expect(searchTemplates(catalog, 'планирование').map((t) => t.id)).toEqual(['project']);
    expect(searchTemplates(catalog, 'работа').map((t) => t.id)).toEqual(['meeting', 'project']);
    // Все слова запроса должны найтись в одной записи.
    expect(searchTemplates(catalog, 'план проекта').map((t) => t.id)).toEqual(['project']);
    expect(searchTemplates(catalog, '')).toEqual(catalog);
    expect(searchTemplates(catalog, 'нет такого')).toEqual([]);
    // Пустые пробелы и поиск по описанию.
    expect(searchTemplates(catalog, '   ')).toEqual(catalog);
    expect(searchTemplates(catalog, 'описание').length).toBe(catalog.length);
    expect(searchTemplates(null as unknown as GalleryTemplate[], 'план')).toEqual([]);
  });

  it('filterByCategory и filterByTag нечувствительны к регистру', () => {
    expect(filterByCategory(catalog, 'Работа').map((t) => t.id)).toEqual(['meeting', 'project']);
    expect(filterByCategory(catalog, 'работа').map((t) => t.id)).toEqual(['meeting', 'project']);
    expect(filterByCategory(catalog, '')).toEqual(catalog);
    expect(filterByCategory(catalog, 'Все')).toEqual(catalog);
    expect(filterByCategory(catalog, 'all')).toEqual(catalog);
    expect(filterByCategory(catalog, 'Нет')).toEqual([]);
    expect(filterByTag(catalog, '#команда').map((t) => t.id)).toEqual(['meeting']);
    expect(filterByTag(catalog, 'ПРОЕКТЫ').map((t) => t.id)).toEqual(['project']);
    expect(filterByTag(catalog, '')).toEqual(catalog);
    expect(filterByTag(catalog, 'нет-тега')).toEqual([]);
    expect(filterByCategory(null as unknown as GalleryTemplate[], 'Работа')).toEqual([]);
    expect(filterByTag(null as unknown as GalleryTemplate[], 'x')).toEqual([]);
  });
});

describe('templateGallery: нормализация и валидация', () => {
  it('normalizeGalleryTemplate чистит строки, теги и id', () => {
    const result = normalizeGalleryTemplate({
      id: '  My Template!! ',
      name: '  Мой   шаблон ',
      description: '  Описание   в  несколько   слов ',
      category: '  Работа ',
      tags: [' Работа ', 'работа', 'Учёба'],
      templateId: ' meeting ',
    });
    expect(result).toEqual({
      id: 'my-template',
      name: 'Мой шаблон',
      description: 'Описание в несколько слов',
      category: 'Работа',
      tags: ['работа', 'учёба'],
      templateId: 'meeting',
    });
  });

  it('normalizeGalleryTemplate подставляет id из названия и категорию по умолчанию', () => {
    const result = normalizeGalleryTemplate({ name: 'План на неделю', templateId: 'checklist' });
    expect(result).not.toBeNull();
    expect(result!.id).toBe('план-на-неделю');
    expect(result!.category).toBe('Другое');
    expect(result!.tags).toEqual([]);
    // Строковые теги через запятую.
    expect(normalizeGalleryTemplate({ name: 'X', templateId: 't', tags: 'A, b; a' })!.tags).toEqual(['a', 'b']);
  });

  it('normalizeGalleryTemplate отбрасывает невалидные записи', () => {
    expect(normalizeGalleryTemplate(null)).toBeNull();
    expect(normalizeGalleryTemplate([])).toBeNull();
    expect(normalizeGalleryTemplate({ name: 'Без templateId' })).toBeNull();
    expect(normalizeGalleryTemplate({ name: '', templateId: 't' })).toBeNull();
    expect(normalizeGalleryTemplate({ id: '!', templateId: 't' })).toBeNull();
    expect(normalizeGalleryTemplate('строка')).toBeNull();
    expect(normalizeGalleryTemplate({ name: '   ', templateId: 't' })).toBeNull();
  });

  it('normalizeGalleryTemplate берёт title/hint/template как запасные поля и сохраняет builtin', () => {
    const result = normalizeGalleryTemplate({
      title: '  Чек-лист  ',
      hint: '  Короткое   описание ',
      template: ' checklist ',
      builtin: true,
    });
    expect(result).toEqual({
      id: 'чек-лист',
      name: 'Чек-лист',
      description: 'Короткое описание',
      category: 'Другое',
      tags: [],
      templateId: 'checklist',
      builtin: true,
    });
    // builtin: true сохраняется только для логического true.
    expect(normalizeGalleryTemplate({ name: 'X', templateId: 't', builtin: 1 })).not.toHaveProperty('builtin');
  });
});

describe('templateGallery: экспорт и импорт JSON', () => {
  const catalog: GalleryTemplate[] = [
    tpl('meeting', 'Встреча', 'Работа', ['встречи', 'команда']),
    tpl('notes', 'Конспект', 'Учёба', ['учёба']),
  ];

  it('exportCatalog и importCatalog сохраняют каталог', () => {
    const json = exportCatalog(catalog);
    const parsed = JSON.parse(json);
    expect(parsed.version).toBe(GALLERY_SCHEMA_VERSION);
    expect(parsed.templates.length).toBe(2);
    expect(importCatalog(json)).toEqual(catalog);
  });

  it('parseCatalog принимает массив и конверт, сообщает об ошибках', () => {
    const fromArray = parseCatalog(JSON.stringify([{ name: 'X', templateId: 'notes' }]));
    expect(fromArray.ok).toBe(true);
    expect(fromArray.templates.length).toBe(1);
    expect(fromArray.errors).toEqual([]);

    const bad = parseCatalog('{битый');
    expect(bad.ok).toBe(false);
    expect(bad.templates).toEqual([]);
    expect(bad.errors.length).toBeGreaterThan(0);

    expect(parseCatalog('').ok).toBe(false);
    expect(parseCatalog('   ').ok).toBe(false);
    expect(parseCatalog(JSON.stringify({ version: 999, templates: [] })).templates).toEqual([]);
    expect(parseCatalog(JSON.stringify({ version: 999, templates: [] })).errors[0]).toContain('Версия');
    expect(parseCatalog(JSON.stringify({ foo: 1 })).ok).toBe(false);
    expect(parseCatalog('null').ok).toBe(false);
    expect(parseCatalog('42').ok).toBe(false);
    expect(parseCatalog('"строка"').ok).toBe(false);
    expect(importCatalog('{битый')).toEqual([]);
    expect(parseCatalog(null as unknown as string).ok).toBe(false);
  });

  it('parseCatalog отбрасывает невалидные и дублирующиеся записи с пояснением', () => {
    const json = JSON.stringify({
      version: 1,
      templates: [
        { id: 'a', name: 'A', templateId: 'meeting' },
        { id: 'a', name: 'Дубль A', templateId: 'meeting' },
        { name: '', templateId: 'notes' },
        { id: 'b', name: 'B', templateId: 'notes' },
      ],
    });
    const res = parseCatalog(json);
    expect(res.templates.map((t) => t.id)).toEqual(['a', 'b']);
    expect(res.errors.length).toBe(2);
    expect(res.errors[0]).toContain('дубль');
    expect(res.errors[1]).toContain('Запись 3');
    expect(res.ok).toBe(true);
  });

  it('parseCatalog при полностью невалидном списке возвращает ok=false', () => {
    const res = parseCatalog(JSON.stringify([{ name: '', templateId: 'x' }, null]));
    expect(res.templates).toEqual([]);
    expect(res.errors.length).toBe(2);
    expect(res.ok).toBe(false);
  });

  it('exportCatalog пропускает невалидные записи и сохраняет builtin', () => {
    const dirty = [
      { name: '', templateId: 'x' },
      BUILTIN_GALLERY[0],
      { name: 'Свой', templateId: 'notes', tags: 'A, a, B', category: 'Работа' },
    ] as unknown as GalleryTemplate[];
    const json = exportCatalog(dirty);
    const parsed = JSON.parse(json);
    expect(parsed.version).toBe(GALLERY_SCHEMA_VERSION);
    expect(parsed.templates.map((t: GalleryTemplate) => t.name)).toEqual(['Встреча', 'Свой']);
    expect(parsed.templates[0].builtin).toBe(true);
    expect(parsed.templates[1].tags).toEqual(['a', 'b']);
    expect(importCatalog(json).length).toBe(2);
  });
});

describe('templateGallery: слияние каталогов', () => {
  it('mergeCatalogs объединяет без дублей id, локальные записи приоритетнее', () => {
    const local: GalleryTemplate[] = [tpl('meeting', 'Встреча (локально)', 'Работа', ['свои'])];
    const imported: GalleryTemplate[] = [
      tpl('meeting', 'Встреча (импорт)', 'Работа', ['встречи']),
      tpl('notes', 'Конспект', 'Учёба', ['учёба']),
    ];
    const merged = mergeCatalogs(local, imported);
    expect(merged.map((t) => t.id)).toEqual(['meeting', 'notes']);
    expect(merged[0].name).toBe('Встреча (локально)');
    expect(merged[1].name).toBe('Конспект');
    // Повторное слияние с самим собой не добавляет дублей.
    expect(mergeCatalogs(merged, merged).length).toBe(2);
  });

  it('mergeCatalogs нормализует записи и устойчив к пустым входам', () => {
    const dirtyLocal = [{ ...tpl('x', '  X  ', 'Работа', [' A ', 'a']), id: ' X ' }] as GalleryTemplate[];
    const rawImported = [{ name: 'Y', templateId: 'notes' }] as unknown as GalleryTemplate[];
    const merged = mergeCatalogs(dirtyLocal, rawImported);
    expect(merged.map((t) => t.id)).toEqual(['x', 'y']);
    expect(merged[0].name).toBe('X');
    expect(merged[0].tags).toEqual(['a']);
    expect(mergeCatalogs([], [])).toEqual([]);
  });

  it('mergeCatalogs убирает дубли внутри одного каталога, пропускает битые и сохраняет builtin', () => {
    const local = [
      { ...BUILTIN_GALLERY[0] },
      { ...BUILTIN_GALLERY[0], name: 'Дубль' },
      { name: '', templateId: 'bad' },
    ] as unknown as GalleryTemplate[];
    const imported = [
      { ...tpl('notes', 'Конспект', 'Учёба', ['учёба']) },
      { ...tpl('notes', 'Конспект 2', 'Учёба', ['учёба']) },
    ];
    const merged = mergeCatalogs(local, imported);
    expect(merged.map((t) => t.id)).toEqual(['meeting', 'notes']);
    expect(merged[0].builtin).toBe(true);
    expect(merged[0].name).toBe('Встреча');
    expect(merged[1].name).toBe('Конспект');
  });
});
