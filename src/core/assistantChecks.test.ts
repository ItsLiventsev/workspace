import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  assistantDaySummary,
  convertMarkdownList,
  DEFAULT_KEYWORD_TAG_RULES,
  detectCodeLanguage,
  extractCodeBlocks,
  lintSummary,
  lintText,
  listToChecklistBlocks,
  listToMermaid,
  normalizeCodeLanguage,
  suggestTagsByKeywords,
} from './assistantChecks';

describe('lintText: линтер текста', () => {
  it('пустой и нестроковый вход → пустой список', () => {
    expect(lintText('')).toEqual([]);
    // @ts-expect-error проверяем устойчивость к некорректному входу
    expect(lintText(null)).toEqual([]);
  });

  it('находит повторяющееся рядом слово без учёта регистра', () => {
    const issues = lintText('Это это странно.');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'repeated-word',
      severity: 'warning',
      index: 0,
      line: 1,
      column: 1,
      snippet: 'Это это',
      replacement: 'Это',
    });
    expect(issues[0].message).toBe('Повтор слова «Это»');

    // Повтор через перенос строки не считается соседним.
    expect(lintText('слово\nслово')).toEqual([]);
    // Однобуквенные слова не проверяются.
    expect(lintText('и и')).toEqual([]);
  });

  it('находит двойные пробелы, но игнорирует ведущий отступ', () => {
    const issues = lintText('Привет  мир');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'double-space',
      severity: 'info',
      index: 6,
      column: 7,
      snippet: '  ',
      replacement: ' ',
    });
    expect(lintText('   отступ')).toEqual([]);
  });

  it('находит прямые кавычки и предлагает «ёлочки»', () => {
    const text = 'Он сказал "привет" громко';
    const issues = lintText(text);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'straight-quotes',
      severity: 'warning',
      index: text.indexOf('"'),
      snippet: '"привет"',
      replacement: '«привет»',
    });
  });

  it('находит дефис вместо тире, не трогая дефис внутри слов', () => {
    const text = 'Встреча - завтра';
    const issues = lintText(text);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'wrong-dash',
      severity: 'info',
      index: text.indexOf('-'),
      snippet: '-',
      replacement: '—',
    });
    expect(lintText('кто-то')).toEqual([]);

    const doubleIssues = lintText('а -- б');
    expect(doubleIssues[0].rule).toBe('wrong-dash');
    expect(doubleIssues[0].snippet).toBe('--');
    expect(doubleIssues[0].replacement).toBe('—');
  });

  it('рекомендует «ё» и сохраняет регистр, не трогая спорные слова', () => {
    const issues = lintText('Еще один текст');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: 'missing-yo',
      severity: 'info',
      index: 0,
      snippet: 'Еще',
      replacement: 'Ещё',
    });
    expect(issues[0].message).toContain('Ещё');

    expect(lintText('Все люди')).toEqual([]);
    const upper = lintText('ЕЩЕ');
    expect(upper[0].replacement).toBe('ЕЩЁ');

    // Отключение проверки «ё».
    expect(lintText('еще', { checkYo: false })).toEqual([]);
  });

  it('не проверяет содержимое fenced-блоков и инлайн-кода', () => {
    const fenced = ['```', 'еще  еще "x" a - b', '```'].join('\n');
    expect(lintText(fenced)).toEqual([]);
    expect(lintText('Код `еще  еще` ок')).toEqual([]);
    expect(lintText('~~~\nеще\n~~~')).toEqual([]);
  });

  it('сортирует замечания по позиции и считает строку/столбец', () => {
    const issues = lintText('Привет  "мир" еще');
    expect(issues.map((i) => i.rule)).toEqual([
      'double-space',
      'straight-quotes',
      'missing-yo',
    ]);
    expect(issues.map((i) => i.index)).toEqual([6, 8, 14]);

    const multiline = lintText('Первая строка\nВторая  строка');
    expect(multiline).toHaveLength(1);
    expect(multiline[0]).toMatchObject({
      rule: 'double-space',
      line: 2,
      column: 7,
      index: 20,
    });
  });

  it('учитывает limit и сводку по важности', () => {
    expect(lintText('Привет  мир  еще', { limit: 1 })).toHaveLength(1);
    expect(lintText('Привет  мир  еще', { limit: 0 })).toEqual([]);

    const issues = lintText('Привет  "мир" еще');
    expect(lintSummary(issues)).toEqual({ error: 0, warning: 1, info: 2 });
    expect(lintSummary([])).toEqual({ error: 0, warning: 0, info: 0 });
  });
});

