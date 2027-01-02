import { describe, expect, it } from 'vitest';
import { getRuntimeLocale, setRuntimeLocale } from './i18n';
import { parseMermaid } from './mermaid';
import {
  bm25Search,
  csvToMarkdownTable,
  daySummary,
  detectTextStats,
  isValidIsoDate,
  listToChecklist,
  outlineToMermaid,
  parseDelimited,
  parseTodoMeta,
  similarPages,
  stemWord,
  suggestTags,
  summarizeText,
  toMarkdownTable,
  tokenize,
} from './heuristics';
import type { Page } from './types';

/** Страница с блоками-абзацами для тестов. */
const mkPage = (
  id: string,
  title: string,
  texts: string[],
  tags: string[] = [],
): Page => ({
  id,
  fileName: id,
  title,
  tags,
  blocks: texts.map((text, i) => ({ id: `${id}-b${i}`, type: 'p', text })),
});

describe('токенизация и стемминг', () => {
  it('tokenize: Unicode-слова в нижнем регистре, пунктуация отбрасывается', () => {
    expect(tokenize('Привет, мир! Hello-world 42')).toEqual([
      'привет',
      'мир',
      'hello',
      'world',
      '42',
    ]);
    expect(tokenize('')).toEqual([]);
    expect(tokenize('   ...  ')).toEqual([]);
  });

  it('stemWord сводит русские словоформы к одной основе', () => {
    expect(stemWord('заметки')).toBe(stemWord('заметка'));
    expect(stemWord('заметкам')).toBe(stemWord('заметки'));
    expect(stemWord('страницы')).toBe(stemWord('страница'));
    expect(stemWord('обучение')).toBe(stemWord('обучения'));
    expect(stemWord('поиск')).toBe('поиск');
  });

  it('stemWord сводит английские словоформы и нормализует ё → е', () => {
    expect(stemWord('notes')).toBe(stemWord('note'));
    expect(stemWord('searches')).toBe(stemWord('search'));
    expect(stemWord('searching')).toBe('search');
    expect(stemWord('studies')).toBe('study');
    expect(stemWord('ёлка')).toBe(stemWord('елка'));
    expect(stemWord('')).toBe('');
  });

  it('русская морфология heuristics не зависит от локали (EN и псевдолокаль)', () => {
    const prev = getRuntimeLocale();
    try {
      for (const locale of ['en', 'x-pseudo']) {
        setRuntimeLocale(locale);
        expect(stemWord('заметки')).toBe(stemWord('заметка'));
        expect(stemWord('обучение')).toBe(stemWord('обучения'));
        expect(stemWord('ёлка')).toBe(stemWord('елка'));
        expect(tokenize('Привет, мир!')).toEqual(['привет', 'мир']);
      }
    } finally {
      setRuntimeLocale(prev);
    }
  });
});

