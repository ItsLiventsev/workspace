import { describe, expect, it } from 'vitest';
import {
  cleanNotionName,
  convertObsidianLinks,
  csvToMarkdownTable,
  detectImportFormat,
  enexHtmlToMarkdown,
  extractInlineTags,
  importEnex,
  importFiles,
  importMarkdownFolder,
  importNotionExport,
  importObsidianVault,
  importSamsungNotes,
  parseCsv,
  type ImportFile,
} from './importers';

const bytes = (arr: number[]): Uint8Array => new Uint8Array(arr);

describe('importers: Markdown-папка', () => {
  const files: ImportFile[] = [
    {
      path: 'notes/Первая.md',
      content: '---\ntitle: "Первая"\ntags: ["работа"]\n---\n\n# Заголовок\nТекст страницы',
    },
    { path: 'notes/Вторая.md', content: 'Просто текст без frontmatter' },
    { path: 'notes/third.txt', content: 'Плоский текст' },
    { path: 'assets/pic.png', content: bytes([1, 2, 3]) },
    { path: '.hidden/secret.md', content: 'Скрытый файл' },
    { path: '.obsidian/app.json', content: '{}' },
    { path: 'notes/empty.md', content: '   \n' },
  ];

  it('импортирует страницы, вложения и предупреждения', () => {
    const res = importMarkdownFolder(files);
    expect(res.pages).toHaveLength(3);
    expect(res.pages.map((p) => p.title)).toEqual(['Первая', 'Вторая', 'third']);
    expect(res.pages[0]?.tags).toEqual(['работа']);
    expect(res.pages[0]?.fileName).toBe('Первая.md');
    expect(res.pages[1]?.fileName).toBe('Вторая.md');
    expect(res.pages[2]?.fileName).toBe('third.md');
    expect(res.pages[0]?.blocks.map((b) => b.type)).toContain('h1');

    expect(res.assets).toHaveLength(1);
    expect(res.assets[0]).toMatchObject({
      path: 'pic.png',
      data: 'AQID',
      encoding: 'base64',
      mime: 'image/png',
      size: 3,
    });

    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]?.path).toBe('notes/empty.md');
    expect(res.warnings[0]?.message).toMatch(/Пустой/);
    expect(res.stats).toMatchObject({
      files: 7,
      pages: 3,
      assets: 1,
      warnings: 1,
      skipped: 3,
      tables: 0,
    });
  });

  it('детерминирован: одинаковые id и порядок при повторном импорте', () => {
    const a = importMarkdownFolder(files);
    const b = importMarkdownFolder(files);
    expect(a.pages.map((p) => p.id)).toEqual(b.pages.map((p) => p.id));
    expect(a.pages.map((p) => p.fileName)).toEqual(b.pages.map((p) => p.fileName));
  });

  it('разрешает коллизии имён файлов и не включает txt при includeTxt=false', () => {
    const res = importMarkdownFolder(
      [
        { path: 'a.md', content: '---\ntitle: "Одно имя"\n---\nТекст 1' },
        { path: 'b.md', content: '---\ntitle: "Одно имя"\n---\nТекст 2' },
        { path: 'c.txt', content: 'Текст 3' },
      ],
      { includeTxt: false },
    );
    expect(res.pages.map((p) => p.fileName)).toEqual(['Одно имя.md', 'Одно имя 2.md']);
  });

  it('безопасно обрабатывает пустой и битый вход', () => {
    const res = importMarkdownFolder([{ path: '', content: 'x' } as ImportFile]);
    expect(res.pages).toHaveLength(0);
    expect(res.stats.skipped).toBe(1);
    const res2 = importMarkdownFolder([
      { path: 'broken.md', content: bytes([0xff, 0xfe, 0x00]) as unknown as string },
    ]);
    expect(res2.stats.files).toBe(1);
  });
});

