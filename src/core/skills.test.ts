import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SKILLS,
  fillPlaceholders,
  filterSkills,
  parseSkillMarkdown,
  renderSkill,
  searchSkills,
  serializeSkillMarkdown,
  slugifySkillId,
  uniqueSkillId,
  validateSkill,
  type Skill,
} from './skills';

const BASE: Skill = {
  id: 'my-skill',
  name: 'Имя навыка',
  description: 'Короткое описание',
  instructions: 'Сделай что-то полезное.',
};

describe('parseSkillMarkdown и serializeSkillMarkdown (SKILL.md)', () => {
  it('разбирает простой frontmatter name/description/tags/model и тело-инструкции', () => {
    const md = [
      '---',
      'name: Рецензия',
      'description: "Подробный разбор: структура и ясность"',
      'tags: редактура, анализ',
      'model: gpt-4o-mini',
      'category: Редактура',
      '---',
      '',
      'Проверь текст.',
      'Дай советы.',
      '',
    ].join('\n');
    const skill = parseSkillMarkdown(md);
    expect(skill.id).toBe('recenziya');
    expect(skill.name).toBe('Рецензия');
    expect(skill.description).toBe('Подробный разбор: структура и ясность');
    expect(skill.tags).toEqual(['редактура', 'анализ']);
    expect(skill.model).toBe('gpt-4o-mini');
    expect(skill.category).toBe('Редактура');
    expect(skill.instructions).toBe('Проверь текст.\nДай советы.');
  });

  it('поддерживает BOM, CRLF, кавычки, список в скобках, allowedTools и явный id', () => {
    const md =
      '\uFEFF---\r\n' +
      'name: "Мой навык"\r\n' +
      "description: 'Простой'\r\n" +
      'id: custom-id\r\n' +
      'tags: [ "a, b", c ]\r\n' +
      'allowedTools: read_pages, search_notes\r\n' +
      '---\r\n\r\n' +
      'Тело\r\nвторая строка\r\n';
    const skill = parseSkillMarkdown(md);
    expect(skill.id).toBe('custom-id');
    expect(skill.name).toBe('Мой навык');
    expect(skill.description).toBe('Простой');
    expect(skill.tags).toEqual(['a, b', 'c']);
    expect(skill.allowedTools).toEqual(['read_pages', 'search_notes']);
    expect(skill.instructions).toBe('Тело\nвторая строка');
    expect(skill.model).toBeUndefined();
    expect(skill.category).toBeUndefined();
  });

  it('пустые необязательные поля не попадают в объект, тело может быть пустым', () => {
    const skill = parseSkillMarkdown('---\nname: Пустой\n---\n');
    expect(skill).toEqual({
      id: 'pustoy',
      name: 'Пустой',
      description: '',
      instructions: '',
    });
  });

  it('сообщает об ошибках формата и отсутствии name', () => {
    expect(() => parseSkillMarkdown('просто текст')).toThrow(/frontmatter/);
    expect(() => parseSkillMarkdown('---\nname: X\ndescription: Y')).toThrow(/Не закрыт/);
    expect(() => parseSkillMarkdown('---\ndescription: Y\n---\nТело')).toThrow(/name/);
    expect(() => parseSkillMarkdown('')).toThrow(/frontmatter/);
  });

  it('сериализует и полностью восстанавливает навык (roundtrip)', () => {
    const full: Skill = {
      id: 'custom-review',
      name: 'Рецензия: строгая',
      description: 'Разбор [текста], "цитаты" и двоеточие: важно',
      instructions: 'Первая строка.\n\nВторая строка {{selection}}',
      tags: ['a, b', 'c'],
      allowedTools: ['read_pages', 'search_notes'],
      model: 'gpt-4o-mini',
      category: 'Анализ',
    };
    const md = serializeSkillMarkdown(full);
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('name: "Рецензия: строгая"');
    expect(md).toContain('tags: "a, b", c');
    expect(md).toContain('allowedTools: read_pages, search_notes');
    expect(md.endsWith('\n')).toBe(true);
    expect(parseSkillMarkdown(md)).toEqual(full);
  });

  it('не пишет id, совпадающий со slug от name, и не добавляет пустые списки', () => {
    const skill: Skill = {
      id: slugifySkillId('Переписать проще'),
      name: 'Переписать проще',
      description: 'Проще',
      instructions: 'Текст',
      tags: [],
    };
    const md = serializeSkillMarkdown(skill);
    expect(md).not.toContain('\nid:');
    expect(md).not.toContain('tags:');
    expect(md).not.toContain('allowedTools:');
    expect(parseSkillMarkdown(md)).toEqual({
      id: slugifySkillId('Переписать проще'),
      name: 'Переписать проще',
      description: 'Проще',
      instructions: 'Текст',
    });
  });

  it('встроенные навыки сериализуются и разбираются без потерь', () => {
    for (const skill of BUILTIN_SKILLS) {
      expect(parseSkillMarkdown(serializeSkillMarkdown(skill))).toEqual(skill);
    }
  });
});