describe('summarizeText', () => {
  const RU_TEXT = [
    'Машинное обучение — это раздел искусственного интеллекта.',
    'Сегодня погода в городе была солнечной и тёплой.',
    'Машинное обучение позволяет находить закономерности в данных.',
    'Машинное обучение применяется в поиске и рекомендациях.',
  ].join(' ');

  it('пустой и пробельный текст → пустое резюме', () => {
    expect(summarizeText('')).toEqual({ summary: '', sentences: [], keyPhrases: [] });
    expect(summarizeText('   \n\t  ')).toEqual({ summary: '', sentences: [], keyPhrases: [] });
  });

  it('короткий текст из одного предложения возвращается целиком', () => {
    const res = summarizeText('Короткий текст.');
    expect(res.summary).toBe('Короткий текст.');
    expect(res.sentences).toEqual(['Короткий текст.']);
    expect(res.keyPhrases).toContain('текст');
  });

  it('русский текст: выбирает частотные предложения и сохраняет исходный порядок', () => {
    const res = summarizeText(RU_TEXT, { maxSentences: 2 });
    expect(res.sentences).toHaveLength(2);
    expect(res.summary).toContain('Машинное обучение');
    expect(res.summary).toContain('закономерности');
    expect(res.summary).not.toContain('погода');
    expect(res.summary.indexOf('искусственного')).toBeLessThan(
      res.summary.indexOf('закономерности'),
    );
    expect(res.keyPhrases[0]).toBe('машинное обучение');
  });

  it('maxSentences=1 даёт одно лучшее предложение (с бонусом лид-предложению)', () => {
    const res = summarizeText(RU_TEXT, { maxSentences: 1 });
    expect(res.sentences).toHaveLength(1);
    expect(res.summary).toBe(
      'Машинное обучение — это раздел искусственного интеллекта.',
    );
  });

  it('некорректный maxSentences (0) приводится к одному предложению', () => {
    const res = summarizeText(RU_TEXT, { maxSentences: 0 });
    expect(res.sentences).toHaveLength(1);
    expect(res.summary.length).toBeGreaterThan(0);
  });

  it('maxChars ограничивает длину резюме с многоточием', () => {
    const res = summarizeText(RU_TEXT, { maxSentences: 3, maxChars: 40 });
    expect(res.summary.length).toBeLessThanOrEqual(40);
    expect(res.summary.endsWith('…')).toBe(true);
  });

  it('maxKeyPhrases=0 отключает ключевые фразы', () => {
    const res = summarizeText(RU_TEXT, { maxKeyPhrases: 0 });
    expect(res.keyPhrases).toEqual([]);
    expect(res.summary.length).toBeGreaterThan(0);
  });

  it('английский текст: отбирает частотные предложения', () => {
    const text = [
      'Cats are independent animals.',
      'The stock market fell sharply today.',
      'Cats are popular pets in many homes.',
      'Cats are known for their agility.',
    ].join(' ');
    const res = summarizeText(text, { maxSentences: 2 });
    expect(res.sentences).toHaveLength(2);
    expect(res.summary).toContain('Cats');
    expect(res.summary).not.toContain('stock');
  });

  it('десятичные дроби и сокращения не разрывают предложение', () => {
    const res = summarizeText('Версия 3.14 вышла вчера. Она стабильна.');
    expect(res.sentences).toHaveLength(2);
    expect(res.sentences[0]).toBe('Версия 3.14 вышла вчера.');
  });

  it('markdown-разметка и код-фенсы не попадают в резюме', () => {
    const text = [
      '# Заголовок',
      '```js',
      'const x = 1;',
      '```',
      '- Первый пункт про котов.',
      '- Второй пункт про собак.',
    ].join('\n');
    const res = summarizeText(text);
    expect(res.summary).not.toContain('const x');
    expect(res.summary).not.toContain('#');
    expect(res.summary).toContain('Первый пункт');
  });
});

describe('similarPages', () => {
  const pages: Page[] = [
    mkPage('cats', 'Коты', ['Коты — независимые животные. Уход за котами прост.'], ['животные']),
    mkPage('stocks', 'Акции', ['Курс акций на бирже вырос.'], ['финансы']),
    mkPage('pets', 'Питомцы', ['Домашние питомцы: кошки и коты. Коты любят спать.']),
  ];

  it('находит похожие страницы по блокам и сортирует по убыванию оценки', () => {
    const res = similarPages('коты уход за котами', pages);
    expect(res.map((h) => h.page.id)).toEqual(['cats', 'pets']);
    expect(res[0].score).toBeGreaterThan(res[1].score);
    expect(res[0].score).toBeLessThanOrEqual(1);
    expect(res[0].score).toBeGreaterThan(0);
    expect(res[0].terms).toContain('кот');
    expect(res[0].terms).toContain('уход');
    // Страница про акции не имеет общих слов и не попадает в результат.
    expect(res.some((h) => h.page.id === 'stocks')).toBe(false);
  });

  it('поддерживает упрощённые документы с полем text', () => {
    const res = similarPages('TypeScript типы', [
      { id: 'ts', title: 'TypeScript', text: 'TypeScript типы и интерфейсы' },
      { id: 'py', title: 'Python', text: 'Python списки и словари' },
    ]);
    expect(res).toHaveLength(1);
    expect(res[0].page.id).toBe('ts');
    expect(res[0].score).toBeGreaterThan(0);
  });

  it('идентичные запрос и документ дают близость ~1', () => {
    const res = similarPages('кошки спят дома', [{ id: 'x', text: 'кошки спят дома' }]);
    expect(res).toHaveLength(1);
    expect(res[0].score).toBeCloseTo(1, 5);
  });

  it('пустые/неинформативные входы → пустой список', () => {
    expect(similarPages('', pages)).toEqual([]);
    expect(similarPages('   ', pages)).toEqual([]);
    expect(similarPages('коты', [])).toEqual([]);
    expect(similarPages('и в на', pages)).toEqual([]);
  });

  it('учитывает limit, minScore и maxTerms', () => {
    expect(similarPages('коты уход за котами', pages, { limit: 1 })).toHaveLength(1);
    expect(similarPages('коты уход за котами', pages, { maxTerms: 1 })[0].terms).toHaveLength(1);
    expect(similarPages('коты уход за котами', pages, { minScore: 1.1 })).toEqual([]);
  });
});

