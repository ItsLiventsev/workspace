import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import { parsePropertyFilters, parsePropertyFilterTokens } from './search';
import {
  buildReplacePreview,
  buildReplaceRequest,
  buildSearchOptions,
  formatPreviewSummary,
  formatReplaceReport,
  groupBlockHits,
  highlightSegments,
  parsePropertyFilterInput,
  runGlobalReplace,
  runSearchView,
  validateRegexPattern,
} from './searchUi';

const mk = (
  id: string,
  title: string,
  blocks: { id: string; text: string }[],
  extra: Partial<Page> = {},
): Page => ({
  id,
  title,
  tags: [],
  blocks: blocks.map((b) => ({ ...b, type: 'p' as const })),
  ...extra,
});

const pages: Page[] = [
  mk('a', 'Заметки по сети', [
    { id: 'b1', text: 'Статическая маршрутизация в локальной сети' },
    { id: 'b2', text: 'Вторая строка про МАРШРУТИЗАЦИЮ' },
  ], { properties: { status: 'done', area: 'it' } }),
  mk('b', 'Рецепт пирога', [
    { id: 'b3', text: 'мука, масло, яблоки' },
  ], { properties: { status: 'draft' } }),
  mk('c', 'План отпуска', [
    { id: 'b4', text: 'поездка на море, поезд' },
  ]),
];

describe('validateRegexPattern', () => {
  it('пустой шаблон корректен', () => {
    expect(validateRegexPattern('')).toEqual({ ok: true, error: null });
  });

  it('корректное выражение проходит', () => {
    expect(validateRegexPattern('му[кх]а\\d+').ok).toBe(true);
    expect(validateRegexPattern('му[кх]а\\d+').error).toBeNull();
  });

  it('некорректное выражение возвращает ошибку', () => {
    const res = validateRegexPattern('мука(');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Некорректное регулярное выражение');
  });

  it('регистр не ломает проверку', () => {
    expect(validateRegexPattern('\\p{L}+', { caseSensitive: true }).ok).toBe(true);
  });
});

describe('parsePropertyFilterInput', () => {
  it('разбирает равенство и неравенство', () => {
    expect(parsePropertyFilterInput('status=done area!=it')).toEqual([
      { key: 'status', value: 'done', negate: false },
      { key: 'area', value: 'it', negate: true },
    ]);
  });

  it('поддерживает значения в кавычках и префикс prop:', () => {
    expect(parsePropertyFilterInput('prop:title="Мой текст" tag=\'x\'')).toEqual([
      { key: 'title', value: 'Мой текст', negate: false },
      { key: 'tag', value: 'x', negate: false },
    ]);
  });

  it('игнорирует мусор и пустую строку', () => {
    expect(parsePropertyFilterInput('')).toEqual([]);
    expect(parsePropertyFilterInput('просто слова')).toEqual([]);
    expect(parsePropertyFilterInput('=значение')).toEqual([]);
  });
});

describe('эквивалентность парсеров свойств (канонический разбор)', () => {
  it('parsePropertyFilterTokens и parsePropertyFilterInput дают одинаковый результат', () => {
    expect(parsePropertyFilterTokens('status=done area!=it')).toEqual(
      parsePropertyFilterInput('status=done area!=it'),
    );
    expect(parsePropertyFilterTokens('prop:title="Мой текст" tag=\'x\'')).toEqual(
      parsePropertyFilterInput('prop:title="Мой текст" tag=\'x\''),
    );
    expect(parsePropertyFilterTokens('prop:=value status=1 tag=2')).toEqual(
      parsePropertyFilterInput('prop:=value status=1 tag=2'),
    );
  });

  it('parsePropertyFilters и parsePropertyFilterInput дают одинаковые фильтры на prop:-токенах', () => {
    const input = 'prop:status=done prop:area!="мой дом"';
    expect(parsePropertyFilters(input).filters).toEqual(parsePropertyFilterInput(input));
  });

  it('parsePropertyFilters вырезает только prop:-токены из текста запроса', () => {
    const parsed = parsePropertyFilters('отчёт prop:status=done prop:area!="мой дом" текст');
    expect(parsed.text).toBe('отчёт текст');
    expect(parsed.filters).toEqual(parsePropertyFilterInput('prop:status=done prop:area!="мой дом"'));

    // Не prop-префиксные токены не трогаются — совпадают с прежним поведением.
    const mixed = parsePropertyFilters('status=done prop:area!=it');
    expect(mixed.text).toBe('status=done');
    expect(mixed.filters).toEqual([{ key: 'area', value: 'it', negate: true }]);
  });

  it('одинаково игнорируют токены без ключа и ничего не дают без фильтров', () => {
    expect(parsePropertyFilterInput('prop:=значение')).toEqual([]);
    expect(parsePropertyFilters('prop:=значение')).toEqual({ text: 'prop:=значение', filters: [] });
    expect(parsePropertyFilterInput('status=done  status=done')).toEqual([
      { key: 'status', value: 'done', negate: false },
      { key: 'status', value: 'done', negate: false },
    ]);
  });
});

