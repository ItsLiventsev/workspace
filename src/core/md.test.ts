import { describe, expect, it } from 'vitest';
import { parseMarkdown, parsePage, serializeBlock, serializePage, slugifyTitle, uniqueFileName } from './md';
import type { Page } from './types';

const page = (): Page => ({
  id: 'p1',
  title: 'Заметка о чём-то',
  tags: ['работа', 'личное'],
  created: '2027-01-01T12:00:00+03:00',
  edited: '2027-01-01T12:30:00+03:00',
  pinned: true,
  blocks: [
    { id: '1', type: 'h1', text: 'Заголовок' },
    { id: '2', type: 'p', text: 'Обычный текст' },
    { id: '3', type: 'bullets', text: 'пункт' },
    { id: '4', type: 'ordered', text: 'первый' },
    { id: '5', type: 'todo', text: 'сделать', checked: true },
    { id: '6', type: 'quote', text: 'цитата' },
    { id: '7', type: 'callout', text: 'важное' },
    { id: '8', type: 'code', text: 'npm test' },
    { id: '9', type: 'divider', text: '' },
    { id: '10', type: 'canvas', text: '', sketchFile: 'sketches/abc.json' },
    { id: '11', type: 'image', text: '', caption: 'схема', src: 'files/scheme.png' },
    { id: '12', type: 'pdf', text: '', src: 'pdf/scan.pdf' },
  ],
});

describe('serializeBlock', () => {
  it('writes each block type as markdown', () => {
    const p = page();
    expect(serializeBlock(p.blocks[0])).toBe('# Заголовок');
    expect(serializeBlock(p.blocks[2])).toBe('- пункт');
    expect(serializeBlock(p.blocks[3])).toBe('1. первый');
    expect(serializeBlock(p.blocks[4])).toBe('- [x] сделать');
    expect(serializeBlock(p.blocks[5])).toBe('> цитата');
    expect(serializeBlock(p.blocks[6])).toBe('> [!note] важное');
    expect(serializeBlock(p.blocks[7])).toBe('```\nnpm test\n```');
    expect(serializeBlock(p.blocks[8])).toBe('---');
    expect(serializeBlock(p.blocks[9])).toBe('<!-- itsnotes:canvas sketches/abc.json -->');
    expect(serializeBlock(p.blocks[10])).toBe('![схема](files/scheme.png)');
    expect(serializeBlock(p.blocks[11])).toBe('<!-- itsnotes:pdf pdf/scan.pdf -->');
  });
});

describe('serializePage / parsePage', () => {
  it('starts with frontmatter', () => {
    const md = serializePage(page());
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('title: "Заметка о чём-то"');
    expect(md).toContain('tags: ["работа", "личное"]');
    expect(md).toContain('pinned: true');
  });

  it('round-trips through parsePage', () => {
    const md = serializePage(page());
    const back = parsePage(md);
    expect(back.title).toBe('Заметка о чём-то');
    expect(back.tags).toEqual(['работа', 'личное']);
    expect(back.pinned).toBe(true);
    expect(back.created).toBe('2027-01-01T12:00:00+03:00');
    const types = back.blocks.map((b) => b.type);
    expect(types).toEqual([
      'h1',
      'p',
      'bullets',
      'ordered',
      'todo',
      'quote',
      'callout',
      'code',
      'divider',
      'canvas',
      'image',
      'pdf',
    ]);
    const todo = back.blocks[4];
    expect(todo.checked).toBe(true);
    expect(back.blocks[9].sketchFile).toBe('sketches/abc.json');
    expect(back.blocks[11].src).toBe('pdf/scan.pdf');
  });

  it('keeps text with colons and quotes intact', () => {
    const md = serializePage({
      id: 'p2',
      title: 'Кейс: "автотест"',
      tags: [],
      blocks: [{ id: '1', type: 'p', text: 'Время: 12:30, кто: я' }],
    });
    const back = parsePage(md);
    expect(back.title).toBe('Кейс: "автотест"');
    expect(back.blocks[0].text).toBe('Время: 12:30, кто: я');
  });

  it('reads a hand-written markdown page without frontmatter', () => {
    const back = parsePage('# Заголовок\n\nТекст\n\n- [ ] задача\n\n- пункт');
    expect(back.title).toBe('Без названия');
    expect(back.blocks.map((b) => b.type)).toEqual(['h1', 'p', 'todo', 'bullets']);
  });
});

