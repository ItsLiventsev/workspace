import { describe, expect, it } from 'vitest';
import {
  detectClipboardContent,
  htmlToMarkdown,
  parseDelimited,
  smartPasteToBlocks,
  tableToMarkdown,
} from './smartpaste';

describe('smartpaste: пустое и обычный текст', () => {
  it('пустая строка → empty без блоков', () => {
    const res = smartPasteToBlocks('   \n\t ');
    expect(res.kind).toBe('empty');
    expect(res.blocks).toEqual([]);
    expect(res.markdown).toBe('');
  });

  it('обычный текст → абзацы p по строкам', () => {
    const res = smartPasteToBlocks('Первая строка\n\nВторая строка');
    expect(res.kind).toBe('text');
    expect(res.blocks.map((b) => [b.type, b.text])).toEqual([
      ['p', 'Первая строка'],
      ['p', 'Вторая строка'],
    ]);
  });
});

describe('smartpaste: URL и изображения', () => {
  it('URL → блок ссылки', () => {
    const res = smartPasteToBlocks('https://example.com/page?x=1');
    expect(res.kind).toBe('url');
    expect(res.url).toBe('https://example.com/page?x=1');
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]).toMatchObject({
      type: 'link',
      text: '',
      src: 'https://example.com/page?x=1',
    });
  });

  it('MIME text/uri-list берёт первую некомментарную строку', () => {
    const res = smartPasteToBlocks('# comment\nhttps://a.example/x', { mime: 'text/uri-list' });
    expect(res.kind).toBe('url');
    expect(res.url).toBe('https://a.example/x');
  });

  it('data URL изображения → блок image', () => {
    const src = 'data:image/png;base64,iVBORw0KGgo=';
    const res = smartPasteToBlocks(src);
    expect(res.kind).toBe('image');
    expect(res.imageSrc).toBe(src);
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]).toMatchObject({ type: 'image', text: '', src });
  });

  it('MIME image/* с URL → блок image', () => {
    const res = smartPasteToBlocks('https://cdn.example/pic.jpg', { mime: 'image/jpeg' });
    expect(res.kind).toBe('image');
    expect(res.blocks[0]).toMatchObject({ type: 'image', src: 'https://cdn.example/pic.jpg' });
  });

  it('MIME image/* с пустым текстом → image без блоков', () => {
    const res = smartPasteToBlocks('', { mime: 'image/png' });
    expect(res.kind).toBe('image');
    expect(res.imageSrc).toBe('');
    expect(res.blocks).toEqual([]);
  });
});

describe('smartpaste: JSON', () => {
  const json = '{"a":1,"b":[true,null]}';

  it('JSON → блок кода с language json и отформатированным текстом', () => {
    const res = smartPasteToBlocks(json);
    expect(res.kind).toBe('json');
    expect(res.language).toBe('json');
    expect(res.markdown).toBe('```json\n{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ]\n}\n```');
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]).toMatchObject({ type: 'code', language: 'json' });
    expect(JSON.parse(res.blocks[0].text)).toEqual({ a: 1, b: [true, null] });
  });

  it('JSON с опцией jsonAs=db → блок db', () => {
    const res = smartPasteToBlocks('[1,2,3]', { jsonAs: 'db' });
    expect(res.kind).toBe('json');
    expect(res.blocks[0].type).toBe('db');
    expect(JSON.parse(res.blocks[0].text)).toEqual([1, 2, 3]);
  });

  it('MIME application/json работает и для примитива', () => {
    const res = smartPasteToBlocks('42', { mime: 'application/json; charset=utf-8' });
    expect(res.kind).toBe('json');
    expect(res.blocks[0].text).toBe('42');
  });

  it('невалидный JSON не считается JSON', () => {
    const res = detectClipboardContent('{not json}');
    expect(res.kind).toBe('text');
  });
});