describe('buildSearchOptions', () => {
  it('по умолчанию возвращает пустые опции', () => {
    const built = buildSearchOptions('мука');
    expect(built.options).toEqual({});
    expect(built.regexError).toBeNull();
    expect(built.query).toBe('мука');
  });

  it('переносит переключатели в SearchOptions', () => {
    const built = buildSearchOptions('мука', { caseSensitive: true, word: true, regex: true }, { tag: 'кухня' });
    expect(built.options).toEqual({
      caseSensitive: true,
      word: true,
      regex: true,
      tag: 'кухня',
    });
  });

  it('добавляет фильтры свойств из строки', () => {
    const built = buildSearchOptions('мука', { properties: 'status=done' });
    expect(built.options.properties).toEqual([{ key: 'status', value: 'done', negate: false }]);
  });

  it('убирает prop:-токены из запроса для подсветки', () => {
    const built = buildSearchOptions('мука prop:status=done');
    expect(built.query).toBe('мука');
  });

  it('в regex-режиме не трогает запрос и сообщает ошибку', () => {
    const built = buildSearchOptions('мука(', { regex: true });
    expect(built.query).toBe('мука(');
    expect(built.regexError).toBeTruthy();
  });

  it('пустой тег не попадает в опции', () => {
    const built = buildSearchOptions('x', {}, { tag: '   ' });
    expect(built.options.tag).toBeUndefined();
  });
});

describe('highlightSegments', () => {
  it('разбивает сниппет на до/совпадение/после', () => {
    const segs = highlightSegments('мука и сахар', 'сахар');
    expect(segs).toEqual([
      { text: 'мука и ', match: false },
      { text: 'сахар', match: true },
    ]);
  });

  it('без запроса возвращает один обычный сегмент', () => {
    expect(highlightSegments('текст', '')).toEqual([{ text: 'текст', match: false }]);
    expect(highlightSegments('', 'мука')).toEqual([]);
  });

  it('учитывает регистр', () => {
    const segs = highlightSegments('Мука и мука', 'мука', { caseSensitive: true });
    expect(segs).toEqual([
      { text: 'Мука и ', match: false },
      { text: 'мука', match: true },
    ]);
  });

  it('по умолчанию регистр не учитывается', () => {
    const matches = highlightSegments('Мука и мука', 'мука')
      .filter((s) => s.match)
      .map((s) => s.text);
    expect(matches).toEqual(['Мука', 'мука']);
  });

  it('слово целиком не подсвечивает часть слова', () => {
    const segs = highlightSegments('мука мукомол', 'мука', { word: true });
    expect(segs.filter((s) => s.match).map((s) => s.text)).toEqual(['мука']);
  });

  it('поддерживает regex и откатывается при ошибке', () => {
    const segs = highlightSegments('год 2024 и 2025', '\\d{4}', { regex: true });
    expect(segs.filter((s) => s.match).map((s) => s.text)).toEqual(['2024', '2025']);

    const fallback = highlightSegments('мука( и ещё', 'мука(', { regex: true });
    expect(fallback.filter((s) => s.match).map((s) => s.text)).toEqual(['мука(']);
  });

  it('не зацикливается на пустых совпадениях', () => {
    const segs = highlightSegments('abc', '^', { regex: true });
    expect(segs).toEqual([{ text: 'abc', match: false }]);
  });

  it('склейка сегментов даёт исходный текст', () => {
    const src = 'Начало мука середина Мука конец';
    const segs = highlightSegments(src, 'мука');
    expect(segs.map((s) => s.text).join('')).toBe(src);
  });
});

