import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import { serializeDatabase } from './db';
import { serializeBaseFile } from './db2';
import { parseDbUi, uiToDb, type Db2UiModel } from './db2ui';
import { buildPageVars, substituteVars } from './live';
import { renderPageHtml } from './render';
import { collectDatabases, collectRelatedTables } from './dbLinks';
import {
  baseFilesFromDump,
  findBaseFileContent,
  normalizeBaseName,
  renderBaseEmbedHtml,
  resolveBaseEmbed,
} from './baseEmbed';

function makeDbPage(id: string, title: string, model: Db2UiModel): Page {
  const db = uiToDb(model);
  return {
    id: `pg-${id}`,
    title,
    tags: [],
    blocks: [{ id: `b-${id}`, type: 'db', text: serializeDatabase(db) }],
  };
}

const peopleModel: Db2UiModel = {
  id: 'employees',
  name: 'Люди',
  activeView: 'v1',
  templates: [],
  columns: [
    { id: 'name', name: 'Имя', type: 'text' },
    { id: 'hours', name: 'Часы', type: 'number' },
  ],
  rows: [
    { id: 'p1', cells: { name: 'Анна', hours: 8 } },
    { id: 'p2', cells: { name: 'Борис', hours: 12 } },
  ],
  views: [{ id: 'v1', name: 'Все', type: 'table' }],
};

const tasksModel: Db2UiModel = {
  id: 'tasks',
  name: 'Задачи',
  activeView: 'tv1',
  templates: [],
  columns: [
    { id: 'title', name: 'Задача', type: 'text' },
    { id: 'who', name: 'Кто', type: 'relation', relatedBase: 'Люди' },
    {
      id: 'hours',
      name: 'Часы',
      type: 'lookup',
      relatedBase: 'Люди',
      relationColumn: 'who',
      targetField: 'hours',
      aggregate: 'sum',
    },
  ],
  rows: [{ id: 't1', cells: { title: 'Сделать', who: 'p1, p2' } }],
  views: [{ id: 'tv1', name: 'Все задачи', type: 'table' }],
};

describe('встраивания .base и cross-base lookup', () => {
  const peoplePage = makeDbPage('people', 'Люди', peopleModel);
  const tasksPage = makeDbPage('tasks', 'Задачи', tasksModel);

  it('collectDatabases и collectRelatedTables собирают таблицы всех баз', () => {
    const pages = [peoplePage, tasksPage];
    expect(collectDatabases(pages)).toHaveLength(2);
    const related = collectRelatedTables(pages);
    expect(related['Люди']?.rows).toHaveLength(2);
    expect(related['Задачи']?.rows).toHaveLength(1);
  });

  it('cross-base lookup находит другую базу по имени и считает сумму', () => {
    const pages = [peoplePage, tasksPage];
    const related = collectRelatedTables(pages);
    const model = parseDbUi(tasksPage.blocks[0].text as string, { related });
    expect(model).not.toBeNull();
    expect(model?.rows[0].cells.hours).toBe('20');
    expect(model?.rows[0].cells.who).toBe('p1, p2');
  });

  it('lookup устойчив к регистру и .base в relatedBase', () => {
    const pages = [peoplePage, tasksPage];
    const related = collectRelatedTables(pages);
    const model = parseDbUi(tasksPage.blocks[0].text as string, {
      related: { люди: related['Люди']! },
    });
    expect(model?.rows[0].cells.hours).toBe('20');
  });

  it('normalizeBaseName, findBaseFileContent и baseFilesFromDump', () => {
    const baseText = serializeBaseFile(
      [{ id: 'bv', name: 'Сводка', type: 'table', hidden: ['hours'] }],
      { name: 'Люди' },
    );
    expect(normalizeBaseName(' Люди.base ')).toBe('люди');
    const files = baseFilesFromDump({
      'pages/Заметка.md': '---\ntitle: X\n---\n',
      'bases/Люди.base': baseText,
      'root.base': '{}',
    });
    expect(Object.keys(files).sort()).toEqual(['bases/Люди.base', 'root.base']);
    expect(findBaseFileContent(files, 'люди')).toBe(baseText);
    expect(findBaseFileContent(files, 'Нет')).toBeUndefined();
  });

  it('resolveBaseEmbed и renderBaseEmbedHtml используют .base-файл и выбранное view', () => {
    const baseText = serializeBaseFile(
      [{ id: 'bv', name: 'Сводка', type: 'table', hidden: ['hours'] }],
      { name: 'Люди' },
    );
    const baseFiles = baseFilesFromDump({ 'bases/Люди.base': baseText });
    const embedPage: Page = {
      id: 'pg-embed',
      title: 'Встраивание',
      tags: [],
      blocks: [{ id: 'b-embed', type: 'p', text: '![[Люди.base#Сводка]]' }],
    };
    const pages = [peoplePage, tasksPage, embedPage];
    const resolved = resolveBaseEmbed('![[Люди.base#Сводка]]', { pages, baseFiles });
    expect(resolved?.model.name).toBe('Люди');
    expect(resolved?.view?.name).toBe('Сводка');
    expect(resolved?.baseFile?.format).toBe('itsnotes-base');

    const html = renderPageHtml(embedPage, { pages, baseFiles });
    expect(html).toContain('md-base-embed');
    expect(html).toContain('data-base="Люди"');
    expect(html).toContain('data-view="Сводка"');
    expect(html).toContain('<th>Имя</th>');
    expect(html).not.toContain('<th>Часы</th>');
    expect(html).toContain('Анна');
    expect(html).toContain('Борис');
  });

  it('встраивание без .base-файла берёт view из самой базы, а без view — активное', () => {
    const pages = [peoplePage];
    const html = renderBaseEmbedHtml('![[Люди.base]]', { pages });
    expect(html).toContain('md-base-embed');
    expect(html).toContain('Все');
    expect(html).toContain('<th>Часы</th>');

    const noView = renderPageHtml(
      {
        id: 'pg2',
        title: 'Вставка',
        tags: [],
        blocks: [{ id: 'b2', type: 'p', text: '![[Люди.base#Нет]]' }],
      },
      { pages, baseFiles: {} },
    );
    expect(noView).toContain('не найдено');
    expect(noView).not.toContain('md-base-embed');
  });

  it('отсутствующая база даёт понятную заглушку', () => {
    const html = renderBaseEmbedHtml('![[Нет.base]]', { pages: [peoplePage] });
    expect(html).toContain('md-placeholder');
    expect(html).toContain('база не найдена');
  });
});

