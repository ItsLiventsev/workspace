import { describe, expect, it } from 'vitest';
import {
  applySyncPlan,
  branchNameFromTitle,
  buildSyncPlan,
  commitMessageForPlan,
  gitFilesToPages,
  GitBackendError,
  pagesToGitFiles,
  parseGitMarkdown,
  serializeGitMarkdown,
  stableHash,
} from './gitBackend';
import type { GitFile, GitFileInput, SyncPlan } from './gitBackend';
import { serializePage } from './md';
import type { Block, Page } from './types';

const utf8 = new TextEncoder();

function makePage(partial: Partial<Page> & { id: string; title: string }): Page {
  return {
    tags: [],
    blocks: [{ id: 'b1', type: 'p', text: 'Текст' }],
    ...partial,
  };
}

function plainBlocks(blocks: Block[]) {
  return blocks.map((b) => ({
    type: b.type,
    text: b.text ?? '',
    ...(b.checked !== undefined ? { checked: b.checked } : {}),
    ...(b.language ? { language: b.language } : {}),
    ...(b.caption !== undefined && b.caption !== '' ? { caption: b.caption } : {}),
  }));
}

function gitFile(path: string, content: string, hash?: string): GitFileInput {
  return { path, content, ...(hash !== undefined ? { hash } : {}) };
}

