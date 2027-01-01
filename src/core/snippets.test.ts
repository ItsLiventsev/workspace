import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SNIPPETS,
  DEFAULT_SNIPPET_NAME,
  SNIPPETS_STORAGE_KEY,
  SNIPPETS_VERSION,
  applySnippetPlaceholders,
  builtinSnippets,
  createSnippet,
  deserializeSnippets,
  filterSnippets,
  insertSnippet,
  loadSnippetLibrary,
  normalizeSnippet,
  normalizeSnippetTags,
  removeSnippet,
  renderSnippet,
  saveSnippetLibrary,
  searchSnippets,
  serializeSnippets,
  snippetFromBlocks,
  snippetFromMarkdown,
  snippetPreview,
  upsertSnippet,
  withBuiltinSnippets,
} from './snippets';
import type { Block } from './types';

const NOW = new Date(2027, 0, 1, 15, 4, 5);

describe('встроенные сниппеты', () => {
  it('содержат встречу, чек-лист, таблицу и callout, id уникальны', () => {
    expect(BUILTIN_SNIPPETS.length).toBeGreaterThanOrEqual(4);
    const ids = new Set(BUILTIN_SNIPPETS.map((s) => s.id));
    expect(ids.size).toBe(BUILTIN_SNIPPETS.length);
    for (const s of BUILTIN_SNIPPETS) {
      expect(s.builtin).toBe(true);
      expect(s.name.trim().length).toBeGreaterThan(0);
      expect(s.hint?.trim().length).toBeGreaterThan(0);
      expect(s.category?.trim().length).toBeGreaterThan(0);
      expect(s.blocks.length).toBeGreaterThan(0);
      expect(s.blocks.every((b) => !('id' in b))).toBe(true);
    }
    const meeting = BUILTIN_SNIPPETS.find((s) => s.id === 'builtin-meeting');
    expect(meeting?.blocks.some((b) => b.text.includes('{{date}}'))).toBe(true);
    const checklist = BUILTIN_SNIPPETS.find((s) => s.id === 'builtin-checklist');
    expect(checklist?.blocks.some((b) => b.type === 'todo')).toBe(true);
    const table = BUILTIN_SNIPPETS.find((s) => s.id === 'builtin-table');
    const tableBlock = table?.blocks.find((b) => b.type === 'table');
    expect(tableBlock?.text).toContain('| --- | --- | --- |');
    const warning = BUILTIN_SNIPPETS.find((s) => s.id === 'builtin-warning');
    expect(warning?.blocks).toEqual([
      {
        type: 'callout',
        text: 'Важно: опишите, что случится, если не учесть это предупреждение.',
        caption: 'warning',
      },
    ]);
  });

  it('builtinSnippets возвращает независимые копии', () => {
    const copy = builtinSnippets();
    expect(copy).toEqual(BUILTIN_SNIPPETS);
    copy[0].name = 'Изменено';
    copy[0].blocks[0].text = 'Изменено';
    copy[0].tags.push('лишний');
    expect(BUILTIN_SNIPPETS[0].name).not.toBe('Изменено');
    expect(BUILTIN_SNIPPETS[0].blocks[0].text).not.toBe('Изменено');
    expect(BUILTIN_SNIPPETS[0].tags).not.toContain('лишний');
  });
});