describe('importers: Obsidian vault', () => {
  it('конвертирует wiki-ссылки и встраивания, не трогая код', () => {
    const md = [
      'Ссылка [[Цель|Алиас]] и [[Цель#Раздел]].',
      '![[pic.png]]',
      '```',
      '[[ВКоде]] ![[pic.png]]',
      '```',
    ].join('\n');
    const { text, links } = convertObsidianLinks(md, { 'pic.png': 'assets/pic.png' });
    expect(text).toContain('[Алиас](Цель.md)');
    expect(text).toContain('[Цель](Цель.md#Раздел)');
    expect(text).toContain('![pic.png](assets/pic.png)');
    expect(text).toContain('[[ВКоде]] ![[pic.png]]');
    expect(links).toEqual(['Цель', 'Цель#Раздел']);
  });

  it('извлекает инлайн-теги вне кода и заголовков', () => {
    const md = ['# Заголовок не тег', 'Текст #работа и #важное-дело', '```', '#код не тег', '```'].join(
      '\n',
    );
    expect(extractInlineTags(md)).toEqual(['работа', 'важное-дело']);
  });

  it('импортирует заметки, теги, frontmatter и ассеты', () => {
    const files: ImportFile[] = [
      { path: '.obsidian/app.json', content: '{}' },
      {
        path: 'Заметки/Цель.md',
        content:
          '---\ntitle: "Цель"\ntags: ["проект"]\n---\n\n# Заголовок\nСсылка [[Другая|алиас]]\n![[pic.png]]\n#инлайн-тег\n```\n[[ВКоде]] #код\n```',
      },
      { path: 'Папка/Другая.md', content: 'Текст другой заметки' },
      { path: 'pic.png', content: bytes([137, 80, 78, 71]) },
      { path: 'пустая.md', content: '' },
    ];
    const res = importObsidianVault(files);
    expect(res.pages).toHaveLength(2);
    const target = res.pages.find((p) => p.title === 'Цель');
    expect(target).toBeDefined();
    expect(target?.tags).toEqual(['проект', 'инлайн-тег']);
    const image = target?.blocks.find((b) => b.type === 'image');
    expect(image?.src).toBe('assets/pic.png');
    expect(image?.caption).toBe('pic.png');
    const linkBlock = target?.blocks.find((b) => b.type === 'p' && b.text.includes('алиас'));
    expect(linkBlock?.text).toContain('[алиас](Другая.md)');
    const code = target?.blocks.find((b) => b.type === 'code');
    expect(code?.text).toContain('[[ВКоде]] #код');

    const other = res.pages.find((p) => p.title === 'Другая');
    expect(other?.fileName).toBe('Другая.md');
    expect(res.assets).toHaveLength(1);
    expect(res.assets[0]?.path).toBe('assets/pic.png');
    expect(res.assets[0]?.mime).toBe('image/png');
    expect(res.warnings).toHaveLength(1);
    expect(res.stats.skipped).toBe(2); // .obsidian + пустая
  });
});