describe('bm25Search', () => {
  const docs: Page[] = [
    mkPage('p1', 'Поиск заметок', [
      'Поиск по заметкам работает быстро. Поиск заметок важен.',
    ]),
    mkPage('p2', 'Рецепт борща', ['Сварите борщ со свёклой и капустой.']),
    mkPage('p3', 'Заметки', ['Короткая заметка про поиск.'], ['поиск']),
  ];

  it('ранжирует релевантные страницы и отбрасывает нерелевантные', () => {
    const hits = bm25Search('поиск заметок', docs);
    expect(hits.map((h) => h.doc.id)).toEqual(['p1', 'p3']);
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
    expect(hits[0].matchedTerms).toEqual(['заметок', 'поиск']);
    expect(hits[0].index).toBe(0);
    expect(hits[1].index).toBe(2);
  });

  it('стемминг: запрос «заметка» находит «заметки» и «заметкам»', () => {
    const hits = bm25Search('заметка', docs);
    expect(hits.map((h) => h.doc.id)).toEqual(['p3', 'p1']);
    expect(hits.some((h) => h.doc.id === 'p2')).toBe(false);
  });

  it('работает со строками и фрагментами (LiteDoc с text)', () => {
    const hits = bm25Search('машинное обучение', [
      'Машинное обучение — это метод',
      'Рецепт супа',
    ]);
    expect(hits).toHaveLength(1);
    expect(hits[0].doc).toBe('Машинное обучение — это метод');
    expect(hits[0].matchedTerms).toEqual(['машинн', 'обуч']);

    const fragHits = bm25Search('алгоритм', [
      { id: 'a', text: 'Алгоритм сортировки' },
      { id: 'b', text: 'Рецепт пирога' },
    ]);
    expect(fragHits.map((h) => h.doc.id)).toEqual(['a']);
  });

  it('нормализует ё → е', () => {
    const hits = bm25Search('ёлка', ['Нарядная елка стоит в комнате', 'Сосна в лесу']);
    expect(hits).toHaveLength(1);
    expect(hits[0].doc).toBe('Нарядная елка стоит в комнате');
  });

  it('более частое вхождение терма даёт большую оценку', () => {
    const hits = bm25Search('кот', ['кот кот кот', 'кот собака птица']);
    expect(hits).toHaveLength(2);
    expect(hits[0].doc).toBe('кот кот кот');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  it('пустые входы, стоп-слова и limit', () => {
    expect(bm25Search('', docs)).toEqual([]);
    expect(bm25Search('поиск', [])).toEqual([]);
    expect(bm25Search('и в на', docs)).toEqual([]);
    expect(bm25Search('поиск заметок', docs, { limit: 1 })).toHaveLength(1);
    // Некорректные k1/b не ломают поиск.
    expect(bm25Search('поиск', docs, { k1: -1, b: 5 })).toHaveLength(2);
  });

  it('игнорирует блоки canvas и db', () => {
    const page: Page = {
      id: 'x',
      title: 'Страница',
      tags: [],
      blocks: [
        { id: 'c', type: 'canvas', text: 'уникальный_скрытый_терм' },
        { id: 'p', type: 'p', text: 'обычный текст' },
      ],
    };
    expect(bm25Search('уникальный_скрытый_терм', [page])).toEqual([]);
  });
});

describe('suggestTags', () => {
  it('канонизирует существующие теги и ставит их вперёд', () => {
    const text = 'Поиск по заметкам: заметки и поиск. Поиск помогает находить нужное.';
    const res = suggestTags(text, ['Поиск', 'Заметки', 'Отдых']);
    expect(res[0].tag).toBe('Поиск');
    expect(res[0].existing).toBe(true);
    expect(res[0].count).toBe(3);
    expect(res[1].tag).toBe('Заметки');
    expect(res[1].existing).toBe(true);
    expect(res[1].count).toBe(2);
    // Не встречающийся в тексте тег не предлагается.
    expect(res.some((s) => s.tag === 'Отдых')).toBe(false);
    // Нет дубля «поиск» в нижнем регистре рядом с каноническим «Поиск».
    expect(res.filter((s) => s.tag.toLowerCase() === 'поиск')).toHaveLength(1);
    // Свободные слова идут после существующих тегов.
    const free = res.filter((s) => !s.existing);
    expect(free.length).toBeGreaterThan(0);
    expect(free.every((s) => s.score < res[1].score)).toBe(true);
  });

  it('без существующих тегов предлагает частотные слова', () => {
    const res = suggestTags('Кошки любят спать. Кошки и коты.');
    expect(res[0]).toEqual({ tag: 'кошки', score: 2, count: 2, existing: false });
    expect(res).toHaveLength(4);
    expect(res.map((s) => s.tag)).not.toContain('и');
  });

  it('поддерживает многословные существующие теги', () => {
    const res = suggestTags('Составил рабочий план на неделю', ['Рабочий план', 'спорт']);
    expect(res[0].tag).toBe('Рабочий план');
    expect(res[0].existing).toBe(true);
    expect(res.some((s) => s.tag === 'спорт')).toBe(false);
  });

  it('нормализует # и пробелы в существующих тегах', () => {
    const res = suggestTags('Работа кипит', ['  #Работа  ']);
    expect(res[0].tag).toBe('Работа');
    expect(res[0].existing).toBe(true);
  });

  it('учитывает limit, minCount и minLength; пустой текст → []', () => {
    const text = 'Кошки любят спать. Кошки и коты.';
    expect(suggestTags(text, [], { limit: 2 })).toHaveLength(2);
    expect(suggestTags(text, [], { minCount: 2 }).map((s) => s.tag)).toEqual(['кошки']);
    expect(suggestTags(text, [], { minLength: 5 }).every((s) => s.tag.length >= 5)).toBe(true);
    expect(suggestTags('')).toEqual([]);
    expect(suggestTags('   ')).toEqual([]);
  });
});

describe('outlineToMermaid', () => {
  it('строит вложенный flowchart с валидными id и связями по отступам', () => {
    const text = [
      '- План',
      '  - Исследование',
      '  - Разработка',
      '    - Тесты',
      '- Запуск',
    ].join('\n');
    const out = outlineToMermaid(text);
    expect(out).toBe(
      [
        'flowchart TD',
        '  n1["План"]',
        '  n2["Исследование"]',
        '  n1 --> n2',
        '  n3["Разработка"]',
        '  n1 --> n3',
        '  n4["Тесты"]',
        '  n3 --> n4',
        '  n5["Запуск"]',
      ].join('\n'),
    );
    // Результат разбирается штатным парсером Mermaid проекта.
    const graph = parseMermaid(out);
    expect(graph).not.toBeNull();
    expect(graph?.nodes).toHaveLength(5);
    expect(graph?.edges.map((e) => `${e.from}->${e.to}`)).toEqual([
      'n1->n2',
      'n1->n3',
      'n3->n4',
    ]);
  });

  it('нумерованный список, табуляция и чекбоксы', () => {
    const text = ['1. Первый', '\t- Вложенный', '2. [x] Готово'].join('\n');
    const out = outlineToMermaid(text);
    expect(out).toContain('flowchart TD');
    expect(out).toContain('n1["Первый"]');
    expect(out).toContain('n2["Вложенный"]');
    expect(out).toContain('n3["Готово"]');
    expect(out).toContain('n1 --> n2');
    expect(out).not.toContain('--> n3');
  });

  it('экранирует кавычки, скобки, угловые скобки и амперсанд в подписях', () => {
    const out = outlineToMermaid('- Сказать "привет" [важно] & <ок>');
    expect(out).toContain(
      'n1["Сказать &quot;привет&quot; &#91;важно&#93; &amp; &lt;ок&gt;"]',
    );
  });

  it('пустой ввод и текст без списка → пустая строка; направление задаётся', () => {
    expect(outlineToMermaid('')).toBe('');
    expect(outlineToMermaid('просто абзац\n\nещё строка')).toBe('');
    expect(outlineToMermaid('- один', { dir: 'LR' })).toBe('flowchart LR\n  n1["один"]');
  });
});

describe('listToChecklist', () => {
  it('превращает список в todo-блоки с чекбоксами и вложенностью', () => {
    const text = [
      '- [ ] Купить хлеб',
      '  - [x] Батон',
      '- [ ] Позвонить маме',
      '1. [ ] Отправить отчёт',
      '[x] Просто флажок',
    ].join('\n');
    const blocks = listToChecklist(text);
    expect(blocks).toHaveLength(5);
    expect(blocks.every((b) => b.type === 'todo')).toBe(true);
    expect(blocks.map((b) => b.text)).toEqual([
      'Купить хлеб',
      'Батон',
      'Позвонить маме',
      'Отправить отчёт',
      'Просто флажок',
    ]);
    expect(blocks.map((b) => b.checked)).toEqual([false, true, false, false, true]);
    expect(blocks[0].indent).toBeUndefined();
    expect(blocks[1].indent).toBe(1);
    expect(blocks[2].indent).toBeUndefined();
    expect(new Set(blocks.map((b) => b.id)).size).toBe(5);
  });

  it('сохраняет метаданные в тексте задач и игнорирует не-список', () => {
    const blocks = listToChecklist('- Сделать @2027-01-05 !high\n- ');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].text).toBe('Сделать @2027-01-05 !high');
    expect(blocks[0].checked).toBe(false);
    expect(listToChecklist('Просто абзац\n\nЕщё строка')).toEqual([]);
    expect(listToChecklist('')).toEqual([]);
  });
});