describe('создание сниппета', () => {
  it('snippetFromBlocks копирует блоки без id и sketch, сохраняя поля', () => {
    const src: Block[] = [
      { id: 'x1', type: 'h2', text: 'Заголовок' },
      { id: 'x2', type: 'todo', text: 'Задача', checked: true, indent: 2 },
      { id: 'x3', type: 'code', text: 'const a = 1;', language: 'ts' },
      { id: 'x4', type: 'callout', text: 'Важно', caption: 'warning' },
      { id: 'x5', type: 'canvas', text: '', sketch: { items: [] } as never, sketchFile: 'sketches/x5.json' },
      { id: 'x6', type: 'p', text: '' },
    ];
    const snip = snippetFromBlocks(src, {
      name: '  Разное  ',
      hint: '  Подсказка  ',
      category: '  свои  ',
      tags: ['#a', 'A', ' b '],
    });

    expect(snip.id.length).toBeGreaterThan(0);
    expect(snip.name).toBe('Разное');
    expect(snip.hint).toBe('Подсказка');
    expect(snip.category).toBe('свои');
    expect(snip.tags).toEqual(['a', 'b']);
    expect(snip.builtin).toBeUndefined();
    expect(snip.blocks).toEqual([
      { type: 'h2', text: 'Заголовок' },
      { type: 'todo', text: 'Задача', checked: true, indent: 2 },
      { type: 'code', text: 'const a = 1;', language: 'ts' },
      { type: 'callout', text: 'Важно', caption: 'warning' },
      { type: 'canvas', text: '', sketchFile: 'sketches/x5.json' },
      { type: 'p', text: '' },
    ]);
    expect(snip.blocks.every((b) => !('id' in b))).toBe(true);
    expect(snip.blocks[0]).not.toBe(src[0]);
    expect(src[0].id).toBe('x1');
    expect(src[0].text).toBe('Заголовок');
  });

  it('имя по умолчанию берётся из первого непустого блока и обрезается', () => {
    const snip = snippetFromBlocks([
      { id: '1', type: 'p', text: '   ' },
      { id: '2', type: 'p', text: 'Первый   текст\nв сниппете' },
    ]);
    expect(snip.name).toBe('Первый текст в сниппете');

    const long = snippetFromBlocks([{ id: '1', type: 'p', text: 'я'.repeat(60) }]);
    expect(long.name.length).toBe(48);
    expect(long.name.endsWith('…')).toBe(true);

    const empty = createSnippet();
    expect(empty.name).toBe(DEFAULT_SNIPPET_NAME);
    expect(empty.blocks).toEqual([]);
    expect(empty.tags).toEqual([]);
  });

  it('snippetFromMarkdown разбирает markdown в блоки', () => {
    const md = [
      '# Встреча',
      '',
      '- [ ] Задача одна',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
    ].join('\n');
    const snip = snippetFromMarkdown(md, { category: 'встречи' });
    expect(snip.name).toBe('Встреча');
    expect(snip.category).toBe('встречи');
    expect(snip.blocks.map((b) => b.type)).toEqual(['h1', 'todo', 'table']);
    expect(snip.blocks[1]).toMatchObject({ type: 'todo', text: 'Задача одна', checked: false });

    const empty = snippetFromMarkdown('');
    expect(empty.name).toBe(DEFAULT_SNIPPET_NAME);
    expect(empty.blocks).toEqual([]);
    expect(snippetFromMarkdown(null as unknown as string).blocks).toEqual([]);
  });

  it('normalizeSnippetTags чистит теги, убирает # и дубли', () => {
    expect(normalizeSnippetTags([' #Работа ', 'работа', '', 42, null, 'a  b'])).toEqual([
      'Работа',
      'a b',
    ]);
    expect(normalizeSnippetTags('не массив')).toEqual([]);
    expect(normalizeSnippetTags(undefined)).toEqual([]);
  });

  it('createSnippet сохраняет id и флаг builtin', () => {
    const snip = createSnippet({
      id: '  my-id ',
      name: 'X',
      blocks: [{ type: 'p', text: 'текст' }],
      builtin: true,
    });
    expect(snip.id).toBe('my-id');
    expect(snip.builtin).toBe(true);
  });
});