describe('detectCodeLanguage и extractCodeBlocks', () => {
  it('нормализует объявленные языки и их псевдонимы', () => {
    expect(normalizeCodeLanguage('TypeScript')).toBe('ts');
    expect(normalizeCodeLanguage('PY')).toBe('python');
    expect(normalizeCodeLanguage('yml')).toBe('yaml');
    expect(normalizeCodeLanguage('sh')).toBe('bash');
    expect(normalizeCodeLanguage('')).toBe('text');
    expect(normalizeCodeLanguage('unknown-lang')).toBe('unknown-lang');
  });

  it('доверяет явно объявленному языку', () => {
    expect(detectCodeLanguage('любой текст', 'typescript')).toEqual({
      language: 'ts',
      confidence: 1,
      guessed: false,
    });
    // «text»/«plain» считаются отсутствием объявления — работает эвристика.
    const plain = detectCodeLanguage('def f():\n    return 1', 'text');
    expect(plain.guessed).toBe(true);
    expect(plain.language).toBe('python');
  });

  it('пустой код → text с нулевой уверенностью', () => {
    expect(detectCodeLanguage('')).toEqual({
      language: 'text',
      confidence: 0,
      guessed: true,
    });
    expect(detectCodeLanguage('   \n  ')).toEqual({
      language: 'text',
      confidence: 0,
      guessed: true,
    });
  });

  it('распознаёт основные языки по эвристикам', () => {
    const cases: Array<[string, string]> = [
      ['{"a": 1, "b": [2, 3]}', 'json'],
      ['def add(a, b):\n    return a + b', 'python'],
      ['<div class="card">Привет</div>', 'html'],
      ['body {\n  color: red;\n  margin: 0;\n}', 'css'],
      ['const x: number = 1;\ninterface Foo { a: string }', 'ts'],
      ['const title: string = "x";\nfunction App() {\n  return (\n    <div>{title}</div>\n  )\n}', 'tsx'],
      ['const el = <span>Привет</span>;\nfunction render() {\n  return (\n    <span>{el}</span>\n  );\n}', 'jsx'],
      ['const a = 1;\nconsole.log(a);', 'js'],
      ['SELECT id, name FROM users WHERE active = 1', 'sql'],
      ['#!/usr/bin/env bash\nset -e\necho "ok"', 'bash'],
      ['name: project\nversion: 1.0\ntags:\n  - a\n  - b', 'yaml'],
      ['package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("hi")\n}', 'go'],
      ['fn main() {\n    let mut x = 5;\n    println!("{}", x);\n}', 'rust'],
      ['public class Main {\n  public static void main(String[] args) {\n    System.out.println("hi");\n  }\n}', 'java'],
      ['using System;\nclass Program { static void Main() { Console.WriteLine("hi"); } }', 'csharp'],
      ['#include <iostream>\nint main() { std::cout << "hi"; return 0; }', 'cpp'],
      ["def greet(name)\n  puts name\nend", 'ruby'],
      ['<?php echo "hi"; ?>', 'php'],
      ['# Заголовок\n\n**Жирный** текст', 'markdown'],
    ];
    for (const [code, expected] of cases) {
      const res = detectCodeLanguage(code);
      expect(res.guessed).toBe(true);
      expect(res.language).toBe(expected);
      expect(res.confidence).toBeGreaterThan(0);
      expect(res.confidence).toBeLessThanOrEqual(1);
    }
  });

  it('текст без признаков → text, уверенность 0', () => {
    expect(detectCodeLanguage('просто несколько слов без разметки')).toEqual({
      language: 'text',
      confidence: 0,
      guessed: true,
    });
  });

  it('извлекает fenced-блоки с номерами строк и языками', () => {
    const md = [
      '# Демо',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '```',
      'def add(a, b):',
      '    return a + b',
      '```',
      '~~~yaml',
      'name: demo',
      '~~~',
    ].join('\n');
    const blocks = extractCodeBlocks(md);
    expect(blocks).toHaveLength(3);

    expect(blocks[0]).toEqual({
      language: 'ts',
      declared: 'ts',
      code: 'const x = 1;',
      startLine: 4,
      guessed: false,
      confidence: 1,
    });
    expect(blocks[1].language).toBe('python');
    expect(blocks[1].declared).toBe('');
    expect(blocks[1].guessed).toBe(true);
    expect(blocks[1].code).toBe('def add(a, b):\n    return a + b');
    expect(blocks[1].startLine).toBe(8);
    expect(blocks[1].confidence).toBeGreaterThan(0);

    expect(blocks[2]).toMatchObject({
      language: 'yaml',
      declared: 'yaml',
      code: 'name: demo',
      startLine: 12,
      guessed: false,
    });
  });

  it('обрабатывает незакрытый фенс и текст без блоков', () => {
    const blocks = extractCodeBlocks('```\ndef f():\n    return 1\n');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].language).toBe('python');
    expect(blocks[0].guessed).toBe(true);
    expect(blocks[0].code).toContain('def f():');

    expect(extractCodeBlocks('')).toEqual([]);
    expect(extractCodeBlocks('Просто текст без блоков')).toEqual([]);
  });
});