describe('gitBackend: экспорт страниц', () => {
  it('страницы без данных дают пустой результат', () => {
    const empty = pagesToGitFiles([]);
    expect(empty.files).toEqual([]);
    expect(empty.manifest).toEqual({
      version: 1,
      count: 0,
      entries: [],
      hash: stableHash(''),
    });
    expect(pagesToGitFiles(null as unknown as Page[]).files).toEqual([]);
  });

  it('пишет frontmatter id/title/tags/created/edited/parent/fileName и тело блоков', () => {
    const page = makePage({
      id: 'p-1',
      title: 'Моя заметка',
      tags: ['теги', 'важное'],
      created: '2026-01-01T00:00:00.000Z',
      edited: '2026-01-02T00:00:00.000Z',
      parent: 'p-0',
      fileName: 'моя заметка.md',
      blocks: [
        { id: 'b1', type: 'h1', text: 'Заголовок' },
        { id: 'b2', type: 'p', text: 'Текст' },
      ],
    });
    const { files, manifest } = pagesToGitFiles([page]);
    expect(files).toHaveLength(1);
    const file = files[0]!;
    expect(file.path).toBe('моя заметка.md');
    expect(file.content).toContain(
      [
        '---',
        'id: "p-1"',
        'title: "Моя заметка"',
        'tags: ["теги","важное"]',
        'created: "2026-01-01T00:00:00.000Z"',
        'edited: "2026-01-02T00:00:00.000Z"',
        'parent: "p-0"',
        'fileName: "моя заметка.md"',
        '---',
      ].join('\n'),
    );
    expect(file.content.endsWith('---\n\n# Заголовок\n\nТекст\n')).toBe(true);
    expect(file.hash).toBe(stableHash(file.content));
    expect(file.size).toBe(utf8.encode(file.content).length);
    expect(manifest.version).toBe(1);
    expect(manifest.count).toBe(1);
    expect(manifest.entries).toEqual([
      {
        id: 'p-1',
        title: 'Моя заметка',
        path: 'моя заметка.md',
        fileName: 'моя заметка.md',
        tags: ['теги', 'важное'],
        created: '2026-01-01T00:00:00.000Z',
        edited: '2026-01-02T00:00:00.000Z',
        parent: 'p-0',
        hash: file.hash,
        size: file.size,
      },
    ]);
    expect(manifest.hash).toBe(stableHash(`${manifest.entries[0]!.path}\t${file.hash}`));
  });

  it('детерминирован: порядок страниц не влияет на имена, сортировку и хэши', () => {
    const p1 = makePage({
      id: 'b',
      title: 'Заметка',
      blocks: [{ id: 'x', type: 'p', text: 'один' }],
    });
    const p2 = makePage({
      id: 'a',
      title: 'Заметка',
      blocks: [{ id: 'y', type: 'p', text: 'два' }],
    });
    const r1 = pagesToGitFiles([p1, p2]);
    const r2 = pagesToGitFiles([p2, p1]);
    expect(r1).toEqual(r2);
    expect(r1.files.map((f) => f.path)).toEqual(['Заметка 2.md', 'Заметка.md']);
    // Страницы сортируются по title и id: id 'a' получает первое имя «Заметка.md».
    expect(r1.files.find((f) => f.path === 'Заметка.md')?.content).toContain('два');
    expect(r1.files.find((f) => f.path === 'Заметка 2.md')?.content).toContain('один');
    expect(r1.manifest.entries.map((e) => e.path)).toEqual([
      'Заметка 2.md',
      'Заметка.md',
    ]);
    expect(r1.files.map((f) => stableHash(f.content))).toEqual(r2.files.map((f) => stableHash(f.content)));
    expect(r1.manifest.hash).toBe(r2.manifest.hash);
  });

  it('делает имена файлов безопасными и уникальными без учёта регистра', () => {
    const { files } = pagesToGitFiles([
      makePage({ id: '1', title: 'a/b:c*?"<>|d' }),
      makePage({ id: '2', title: '.скрытая' }),
      makePage({ id: '3', title: 'CON' }),
      makePage({ id: '4', title: 'Note' }),
      makePage({ id: '5', title: 'note' }),
      makePage({ id: '6', title: '   ' }),
      makePage({ id: '7', title: 'Мой файл', fileName: '../../secret/Кастомное имя.md' }),
    ]);
    const paths = files.map((f) => f.path);
    expect(paths.every((p) => !p.includes('..') && !p.startsWith('/') && !p.includes('\\'))).toBe(true);
    expect(paths.every((p) => !/[<>:"|?*\u0000-\u001f]/.test(p.split('/').pop() ?? ''))).toBe(true);
    expect(paths).toContain('a b c d.md');
    expect(paths).toContain('_CON.md');
    expect(paths).toContain('Кастомное имя.md');
    expect(paths).toContain('Без названия.md');
    // Регистронезависимая уникальность: «Note» и «note» не перезаписывают друг друга.
    const lowerPaths = paths.map((p) => p.toLowerCase());
    expect(new Set(lowerPaths).size).toBe(paths.length);
    expect(paths).toContain('Note.md');
    expect(paths).toContain('note 2.md');
    expect(paths.some((p) => p.includes('скрытая'))).toBe(true);
    expect(paths.some((p) => p.startsWith('.'))).toBe(false);

    // preferFileName: false — имя берётся из заголовка.
    const noPrefer = pagesToGitFiles(
      [makePage({ id: 'p', title: 'Заголовок', fileName: 'Другое.md' })],
      { preferFileName: false },
    );
    expect(noPrefer.files[0]!.path).toBe('Заголовок.md');
  });

  it('поддерживает папку, нормализует её и отклоняет недопустимую', () => {
    const page = makePage({ id: 'p', title: 'Заметка' });
    const { files, manifest } = pagesToGitFiles([page], { folder: '  notes\\sub/ ' });
    expect(files.map((f) => f.path)).toEqual(['notes/sub/Заметка.md']);
    expect(manifest.entries[0]?.path).toBe('notes/sub/Заметка.md');
    expect(manifest.entries[0]?.fileName).toBe('Заметка.md');

    const rootFolder = pagesToGitFiles([page], { folder: './' });
    expect(rootFolder.files[0]!.path).toBe('Заметка.md');

    for (const bad of ['../evil', 'notes/../../evil', 'notes/\u0000bad', 123 as unknown as string]) {
      expect(() => pagesToGitFiles([page], { folder: bad })).toThrow(GitBackendError);
    }
  });

  it('страница без блоков сериализуется в один frontmatter', () => {
    const page = makePage({ id: 'e', title: 'Пустая', blocks: [] });
    const { files } = pagesToGitFiles([page]);
    expect(files[0]!.content.endsWith('---\n\n')).toBe(true);
    const parsed = parseGitMarkdown(files[0]!.content);
    expect(parsed.meta.id).toBe('e');
    expect(parsed.title).toBe('Пустая');
    expect(parsed.body).toBe('');
  });
});

describe('gitBackend: parseGitMarkdown', () => {
  it('разбирает собственный frontmatter с кириллицей, кавычками и переносом строки', () => {
    const page = makePage({
      id: 'p-1',
      title: 'Заметка: "кавычки"\nи перенос',
      tags: ['тег, с запятой', '#второй'],
      created: '2026-01-01T00:00:00.000Z',
      edited: '2026-01-02T00:00:00.000Z',
      parent: 'par',
    });
    const md = serializeGitMarkdown(page, 'Заметка.md');
    const parsed = parseGitMarkdown(md);
    expect(parsed.meta).toEqual({
      id: 'p-1',
      title: page.title,
      tags: ['тег, с запятой', '#второй'],
      created: '2026-01-01T00:00:00.000Z',
      edited: '2026-01-02T00:00:00.000Z',
      parent: 'par',
      fileName: 'Заметка.md',
      extra: {},
    });
    expect(parsed.title).toBe(page.title);
    expect(parsed.body).toBe('Текст\n');
  });

  it('понимает Markdown без frontmatter и заголовок из #', () => {
    const parsed = parseGitMarkdown('# Мой заголовок\n\nАбзац');
    expect(parsed.meta).toEqual({
      id: '',
      title: '',
      tags: [],
      created: '',
      edited: '',
      parent: '',
      fileName: '',
      extra: {},
    });
    expect(parsed.title).toBe('Мой заголовок');
    expect(parsed.body).toBe('# Мой заголовок\n\nАбзац');

    const noHeading = parseGitMarkdown('Просто текст');
    expect(noHeading.title).toBe('Без названия');
    expect(noHeading.body).toBe('Просто текст');

    expect(parseGitMarkdown('').title).toBe('Без названия');
    expect(parseGitMarkdown('').body).toBe('');
  });

  it('незакрытый frontmatter считается обычным текстом', () => {
    const src = '---\ntitle: "не закрыт"\n\n# Заголовок';
    const parsed = parseGitMarkdown(src);
    expect(parsed.meta.title).toBe('');
    expect(parsed.body).toBe(src);
    expect(parsed.title).toBe('Заголовок');
  });

  it('терпим к BOM, CRLF и упрощённым спискам в frontmatter', () => {
    const src =
      '\uFEFF---\r\ntitle: "Привет"\r\ntags: [тег1, "тег 2", \'it\'\'s\']\r\nparent: \r\n---\r\n\r\n# H\r\n';
    const parsed = parseGitMarkdown(src);
    expect(parsed.meta.title).toBe('Привет');
    expect(parsed.meta.tags).toEqual(['тег1', 'тег 2', "it's"]);
    expect(parsed.meta.parent).toBe('');
    expect(parsed.title).toBe('Привет');
    expect(parsed.body).toBe('# H\n');
  });

  it('совместим с serializePage из md.ts (дополнительные поля в extra)', () => {
    const original = makePage({
      id: 'ignored',
      title: 'Совместимость',
      tags: ['a', 'b'],
      created: '2026-01-01T00:00:00.000Z',
      edited: '2026-01-02T00:00:00.000Z',
      icon: '📝',
      iconColor: '#ff0000',
      pinned: true,
      kind: 'board',
      blocks: [
        { id: 'h', type: 'h1', text: 'Раздел' },
        { id: 'c', type: 'code', text: 'const x = 1;', language: 'js' },
        { id: 't', type: 'todo', text: 'сделать', checked: true },
      ],
    });
    const md = serializePage(original);
    const parsed = parseGitMarkdown(md);
    expect(parsed.meta.title).toBe('Совместимость');
    expect(parsed.meta.tags).toEqual(['a', 'b']);
    expect(parsed.meta.created).toBe('2026-01-01T00:00:00.000Z');
    expect(parsed.meta.edited).toBe('2026-01-02T00:00:00.000Z');
    expect(parsed.meta.id).toBe('');
    expect(parsed.meta.extra.icon).toBe('📝');
    expect(parsed.meta.extra.iconColor).toBe('#ff0000');
    expect(parsed.meta.extra.pinned).toBe(true);
    expect(parsed.meta.extra.kind).toBe('board');
    expect(parsed.title).toBe('Совместимость');
    const blocks = parseGitMarkdown(md).body;
    expect(blocks).toContain('# Раздел');
    expect(blocks).toContain('```js');
  });
});

describe('gitBackend: обратный импорт gitFilesToPages', () => {
  it('round-trip: экспорт → импорт сохраняет поля страницы и блоки', () => {
    const pages: Page[] = [
      makePage({
        id: 'p1',
        title: 'Моя заметка',
        tags: ['дом', 'дела'],
        created: '2026-01-01T00:00:00.000Z',
        edited: '2026-01-02T00:00:00.000Z',
        parent: 'root',
        fileName: 'Моя заметка.md',
        blocks: [
          { id: 'b1', type: 'h1', text: 'Заголовок' },
          { id: 'b2', type: 'p', text: 'Первый абзац' },
          { id: 'b3', type: 'bullets', text: 'пункт' },
          { id: 'b4', type: 'todo', text: 'сделать', checked: true },
          { id: 'b5', type: 'code', text: 'const x = 1;', language: 'js' },
          { id: 'b6', type: 'quote', text: 'цитата' },
        ],
      }),
      makePage({
        id: 'p2',
        title: 'Вторая заметка',
        tags: [],
        blocks: [{ id: 'b7', type: 'p', text: 'Текст 2' }],
      }),
    ];
    const { files, manifest } = pagesToGitFiles(pages, { folder: 'notes' });
    expect(manifest.count).toBe(2);
    const imported = gitFilesToPages(files);
    expect(imported).toHaveLength(2);
    // Порядок импорта — по пути файла: «Вторая заметка.md» < «Моя заметка.md».
    const second = imported[0]!;
    expect(second).toMatchObject({
      id: 'p2',
      title: 'Вторая заметка',
      tags: [],
      fileName: 'Вторая заметка.md',
    });
    expect(second.parent).toBeUndefined();
    expect(second.created).toBeUndefined();
    expect(second.edited).toBeUndefined();

    const first = imported[1]!;
    expect(first).toMatchObject({
      id: 'p1',
      title: 'Моя заметка',
      tags: ['дом', 'дела'],
      created: '2026-01-01T00:00:00.000Z',
      edited: '2026-01-02T00:00:00.000Z',
      parent: 'root',
      fileName: 'Моя заметка.md',
    });
    expect(plainBlocks(first.blocks)).toEqual([
      { type: 'h1', text: 'Заголовок' },
      { type: 'p', text: 'Первый абзац' },
      { type: 'bullets', text: 'пункт' },
      { type: 'todo', text: 'сделать', checked: true },
      { type: 'code', text: 'const x = 1;', language: 'js' },
      { type: 'quote', text: 'цитата' },
    ]);

    // Повторный экспорт импортированного даёт те же файлы.
    const again = pagesToGitFiles(imported, { folder: 'notes' });
    expect(again.files.map((f) => f.path)).toEqual(files.map((f) => f.path));
    expect(again.files.map((f) => f.hash)).toEqual(files.map((f) => f.hash));
  });

  it('восстанавливает страницы из файлов serializePage (иконка, pinned, kind)', () => {
    const original = makePage({
      id: 'x',
      title: 'Доска',
      icon: '📝',
      iconColor: '#ff0',
      pinned: true,
      kind: 'board',
      tags: ['t'],
      created: 'c',
      edited: 'e',
      parent: 'p',
      blocks: [{ id: 'b', type: 'p', text: 'x' }],
    });
    const imported = gitFilesToPages([
      { path: 'notes/Доска.md', content: serializePage(original) },
    ]);
    expect(imported).toHaveLength(1);
    expect(imported[0]).toMatchObject({
      title: 'Доска',
      tags: ['t'],
      created: 'c',
      edited: 'e',
      parent: 'p',
      icon: '📝',
      iconColor: '#ff0',
      pinned: true,
      kind: 'board',
      fileName: 'Доска.md',
    });
    expect(imported[0]!.id).toMatch(/^git-[0-9a-f]{12}$/);
    expect(plainBlocks(imported[0]!.blocks)).toEqual([{ type: 'p', text: 'x' }]);
  });

  it('пропускает не-md, пустые и небезопасные файлы, разводит дубли id', () => {
    const imported = gitFilesToPages([
      {
        path: 'notes/b.md',
        content: serializeGitMarkdown(makePage({ id: 'dup', title: 'B' }), 'b.md'),
      },
      {
        path: 'notes/a.md',
        content: serializeGitMarkdown(makePage({ id: 'dup', title: 'A' }), 'a.md'),
      },
      { path: 'notes/image.png', content: 'binary' },
      { path: 'notes/empty.md', content: '   ' },
      { path: 'notes/raw.md', content: '# Заголовок из тела\n\nтекст' },
      { path: '../evil.md', content: '# evil' },
      { path: '', content: '# пусто' },
    ]);
    expect(imported.map((p) => p.fileName)).toEqual(['a.md', 'b.md', 'raw.md']);
    expect(imported[0]!.id).toBe('dup');
    expect(imported[1]!.id).not.toBe('dup');
    expect(imported[1]!.id).toMatch(/^git-[0-9a-f]{12}$/);
    expect(imported[2]).toMatchObject({
      title: 'Заголовок из тела',
      tags: [],
      fileName: 'raw.md',
    });
    expect(imported[2]!.id).toMatch(/^git-[0-9a-f]{12}$/);
    expect(plainBlocks(imported[2]!.blocks)).toEqual([
      { type: 'h1', text: 'Заголовок из тела' },
      { type: 'p', text: 'текст' },
    ]);
    expect(gitFilesToPages([])).toEqual([]);
    expect(gitFilesToPages(null as unknown as GitFileInput[])).toEqual([]);
  });

  it('страница только с frontmatter получает пустой блок p', () => {
    const content = serializeGitMarkdown(
      { id: 'e', title: 'Пустая', tags: [], blocks: [] },
      'Пустая.md',
    );
    const imported = gitFilesToPages([{ path: 'Пустая.md', content }]);
    expect(imported).toHaveLength(1);
    expect(imported[0]!.blocks).toHaveLength(1);
    expect(imported[0]!.blocks[0]).toMatchObject({ type: 'p', text: '' });
    expect(imported[0]!.fileName).toBe('Пустая.md');
  });
});

describe('gitBackend: план синхронизации buildSyncPlan', () => {
  it('пустой ввод даёт пустой план', () => {
    const plan = buildSyncPlan([], []);
    expect(plan).toEqual({ toWrite: [], toDelete: [], conflicts: [], unchanged: [] });
    expect(buildSyncPlan(null, null)).toEqual({
      toWrite: [],
      toDelete: [],
      conflicts: [],
      unchanged: [],
    });
  });

  it('раскладывает файлы по toWrite/toDelete/conflicts/unchanged и сортирует', () => {
    const local = [
      gitFile('z/local.md', 'local only'),
      gitFile('a/local.md', 'local only a'),
      gitFile('same.md', 'same'),
      gitFile('conflict.md', 'local version'),
      gitFile('notes\\win.md', 'win'),
    ];
    const remote = [
      gitFile('same.md', 'same'),
      gitFile('conflict.md', 'remote version'),
      gitFile('b/remote.md', 'remote only'),
      gitFile('a/remote.md', 'remote only a'),
      gitFile('notes/win.md', 'win'),
    ];
    const plan = buildSyncPlan(local, remote);
    expect(plan.toWrite.map((f) => f.path)).toEqual(['a/local.md', 'z/local.md']);
    expect(plan.toDelete.map((f) => f.path)).toEqual(['a/remote.md', 'b/remote.md']);
    expect(plan.conflicts.map((c) => c.path)).toEqual(['conflict.md']);
    expect(plan.conflicts[0]!.local).toMatchObject({
      path: 'conflict.md',
      content: 'local version',
      hash: stableHash('local version'),
    });
    expect(plan.conflicts[0]!.remote).toMatchObject({
      path: 'conflict.md',
      content: 'remote version',
      hash: stableHash('remote version'),
    });
    expect(plan.unchanged.map((f) => f.path)).toEqual(['notes/win.md', 'same.md']);
    expect(plan.unchanged[0]!.content).toBe('win');
    expect(plan.toWrite[0]!.hash).toBe(stableHash('local only a'));

    // Порядок входа не влияет на результат.
    const reversed = buildSyncPlan([...local].reverse(), [...remote].reverse());
    expect(reversed).toEqual(plan);
  });

  it('считает хэш по content, если он не задан, и доверяет явному хэшу', () => {
    const computed = buildSyncPlan(
      [gitFile('a.md', 'одинаковый текст')],
      [gitFile('a.md', 'одинаковый текст')],
    );
    expect(computed.unchanged.map((f) => f.path)).toEqual(['a.md']);
    expect(computed.unchanged[0]!.hash).toBe(stableHash('одинаковый текст'));
    expect(computed.conflicts).toEqual([]);

    const explicitConflict = buildSyncPlan(
      [gitFile('a.md', 'x', 'H1')],
      [gitFile('a.md', 'x', 'H2')],
    );
    expect(explicitConflict.conflicts.map((c) => c.path)).toEqual(['a.md']);
    expect(explicitConflict.conflicts[0]!.local.hash).toBe('H1');
    expect(explicitConflict.conflicts[0]!.remote.hash).toBe('H2');

    const explicitSame = buildSyncPlan(
      [gitFile('a.md', 'x', 'H1')],
      [gitFile('a.md', 'y', 'H1')],
    );
    expect(explicitSame.unchanged.map((f) => f.path)).toEqual(['a.md']);
    expect(explicitSame.unchanged[0]!.content).toBe('x');
    expect(explicitSame.unchanged[0]!.hash).toBe('H1');
  });

  it('пропускает опасные пути и при дублях оставляет последний', () => {
    const plan = buildSyncPlan(
      [
        gitFile('../evil.md', 'x'),
        gitFile('', 'x'),
        gitFile('a.md', 'one'),
        gitFile('a.md', 'two'),
      ],
      [],
    );
    expect(plan.toWrite.map((f) => f.path)).toEqual(['a.md']);
    expect(plan.toWrite[0]!.content).toBe('two');
    expect(plan.toWrite[0]!.hash).toBe(stableHash('two'));
  });
});

describe('gitBackend: applySyncPlan', () => {
  const plan = buildSyncPlan(
    [
      gitFile('new.md', 'новый'),
      gitFile('conflict.md', 'локальная'),
      gitFile('keep.md', 'совпадает'),
    ],
    [
      gitFile('old.md', 'старый'),
      gitFile('conflict.md', 'удалённая'),
      gitFile('keep.md', 'совпадает'),
    ],
  );
  const base = {
    'old.md': 'старый',
    'conflict.md': 'удалённая',
    'keep.md': 'совпадает',
    'other.md': 'остальное',
  };

  it('применяет запись и удаление, конфликты по умолчанию пропускает', () => {
    const result = applySyncPlan(base, plan);
    expect(result).toEqual({
      'conflict.md': 'удалённая',
      'keep.md': 'совпадает',
      'other.md': 'остальное',
      'new.md': 'новый',
    });
    // Входная карта не мутируется.
    expect(base).toEqual({
      'old.md': 'старый',
      'conflict.md': 'удалённая',
      'keep.md': 'совпадает',
      'other.md': 'остальное',
    });
    expect(result).not.toBe(base);
  });

  it('разрешает конфликты в пользу local или remote', () => {
    expect(applySyncPlan(base, plan, { conflictResolution: 'local' })['conflict.md']).toBe(
      'локальная',
    );
    expect(applySyncPlan(base, plan, { conflictResolution: 'remote' })['conflict.md']).toBe(
      'удалённая',
    );
    expect(applySyncPlan(base, plan)['conflict.md']).toBe('удалённая');
    expect(() =>
      applySyncPlan(base, plan, {
        conflictResolution: 'both' as unknown as 'skip',
      }),
    ).toThrow(RangeError);
  });

  it('пустой план возвращает копию карты, не связанную с исходной', () => {
    const emptyPlan: SyncPlan = {
      toWrite: [],
      toDelete: [],
      conflicts: [],
      unchanged: [],
    };
    const source = { 'a.md': 'A' };
    const result = applySyncPlan(source, emptyPlan);
    expect(result).toEqual({ 'a.md': 'A' });
    result['a.md'] = 'изменено';
    expect(source['a.md']).toBe('A');
  });

  it('не загрязняет прототип при необычных путях', () => {
    const result = applySyncPlan(
      { '__proto__': 'safe-own', 'normal.md': 'n' },
      {
        toWrite: [{ path: '__proto__', content: 'x', hash: 'h', size: 1 }],
        toDelete: [],
        conflicts: [],
        unchanged: [],
      },
    );
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
    expect(result['normal.md']).toBe('n');
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('gitBackend: ветки, коммиты и хэши', () => {
  it('branchNameFromTitle делает безопасный slug с транслитерацией', () => {
    expect(branchNameFromTitle('Моя заметка')).toBe('moya-zametka');
    expect(branchNameFromTitle('  Привет, мир!  ')).toBe('privet-mir');
    expect(branchNameFromTitle('Hello World')).toBe('hello-world');
    expect(branchNameFromTitle('Ёж и Щука')).toBe('ezh-i-shchuka');
    expect(branchNameFromTitle('Обновление 2026')).toBe('obnovlenie-2026');
    expect(branchNameFromTitle('a/b\\c..d')).toBe('a-b-c-d');
    expect(branchNameFromTitle('')).toBe('notes-update');
    expect(branchNameFromTitle('   !!!   ')).toBe('notes-update');
    expect(branchNameFromTitle('Моя заметка', { prefix: 'notes' })).toBe('notes/moya-zametka');
    expect(branchNameFromTitle('Заметка', { prefix: 'feature/Заметки' })).toBe(
      'feature/zametki/zametka',
    );
    expect(branchNameFromTitle('Заметка', { prefix: '../bad' })).toBe('bad/zametka');

    const long = branchNameFromTitle('Очень длинный заголовок '.repeat(10));
    expect(long.length).toBeLessThanOrEqual(50);
    expect(long.endsWith('-')).toBe(false);
    expect(long).not.toContain('..');
    expect(long).not.toContain(' ');
    expect(long).not.toContain('/');
    expect(branchNameFromTitle('a'.repeat(100))).toHaveLength(50);
  });

  it('stableHash детерминирован, чувствителен к регистру и кириллице', () => {
    expect(stableHash('')).toMatch(/^[0-9a-f]{16}$/);
    expect(stableHash('')).toBe(stableHash(''));
    expect(stableHash('привет')).toBe(stableHash('привет'));
    expect(stableHash('привет')).not.toBe(stableHash('Привет'));
    expect(stableHash('a')).not.toBe(stableHash('b'));
    expect(stableHash('Моя заметка')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('commitMessageForPlan детерминирован, содержит сводку и списки путей', () => {
    const plan = buildSyncPlan(
      [
        gitFile('notes/b.md', 'b'),
        gitFile('notes/a.md', 'a'),
        gitFile('conflict.md', 'l'),
      ],
      [gitFile('conflict.md', 'r'), gitFile('notes/deleted.md', 'd')],
    );
    const msg = commitMessageForPlan(plan);
    expect(msg).toBe(
      [
        'sync: записать 2, удалить 1, конфликтов 1',
        '',
        'Записано (2):',
        '- notes/a.md',
        '- notes/b.md',
        '',
        'Удалено (1):',
        '- notes/deleted.md',
        '',
        'Конфликты (1):',
        '- conflict.md',
      ].join('\n'),
    );

    // Тот же результат при переставленных разделах плана.
    const manual: SyncPlan = {
      toWrite: [...plan.toWrite].reverse(),
      toDelete: [...plan.toDelete].reverse(),
      conflicts: [...plan.conflicts].reverse(),
      unchanged: [],
    };
    expect(commitMessageForPlan(manual)).toBe(msg);

    const empty = buildSyncPlan([], []);
    expect(commitMessageForPlan(empty)).toBe('sync: нет изменений');
    expect(commitMessageForPlan(empty, { title: '  ручной заголовок  ' })).toBe(
      'ручной заголовок',
    );

    const custom = commitMessageForPlan(plan, { title: 'chore: sync' });
    expect(custom.split('\n')[0]).toBe('chore: sync');

    const truncated = commitMessageForPlan(plan, { maxPaths: 1 });
    expect(truncated).toContain('Записано (2):\n- notes/a.md\n- … ещё 1');
  });

  it('манифест меняется при изменении содержимого страницы', () => {
    const p1 = makePage({ id: 'p', title: 'Заметка', blocks: [{ id: 'b', type: 'p', text: 'один' }] });
    const p2 = makePage({ id: 'p', title: 'Заметка', blocks: [{ id: 'b', type: 'p', text: 'два' }] });
    const a = pagesToGitFiles([p1]);
    const b = pagesToGitFiles([p2]);
    expect(a.files[0]!.hash).not.toBe(b.files[0]!.hash);
    expect(a.manifest.hash).not.toBe(b.manifest.hash);
    const file: GitFile = a.files[0]!;
    expect(file.hash).toBe(stableHash(file.content));
  });
});