describe('importers: Notion export', () => {
  const HASH = 'abcdef0123456789abcdef0123456789';

  it('parseCsv разбирает кавычки, запятые и переводы строк', () => {
    const rows = parseCsv('a,b\r\n"x ""y""",2\n"1\n2",3\n\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['x "y"', '2'],
      ['1\n2', '3'],
    ]);
    expect(parseCsv('')).toEqual([]);
  });

  it('csvToMarkdownTable экранирует пайпы и переносы строк', () => {
    const table = csvToMarkdownTable([
      ['Имя', 'Комментарий'],
      ['А|Б', 'строка 1\nстрока 2'],
    ]);
    expect(table).toBe(
      '| Имя | Комментарий |\n| --- | --- |\n| А\\|Б | строка 1<br>строка 2 |',
    );
    expect(csvToMarkdownTable([])).toBe('');
  });

  it('cleanNotionName убирает 32-символьный хэш', () => {
    expect(cleanNotionName(`Проект ${HASH}`)).toBe('Проект');
    expect(cleanNotionName(`Проект - ${HASH}`)).toBe('Проект');
    expect(cleanNotionName('Обычное имя')).toBe('Обычное имя');
    expect(cleanNotionName('')).toBe('Без названия');
  });

  it('импортирует md, csv-таблицы, ассеты и восстанавливает родителя', () => {
    const files: ImportFile[] = [
      { path: `Проект ${HASH}.md`, content: 'Текст проекта' },
      { path: `Проект ${HASH}/Дочерняя ${HASH}.md`, content: 'Текст дочерней' },
      {
        path: `Таблица ${HASH}.csv`,
        content: 'Имя,Значение\n"А, Б",1\nВ,"много\nстрок"\n',
      },
      { path: `Неровная ${HASH}.csv`, content: 'a,b\n1,2,3\n' },
      { path: 'assets схемы.png', content: bytes([1, 2, 3, 4]) },
      { path: '__MACOSX/._x', content: 'мусор' },
    ];
    const res = importNotionExport(files);
    // 2 md + 2 csv-страницы
    expect(res.pages).toHaveLength(4);
    const parent = res.pages.find((p) => p.title === 'Проект');
    const child = res.pages.find((p) => p.title === 'Дочерняя');
    expect(parent).toBeDefined();
    expect(child?.parent).toBe(parent?.id);

    const table = res.pages.find((p) => p.title === 'Таблица');
    expect(table?.blocks[0]?.type).toBe('table');
    expect(table?.blocks[0]?.text).toBe(
      '| Имя | Значение |\n| --- | --- |\n| А, Б | 1 |\n| В | много<br>строк |',
    );
    expect(table?.properties?.source).toBe('notion-csv');

    const ragged = res.pages.find((p) => p.title === 'Неровная');
    // Строки дополняются до максимальной ширины (3 колонки).
    expect(ragged?.blocks[0]?.text).toBe('| a | b |  |\n| --- | --- | --- |\n| 1 | 2 | 3 |');

    expect(res.stats.tables).toBe(2);
    expect(res.assets).toHaveLength(1);
    expect(res.assets[0]?.mime).toBe('image/png');
    // предупреждение о неровной CSV-таблице
    expect(res.warnings.some((w) => /разной длины/.test(w.message))).toBe(true);
  });

  it('битые и пустые CSV пропускаются с предупреждением', () => {
    const res = importNotionExport([
      { path: `Пустая ${HASH}.csv`, content: '  ' },
      { path: `Только заголовок ${HASH}.csv`, content: 'a,b' },
    ]);
    expect(res.pages).toHaveLength(1);
    expect(res.pages[0]?.blocks[0]?.text).toBe('| a | b |\n| --- | --- |');
    expect(res.warnings).toHaveLength(1);
    expect(res.stats.skipped).toBe(1);
  });
});

describe('importers: ENEX (Evernote)', () => {
  const enex = `<?xml version="1.0" encoding="UTF-8"?>
<en-export>
<note>
<title>Первая &amp; заметка</title>
<content><![CDATA[<?xml version="1.0"?><en-note><div>Привет<br/>Мир</div><div><b>жирный</b></div><ul><li>пункт</li></ul></en-note>]]></content>
<created>20240501T101500Z</created>
<updated>20240502T111500Z</updated>
<tag>работа</tag>
<tag>важное</tag>
<resource><data encoding="base64">AQID</data><mime>image/png</mime><resource-attributes><file-name>pic.png</file-name></resource-attributes></resource>
</note>
<note>
<title>Битая</title>
</note>
</en-export>`;

  it('конвертирует HTML en-note в markdown', () => {
    const md = enexHtmlToMarkdown(
      '<h1>Заг</h1><p>a <a href="https://x">ссылка</a> &amp; b</p><ul><li>раз</li><li>два</li></ul>',
    );
    expect(md).toContain('# Заг');
    expect(md).toContain('[ссылка](https://x)');
    expect(md).toContain('& b');
    expect(md).toContain('- раз');
    expect(md).toContain('- два');
  });

  it('импортирует заметки, теги, даты и ресурсы, пропуская битые', () => {
    const res = importEnex([{ path: 'export.enex', content: enex }]);
    expect(res.pages).toHaveLength(1);
    const p = res.pages[0]!;
    expect(p.title).toBe('Первая & заметка');
    expect(p.tags).toEqual(['работа', 'важное']);
    expect(p.created).toBe('2024-05-01T10:15:00.000Z');
    expect(p.edited).toBe('2024-05-02T11:15:00.000Z');
    expect(p.blocks.some((b) => b.type === 'bullets' && b.text === 'пункт')).toBe(true);
    const img = p.blocks.find((b) => b.type === 'image');
    expect(img?.src).toBe('assets/pic.png');
    expect(img?.caption).toBe('pic.png');

    expect(res.assets).toHaveLength(1);
    expect(res.assets[0]).toMatchObject({
      path: 'assets/pic.png',
      data: 'AQID',
      mime: 'image/png',
      size: 3,
    });
    expect(res.warnings.some((w) => /без содержимого/.test(w.message))).toBe(true);
    expect(res.stats.skipped).toBe(1);
  });

  it('безопасно обрабатывает файл без заметок и пустой ENEX', () => {
    const none = importEnex([{ path: 'empty.enex', content: '<en-export></en-export>' }]);
    expect(none.pages).toHaveLength(0);
    expect(none.warnings[0]?.message).toMatch(/не найдено заметок/);
    expect(none.stats.skipped).toBe(1);

    const blank = importEnex([{ path: 'blank.enex', content: '   ' }]);
    expect(blank.pages).toHaveLength(0);
    expect(blank.warnings[0]?.message).toMatch(/Пустой ENEX/);
  });
});

