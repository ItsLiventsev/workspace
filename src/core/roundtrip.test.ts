import { describe, expect, it } from 'vitest';
import { parsePage, serializePage } from './md';
import { addComment, addReply } from './comments';
import type { Page } from './types';

/** Репрезентативный корпус .md-заметок для roundtrip-проверок. */
const CORPUS: { name: string; md: string }[] = [
  {
    name: 'frontmatter + заголовки + абзацы + списки',
    md: [
      '---',
      'title: "Конспект"',
      'icon: "ico:file"',
      'iconColor: "#3b82f6"',
      'tags: ["работа", "учеба"]',
      'created: "2027-01-01T10:00:00.000Z"',
      'edited: "2027-01-01T11:00:00.000Z"',
      'parent: ""',
      'pinned: true',
      '---',
      '',
      '# Заголовок 1',
      '',
      '## Заголовок 2',
      '',
      '### Заголовок 3',
      '',
      'Абзац с **жирным**, *курсивом*, `кодом`, ==выделением== и ~~зачёркнутым~~.',
      '',
      'Ссылки: [[Другая страница|подпись]] и [[Третья]], тег #важное, формула $x^2$.',
      '',
      '- пункт',
      '  - вложенный пункт',
      '',
      '1. первый',
      '2. второй',
      '',
      '- [x] сделано',
      '- [ ] не сделано',
      '',
      '> цитата',
      '',
      '> [!note] заметка',
      '',
      '---',
      '',
      'Конец.',
    ].join('\n'),
  },
  {
    name: 'таблица, код, mermaid, db',
    md: [
      '---',
      'title: "Таблицы и блоки"',
      'icon: "📊"',
      'tags: []',
      '---',
      '',
      '| Имя | Балл | Примечание |',
      '| :--- | ---: | :---: |',
      '| Анна | 10 | отлично |',
      '| Борис | 2 | надо повторить |',
      '',
      '```',
      'const x = 1;',
      'console.log(x);',
      '```',
      '',
      '```mermaid',
      'graph TD',
      '  A[Начало] --> B[Конец]',
      '```',
      '',
      '```itsnotes-db',
      '{"name":"Задачи","properties":[],"rows":[]}',
      '```',
      '',
      '![картинка](data:image/png;base64,AAAA)',
      '',
      '<!-- itsnotes:pdf data:application/pdf;base64,JVBERi0= -->',
      '',
      '<!-- itsnotes:canvas sketches/b1.json -->',
    ].join('\n'),
  },
  {
    name: 'новые блоки: media, link, children, pagebreak, toggle, math, callout-варианты',
    md: [
      '---',
      'title: "Новые блоки"',
      'icon: "🚀"',
      'tags: ["демо"]',
      '---',
      '',
      '> [!warning] Осторожно',
      '',
      '> [!tip] Совет',
      '',
      '<!-- itsnotes:children -->',
      '',
      '<!-- itsnotes:pagebreak -->',
      '',
      '<!-- itsnotes:audio https://example.com/a.mp3 -->',
      '',
      '<!-- itsnotes:video https://example.com/v.mp4 -->',
      '',
      '<!-- itsnotes:link https://example.com -->',
      '',
      ':::toggle Подробнее',
      'Скрытое содержимое',
      'вторая строка',
      ':::',
      '',
      '```math',
      'x^2 + y^2 = z^2',
      '```',
      '',
      '```itsnotes-columns',
      '{"columns":["слева","справа"]}',
      '```',
      '',
      'Эйнштейн: $E = mc^2$.',
    ].join('\n'),
  },
  {
    name: 'языки кода в fence и особые fence без языка',
    md: [
      '---',
      'title: "Код с языками"',
      'icon: ""',
      'tags: []',
      '---',
      '',
      '```js',
      'const x = 1;',
      'console.log(x);',
      '```',
      '',
      '```python',
      'def hello(name):',
      '    return f"Привет, {name}!"',
      '```',
      '',
      '```tsx',
      'const App = () => <div>ok</div>;',
      '```',
      '',
      '```sql',
      'SELECT id FROM users WHERE active = true;',
      '```',
      '',
      '```mermaid',
      'graph TD',
      '  A --> B',
      '```',
      '',
      '```math',
      'x^2 + y^2 = z^2',
      '```',
      '',
      '```metric',
      '{"title":"CPU","value":42,"unit":"%"}',
      '```',
      '',
      '```itsnotes-db',
      '{"name":"Задачи","properties":[],"rows":[]}',
      '```',
      '',
      '```itsnotes-columns',
      '{"columns":["слева","справа"]}',
      '```',
    ].join('\n'),
  },
  {
    name: 'экранированные символы и пустые строки',
    md: [
      '---',
      'title: "Минимум"',
      'icon: ""',
      'tags: []',
      '---',
      '',
      'Одна строка без завершающего перевода строки',
    ].join('\n'),
  },
];

