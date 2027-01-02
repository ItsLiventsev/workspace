import { describe, expect, it } from 'vitest';
import {
  ROOT_SECTION,
  buildSections,
  defaultTemplateForTitle,
  filterPagesBySection,
  movePageToSection,
  moveSection,
  renameSection,
  rootSections,
  sectionDescendantIds,
  sectionTemplate,
  setSectionTemplate,
  templateForNewPage,
  type SectionTemplateMap,
} from './sections';
import type { Page } from './types';

function page(id: string, title: string, parent?: string): Page {
  return {
    id,
    title,
    tags: [],
    blocks: [{ id: `b-${id}`, type: 'p', text: '' }],
    ...(parent ? { parent } : {}),
  };
}

const PAGES: Page[] = [
  page('a', 'Работа'),
  page('b', 'Встречи команды', 'a'),
  page('c', 'Итоги встречи', 'b'),
  page('d', 'Личное'),
  page('e', 'Учёба', 'missing-parent'),
];

describe('sections: построение дерева', () => {
  it('buildSections строит разделы с parent/children и порядком родитель-потомок', () => {
    const sections = buildSections(PAGES);
    expect(sections.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    const a = sections.find((s) => s.id === 'a')!;
    expect(a.title).toBe('Работа');
    expect(a.parent).toBeNull();
    expect(a.children).toEqual(['b']);
    expect(a.pageId).toBe('a');
    expect(sections.find((s) => s.id === 'b')!.children).toEqual(['c']);
    // Ссылка на отсутствующий родитель → раздел становится корневым.
    expect(sections.find((s) => s.id === 'e')!.parent).toBeNull();
  });

  it('rootSections возвращает только корневые разделы', () => {
    const sections = buildSections(PAGES);
    expect(rootSections(sections).map((s) => s.id)).toEqual(['a', 'd', 'e']);
    expect(rootSections([])).toEqual([]);
  });

  it('buildSections устойчив к пустому входу и дублям id', () => {
    expect(buildSections([])).toEqual([]);
    const sections = buildSections([page('x', 'X'), page('x', 'Дубль')]);
    expect(sections.length).toBe(1);
    expect(sections[0].title).toBe('X');
  });

  it('buildSections не теряет разделы при самоссылке и цикле parent', () => {
    const self = buildSections([page('a', 'A', 'a')]);
    expect(self.length).toBe(1);
    expect(self[0].parent).toBeNull();
    const cyclic = buildSections([page('b', 'B', 'c'), page('c', 'C', 'b')]);
    expect(cyclic.map((s) => s.id).sort()).toEqual(['b', 'c']);
    expect([...sectionDescendantIds(cyclic, 'b')].sort()).toEqual(['b', 'c']);
    expect([...sectionDescendantIds(cyclic, 'c')].sort()).toEqual(['b', 'c']);
  });

  it('sectionDescendantIds собирает раздел и всех потомков', () => {
    const sections = buildSections(PAGES);
    expect([...sectionDescendantIds(sections, 'a')].sort()).toEqual(['a', 'b', 'c']);
    expect([...sectionDescendantIds(sections, 'b')].sort()).toEqual(['b', 'c']);
    expect([...sectionDescendantIds(sections, 'd')]).toEqual(['d']);
    expect(sectionDescendantIds(sections, 'нет').size).toBe(0);
  });
});

describe('sections: фильтрация страниц', () => {
  it('filterPagesBySection включает потомков', () => {
    expect(filterPagesBySection(PAGES, 'a').map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(filterPagesBySection(PAGES, 'b').map((p) => p.id)).toEqual(['b', 'c']);
    expect(filterPagesBySection(PAGES, 'd').map((p) => p.id)).toEqual(['d']);
  });

  it('корень/null отдают все страницы, неизвестный раздел — пустой список', () => {
    expect(filterPagesBySection(PAGES, ROOT_SECTION).length).toBe(PAGES.length);
    expect(filterPagesBySection(PAGES, null).length).toBe(PAGES.length);
    expect(filterPagesBySection(PAGES, undefined).length).toBe(PAGES.length);
    expect(filterPagesBySection(PAGES, 'нет')).toEqual([]);
    expect(filterPagesBySection([], 'a')).toEqual([]);
  });
});

describe('sections: шаблоны разделов', () => {
  it('setSectionTemplate не мутирует исходную карту и умеет удалять назначение', () => {
    const base: SectionTemplateMap = { a: 'meeting' };
    const next = setSectionTemplate(base, 'b', 'notes');
    expect(next).toEqual({ a: 'meeting', b: 'notes' });
    expect(base).toEqual({ a: 'meeting' });
    expect(setSectionTemplate(next, 'b', null)).toEqual({ a: 'meeting' });
    expect(setSectionTemplate(next, '', 'x')).toEqual(next);
  });

  it('sectionTemplate берёт явное назначение, иначе эвристику по заголовку и родителю', () => {
    const map: SectionTemplateMap = { d: 'diary' };
    expect(sectionTemplate('d', map, PAGES)).toBe('diary');
    expect(sectionTemplate('c', undefined, PAGES)).toBe('meeting'); // сам «Итоги встречи»
    expect(sectionTemplate('c', { c: 'retro' }, PAGES)).toBe('retro');
    // У раздела «Личное» явной эвристики нет → null.
    expect(sectionTemplate('d', undefined, PAGES)).toBeNull();
    expect(sectionTemplate('unknown', undefined, PAGES)).toBeNull();
    expect(sectionTemplate(ROOT_SECTION, map, PAGES)).toBeNull();
  });

  it('эвристика по заголовку наследуется от родительского раздела', () => {
    const pages: Page[] = [page('work', 'Работа'), page('sub', 'Разное', 'work')];
    // «Работа» без ключевого слова → null; добавим раздел с «Проекты».
    expect(sectionTemplate('sub', undefined, pages)).toBeNull();
    const withProject: Page[] = [page('p', 'Проекты команды'), page('s', 'Разное', 'p')];
    expect(sectionTemplate('s', undefined, withProject)).toBe('project');
    // Явное назначение родителя тоже наследуется.
    expect(sectionTemplate('sub', { work: 'diary' }, pages)).toBe('diary');
  });

  it('sectionTemplate ищет явное назначение и для раздела вне pages', () => {
    expect(sectionTemplate('unknown', { unknown: 'notes' }, PAGES)).toBe('notes');
    expect(sectionTemplate('unknown', {}, PAGES)).toBeNull();
    expect(sectionTemplate(null, { a: 'notes' }, PAGES)).toBeNull();
    expect(sectionTemplate(undefined, { a: 'notes' }, PAGES)).toBeNull();
    // Идентификатор раздела не считается заголовком для эвристики.
    const idLike = [page('встречи', 'Без ключевых слов')];
    expect(sectionTemplate('встречи', undefined, idLike)).toBeNull();
  });

  it('defaultTemplateForTitle и templateForNewPage', () => {
    expect(defaultTemplateForTitle('Чек-лист недели')).toBe('checklist');
    expect(defaultTemplateForTitle('Конспект лекции')).toBe('notes');
    expect(defaultTemplateForTitle('Проект запуска')).toBe('project');
    expect(defaultTemplateForTitle('Ретро спринта')).toBe('retro');
    expect(defaultTemplateForTitle('Дневник наблюдений')).toBe('diary');
    expect(defaultTemplateForTitle('')).toBeNull();
    expect(defaultTemplateForTitle('Просто заметка')).toBeNull();
    expect(templateForNewPage('a', { a: 'project' }, PAGES)).toBe('project');
  });
});

describe('sections: переименование и перемещение', () => {
  it('renameSection меняет только заголовок и сохраняет все страницы', () => {
    const next = renameSection(PAGES, 'a', '  Работа и карьера  ');
    expect(next).not.toBe(PAGES);
    expect(next.find((p) => p.id === 'a')!.title).toBe('Работа и карьера');
    expect(next.map((p) => p.id)).toEqual(PAGES.map((p) => p.id));
    expect(PAGES[0].title).toBe('Работа');
    // Пустой заголовок и неизвестный раздел — без изменений.
    expect(renameSection(PAGES, 'a', '   ')).toBe(PAGES);
    expect(renameSection(PAGES, 'нет', 'X')).toBe(PAGES);
  });

  it('renameSection сохраняет поля страницы и не трогает остальные объекты', () => {
    const rich: Page = {
      ...page('r', 'Старое', 'parent-r'),
      tags: ['тег'],
      pinned: true,
      blocks: [{ id: 'br', type: 'p', text: 'текст' }],
    };
    const other = page('o', 'Другое');
    const next = renameSection([rich, other], 'r', 'Новое');
    expect(next.length).toBe(2);
    expect(next[0]).toMatchObject({
      id: 'r',
      title: 'Новое',
      parent: 'parent-r',
      tags: ['тег'],
      pinned: true,
      blocks: [{ id: 'br', type: 'p', text: 'текст' }],
    });
    expect(next[1]).toBe(other);
    expect(rich.title).toBe('Старое');
    // Переименование в тот же заголовок — исходный массив.
    const arr = [rich];
    expect(renameSection(arr, 'r', 'Старое')).toBe(arr);
  });

  it('moveSection меняет parent и сохраняет страницы', () => {
    const next = moveSection(PAGES, 'd', 'a');
    expect(next.find((p) => p.id === 'd')!.parent).toBe('a');
    expect(next.length).toBe(PAGES.length);
    expect([...sectionDescendantIds(buildSections(next), 'a')].sort()).toEqual(['a', 'b', 'c', 'd']);
    // Возврат в корень.
    const back = moveSection(next, 'd', null);
    expect(back.find((p) => p.id === 'd')!.parent).toBeUndefined();
    // Остальные страницы сохраняют идентичность и содержимое.
    expect(next.find((p) => p.id === 'a')).toBe(PAGES[0]);
    expect(next.find((p) => p.id === 'c')).toBe(PAGES[2]);
    expect(back.length).toBe(PAGES.length);
  });

  it('moveSection отклоняет цикл (в себя и в потомка) и неизвестные разделы', () => {
    expect(moveSection(PAGES, 'a', 'a')).toBe(PAGES);
    expect(moveSection(PAGES, 'a', 'c')).toBe(PAGES);
    expect(moveSection(PAGES, 'a', 'b')).toBe(PAGES);
    expect(moveSection(PAGES, 'нет', 'a')).toBe(PAGES);
    expect(moveSection(PAGES, 'd', 'нет')).toBe(PAGES);
  });

  it('moveSection: перемещение без фактических изменений возвращает исходный массив', () => {
    expect(moveSection(PAGES, 'd', null)).toBe(PAGES);
    const moved = moveSection(PAGES, 'd', 'a');
    expect(moveSection(moved, 'd', 'a')).toBe(moved);
  });

  it('movePageToSection перемещает страницу и не допускает цикл', () => {
    const next = movePageToSection(PAGES, 'd', 'b');
    expect(next.find((p) => p.id === 'd')!.parent).toBe('b');
    expect(movePageToSection(PAGES, 'a', 'c')).toBe(PAGES);
    expect(movePageToSection(PAGES, 'a', 'b')).toBe(PAGES);
    expect(movePageToSection(PAGES, 'a', 'a')).toBe(PAGES);
    expect(movePageToSection(PAGES, 'нет', 'a')).toBe(PAGES);
    expect(movePageToSection(PAGES, 'd', 'нет')).toBe(PAGES);
    expect(movePageToSection(PAGES, 'd', 'd')).toBe(PAGES);
    const root = movePageToSection(next, 'd', null);
    expect(root.find((p) => p.id === 'd')!.parent).toBeUndefined();
    // Все страницы на месте, порядок не меняется.
    expect(next.map((p) => p.id)).toEqual(PAGES.map((p) => p.id));
    expect(root.map((p) => p.id)).toEqual(PAGES.map((p) => p.id));
    // Повторное перемещение в тот же раздел — без изменений.
    expect(movePageToSection(next, 'd', 'b')).toBe(next);
  });
});