describe('преобразование markdown-списка', () => {
  const list = [
    '- Купить хлеб',
    '  - [ ] Взять батон',
    '- [x] Позвонить маме',
    '1. Первый',
    '2) Второй',
  ].join('\n');

  it('строит Mermaid flowchart через outlineToMermaid', () => {
    const mermaid = listToMermaid(list);
    expect(mermaid.split('\n')[0]).toBe('flowchart TD');
    expect(mermaid).toContain('n1["Купить хлеб"]');
    expect(mermaid).toContain('n2["Взять батон"]');
    expect(mermaid).toContain('n1 --> n2');
    expect(mermaid).toContain('n3["Позвонить маме"]');
    expect(mermaid).toContain('n4["Первый"]');
    expect(mermaid).toContain('n5["Второй"]');
    expect(mermaid).not.toContain('n1 --> n3');

    expect(listToMermaid(list, { dir: 'LR' }).split('\n')[0]).toBe('flowchart LR');
    expect(listToMermaid('')).toBe('');
  });

  it('convertMarkdownList возвращает Mermaid, todo-блоки и markdown-чек-лист', () => {
    const conv = convertMarkdownList(list);
    expect(conv.count).toBe(5);
    expect(conv.checklist).toHaveLength(5);
    expect(conv.checklist.every((b) => b.type === 'todo')).toBe(true);
    expect(conv.checklist.map((b) => b.text)).toEqual([
      'Купить хлеб',
      'Взять батон',
      'Позвонить маме',
      'Первый',
      'Второй',
    ]);
    expect(conv.checklist.map((b) => Boolean(b.checked))).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(conv.checklist[1].indent).toBe(1);
    expect(conv.checklist[0].indent).toBeUndefined();

    expect(conv.mermaid).toBe(listToMermaid(list));
    expect(conv.markdown).toBe(
      [
        '- [ ] Купить хлеб',
        '  - [ ] Взять батон',
        '- [x] Позвонить маме',
        '- [ ] Первый',
        '- [ ] Второй',
      ].join('\n'),
    );
  });

  it('пустой список → пустые результаты', () => {
    expect(convertMarkdownList('')).toEqual({
      mermaid: '',
      checklist: [],
      markdown: '',
      count: 0,
    });
    expect(listToChecklistBlocks('')).toEqual([]);
    expect(listToChecklistBlocks(list)).toHaveLength(5);
  });
});

