import { describe, expect, it } from 'vitest';
import {
  applyGlobalReplace,
  compileGlobalReplace,
  escapeReplacement,
  getGlobalReplaceError,
  parseReplaceQuery,
  previewGlobalReplace,
} from './globalReplace';
import type { Page } from './types';

const mk = (
  id: string,
  title: string,
  texts: string[],
  properties?: Record<string, string>,
): Page => ({
  id,
  title,
  tags: [],
  blocks: texts.map((text, i) => ({ id: `${id}-b${i}`, type: 'p', text })),
  ...(properties ? { properties } : {}),
});

const pages: Page[] = [
  mk('p1', 'Рецепт пирога', ['мука, масло, яблоки', 'Мука высшего сорта'], {
    category: 'Кухня',
    note: 'нужна мука',
  }),
  mk('p2', 'Поездка', ['поезд на море', 'мука закончилась'], { category: 'Отпуск' }),
  mk('p3', 'Пустая', ['ничего']),
];

describe('parseReplaceQuery: разбор запроса и флагов', () => {
  it('обычный текст остаётся запросом, опции берутся из base', () => {
    const parsed = parseReplaceQuery('мука', { wholeWord: true });
    expect(parsed.query).toBe('мука');
    expect(parsed.options).toEqual({ wholeWord: true });
  });

  it('распознаёт компактную запись /шаблон/flags', () => {
    const parsed = parseReplaceQuery('/мук[аи]/rwc');
    expect(parsed.query).toBe('мук[аи]');
    expect(parsed.options.regex).toBe(true);
    expect(parsed.options.wholeWord).toBe(true);
    expect(parsed.options.caseSensitive).toBe(true);
  });

  it('не считает слэш в середине строки компактной записью', () => {
    const parsed = parseReplaceQuery('a/b', { caseSensitive: true });
    expect(parsed.query).toBe('a/b');
    expect(parsed.options.caseSensitive).toBe(true);
  });
});

describe('compileGlobalReplace: компиляция и ошибки', () => {
  it('компилирует корректный запрос и возвращает ошибку для некорректного regex', () => {
    expect(compileGlobalReplace('мука').ok).toBe(true);
    expect(compileGlobalReplace('мука(').ok).toBe(true);
    const bad = compileGlobalReplace('мука(', { regex: true });
    expect(bad.ok).toBe(false);
    expect(getGlobalReplaceError('мука(', { regex: true })).toBeTruthy();
    expect(getGlobalReplaceError('мука', { regex: true })).toBeNull();
  });

  it('пустой запрос даёт ошибку', () => {
    const res = compileGlobalReplace('');
    expect(res.ok).toBe(false);
    expect(getGlobalReplaceError('')).toBe('Пустой запрос');
  });
});

describe('escapeReplacement: экранирование замены', () => {
  it('удваивает символы $', () => {
    expect(escapeReplacement('$1 и $$')).toBe('$$1 и $$$$');
  });
});