describe('roundtrip .md: serialize → parse → serialize', () => {
  for (const item of CORPUS) {
    it(item.name, () => {
      const first = parsePage(item.md, 'p1');
      const md1 = serializePage(first);
      const second = parsePage(md1, 'p1');
      const md2 = serializePage(second);

      // После первой нормализации сериализация стабильна (идемпотентна).
      expect(md2).toBe(md1);

      // Метаданные сохраняются.
      expect(second.title).toBe(first.title);
      expect(second.icon).toBe(first.icon);
      expect(second.iconColor).toBe(first.iconColor);
      expect(second.tags).toEqual(first.tags);
      expect(second.parent).toBe(first.parent);
      expect(second.pinned).toBe(first.pinned);
      expect(second.created).toBe(first.created);
      expect(second.edited).toBe(first.edited);

      // Типы и тексты блоков сохраняются.
      expect(second.blocks.map((b) => b.type)).toEqual(first.blocks.map((b) => b.type));
      expect(second.blocks.map((b) => b.text)).toEqual(first.blocks.map((b) => b.text));
      expect(second.blocks.map((b) => b.indent ?? 0)).toEqual(first.blocks.map((b) => b.indent ?? 0));
      expect(second.blocks.map((b) => b.checked ?? false)).toEqual(
        first.blocks.map((b) => b.checked ?? false),
      );
      // Язык блоков кода сохраняется (включая нормализацию алиасов).
      expect(second.blocks.map((b) => b.language ?? '')).toEqual(
        first.blocks.map((b) => b.language ?? ''),
      );
    });
  }

  it('блоки распознаются: заголовки, списки, todo, цитата, callout, таблица, fence-блоки', () => {
    const p = parsePage(CORPUS[0].md, 'x');
    const types = p.blocks.map((b) => b.type);
    expect(types).toContain('h1');
    expect(types).toContain('h2');
    expect(types).toContain('h3');
    expect(types).toContain('bullets');
    expect(types).toContain('ordered');
    expect(types).toContain('todo');
    expect(types).toContain('quote');
    expect(types).toContain('callout');
    expect(types).toContain('divider');
    expect(p.pinned).toBe(true);
    expect(p.icon).toBe('ico:file');
    expect(p.iconColor).toBe('#3b82f6');

    const q = parsePage(CORPUS[1].md, 'y');
    const qTypes = q.blocks.map((b) => b.type);
    expect(qTypes).toContain('table');
    expect(qTypes).toContain('code');
    expect(qTypes).toContain('mermaid');
    expect(qTypes).toContain('db');
    expect(qTypes).toContain('image');
    expect(qTypes).toContain('pdf');
    expect(qTypes).toContain('canvas');
    const table = q.blocks.find((b) => b.type === 'table')!;
    expect(table.text).toContain('| :--- | ---: | :---: |');
  });
});

describe('roundtrip .md: новые блоки', () => {
  it('распознаёт media/link/children/pagebreak/toggle/math и сохраняет их', () => {
    const md = CORPUS.find((c) => c.name.startsWith('новые блоки'))!.md;
    const p = parsePage(md, 'n1');
    const types = p.blocks.map((b) => b.type);
    for (const t of ['children', 'pagebreak', 'audio', 'video', 'link', 'toggle', 'math', 'columns']) {
      expect(types).toContain(t);
    }
    const cols = p.blocks.find((b) => b.type === 'columns')!;
    expect(cols.text).toBe('{"columns":["слева","справа"]}');
    const callouts = p.blocks.filter((b) => b.type === 'callout');
    expect(callouts.map((c) => c.caption)).toEqual(['warning', 'tip']);
    const toggle = p.blocks.find((b) => b.type === 'toggle')!;
    expect(toggle.caption).toBe('Подробнее');
    expect(toggle.text).toContain('Скрытое содержимое');
    const back = parsePage(serializePage(p), 'n1');
    expect(serializePage(back)).toBe(serializePage(p));
  });
});