describe('assistantDaySummary: сводка дня', () => {
  const pages: Page[] = [
    {
      id: 'p1',
      title: 'Работа',
      tags: ['работа', 'сегодня'],
      edited: '2027-03-05T18:00:00Z',
      blocks: [
        { id: 'b1', type: 'todo', text: 'Сделать отчёт @2027-03-05 !high' },
        { id: 'b2', type: 'todo', text: 'Готовая задача @2027-03-05', checked: true },
        { id: 'b3', type: 'todo', text: 'Просрочка @2027-03-01' },
        { id: 'b4', type: 'todo', text: 'Будущее @2027-03-10' },
        { id: 'b5', type: 'p', text: 'Заметка #инлайн' },
      ],
    },
    {
      id: 'p2',
      title: 'Учёба',
      tags: ['учёба'],
      edited: '2027-03-05T09:00:00Z',
      blocks: [{ id: 'c1', type: 'todo', text: 'Конспект @2027-03-05' }],
    },
    {
      id: 'p3',
      title: 'Старая',
      tags: ['архив'],
      edited: '2027-03-04T10:00:00Z',
      blocks: [],
    },
    {
      id: 'p4',
      title: 'Без даты',
      tags: ['работа'],
      blocks: [],
    },
  ];

  it('собирает задачи, завершённые, просроченные, недавние и теги', () => {
    const res = assistantDaySummary(pages, '2027-03-05');
    expect(res.date).toBe('2027-03-05');
    expect(res.pageCount).toBe(4);
    expect(res.counts).toEqual({ open: 2, overdue: 1, done: 1 });
    expect(res.open.map((t) => t.pageId).sort()).toEqual(['p1', 'p2']);
    expect(res.done.map((t) => t.text)).toEqual(['Готовая задача']);
    expect(res.overdue.map((t) => t.text)).toEqual(['Просрочка']);
    expect(res.open.find((t) => t.pageId === 'p1')?.priority).toBe('high');

    // Недавние: только страницы, изменённые в этот день, новые сверху.
    expect(res.recent).toEqual([
      { id: 'p1', title: 'Работа', edited: '2027-03-05T18:00:00Z' },
      { id: 'p2', title: 'Учёба', edited: '2027-03-05T09:00:00Z' },
    ]);

    // Теги затронутых страниц (задачи дня + недавние), по частоте и алфавиту.
    expect(res.tags).toEqual([
      { tag: 'инлайн', count: 1 },
      { tag: 'работа', count: 1 },
      { tag: 'сегодня', count: 1 },
      { tag: 'учёба', count: 1 },
    ]);
  });

  it('учитывает recentLimit и maxTags', () => {
    const res = assistantDaySummary(pages, '2027-03-05', {
      recentLimit: 1,
      maxTags: 2,
    });
    expect(res.recent.map((p) => p.id)).toEqual(['p1']);
    expect(res.tags).toHaveLength(2);

    const noExtras = assistantDaySummary(pages, '2027-03-05', {
      recentLimit: 0,
      maxTags: 0,
    });
    expect(noExtras.recent).toEqual([]);
    expect(noExtras.tags).toEqual([]);
    expect(noExtras.counts.open).toBe(2);
  });

  it('невалидная дата или пустой список → пустая сводка', () => {
    const bad = assistantDaySummary(pages, '2027-02-30');
    expect(bad.open).toEqual([]);
    expect(bad.done).toEqual([]);
    expect(bad.overdue).toEqual([]);
    expect(bad.counts).toEqual({ open: 0, overdue: 0, done: 0 });
    expect(bad.recent).toEqual([]);
    expect(bad.tags).toEqual([]);
    expect(bad.pageCount).toBe(4);

    const empty = assistantDaySummary([], '2027-03-05');
    expect(empty.counts).toEqual({ open: 0, overdue: 0, done: 0 });
    expect(empty.pageCount).toBe(0);
  });

  it('день без задач и правок → пустые списки, но pageCount сохраняется', () => {
    const res = assistantDaySummary(pages, '2026-01-01');
    expect(res.counts).toEqual({ open: 0, overdue: 0, done: 0 });
    expect(res.open).toEqual([]);
    expect(res.overdue).toEqual([]);
    expect(res.done).toEqual([]);
    expect(res.recent).toEqual([]);
    expect(res.tags).toEqual([]);
    expect(res.pageCount).toBe(4);
  });

  it('более поздняя дата делает незакрытые задачи просроченными', () => {
    const res = assistantDaySummary(pages, '2027-04-01');
    // Просрочены b1 и c1 (срок 03-05), b3 (03-01) и b4 (03-10); выполненная b2 не входит.
    expect(res.counts).toEqual({ open: 0, overdue: 4, done: 0 });
    expect(res.open).toEqual([]);
    expect(res.recent).toEqual([]);
    expect(res.tags.map((t) => t.tag)).toEqual([
      'инлайн',
      'работа',
      'сегодня',
      'учёба',
    ]);
  });
});