describe('parseTodoMeta', () => {
  it('извлекает дату и приоритет, возвращая очищенный текст', () => {
    expect(parseTodoMeta('Купить хлеб @2027-01-05 !high')).toEqual({
      text: 'Купить хлеб',
      dates: ['2027-01-05'],
      due: '2027-01-05',
      priority: 'high',
    });
  });

  it('поддерживает русские алиасы приоритетов и регистр', () => {
    expect(parseTodoMeta('Сделать отчёт !важно до @2027-02-01')).toEqual({
      text: 'Сделать отчёт до',
      dates: ['2027-02-01'],
      due: '2027-02-01',
      priority: 'high',
    });
    expect(parseTodoMeta('Задача !MED')).toEqual({ text: 'Задача', dates: [], priority: 'med' });
    expect(parseTodoMeta('Задача !низко')).toEqual({
      text: 'Задача',
      dates: [],
      priority: 'low',
    });
    expect(parseTodoMeta('Задача !HIGH')).toEqual({
      text: 'Задача',
      dates: [],
      priority: 'high',
    });
  });

  it('несколько дат и приоритетов: все даты, срок — первая, приоритет — старший', () => {
    expect(parseTodoMeta('@2027-01-05 @2027-01-10 !low !high')).toEqual({
      text: '',
      dates: ['2027-01-05', '2027-01-10'],
      due: '2027-01-05',
      priority: 'high',
    });
  });

  it('убирает пробелы вокруг удалённых метаданных и перед пунктуацией', () => {
    expect(parseTodoMeta('Задача @2027-01-05, затем ещё')).toEqual({
      text: 'Задача, затем ещё',
      dates: ['2027-01-05'],
      due: '2027-01-05',
    });
    expect(parseTodoMeta('@2027-01-05 !low')).toEqual({
      text: '',
      dates: ['2027-01-05'],
      due: '2027-01-05',
      priority: 'low',
    });
  });

  it('невалидные дата и приоритет остаются в тексте', () => {
    expect(parseTodoMeta('Задача @2027-02-30')).toEqual({
      text: 'Задача @2027-02-30',
      dates: [],
    });
    expect(parseTodoMeta('Сделать !urgent')).toEqual({
      text: 'Сделать !urgent',
      dates: [],
    });
  });

  it('пустой ввод и isValidIsoDate', () => {
    expect(parseTodoMeta('')).toEqual({ text: '', dates: [] });
    expect(parseTodoMeta('   ')).toEqual({ text: '', dates: [] });
    expect(isValidIsoDate('2027-01-05')).toBe(true);
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2027-02-29')).toBe(false);
    expect(isValidIsoDate('2027-13-01')).toBe(false);
    expect(isValidIsoDate('не дата')).toBe(false);
  });
});