describe('переменные $key из контекста страницы', () => {
  it('buildPageVars собирает заголовок, свойства, файл и дату', () => {
    const page: Page = {
      id: 'p1',
      title: 'Проект',
      fileName: 'proekt.md',
      tags: ['работа', 'план'],
      properties: { plan: '42', Owner: 'Аня' },
      blocks: [],
    };
    const vars = buildPageVars(page, new Date(2027, 0, 2, 9, 5));
    expect(vars.title).toBe('Проект');
    expect(vars.id).toBe('p1');
    expect(vars.file).toBe('proekt.md');
    expect(vars.tags).toBe('работа, план');
    expect(vars.plan).toBe('42');
    expect(vars.Owner).toBe('Аня');
    expect(vars.owner).toBe('Аня');
    expect(vars.date).toBe('2027-01-02');
    expect(vars.today).toBe('2027-01-02');
    expect(vars.time).toBe('09:05');
    expect(vars.datetime).toBe('2027-01-02 09:05');
    expect(vars.year).toBe('2027');
  });

  it('substituteVars поддерживает $key и ${key}, оставляет неизвестные', () => {
    expect(substituteVars('$title — ${plan}, $нет, $$', { title: 'Проект', plan: 42 })).toBe(
      'Проект — 42, $нет, $',
    );
  });

  it('renderPageHtml подставляет переменные в metric и логи', () => {
    const page: Page = {
      id: 'p-metric',
      title: "Проект O'Reilly",
      tags: [],
      properties: { plan: '42' },
      blocks: [
        {
          id: 'm1',
          type: 'metric',
          text: '{"title":"План $title: $plan","value":$plan,"unit":"%","history":[1,2,3]}',
        },
        { id: 'l1', type: 'metric', text: '1 $plan\n2 10' },
      ],
    };
    const html = renderPageHtml(page);
    expect(html).toContain("План Проект O'Reilly: 42");
    expect(html).toContain('42 %');
    expect(html).not.toContain('$plan');

    const overridden = renderPageHtml(page, { vars: { plan: '7' } });
    expect(overridden).toContain("План Проект O'Reilly: 7");
    expect(overridden).toContain('7 %');
  });
});