describe('runSearchView: группировка результатов', () => {
  it('находит по блокам и отдаёт blockId с подсветкой', () => {
    const res = runSearchView(pages, 'маршрутиз');
    expect(res.total).toBe(2);
    expect(res.groups).toHaveLength(1);
    expect(res.groups[0].page.id).toBe('a');
    expect(res.groups[0].items.map((i) => i.blockId)).toEqual(['b1', 'b2']);
    const highlighted = res.groups[0].items[0].segments.filter((s) => s.match);
    expect(highlighted.length).toBe(1);
    expect(highlighted[0].text.toLowerCase()).toBe('маршрутиз');
  });

  it('область «только страницы» оставляет заголовки и теги', () => {
    const res = runSearchView(pages, 'сети', { only: 'pages' });
    expect(res.total).toBe(1);
    expect(res.groups[0].items[0].where).toBe('title');
  });

  it('область «только блоки» использует поиск по блокам', () => {
    const res = runSearchView(pages, 'мука', { only: 'blocks' });
    expect(res.total).toBe(1);
    expect(res.groups[0].items[0].where).toBe('text');
    expect(res.groups[0].items[0].blockId).toBe('b3');
  });

  it('область «только блоки» при пустом запросе пуста', () => {
    const res = runSearchView(pages, '', { only: 'blocks' });
    expect(res.groups).toEqual([]);
    expect(res.total).toBe(0);
  });

  it('фильтры свойств отсекают страницы', () => {
    const res = runSearchView(pages, 'мука', { properties: 'status=draft' });
    expect(res.total).toBe(1);
    expect(res.groups[0].page.id).toBe('b');
  });

  it('некорректный regex: честная ошибка и откат к подстроке', () => {
    const res = runSearchView(pages, 'мука(', { regex: true });
    expect(res.regexError).toBeTruthy();
    expect(res.usedSubstringFallback).toBe(true);
    // Ядро откатилось к подстроке, поэтому «мука(» не найдено.
    expect(res.total).toBe(0);
  });

  it('некорректный regex с литеральным совпадением всё равно находит подстроку', () => {
    const data = [mk('x', 'Тест', [{ id: 'bx', text: 'цена 100(руб)' }])];
    const res = runSearchView(data, '100(', { regex: true });
    expect(res.usedSubstringFallback).toBe(true);
    expect(res.total).toBe(1);
  });

  it('корректный regex работает без ошибки и отката', () => {
    const res = runSearchView(pages, 'МАРШРУТ\\p{L}+', { regex: true });
    expect(res.regexError).toBeNull();
    expect(res.usedSubstringFallback).toBe(false);
    expect(res.total).toBeGreaterThan(0);
  });

  it('учитывает регистр и слово целиком', () => {
    const res = runSearchView(pages, 'МАРШРУТИЗАЦИЮ', { caseSensitive: true });
    expect(res.total).toBe(1);
    expect(res.groups[0].items[0].blockId).toBe('b2');

    const wordRes = runSearchView(pages, 'мука', { word: true });
    expect(wordRes.groups[0].items.map((i) => i.blockId)).toEqual(['b3']);
  });

  it('тег-фильтр применяется вместе с опциями', () => {
    const tagged = [mk('t', 'Теговая', [{ id: 'bt', text: 'мука' }], { tags: ['кухня'] })];
    expect(runSearchView(tagged, 'мука', {}, { tag: 'кухня' }).total).toBe(1);
    expect(runSearchView(tagged, 'мука', {}, { tag: 'работа' }).total).toBe(0);
  });

  it('пустой запрос без фильтров возвращает все страницы', () => {
    const res = runSearchView(pages, '');
    expect(res.total).toBe(3);
    expect(res.groups).toHaveLength(3);
  });
});

describe('groupBlockHits', () => {
  it('собирает попадания в группы по страницам и сохраняет порядок', () => {
    const p1 = pages[0];
    const p2 = pages[1];
    const groups = groupBlockHits(
      [
        { page: p1, blockId: 'b1', blockIndex: 0, snippet: 'про муку' },
        { page: p2, blockId: 'b3', blockIndex: 0, snippet: 'мука, масло' },
        { page: p1, blockId: 'b2', blockIndex: 1, snippet: 'ещё мука' },
      ],
      'мука',
    );
    expect(groups.map((g) => g.page.id)).toEqual(['a', 'b']);
    expect(groups[0].matches).toBe(2);
    expect(groups[0].items.map((i) => i.blockId)).toEqual(['b1', 'b2']);
    expect(groups[0].items[0].segments.some((s) => s.match && s.text === 'муку')).toBe(false);
    expect(groups[1].items[0].segments.filter((s) => s.match).map((s) => s.text)).toEqual(['мука']);
  });
});