describe('daySummary', () => {
  const p1: Page = {
    id: 'p1',
    title: 'Работа',
    tags: [],
    blocks: [
      { id: 'b1', type: 'todo', text: 'Сделать отчёт @2027-01-05 !high' },
      { id: 'b2', type: 'todo', text: 'Отправить письмо @2027-01-05', checked: true },
      { id: 'b3', type: 'todo', text: 'Позвонить клиенту @2027-01-03 !med' },
    ],
  };
  const p2: Page = {
    id: 'p2',
    title: 'Дом',
    tags: [],
    blocks: [
      { id: 'b1', type: 'todo', text: 'Купить продукты @2027-01-05 !low' },
      { id: 'b2', type: 'todo', text: 'Сходить в кино @2027-01-10' },
      { id: 'b3', type: 'todo', text: 'Без даты' },
      { id: 'b4', type: 'todo', text: 'Старое @2027-01-01', checked: true },
      { id: 'b5', type: 'p', text: 'Просто текст @2027-01-05' },
    ],
  };

  it('разделяет задачи на невыполненные, просроченные и выполненные на дату', () => {
    const s = daySummary([p1, p2], '2027-01-05');
    expect(s.date).toBe('2027-01-05');
    expect(s.counts).toEqual({ open: 2, overdue: 1, done: 1 });

    // Невыполненные на дату: сначала высокий приоритет.
    expect(s.open.map((t) => t.text)).toEqual(['Сделать отчёт', 'Купить продукты']);
    expect(s.open[0].priority).toBe('high');
    expect(s.open[1].priority).toBe('low');
    expect(s.open[0].pageId).toBe('p1');
    expect(s.open[0].pageTitle).toBe('Работа');
    expect(s.open[0].blockId).toBe('b1');
    expect(s.open[0].checked).toBe(false);
    expect(s.open[0].overdue).toBe(false);

    // Просроченная задача.
    expect(s.overdue).toHaveLength(1);
    expect(s.overdue[0]).toMatchObject({
      text: 'Позвонить клиенту',
      due: '2027-01-03',
      priority: 'med',
      overdue: true,
      checked: false,
    });

    // Выполненная на дату.
    expect(s.done).toHaveLength(1);
    expect(s.done[0]).toMatchObject({
      text: 'Отправить письмо',
      due: '2027-01-05',
      checked: true,
      overdue: false,
    });
  });

  it('на другую дату состав групп меняется', () => {
    const s = daySummary([p1, p2], '2027-01-03');
    expect(s.open.map((t) => t.text)).toEqual(['Позвонить клиенту']);
    expect(s.overdue).toEqual([]);
    expect(s.done).toEqual([]);
  });

  it('пустые страницы и некорректная дата → пустая сводка', () => {
    for (const bad of ['', '2027-02-30', 'abc']) {
      const s = daySummary([p1, p2], bad);
      expect(s.open).toEqual([]);
      expect(s.overdue).toEqual([]);
      expect(s.done).toEqual([]);
      expect(s.counts).toEqual({ open: 0, overdue: 0, done: 0 });
    }
    const empty = daySummary([], '2027-01-05');
    expect(empty.counts).toEqual({ open: 0, overdue: 0, done: 0 });
  });
});