describe('importers: Samsung Notes', () => {
  it('разбирает метаданные, теги, автора и markdown-тело', () => {
    const res = importSamsungNotes([
      {
        path: 'Моя заметка_20240501_101500.txt',
        content: [
          'Title: План встречи',
          'Created: 01.05.2024 10:15',
          'Tags: работа, важное',
          'Author: Иван',
          '',
          '# Повестка',
          '- пункт 1',
          '- пункт 2',
        ].join('\n'),
      },
    ]);
    expect(res.pages).toHaveLength(1);
    const p = res.pages[0]!;
    expect(p.title).toBe('План встречи');
    expect(p.tags).toEqual(['работа', 'важное']);
    expect(p.created).toBe('2024-05-01T10:15:00.000Z');
    expect(p.properties?.author).toBe('Иван');
    expect(p.blocks.map((b) => b.type)).toEqual(['h1', 'bullets', 'bullets']);
  });

  it('эвристика по имени файла: заголовок и дата из шаблона', () => {
    const res = importSamsungNotes([
      { path: 'Заметка_20240602_093000.md', content: 'Просто текст' },
      { path: 'Обычная.txt', content: 'Без метаданных' },
    ]);
    expect(res.pages.map((p) => p.title)).toEqual(['Заметка', 'Обычная']);
    expect(res.pages[0]?.created).toBe('2024-06-02T09:30:00.000Z');
    expect(res.pages[1]?.created).toBeUndefined();
  });

  it('пропускает пустые, кладёт вложения в ассеты, предупреждает о битых', () => {
    const res = importSamsungNotes([
      { path: 'пусто.txt', content: '  ' },
      { path: 'attach.png', content: bytes([1, 2]) },
      { path: 'notes.md', content: '---\ntitle: "С frontmatter"\n---\nТекст' },
    ]);
    expect(res.pages).toHaveLength(1);
    expect(res.pages[0]?.title).toBe('С frontmatter');
    expect(res.assets).toHaveLength(1);
    expect(res.assets[0]?.path).toBe('assets/attach.png');
    expect(res.warnings).toHaveLength(1);
    expect(res.stats.skipped).toBe(1);
  });
});

describe('importers: единый интерфейс', () => {
  it('detectImportFormat определяет формат по составу файлов', () => {
    expect(detectImportFormat([{ path: 'a/b.enex', content: '<en-export/>' }])).toBe('enex');
    expect(detectImportFormat([{ path: '.obsidian/workspace.json', content: '{}' }])).toBe('obsidian');
    expect(detectImportFormat([{ path: `Таблица ${'a'.repeat(32)}.csv`, content: 'a,b' }])).toBe('notion');
    expect(
      detectImportFormat([{ path: 'note.txt', content: 'Title: Тест\nТекст' }]),
    ).toBe('samsung');
    expect(detectImportFormat([{ path: 'note.md', content: '# Привет' }])).toBe('markdown');
    expect(detectImportFormat([])).toBe('markdown');
  });

  it('importFiles делегирует нужному парсеру', () => {
    const files: ImportFile[] = [{ path: 'note.md', content: '# Заголовок\nТекст' }];
    const md = importFiles(files, 'markdown');
    const enex = importFiles([{ path: 'x.enex', content: '<en-export></en-export>' }], 'enex');
    expect(md.pages).toHaveLength(1);
    expect(enex.pages).toHaveLength(0);
    expect(enex.warnings.length).toBeGreaterThan(0);
    for (const res of [md, enex]) {
      expect(res).toHaveProperty('pages');
      expect(res).toHaveProperty('assets');
      expect(res).toHaveProperty('warnings');
      expect(res).toHaveProperty('stats');
    }
  });
});