describe('smartpaste: TSV/CSV → таблица', () => {
  it('TSV → блок таблицы и матрица', () => {
    const res = smartPasteToBlocks('Имя\tБалл\nАнна\t10\nБорис\t2');
    expect(res.kind).toBe('table');
    expect(res.table).toEqual([
      ['Имя', 'Балл'],
      ['Анна', '10'],
      ['Борис', '2'],
    ]);
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0].type).toBe('table');
    expect(res.blocks[0].text).toBe(
      ['| Имя | Балл |', '| --- | --- |', '| Анна | 10 |', '| Борис | 2 |'].join('\n'),
    );
  });

  it('одна строка TSV тоже таблица', () => {
    const res = smartPasteToBlocks('a\tb\tc');
    expect(res.kind).toBe('table');
    expect(res.table).toEqual([['a', 'b', 'c']]);
    expect(res.blocks[0].text).toContain('| a | b | c |');
  });

  it('CSV с кавычками, запятой и переводом строки внутри ячейки', () => {
    const csv = '"Имя, полное",Возраст\n"Анна ""А""",30\n"Много\nстрок",40';
    expect(parseDelimited(csv, ',')).toEqual([
      ['Имя, полное', 'Возраст'],
      ['Анна "А"', '30'],
      ['Много\nстрок', '40'],
    ]);
    const res = smartPasteToBlocks(csv);
    expect(res.kind).toBe('table');
    expect(res.table?.[1]).toEqual(['Анна "А"', '30']);
    // Перевод строки внутри ячейки заменяется пробелом в markdown-таблице.
    expect(res.blocks[0].text).toContain('| Много строк | 40 |');
  });

  it('CSV с точкой с запятой и принудительный MIME text/csv', () => {
    const semi = smartPasteToBlocks('a;b\n1;2');
    expect(semi.kind).toBe('table');
    expect(semi.table).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);

    const forced = smartPasteToBlocks('"a,b";c', { mime: 'text/csv' });
    expect(forced.kind).toBe('table');
    expect(forced.table).toEqual([['a,b', 'c']]);
  });

  it('проза с запятыми в двух строках не превращается в таблицу', () => {
    const res = smartPasteToBlocks('Привет, мир\nКак дела, друг');
    expect(res.kind).toBe('text');
  });

  it('экранирует вертикальную черту в ячейках', () => {
    const md = tableToMarkdown([
      ['A', 'B'],
      ['x|y', 'z'],
    ]);
    expect(md.split('\n')[2]).toBe('| x\\|y | z |');
  });
});