describe('previewGlobalReplace: предпросмотр с diff', () => {
  it('показывает совпадения по страницам, фрагменты и diff', () => {
    const preview = previewGlobalReplace(pages, 'мука', 'сахар');
    expect(preview.error).toBeUndefined();
    expect(preview.affectedPages).toBe(2);
    expect(preview.totalMatches).toBe(4);
    expect(preview.items.map((i) => i.page.id)).toEqual(['p1', 'p2']);

    const first = preview.items[0];
    expect(first.matches).toBe(3);
    const blockFragments = first.fragments.filter((f) => f.kind === 'block');
    expect(blockFragments.map((f) => f.blockId)).toEqual(['p1-b0', 'p1-b1']);
    expect(blockFragments[0].before).toBe('мука, масло, яблоки');
    expect(blockFragments[0].after).toBe('сахар, масло, яблоки');
    expect(blockFragments[0].count).toBe(1);
    expect(blockFragments[0].diff).toEqual([
      { op: 'del', text: 'мука, масло, яблоки' },
      { op: 'add', text: 'сахар, масло, яблоки' },
    ]);

    const propFragments = first.fragments.filter((f) => f.kind === 'property');
    expect(propFragments.map((f) => f.propertyKey)).toEqual(['note']);
    expect(propFragments[0].before).toBe('нужна мука');
    expect(propFragments[0].after).toBe('нужна сахар');
  });

  it('учитывает регистр по умолчанию (без учёта) и с caseSensitive', () => {
    const insensitive = previewGlobalReplace(pages, 'мука', 'x');
    expect(insensitive.totalMatches).toBe(4);
    const sensitive = previewGlobalReplace(pages, 'мука', 'x', { caseSensitive: true });
    // «Мука высшего сорта» с заглавной не совпадает.
    expect(sensitive.totalMatches).toBe(3);
    expect(
      sensitive.items[0].fragments.filter((f) => f.kind === 'block').map((f) => f.blockId),
    ).toEqual(['p1-b0']);
  });

  it('ищет слово целиком с wholeWord', () => {
    const p: Page = mk('w', 'Слова', ['мука и мукомол', 'муки нет']);
    const res = previewGlobalReplace([p], 'мука', 'x', { wholeWord: true });
    expect(res.totalMatches).toBe(1);
    expect(res.items[0].fragments[0].after).toBe('x и мукомол');
  });

  it('ограничивает область: только текст или только свойства', () => {
    const textOnly = previewGlobalReplace(pages, 'мука', 'сахар', { scope: 'text' });
    expect(textOnly.totalMatches).toBe(3);
    expect(textOnly.items[0].fragments.every((f) => f.kind === 'block')).toBe(true);

    const propsOnly = previewGlobalReplace(pages, 'мука', 'сахар', { scope: 'properties' });
    expect(propsOnly.totalMatches).toBe(1);
    expect(propsOnly.items).toHaveLength(1);
    expect(propsOnly.items[0].fragments[0].propertyKey).toBe('note');
  });

  it('при некорректном regex возвращает ошибку и пустой предпросмотр', () => {
    const res = previewGlobalReplace(pages, 'мука(', 'x', { regex: true });
    expect(res.error).toBeTruthy();
    expect(res.totalMatches).toBe(0);
    expect(res.affectedPages).toBe(0);
    expect(res.items).toEqual([]);
  });
});