describe('detectTextStats', () => {
  it('пустой и пробельный текст → нули и «—»', () => {
    expect(detectTextStats('')).toEqual({
      chars: 0,
      charsNoSpaces: 0,
      words: 0,
      uniqueWords: 0,
      sentences: 0,
      avgWordLength: 0,
      avgSentenceLength: 0,
      readingSeconds: 0,
      readingMinutes: 0,
      readability: 0,
      readabilityLabel: '—',
    });
    const ws = detectTextStats('   ');
    expect(ws.chars).toBe(3);
    expect(ws.words).toBe(0);
    expect(ws.sentences).toBe(0);
    expect(ws.readingMinutes).toBe(0);
    expect(ws.readabilityLabel).toBe('—');
  });

  it('считает слова, символы, предложения и время чтения', () => {
    const s = detectTextStats('Привет, мир! Это тест.');
    expect(s.chars).toBe(22);
    expect(s.charsNoSpaces).toBe(19);
    expect(s.words).toBe(4);
    expect(s.uniqueWords).toBe(4);
    expect(s.sentences).toBe(2);
    expect(s.avgWordLength).toBe(4);
    expect(s.avgSentenceLength).toBe(2);
    expect(s.readingSeconds).toBe(2);
    expect(s.readingMinutes).toBe(0.1);
    expect(s.readability).toBe(100);
    expect(s.readabilityLabel).toBe('легко');
  });

  it('простая фраза читается легче длинного текста из одного предложения', () => {
    const simple = detectTextStats('Мама мыла раму.');
    expect(simple.readability).toBe(82.7);
    expect(simple.readabilityLabel).toBe('легко');

    const long = detectTextStats(Array(200).fill('слово').join(' '));
    expect(long.words).toBe(200);
    expect(long.uniqueWords).toBe(1);
    expect(long.sentences).toBe(1);
    expect(long.avgSentenceLength).toBe(200);
    expect(long.readingSeconds).toBe(60);
    expect(long.readingMinutes).toBe(1);
    expect(long.readability).toBe(0);
    expect(long.readabilityLabel).toBe('очень сложно');
  });

  it('дефисные слова считаются одним словом', () => {
    const s = detectTextStats('кто-то пришёл');
    expect(s.words).toBe(2);
    expect(s.uniqueWords).toBe(2);
  });

  it('английский текст оценивается классической формулой Флеша', () => {
    const s = detectTextStats('The cat sat on the mat.');
    expect(s.words).toBe(6);
    expect(s.sentences).toBe(1);
    expect(s.readability).toBeGreaterThanOrEqual(0);
    expect(s.readability).toBeLessThanOrEqual(100);
    expect(s.readabilityLabel).not.toBe('—');
  });
});