describe('smartpaste: HTML → Markdown', () => {
  it('заголовки, абзацы, br, strong/b, em/i', () => {
    const html =
      '<h1>Заголовок</h1><p>Привет, <strong>мир</strong> и <b>жирный</b>, <em>курсив</em> и <i>ещё</i>.<br>Вторая строка</p><h4>Глубокий</h4>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('# Заголовок');
    expect(md).toContain('Привет, **мир** и **жирный**, *курсив* и *ещё*.');
    expect(md).toContain('Вторая строка');
    // h4–h6 ограничиваются h3 (в заметке три уровня заголовков).
    expect(md).toContain('### Глубокий');
  });

  it('inline code и fenced code с языком', () => {
    const html =
      '<p>Вызови <code>foo&lt;bar</code></p><pre><code class="language-js">const a = 1 &lt; 2;\nconsole.log(a);</code></pre>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('Вызови `foo<bar`');
    expect(md).toContain('```js\nconst a = 1 < 2;\nconsole.log(a);\n```');
  });

  it('код с обратными кавычками внутри получает более длинный забор', () => {
    const md = htmlToMarkdown('<pre><code>```\nкод\n```</code></pre>');
    expect(md.startsWith('````')).toBe(true);
    expect(md.endsWith('````')).toBe(true);
  });

  it('списки ul/ol и вложенные списки', () => {
    const html =
      '<ul><li>Один</li><li>Два<ul><li>Вложенный</li></ul></li></ul><ol><li>Первый</li><li>Второй</li></ol>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('- Один\n- Два\n  - Вложенный');
    expect(md).toContain('1. Первый\n2. Второй');
  });

  it('чек-лист из input type=checkbox', () => {
    const md = htmlToMarkdown(
      '<ul><li><input type="checkbox" checked>Готово</li><li><input type="checkbox">Нет</li></ul>',
    );
    expect(md).toBe('- [x] Готово\n- [ ] Нет');
  });

  it('ссылки, изображения и безопасность URL', () => {
    const html =
      '<p><a href="https://example.com?a=1&amp;b=2">Сайт</a> <a href="javascript:alert(1)">зло</a> <a href="/local">локально</a></p><p><img src="https://ex.com/a.png" alt="Кот"> <img src="data:text/html;base64,AAA"></p>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('[Сайт](https://example.com?a=1&b=2)');
    expect(md).toContain('зло');
    expect(md).not.toContain('javascript');
    expect(md).toContain('[локально](/local)');
    expect(md).toContain('![Кот](https://ex.com/a.png)');
    expect(md).not.toContain('data:text/html');
  });

  it('blockquote и hr', () => {
    const md = htmlToMarkdown('<blockquote><p>Цитата</p><p>Вторая</p></blockquote><hr><p>Конец</p>');
    expect(md).toContain('> Цитата\n>\n> Вторая');
    expect(md).toContain('---');
    expect(md).toContain('Конец');
  });

  it('таблица → markdown-таблица с экранированием', () => {
    const html =
      '<table><thead><tr><th>Имя</th><th>Значение</th></tr></thead><tbody><tr><td>Анна</td><td>a|b</td></tr><tr><td colspan="2">Борис</td></tr></tbody></table>';
    const md = htmlToMarkdown(html);
    expect(md).toBe(
      ['| Имя | Значение |', '| --- | --- |', '| Анна | a\\|b |', '| Борис |  |'].join('\n'),
    );
  });

  it('удаляет script/style/head и декодирует сущности', () => {
    const html =
      '<html><head><title>Не нужно</title><style>p{color:red}</style></head><body><p>5 &lt; 7 &amp;&amp; &laquo;привет&raquo; &#8212; ок</p><script>alert(1)</script></body></html>';
    const md = htmlToMarkdown(html);
    expect(md).toBe('5 < 7 && «привет» — ок');
    expect(md).not.toContain('alert');
    expect(md).not.toContain('color');
  });

  it('HTML → блоки через smartPasteToBlocks (заголовки, списки, таблица, код)', () => {
    const html = [
      '<h2>План</h2>',
      '<ul><li>Пункт 1</li><li>Пункт 2</li></ul>',
      '<p><strong>Важно</strong>: проверить</p>',
      '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>',
      '<pre><code class="language-json">{"x": 1}</code></pre>',
    ].join('');
    const res = smartPasteToBlocks(html);
    expect(res.kind).toBe('html');
    expect(res.blocks.map((b) => b.type)).toEqual([
      'h2',
      'bullets',
      'bullets',
      'p',
      'table',
      'code',
    ]);
    expect(res.blocks[0].text).toBe('План');
    expect(res.blocks[3].text).toBe('**Важно**: проверить');
    expect(res.blocks[4].text).toContain('| A | B |');
    expect(res.blocks[5]).toMatchObject({ type: 'code', language: 'json', text: '{"x": 1}' });
  });

  it('MIME text/html включает HTML-режим даже для простого текста', () => {
    const res = smartPasteToBlocks('просто текст', { mime: 'text/html' });
    expect(res.kind).toBe('html');
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]).toMatchObject({ type: 'p', text: 'просто текст' });
  });

  it('пустой HTML → empty', () => {
    const res = smartPasteToBlocks('<div>  </div>');
    expect(res.kind).toBe('empty');
    expect(res.blocks).toEqual([]);
  });
});

describe('smartpaste: Markdown → блоки', () => {
  it('распознаёт markdown и разбирает в блоки', () => {
    const md = [
      '# Заголовок',
      '',
      '- пункт 1',
      '- пункт 2',
      '',
      '> цитата',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      'Текст с **жирным** и [ссылкой](https://example.com).',
    ].join('\n');
    const res = smartPasteToBlocks(md);
    expect(res.kind).toBe('markdown');
    expect(res.blocks.map((b) => [b.type, b.text])).toEqual([
      ['h1', 'Заголовок'],
      ['bullets', 'пункт 1'],
      ['bullets', 'пункт 2'],
      ['quote', 'цитата'],
      ['code', 'const x = 1;'],
      ['p', 'Текст с **жирным** и [ссылкой](https://example.com).'],
    ]);
    const code = res.blocks[4];
    expect(code.language).toBe('ts');
  });

  it('markdown-таблица становится блоком table', () => {
    const md = ['| A | B |', '| --- | --- |', '| 1 | 2 |'].join('\n');
    const res = smartPasteToBlocks(md);
    expect(res.kind).toBe('markdown');
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0].type).toBe('table');
    expect(res.blocks[0].text).toContain('| A | B |');
  });

  it('одиночная строка без разметки — не markdown', () => {
    expect(detectClipboardContent('просто строка').kind).toBe('text');
  });
});