describe('встроенные навыки', () => {
  it('содержит пять навыков с уникальными id и проходит валидацию', () => {
    expect(BUILTIN_SKILLS.map((s) => s.id)).toEqual([
      'review',
      'simplify',
      'meeting-notes',
      'checklist',
      'compare-pages',
    ]);
    expect(BUILTIN_SKILLS.map((s) => s.name)).toEqual([
      'Рецензия',
      'Переписать проще',
      'Конспект встречи',
      'Чек-лист',
      'Сравнение страниц',
    ]);
    const ids = new Set<string>();
    for (const skill of BUILTIN_SKILLS) {
      expect(ids.has(skill.id)).toBe(false);
      ids.add(skill.id);
      expect(validateSkill(skill).ok).toBe(true);
      expect(skill.instructions.length).toBeGreaterThan(20);
    }
  });

  it('использует плейсхолдеры selection/page/query по назначению', () => {
    const byId = Object.fromEntries(BUILTIN_SKILLS.map((s) => [s.id, s]));
    expect(byId.review.instructions).toContain('{{selection}}');
    expect(byId.simplify.instructions).toContain('{{selection}}');
    expect(byId['meeting-notes'].instructions).toContain('{{page}}');
    expect(byId.checklist.instructions).toContain('{{query}}');
    expect(byId.checklist.instructions).toContain('{{selection}}');
    expect(byId['compare-pages'].instructions).toContain('{{page}}');
    expect(byId['compare-pages'].instructions).toContain('{{query}}');
  });
});

describe('поиск и фильтр навыков', () => {
  it('filterSkills фильтрует по тегу и категории без учёта регистра', () => {
    expect(filterSkills(BUILTIN_SKILLS, { tag: 'Анализ' }).map((s) => s.id)).toEqual([
      'review',
      'compare-pages',
    ]);
    // filterSkills сохраняет исходный порядок массива.
    expect(filterSkills(BUILTIN_SKILLS, { category: 'редактура' }).map((s) => s.id)).toEqual([
      'review',
      'simplify',
    ]);
    expect(filterSkills(BUILTIN_SKILLS, { tag: 'нет-такого' })).toEqual([]);
    expect(filterSkills(BUILTIN_SKILLS, {})).toHaveLength(5);
  });

  it('searchSkills находит по имени, описанию и тегам и сортирует по релевантности', () => {
    expect(searchSkills(BUILTIN_SKILLS, 'конспект')[0].id).toBe('meeting-notes');
    expect(searchSkills(BUILTIN_SKILLS, 'сравнение страниц')[0].id).toBe('compare-pages');
    expect(searchSkills(BUILTIN_SKILLS, 'редактура').map((s) => s.id)).toEqual([
      'simplify',
      'review',
    ]);
    expect(searchSkills(BUILTIN_SKILLS, 'редактура', { limit: 1 }).map((s) => s.id)).toEqual([
      'simplify',
    ]);
    expect(searchSkills(BUILTIN_SKILLS, 'сравнение', { tag: 'анализ' }).map((s) => s.id)).toEqual([
      'compare-pages',
    ]);
  });

  it('пустой запрос возвращает отфильтрованные навыки, неизвестный — пусто', () => {
    const all = searchSkills(BUILTIN_SKILLS, '   ');
    expect(all).toHaveLength(5);
    const names = all.map((s) => s.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'ru')));
    expect(searchSkills(BUILTIN_SKILLS, 'несуществующее')).toEqual([]);
    expect(searchSkills(BUILTIN_SKILLS, 'редактура', { limit: 0 })).toEqual([]);
    // Для каждого слова запроса должно найтись совпадение (AND).
    expect(searchSkills(BUILTIN_SKILLS, 'конспект несуществующее')).toEqual([]);
  });
});