describe('плейсхолдеры и вставка', () => {
  it('applySnippetPlaceholders подставляет дату, время, title и переменные', () => {
    expect(
      applySnippetPlaceholders('{{date}} | {{time}} | {{datetime}} | {{title}}', {
        now: NOW,
        title: 'Отчёт',
      }),
    ).toBe('01.01.2027 | 15:04 | 01.01.2027 15:04 | Отчёт');

    expect(
      applySnippetPlaceholders('Привет, {{имя}}! {{ name }} и {{unknown}}', {
        vars: { Имя: 'Анна', NAME: 'Борис' },
      }),
    ).toBe('Привет, Анна! Борис и {{unknown}}');

    expect(applySnippetPlaceholders('{{title}}', { vars: { TITLE: 'Из переменных' } })).toBe(
      'Из переменных',
    );
    // Встроенные плейсхолдеры имеют приоритет над переменными.
    expect(applySnippetPlaceholders('{{date}}', { now: NOW, vars: { date: 'X' } })).toBe(
      '01.01.2027',
    );
    expect(applySnippetPlaceholders('', { now: NOW })).toBe('');
    expect(applySnippetPlaceholders(null as unknown as string)).toBe('');
  });

  it('renderSnippet даёт свежие id и подставляет текст, caption toggle/image, не трогая вариант callout', () => {
    const snip = createSnippet({
      name: 'T',
      blocks: [
        { type: 'h2', text: 'Итог за {{date}}: {{title}}' },
        { type: 'toggle', text: 'тело {{date}}', caption: 'Сводка {{title}}' },
        { type: 'callout', text: 'Осторожно {{note}}', caption: 'warning' },
        { type: 'image', text: '', caption: 'Фото {{date}}', src: 'a.png' },
        { type: 'table', text: '| A |\n| --- |\n| {{title}} |' },
      ],
    });
    const ctx = { now: NOW, title: 'План', vars: { note: 'проверить' } };
    const a = renderSnippet(snip, ctx);
    const b = renderSnippet(snip, ctx);

    expect(a.map((x) => x.type)).toEqual(['h2', 'toggle', 'callout', 'image', 'table']);
    expect(a[0].text).toBe('Итог за 01.01.2027: План');
    expect(a[1].text).toBe('тело 01.01.2027');
    expect(a[1].caption).toBe('Сводка План');
    expect(a[2].text).toBe('Осторожно проверить');
    expect(a[2].caption).toBe('warning');
    expect(a[3].caption).toBe('Фото 01.01.2027');
    expect(a[4].text).toContain('| План |');
    expect(a.every((x) => typeof x.id === 'string' && x.id.length > 0)).toBe(true);
    expect(new Set(a.map((x) => x.id)).size).toBe(a.length);
    expect(a.map((x) => x.id)).not.toEqual(b.map((x) => x.id));
    expect(a[0]).not.toBe(snip.blocks[0]);
    // Исходный сниппет не изменяется.
    expect(snip.blocks[0].text).toBe('Итог за {{date}}: {{title}}');
    expect(renderSnippet(null)).toEqual([]);
    expect(renderSnippet(undefined)).toEqual([]);
  });

  it('insertSnippet вставляет на позицию, прижимает индекс и не мутирует исходный массив', () => {
    const blocks: Block[] = [
      { id: 'a', type: 'p', text: 'A' },
      { id: 'b', type: 'p', text: 'B' },
    ];
    const snip = createSnippet({
      id: 'sn',
      name: 'S',
      blocks: [
        { type: 'h2', text: 'H' },
        { type: 'p', text: 'P {{title}}' },
      ],
    });

    const middle = insertSnippet(blocks, 1, snip, { title: 'T' });
    expect(middle.map((x) => x.type)).toEqual(['p', 'h2', 'p', 'p']);
    expect(middle.map((x) => x.text)).toEqual(['A', 'H', 'P T', 'B']);
    expect(blocks).toHaveLength(2);

    const end = insertSnippet(blocks, 999, snip);
    expect(end.map((x) => x.text)).toEqual(['A', 'B', 'H', 'P ']);

    const start = insertSnippet(blocks, -5, snip);
    expect(start[0].type).toBe('h2');
    expect(start[start.length - 1].text).toBe('B');

    const fallback = insertSnippet(blocks, Number.NaN, snip);
    expect(fallback.map((x) => x.text)).toEqual(['A', 'B', 'H', 'P ']);

    const copy = insertSnippet(blocks, 0, null);
    expect(copy).toEqual(blocks);
    expect(copy).not.toBe(blocks);
  });
});