describe('roundtrip .md: языки блоков кода', () => {
  it('fence-языки парсятся, нормализуются и переживают serialize → parse → serialize', () => {
    const md = CORPUS.find((c) => c.name.startsWith('языки кода'))!.md;
    const p = parsePage(md, 'lang1');
    const code = p.blocks.filter((b) => b.type === 'code');
    expect(code.map((b) => b.language)).toEqual(['js', 'python', 'ts', 'sql']);
    expect(code[0].text).toBe('const x = 1;\nconsole.log(x);');
    // tsx нормализуется к ts и пишется обратно как ```ts.
    const md1 = serializePage(p);
    expect(md1).toContain('```ts\nconst App = () => <div>ok</div>;\n```');
    expect(md1).not.toContain('```tsx');

    // Особые fence не получают language и остаются своими типами.
    const special = p.blocks.filter((b) => ['mermaid', 'math', 'metric', 'db', 'columns'].includes(b.type));
    expect(special.map((b) => b.type)).toEqual(['mermaid', 'math', 'metric', 'db', 'columns']);
    for (const b of special) expect(b.language).toBeUndefined();

    const back = parsePage(md1, 'lang1');
    expect(back.blocks.map((b) => b.language ?? '')).toEqual(p.blocks.map((b) => b.language ?? ''));
    expect(serializePage(back)).toBe(md1);
  });

  it('неизвестный язык кода сохраняется как есть', () => {
    const md = [
      '---',
      'title: "Rust"',
      'icon: ""',
      'iconColor: ""',
      'tags: []',
      'created: ""',
      'edited: ""',
      'parent: ""',
      'pinned: false',
      '---',
      '',
      '```rust',
      'fn main() {}',
      '```',
    ].join('\n');
    const p = parsePage(md, 'lang2');
    expect(p.blocks[0].type).toBe('code');
    expect(p.blocks[0].language).toBe('rust');
    const md1 = serializePage(p);
    expect(md1).toContain('```rust\nfn main() {}\n```');
    expect(serializePage(parsePage(md1, 'lang2'))).toBe(md1);
  });
});

describe('roundtrip .md: свойства страницы (properties)', () => {
  it('неизвестные ключи frontmatter сохраняются и не теряются', () => {
    const md = [
      '---',
      'title: "Проект"',
      'icon: ""',
      'iconColor: ""',
      'tags: []',
      'created: ""',
      'edited: ""',
      'parent: ""',
      'pinned: false',
      'status: "в работе"',
      'priority: "высокий"',
      'Статус: "новый"',
      '---',
      '',
      'Текст.',
    ].join('\n');
    const p = parsePage(md, 'pr1');
    expect(p.properties).toEqual({ status: 'в работе', priority: 'высокий', Статус: 'новый' });
    const back = parsePage(serializePage(p), 'pr1');
    expect(back.properties).toEqual(p.properties);
    expect(serializePage(back)).toBe(serializePage(p));
  });

  it('числа, булевы и массивы нормализуются в строки и стабилизируются', () => {
    const md = ['---', 'title: "Т"', 'tags: []', 'estimate: 5', 'done: false', 'people: ["Аня", "Боря"]', '---', ''].join('\n');
    const p = parsePage(md, 'pr2');
    expect(p.properties).toEqual({ estimate: '5', done: 'false', people: 'Аня, Боря' });
    const md1 = serializePage(p);
    expect(parsePage(md1, 'pr2').properties).toEqual(p.properties);
    expect(serializePage(parsePage(md1, 'pr2'))).toBe(md1);
  });

  it('без свойств поле properties отсутствует и строки в frontmatter не пишутся', () => {
    const md = ['---', 'title: "Пусто"', 'tags: []', '---', '', 'Текст'].join('\n');
    const p = parsePage(md, 'pr3');
    expect(p.properties).toBeUndefined();
    expect(serializePage(p)).not.toContain('status:');
  });
});

describe('roundtrip .md: комментарии', () => {
  it('комментарии с ответами и решением переживают serialize → parse', () => {
    let page: Page = parsePage(CORPUS[0].md, 'p2');
    page = addComment(page, {
      blockId: page.blocks[0].id,
      quote: 'Заголовок 1',
      text: 'Проверить формулировку',
    });
    const cid = page.comments![0].id;
    page = addReply(page, cid, 'Поправил');
    page = {
      ...page,
      comments: page.comments!.map((c) => (c.id === cid ? { ...c, resolved: true } : c)),
    };

    const md = serializePage(page);
    expect(md).toContain('comments: [');
    const back = parsePage(md, 'p2');
    expect(back.comments).toHaveLength(1);
    const c = back.comments![0];
    expect(c.text).toBe('Проверить формулировку');
    expect(c.quote).toBe('Заголовок 1');
    expect(c.resolved).toBe(true);
    expect(c.replies).toHaveLength(1);
    expect(c.replies![0].text).toBe('Поправил');

    // И повторная сериализация совпадает.
    expect(serializePage(back)).toBe(md);
  });
});