describe('таблицы: CSV/TSV → markdown', () => {
  it('toMarkdownTable строит таблицу с заголовком и разделителем', () => {
    expect(
      toMarkdownTable([
        ['Имя', 'Балл'],
        ['Анна', '10'],
        ['Борис', '2'],
      ]),
    ).toBe(['| Имя | Балл |', '| --- | --- |', '| Анна | 10 |', '| Борис | 2 |'].join('\n'));
  });

  it('toMarkdownTable: выравнивание, экранирование, числа и рваные строки', () => {
    expect(
      toMarkdownTable(
        [
          ['a', 'b', 'c'],
          ['1', '2', '3'],
        ],
        { align: ['left', 'right', 'center'] },
      ),
    ).toBe(['| a | b | c |', '| :--- | ---: | :---: |', '| 1 | 2 | 3 |'].join('\n'));

    expect(toMarkdownTable([['Заголовок'], ['a|b\nc']])).toBe(
      ['| Заголовок |', '| --- |', '| a\\|b<br>c |'].join('\n'),
    );

    expect(
      toMarkdownTable([
        ['Имя', 'Балл'],
        ['Анна', 10],
        ['Борис'],
      ]),
    ).toBe(['| Имя | Балл |', '| --- | --- |', '| Анна | 10 |', '| Борис |  |'].join('\n'));

    // null/undefined превращаются в пустые ячейки.
    expect(toMarkdownTable([['a', null], [undefined, 1]])).toBe(
      ['| a |  |', '| --- | --- |', '|  | 1 |'].join('\n'),
    );
  });

  it('toMarkdownTable: пустой ввод → пустая строка', () => {
    expect(toMarkdownTable([])).toBe('');
    expect(toMarkdownTable([[]])).toBe('');
    expect(toMarkdownTable([['', '']])).toBe('');
  });

  it('parseDelimited: TSV, CSV с кавычками, точка с запятой, BOM и CRLF', () => {
    expect(parseDelimited('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);

    expect(parseDelimited('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);

    const csv = 'name,city,note\n"Иванов, Иван",Москва,"Сказал ""привет""\nи ушёл"';
    expect(parseDelimited(csv)).toEqual([
      ['name', 'city', 'note'],
      ['Иванов, Иван', 'Москва', 'Сказал "привет"\nи ушёл'],
    ]);

    expect(parseDelimited('\uFEFFa,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);

    expect(parseDelimited('a|b\n1|2', { delimiter: '|' })).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);

    expect(parseDelimited('a,b\n\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseDelimited('a\nb')).toEqual([['a'], ['b']]);
  });

  it('parseDelimited: пустой ввод → []', () => {
    expect(parseDelimited('')).toEqual([]);
    expect(parseDelimited('  \n ')).toEqual([]);
  });

  it('csvToMarkdownTable объединяет разбор и построение таблицы', () => {
    expect(csvToMarkdownTable('a;b\n1;2')).toBe(
      ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n'),
    );
    expect(csvToMarkdownTable('')).toBe('');
    expect(csvToMarkdownTable('Имя\tБалл\nАнна\t10')).toBe(
      ['| Имя | Балл |', '| --- | --- |', '| Анна | 10 |'].join('\n'),
    );
  });
});