describe('поиск и фильтр', () => {
  const custom = [
    createSnippet({
      id: 's1',
      name: 'Ежедневный чек-лист',
      category: 'планы',
      tags: ['день', 'рутина'],
      blocks: [{ type: 'p', text: 'Планёрка утром' }],
    }),
    createSnippet({
      id: 's2',
      name: 'Отчёт',
      hint: 'Итоги недели',
      category: 'работы',
      tags: ['неделя'],
      blocks: [{ type: 'p', text: 'ежедневный чек-лист в приложении' }],
    }),
    createSnippet({
      id: 's3',
      name: 'Ёлка',
      category: 'праздник',
      tags: ['новый год'],
      blocks: [{ type: 'callout', text: 'Скоро праздник', caption: 'warning' }],
    }),
  ];

  it('пустой запрос возвращает все сниппеты по алфавиту', () => {
    expect(searchSnippets(custom, '').map((s) => s.id)).toEqual(['s1', 's3', 's2']);
    expect(searchSnippets(custom, '   ')).toHaveLength(3);
    expect(searchSnippets([], '')).toEqual([]);
  });

  it('ищет по названию, подсказке, тегам, тексту и caption, без учёта регистра и ё', () => {
    expect(searchSnippets(custom, 'ЕЖЕДНЕВНЫЙ').map((s) => s.id)).toEqual(['s1', 's2']);
    expect(searchSnippets(custom, 'итоги недели').map((s) => s.id)).toEqual(['s2']);
    expect(searchSnippets(custom, 'елка').map((s) => s.id)).toEqual(['s3']);
    expect(searchSnippets(custom, 'планерка').map((s) => s.id)).toEqual(['s1']);
    expect(searchSnippets(custom, 'warning').map((s) => s.id)).toEqual(['s3']);
    expect(searchSnippets(custom, 'новый год').map((s) => s.id)).toEqual(['s3']);
  });

  it('совпадение в начале названия ранжируется выше совпадения в теле', () => {
    const hits = searchSnippets(custom, 'ежедневный');
    expect(hits.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('все слова запроса должны присутствовать', () => {
    expect(searchSnippets(custom, 'ежедневный неделя').map((s) => s.id)).toEqual(['s2']);
    expect(searchSnippets(custom, 'ежедневный ёлка')).toEqual([]);
    expect(searchSnippets(custom, 'нет такого')).toEqual([]);
  });

  it('фильтры по категории, встроенности, тегам и лимиту', () => {
    expect(searchSnippets(custom, '', { category: 'планы' }).map((s) => s.id)).toEqual(['s1']);
    expect(searchSnippets(custom, '', { category: 'ПЛАНЫ' }).map((s) => s.id)).toEqual(['s1']);
    expect(searchSnippets(custom, '', { category: 'нет' })).toEqual([]);
    expect(searchSnippets(custom, '', { builtin: false })).toHaveLength(3);
    expect(searchSnippets(custom, '', { builtin: true })).toEqual([]);
    expect(searchSnippets(BUILTIN_SNIPPETS, '', { builtin: true })).toHaveLength(
      BUILTIN_SNIPPETS.length,
    );
    expect(searchSnippets(BUILTIN_SNIPPETS, '', { category: 'callout' }).map((s) => s.id)).toEqual([
      'builtin-warning',
      'builtin-tip',
    ]);
    expect(searchSnippets(BUILTIN_SNIPPETS, 'таблиц').map((s) => s.id)).toEqual(['builtin-table']);

    expect(searchSnippets(custom, '', { tags: ['рутина'] }).map((s) => s.id)).toEqual(['s1']);
    expect(searchSnippets(custom, '', { tags: ['#РУТИНА'] }).map((s) => s.id)).toEqual(['s1']);
    expect(searchSnippets(custom, '', { tags: ['день', 'рутина'] }).map((s) => s.id)).toEqual([
      's1',
    ]);
    expect(searchSnippets(custom, '', { tags: ['день', 'неделя'] })).toEqual([]);
    expect(searchSnippets(custom, 'ежедневный', { limit: 1 }).map((s) => s.id)).toEqual(['s1']);
    expect(searchSnippets(custom, '', { limit: 0 })).toEqual([]);
    expect(filterSnippets(custom, 'елка').map((s) => s.id)).toEqual(['s3']);
  });

  it('snippetPreview склеивает текст блоков и обрезает по лимиту', () => {
    const snip = createSnippet({
      id: 'p',
      name: 'P',
      blocks: [
        { type: 'p', text: 'Привет   мир' },
        { type: 'p', text: '' },
        { type: 'p', text: 'и ещё' },
      ],
    });
    expect(snippetPreview(snip)).toBe('Привет мир и ещё');
    const cut = snippetPreview(snip, 10);
    expect(cut.length).toBeLessThanOrEqual(10);
    expect(cut.endsWith('…')).toBe(true);
    expect(snippetPreview(null)).toBe('');
    expect(snippetPreview(snip, 0)).toBe('');
  });
});

describe('сериализация и десериализация', () => {
  const lib = [
    createSnippet({
      id: 'u1',
      name: 'Мой',
      hint: 'Подсказка',
      category: 'свои',
      tags: ['x'],
      blocks: [
        { type: 'p', text: 'Текст {{date}}' },
        { type: 'todo', text: 'Пункт', checked: true },
      ],
    }),
  ];

  it('serializeSnippets пишет версию и проходит roundtrip', () => {
    const json = serializeSnippets(lib);
    const parsed = JSON.parse(json) as { version: number; snippets: unknown[] };
    expect(parsed.version).toBe(SNIPPETS_VERSION);
    expect(parsed.snippets).toHaveLength(1);
    expect(deserializeSnippets(json)).toEqual(lib);
    expect(deserializeSnippets(serializeSnippets(BUILTIN_SNIPPETS))).toEqual(BUILTIN_SNIPPETS);
  });

  it('deserializeSnippets устойчив к мусору и принимает голый массив', () => {
    expect(deserializeSnippets('')).toEqual([]);
    expect(deserializeSnippets('   ')).toEqual([]);
    expect(deserializeSnippets('не json')).toEqual([]);
    expect(deserializeSnippets('null')).toEqual([]);
    expect(deserializeSnippets('{"snippets":"нет"}')).toEqual([]);
    expect(deserializeSnippets('42')).toEqual([]);
    expect(deserializeSnippets('{}')).toEqual([]);

    const arr = JSON.stringify([
      null,
      42,
      {},
      { name: 'A', blocks: [{ type: 'p', text: 'x', id: 'drop', sketch: { a: 1 } }] },
      { name: 'Only name' },
      { name: 'B', blocks: [{ type: 'mystery', text: 'Y' }] },
    ]);
    const res = deserializeSnippets(arr);
    expect(res.map((s) => s.name)).toEqual(['A', 'Only name', 'B']);
    expect(res[0].blocks).toEqual([{ type: 'p', text: 'x' }]);
    expect(res[0].id.length).toBeGreaterThan(0);
    expect(res[1].blocks).toEqual([]);
    expect(res[2].blocks).toEqual([{ type: 'p', text: 'Y' }]);
  });

  it('дубли id получают новый id, некорректные элементы отбрасываются', () => {
    const json = JSON.stringify([
      { id: 'dup', name: 'Первый', blocks: [{ type: 'p', text: '1' }] },
      { id: 'dup', name: 'Второй', blocks: [{ type: 'p', text: '2' }] },
    ]);
    const res = deserializeSnippets(json);
    expect(res).toHaveLength(2);
    expect(res[0].id).toBe('dup');
    expect(res[1].id).not.toBe('dup');
    expect(res[1].name).toBe('Второй');
    expect(normalizeSnippet(null)).toBeNull();
    expect(normalizeSnippet('строка')).toBeNull();
    expect(normalizeSnippet({})).toBeNull();
    expect(serializeSnippets([null as never, lib[0]])).toContain('"u1"');
  });
});

describe('библиотека и хранилище', () => {
  it('upsertSnippet добавляет и заменяет по id, не мутируя исходный список', () => {
    const a = createSnippet({ id: 'a', name: 'A', blocks: [{ type: 'p', text: '1' }] });
    const b = createSnippet({ id: 'b', name: 'B', blocks: [{ type: 'p', text: '2' }] });
    const list = [a];
    const added = upsertSnippet(list, b);
    expect(added.map((s) => s.id)).toEqual(['a', 'b']);
    expect(list).toHaveLength(1);

    const b2 = { ...b, name: 'B2' };
    const replaced = upsertSnippet(added, b2);
    expect(replaced.map((s) => s.name)).toEqual(['A', 'B2']);
    expect(added[1].name).toBe('B');

    const removed = removeSnippet(replaced, 'a');
    expect(removed.map((s) => s.id)).toEqual(['b']);
    expect(replaced).toHaveLength(2);
    expect(removeSnippet(replaced, 'нет')).toEqual(replaced);
  });

  it('withBuiltinSnippets добавляет встроенные и не дублирует переопределённые id', () => {
    expect(withBuiltinSnippets()).toEqual(builtinSnippets());
    const custom = createSnippet({ id: 'user-1', name: 'Мой', blocks: [] });
    const merged = withBuiltinSnippets([custom]);
    expect(merged).toHaveLength(BUILTIN_SNIPPETS.length + 1);
    expect(merged[merged.length - 1].id).toBe('user-1');
    const ids = merged.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    const override = createSnippet({
      id: 'builtin-table',
      name: 'Своя таблица',
      blocks: [{ type: 'p', text: 'x' }],
    });
    const overridden = withBuiltinSnippets([override]);
    expect(overridden).toHaveLength(BUILTIN_SNIPPETS.length);
    expect(overridden.filter((s) => s.id === 'builtin-table')).toHaveLength(1);
    expect(overridden[overridden.length - 1].name).toBe('Своя таблица');
    expect(withBuiltinSnippets([null as never, {} as never]).length).toBe(BUILTIN_SNIPPETS.length);
  });

  it('loadSnippetLibrary/saveSnippetLibrary работают через localStorage', () => {
    const data = new Map<string, string>();
    const mockStorage: Storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
      clear: () => data.clear(),
      key: (i: number) => Array.from(data.keys())[i] ?? null,
      get length() {
        return data.size;
      },
    };
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    try {
      expect(loadSnippetLibrary()).toEqual(builtinSnippets());

      const user = createSnippet({ id: 'user-1', name: 'Мой', blocks: [{ type: 'p', text: 'x' }] });
      saveSnippetLibrary([user]);
      const raw = data.get(SNIPPETS_STORAGE_KEY);
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw ?? '{}').version).toBe(SNIPPETS_VERSION);

      const loaded = loadSnippetLibrary();
      expect(loaded).toHaveLength(BUILTIN_SNIPPETS.length + 1);
      expect(loaded[loaded.length - 1].id).toBe('user-1');
      expect(loaded.some((s) => s.id === 'builtin-meeting')).toBe(true);
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else delete (globalThis as { localStorage?: Storage }).localStorage;
    }
  });
});