describe('buildReplaceRequest', () => {
  it('собирает базовый запрос замены', () => {
    const req = buildReplaceRequest({ query: 'мука', replacement: 'сахар' });
    expect(req.query).toBe('мука');
    expect(req.replacement).toBe('сахар');
    expect(req.options).toEqual({ caseSensitive: false, wholeWord: false, regex: false, scope: 'all' });
    expect(req.error).toBeNull();
  });

  it('поддерживает запись /шаблон/flags', () => {
    const req = buildReplaceRequest({ query: '/му[кх]а/rw', replacement: 'сахар' });
    expect(req.query).toBe('му[кх]а');
    expect(req.options.regex).toBe(true);
    expect(req.options.wholeWord).toBe(true);
    expect(req.options.caseSensitive).toBe(false);
  });

  it('пустой запрос даёт ошибку', () => {
    const req = buildReplaceRequest({ query: '   ', replacement: 'x' });
    expect(req.error).toBe('Пустой запрос');
  });

  it('некорректный regex даёт ошибку', () => {
    const req = buildReplaceRequest({ query: 'мука(', replacement: 'x', regex: true });
    expect(req.error).toBeTruthy();
  });

  it('scope переезжает в опции', () => {
    const req = buildReplaceRequest({ query: 'a', replacement: 'b', scope: 'properties' });
    expect(req.options.scope).toBe('properties');
  });
});

describe('предпросмотр и применение замены из UI', () => {
  it('предпросмотр считает совпадения и страницы', () => {
    const preview = buildReplacePreview(pages, { query: 'мука', replacement: 'сахар' });
    expect(preview.error).toBeUndefined();
    expect(preview.totalMatches).toBe(1);
    expect(preview.affectedPages).toBe(1);
    expect(preview.items[0].pageTitle).toBe('Рецепт пирога');
  });

  it('предпросмотр при ошибке пуст и содержит error', () => {
    const preview = buildReplacePreview(pages, { query: 'мука(', replacement: 'x', regex: true });
    expect(preview.error).toBeTruthy();
    expect(preview.totalMatches).toBe(0);
    expect(preview.affectedPages).toBe(0);
    expect(preview.items).toEqual([]);
  });

  it('применение возвращает новые страницы, не мутируя исходные', () => {
    const result = runGlobalReplace(pages, { query: 'мука', replacement: 'сахар', scope: 'text' });
    expect(result.error).toBeUndefined();
    expect(result.replaced).toBe(1);
    expect(result.affectedPages).toBe(1);
    expect(result.pages[1].blocks[0].text).toBe('сахар, масло, яблоки');
    expect(pages[1].blocks[0].text).toBe('мука, масло, яблоки');
    expect(result.pages[0]).toBe(pages[0]);
  });

  it('применение при ошибке возвращает исходные страницы', () => {
    const result = runGlobalReplace(pages, { query: '', replacement: 'x' });
    expect(result.error).toBe('Пустой запрос');
    expect(result.replaced).toBe(0);
    expect(result.pages).toBe(pages);
  });

  it('замена только по свойствам не трогает текст', () => {
    const result = runGlobalReplace(pages, { query: 'done', replacement: 'archived', scope: 'properties' });
    expect(result.replaced).toBe(1);
    expect(result.pages[0].properties?.status).toBe('archived');
    expect(result.pages[0].blocks[0].text).toBe('Статическая маршрутизация в локальной сети');
  });
});

describe('форматирование отчётов', () => {
  it('отчёт о замене с русскими склонениями', () => {
    expect(formatReplaceReport({ replaced: 1, affectedPages: 1 })).toBe(
      'Заменено 1 совпадение на 1 странице',
    );
    expect(formatReplaceReport({ replaced: 2, affectedPages: 2 })).toBe(
      'Заменено 2 совпадения на 2 страницах',
    );
    expect(formatReplaceReport({ replaced: 5, affectedPages: 3 })).toBe(
      'Заменено 5 совпадений на 3 страницах',
    );
  });

  it('отчёт без совпадений и с ошибкой', () => {
    expect(formatReplaceReport({ replaced: 0, affectedPages: 0 })).toBe(
      'Совпадений не найдено — замен не выполнено',
    );
    expect(formatReplaceReport({ replaced: 0, affectedPages: 0, error: 'Пустой запрос' })).toBe(
      'Ошибка: Пустой запрос',
    );
  });

  it('сводка предпросмотра', () => {
    expect(formatPreviewSummary({ totalMatches: 1, affectedPages: 1 })).toBe(
      'Найдено 1 совпадение на 1 странице',
    );
    expect(formatPreviewSummary({ totalMatches: 4, affectedPages: 2 })).toBe(
      'Найдено 4 совпадения на 2 страницах',
    );
    expect(formatPreviewSummary({ totalMatches: 0, affectedPages: 0 })).toBe('Совпадений не найдено');
    expect(formatPreviewSummary({ totalMatches: 0, affectedPages: 0, error: 'err' })).toBe('Ошибка: err');
  });
});