describe('slugifyTitle', () => {
  it('removes forbidden file-name characters', () => {
    expect(slugifyTitle('Кейс: "a/b"?')).toBe('Кейс a b');
    expect(slugifyTitle('  точки...  ')).toBe('точки');
    expect(slugifyTitle('')).toBe('Без названия');
  });
});

describe('uniqueFileName', () => {
  it('deduplicates names', () => {
    const used = new Set<string>();
    expect(uniqueFileName('Заметка', used)).toBe('Заметка');
    expect(uniqueFileName('Заметка', used)).toBe('Заметка 2');
    expect(uniqueFileName('Заметка', used)).toBe('Заметка 3');
  });
});

describe('parseMarkdown', () => {
  it('parses pasted markdown into blocks', () => {
    const blocks = parseMarkdown(['# Заголовок', '', '- пункт', '- [ ] задача', '> цитата'].join('\n'));
    expect(blocks.map((b) => b.type)).toEqual(['h1', 'bullets', 'todo', 'quote']);
    expect(blocks[0].text).toBe('Заголовок');
    expect(blocks[2].checked).toBe(false);
  });

  it('returns empty array for empty input', () => {
    expect(parseMarkdown('')).toEqual([]);
  });

  it('parses markdown tables into a table block', () => {
    const blocks = parseMarkdown(
      ['До', '', '| A | B |', '| --- | ---: |', '| 1 | 2 |', '', 'После'].join('\n'),
    );
    expect(blocks.map((b) => b.type)).toEqual(['p', 'table', 'p']);
    expect(blocks[1].text).toBe('| A | B |\n| --- | ---: |\n| 1 | 2 |');
  });

  it('does not treat a lone pipe line as a table', () => {
    const blocks = parseMarkdown('| просто текст |');
    expect(blocks.map((b) => b.type)).toEqual(['p']);
  });

  it('parses itsnotes-db fenced blocks into a db block and keeps code blocks intact', () => {
    const md = ['```itsnotes-db', '{"name":"Задачи"}', '```', '', '```js', 'let a = 1', '```'].join('\n');
    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual(['db', 'code']);
    expect(blocks[0].text).toBe('{"name":"Задачи"}');
    expect(blocks[1].text).toBe('let a = 1');
  });
});

describe('db block serialization', () => {
  it('writes db block as itsnotes-db fenced json', () => {
    expect(serializeBlock({ id: 'd', type: 'db', text: '{"name":"x"}' })).toBe(
      '```itsnotes-db\n{"name":"x"}\n```',
    );
  });
});

describe('mermaid block serialization', () => {
  it('parses mermaid fenced block into a mermaid block', () => {
    const blocks = parseMarkdown(['```mermaid', 'graph TD', '  A[Начало] --> B[Конец]', '```'].join('\n'));
    expect(blocks.map((b) => b.type)).toEqual(['mermaid']);
    expect(blocks[0].text).toBe('graph TD\n  A[Начало] --> B[Конец]');
  });

  it('writes mermaid block as mermaid fenced text', () => {
    expect(serializeBlock({ id: 'm', type: 'mermaid', text: 'graph LR\nA --> B' })).toBe(
      '```mermaid\ngraph LR\nA --> B\n```',
    );
  });
});

describe('table block serialization', () => {
  it('writes table as raw markdown lines', () => {
    expect(serializeBlock({ id: 't', type: 'table', text: '| a | b |\n| --- | --- |\n| 1 | 2 |' })).toBe(
      '| a | b |\n| --- | --- |\n| 1 | 2 |',
    );
  });

  it('round-trips a table through serializePage / parsePage', () => {
    const md = serializePage({
      id: 'p9',
      title: 'Таблица',
      tags: [],
      blocks: [
        { id: '1', type: 'p', text: 'Вступление' },
        { id: '2', type: 'table', text: '| a | b |\n| --- | --- |\n| 1 | 2 |' },
        { id: '3', type: 'p', text: 'Вывод' },
      ],
    });
    const back = parsePage(md);
    expect(back.blocks.map((b) => b.type)).toEqual(['p', 'table', 'p']);
    expect(back.blocks[1].text).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');
  });
});