describe('suggestTagsByKeywords: авто-подбор тегов', () => {
  it('подбирает теги по ключевым словам правил', () => {
    const text = 'Сегодня была тренировка и спорт, вечером рецепт ужина';
    const first = suggestTagsByKeywords(text);
    const second = suggestTagsByKeywords(text);
    expect(second).toEqual(first);

    const health = first.find((s) => s.tag === 'здоровье');
    expect(health?.source).toBe('keyword');
    expect(health?.matched).toEqual(expect.arrayContaining(['спорт', 'тренировка']));
    expect(health?.existing).toBe(false);

    const recipes = first.find((s) => s.tag === 'рецепты');
    expect(recipes?.source).toBe('keyword');
    expect(recipes?.matched).toEqual(expect.arrayContaining(['рецепт', 'ужин']));
  });

  it('сохраняет каноническое написание существующего тега', () => {
    const res = suggestTagsByKeywords('Проект и задача: обсудили дедлайн', {
      existingTags: ['#Работа'],
    });
    const work = res.find((s) => s.tag.toLowerCase() === 'работа');
    expect(work).toBeDefined();
    expect(work?.tag).toBe('Работа');
    expect(work?.existing).toBe(true);
    expect(work?.source).toBe('existing');
    expect(work?.matched).toEqual(
      expect.arrayContaining(['проект', 'задача', 'дедлайн']),
    );
  });

  it('добавляет частотные подсказки из suggestTags', () => {
    const res = suggestTagsByKeywords('Бананы ананасы бананы ананасы бананы');
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].tag).toBe('бананы');
    expect(res[0].source).toBe('frequency');
    expect(res[0].existing).toBe(false);
    expect(res[0].count).toBe(3);
  });

  it('поддерживает пользовательские правила, limit и пустой текст', () => {
    const custom = suggestTagsByKeywords('Играл в шахматы вечером', {
      rules: [{ tag: 'хобби', keywords: ['шахматы'] }],
    });
    const hobby = custom.find((s) => s.tag === 'хобби');
    expect(hobby?.source).toBe('keyword');
    expect(hobby?.matched).toEqual(['шахматы']);

    expect(suggestTagsByKeywords('')).toEqual([]);
    expect(suggestTagsByKeywords('   ')).toEqual([]);
    expect(suggestTagsByKeywords('Проект и задача', { limit: 0 })).toEqual([]);
    expect(suggestTagsByKeywords('Проект и задача', { limit: 1 })).toHaveLength(1);
  });

  it('встроенные правила не пусты и не содержат дублей тегов', () => {
    expect(DEFAULT_KEYWORD_TAG_RULES.length).toBeGreaterThanOrEqual(5);
    const tags = DEFAULT_KEYWORD_TAG_RULES.map((r) => r.tag.toLowerCase());
    expect(new Set(tags).size).toBe(tags.length);
    for (const rule of DEFAULT_KEYWORD_TAG_RULES) {
      expect(rule.keywords.length).toBeGreaterThan(0);
    }
  });
});