describe('applyGlobalReplace: применение замены', () => {
  it('возвращает новые страницы и статистику, не мутируя вход', () => {
    const snapshot = JSON.stringify(pages);
    const result = applyGlobalReplace(pages, 'мука', 'сахар');
    expect(result.error).toBeUndefined();
    expect(result.replaced).toBe(4);
    expect(result.affectedPages).toBe(2);
    expect(result.pages).toHaveLength(3);

    // Вход не изменился.
    expect(JSON.stringify(pages)).toBe(snapshot);
    // Новая страница — копия с изменёнными полями.
    expect(result.pages[0]).not.toBe(pages[0]);
    expect(result.pages[0].blocks[0].text).toBe('сахар, масло, яблоки');
    expect(result.pages[0].blocks[1].text).toBe('сахар высшего сорта');
    expect(result.pages[0].properties?.note).toBe('нужна сахар');
    expect(result.pages[0].properties?.category).toBe('Кухня');
    // Незатронутая страница сохраняет ту же ссылку.
    expect(result.pages[2]).toBe(pages[2]);
    // Исходные блоки не мутированы.
    expect(pages[0].blocks[0].text).toBe('мука, масло, яблоки');
  });

  it('возвращает исходные страницы при отсутствии совпадений', () => {
    const result = applyGlobalReplace(pages, 'зубр', 'x');
    expect(result.replaced).toBe(0);
    expect(result.affectedPages).toBe(0);
    expect(result.pages[0]).toBe(pages[0]);
  });

  it('при некорректном regex или пустом запросе ничего не меняет', () => {
    const bad = applyGlobalReplace(pages, 'мука(', 'x', { regex: true });
    expect(bad.error).toBeTruthy();
    expect(bad.replaced).toBe(0);
    expect(bad.pages[0]).toBe(pages[0]);

    const empty = applyGlobalReplace(pages, '', 'x');
    expect(empty.error).toBe('Пустой запрос');
    expect(empty.pages[0]).toBe(pages[0]);
  });

  it('в обычном режиме заменяет буквально, включая символы $', () => {
    const result = applyGlobalReplace(pages, 'мука', '$1 $$ $&', { scope: 'text' });
    expect(result.pages[0].blocks[0].text).toBe('$1 $$ $&, масло, яблоки');
  });

  it('в regex-режиме раскрывает группы и экранирует замену через escapeReplacement', () => {
    const p: Page = mk('r', 'Regex', ['дата 2025-01-15 и 2025-02-20']);
    const expanded = applyGlobalReplace([p], '(\\d{4})-(\\d{2})-(\\d{2})', '$3.$2.$1', {
      regex: true,
    });
    expect(expanded.replaced).toBe(2);
    expect(expanded.pages[0].blocks[0].text).toBe('дата 15.01.2025 и 20.02.2025');

    const escapedTemplate = escapeReplacement('$1');
    const literal = applyGlobalReplace([p], '\\d+', escapedTemplate, { regex: true });
    expect(literal.pages[0].blocks[0].text).toBe('дата $1-$1-$1 и $1-$1-$1');

    const noExpand = applyGlobalReplace([p], '\\d+', '$1', {
      regex: true,
      escapeReplacement: true,
    });
    expect(noExpand.pages[0].blocks[0].text).toBe('дата $1-$1-$1 и $1-$1-$1');
  });

  it('пропускает служебные блоки (canvas, image, db и т. п.)', () => {
    const p: Page = {
      id: 'sk',
      title: 'Служебные',
      tags: [],
      blocks: [
        { id: 't', type: 'p', text: 'мука тут' },
        { id: 'c', type: 'code', text: 'мука в коде' },
        { id: 'v', type: 'canvas', text: 'мука на канвасе' },
        { id: 'd', type: 'db', text: 'мука в базе' },
        { id: 'i', type: 'image', text: 'мука в подписи' },
      ],
    };
    const res = applyGlobalReplace([p], 'мука', 'сахар', { scope: 'text' });
    // Код — обычный текст заметки (как в findreplace), остальные служебные блоки пропускаются.
    expect(res.replaced).toBe(2);
    expect(res.pages[0].blocks.map((b) => b.text)).toEqual([
      'сахар тут',
      'сахар в коде',
      'мука на канвасе',
      'мука в базе',
      'мука в подписи',
    ]);
  });

  it('замена на то же значение не считается изменением', () => {
    const res = applyGlobalReplace([mk('same', 'Т', ['мука'])], 'мука', 'мука');
    expect(res.replaced).toBe(0);
    expect(res.affectedPages).toBe(0);
  });

  it('несколько замен в одной строке считаются все', () => {
    const res = applyGlobalReplace([mk('m', 'Т', ['мука и мука ещё мука'])], 'мука', 'соль', {
      scope: 'text',
    });
    expect(res.replaced).toBe(3);
    expect(res.affectedPages).toBe(1);
    expect(res.pages[0].blocks[0].text).toBe('соль и соль ещё соль');
  });

  it('затрагивает только свойства при scope properties и сохраняет остальные свойства', () => {
    const p = mk('pr', 'Т', ['мука в тексте'], { a: 'мука', b: 'мука' });
    const res = applyGlobalReplace([p], 'мука', 'сахар', { scope: 'properties' });
    expect(res.replaced).toBe(2);
    expect(res.pages[0].blocks[0]).toBe(p.blocks[0]);
    expect(res.pages[0].properties).toEqual({ a: 'сахар', b: 'сахар' });
    expect(p.properties).toEqual({ a: 'мука', b: 'мука' });
  });
});