describe('плейсхолдеры {{selection}} / {{page}} / {{query}}', () => {
  it('подставляет значения, отсутствующие заменяет пустой строкой, чужие не трогает', () => {
    const tpl = 'Выделено: {{selection}}. Страница: {{ page }}. Запрос: {{QUERY}}. Чужое: {{other}}.';
    expect(fillPlaceholders(tpl, { selection: 'текст', query: 'найди' })).toBe(
      'Выделено: текст. Страница: . Запрос: найди. Чужое: {{other}}.',
    );
  });

  it('не подставляет рекурсивно и безопасно обрабатывает пустой шаблон', () => {
    expect(fillPlaceholders('{{selection}}', { selection: '{{query}}' })).toBe('{{query}}');
    expect(fillPlaceholders('', { selection: 'x' })).toBe('');
    expect(fillPlaceholders('без плейсхолдеров', { page: 'p' })).toBe('без плейсхолдеров');
  });

  it('renderSkill заполняет инструкции встроенного навыка', () => {
    const review = BUILTIN_SKILLS[0];
    const rendered = renderSkill(review, { selection: 'Мой черновик' });
    expect(rendered).toContain('Мой черновик');
    expect(rendered).not.toContain('{{selection}}');
    expect(renderSkill(review)).not.toContain('{{selection}}');
  });
});

describe('validateSkill и уникальность id', () => {
  it('корректный навык проходит проверку, дубликат id (без учёта регистра) — нет', () => {
    expect(validateSkill(BASE)).toEqual({ ok: true, errors: [] });
    expect(validateSkill(BASE, ['other', 'my-skill']).ok).toBe(false);
    const dup = validateSkill(BASE, ['MY-SKILL']);
    expect(dup.ok).toBe(false);
    expect(dup.errors.some((e) => e.includes('уже занят'))).toBe(true);
  });

  it('перечисляет все ошибки невалидного навыка', () => {
    const bad = {
      id: 'Bad ID',
      name: '',
      description: '   ',
      instructions: '',
      tags: ['ok', ' '],
      allowedTools: [''],
      model: ' ',
      category: '',
    } as unknown as Skill;
    const res = validateSkill(bad);
    expect(res.ok).toBe(false);
    expect(res.errors).toHaveLength(8);
    expect(res.errors.some((e) => e.includes('id'))).toBe(true);
    expect(res.errors.some((e) => e.includes('name'))).toBe(true);
    expect(res.errors.some((e) => e.includes('description'))).toBe(true);
    expect(res.errors.some((e) => e.includes('instructions'))).toBe(true);
    expect(res.errors.some((e) => e.includes('tags'))).toBe(true);
    expect(res.errors.some((e) => e.includes('allowedTools'))).toBe(true);
    expect(res.errors.some((e) => e.includes('model'))).toBe(true);
    expect(res.errors.some((e) => e.includes('category'))).toBe(true);
  });

  it('slugifySkillId транслитерирует кириллицу и чистит лишние дефисы', () => {
    expect(slugifySkillId('Рецензия')).toBe('recenziya');
    expect(slugifySkillId('Переписать проще')).toBe('perepisat-prosche');
    expect(slugifySkillId('Чек-лист №1')).toBe('chek-list-1');
    expect(slugifySkillId('  Hello, World!  ')).toBe('hello-world');
    expect(slugifySkillId('')).toBe('skill');
  });

  it('uniqueSkillId добавляет числовой суффикс к занятому id', () => {
    expect(uniqueSkillId('review', [])).toBe('review');
    expect(uniqueSkillId('review', ['review'])).toBe('review-2');
    expect(uniqueSkillId('review', ['review', 'review-2'])).toBe('review-3');
    expect(uniqueSkillId('review', ['REVIEW'])).toBe('review-2');
    expect(uniqueSkillId('Рецензия', ['recenziya'])).toBe('recenziya-2');
    expect(uniqueSkillId('', [])).toBe('skill');
  });
});
