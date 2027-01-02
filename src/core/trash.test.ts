import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BACKUP_KEEP,
  DEFAULT_MANIFEST_NAME,
  DEFAULT_TRASH_MAX_AGE_MS,
  buildBackupManifest,
  listTrash,
  parseTrash,
  parseTrashEntry,
  purgeOlderThan,
  restore,
  serializeTrash,
  serializeTrashEntry,
  softDelete,
  toIsoDate,
  type BackupInput,
  type TrashEntry,
} from './trash';
import type { Page } from './types';

const T1 = '2025-01-01T00:00:00.000Z';
const T2 = '2025-02-01T00:00:00.000Z';
const T3 = '2025-03-01T00:00:00.000Z';

function samplePage(over: Partial<Page> = {}): Page {
  return {
    id: 'p_1',
    title: 'Моя заметка',
    fileName: 'Моя заметка.md',
    tags: ['дом'],
    properties: { status: 'черновик' },
    blocks: [
      { id: 'b1', type: 'p', text: 'Привет' },
      { id: 'b2', type: 'todo', text: 'Сделать', checked: true },
    ],
    ...over,
  };
}

function entry(id: string, deletedAt: string, over: Partial<TrashEntry> = {}): TrashEntry {
  return {
    id,
    pageKey: `page-${id}.md`,
    title: `Запись ${id}`,
    deletedAt,
    payload: '{}',
    ...over,
  };
}

describe('trash: softDelete', () => {
  it('создаёт запись корзины с ISO-датой, ключом файла и JSON-конвертом', () => {
    const page = samplePage();
    const snapshot = JSON.parse(JSON.stringify(page));
    const e = softDelete(page, new Date(T3));

    expect(e.id).toBe(`t_p_1_${Date.parse(T3).toString(36)}`);
    expect(e.pageKey).toBe('Моя заметка.md');
    expect(e.title).toBe('Моя заметка');
    expect(e.deletedAt).toBe(T3);
    const data = JSON.parse(e.payload) as { v: number; page: Page };
    expect(data.v).toBe(1);
    expect(data.page).toEqual(page);
    // Страница не мутирована.
    expect(page).toEqual(snapshot);
  });

  it('без fileName ключом становится id страницы', () => {
    const p = samplePage({ fileName: undefined, id: 'p_42' });
    const e = softDelete(p, T1);
    expect(e.pageKey).toBe('p_42');
    expect(e.id).toContain('p_42');
  });

  it('принимает строку и число как дату и детерминирован при одинаковом now', () => {
    const p = samplePage();
    expect(softDelete(p, T2)).toEqual(softDelete(p, new Date(T2)));
    expect(softDelete(p, Date.parse(T2)).deletedAt).toBe(T2);
    expect(softDelete(p, T2).deletedAt).toBe(T2);
  });

  it('бросает ошибку на некорректную дату и отсутствие страницы', () => {
    expect(() => softDelete(samplePage(), 'не дата')).toThrow(/Некорректная дата/);
    expect(() => softDelete(null as unknown as Page, T1)).toThrow(/Нужна страница/);
    expect(() => toIsoDate('мусор')).toThrow(/Некорректная дата/);
  });
});

describe('trash: restore', () => {
  it('возвращает исходную страницу целиком и независимую копию', () => {
    const page = samplePage({ comments: [{ id: 'c1', blockId: 'b1', quote: 'Привет', text: 'Коммент', createdAt: T1 }] });
    const e = softDelete(page, T3);
    const restored = restore(e);
    expect(restored).toEqual(page);
    expect(restored).not.toBe(page);

    // Изменение восстановленной страницы не влияет на запись корзины.
    restored.title = 'Изменено';
    restored.blocks[0].text = 'Изменено';
    expect(restore(e)).toEqual(page);
  });

  it('поддерживает резервный markdown-пейлоад', () => {
    const md = '---\ntitle: "Старая заметка"\n---\n\nТекст заметки';
    const e: TrashEntry = {
      id: 't_old',
      pageKey: 'старая-заметка.md',
      title: 'Старая заметка',
      deletedAt: T1,
      payload: md,
    };
    const p = restore(e);
    expect(p.title).toBe('Старая заметка');
    expect(p.id).toBe('старая-заметка.md');
    expect(p.fileName).toBe('старая-заметка.md');
    expect(p.blocks[0].text).toBe('Текст заметки');
  });

  it('повреждённая запись даёт ошибку', () => {
    expect(() => restore(null as unknown as TrashEntry)).toThrow(/Повреждённая запись/);
    expect(() => restore({ ...entry('x', T1), payload: '' })).toThrow(/Повреждённая запись/);
    expect(() => restore({ ...entry('x', T1), payload: '{не json' })).toThrow(/Повреждённая запись/);
    expect(() => restore({ ...entry('x', T1), payload: '{"v":1,"page":null}' })).toThrow(/Повреждённая запись/);
    expect(() => restore({ ...entry('x', T1), payload: '{"v":1}' })).toThrow(/Повреждённая запись/);
  });
});

describe('trash: listTrash', () => {
  const entries: TrashEntry[] = [
    entry('a', T1, { pageKey: 'a.md', title: 'Дом' }),
    entry('b', T2, { pageKey: 'b.md', title: 'Работа' }),
    entry('c', T3, { pageKey: 'a.md', title: 'Дом 2' }),
  ];

  it('сортирует сначала новые и не мутирует вход', () => {
    const snapshot = entries.map((e) => e.id);
    const list = listTrash(entries);
    expect(list.map((e) => e.id)).toEqual(['c', 'b', 'a']);
    expect(entries.map((e) => e.id)).toEqual(snapshot);
    expect(list[0]).not.toBe(entries[2]);
    expect(list[0]).toEqual(entries[2]);
  });

  it('фильтрует по pageKey, query и умеет порядок oldest', () => {
    expect(listTrash(entries, { pageKey: 'a.md' }).map((e) => e.id)).toEqual(['c', 'a']);
    expect(listTrash(entries, { query: 'работ' }).map((e) => e.id)).toEqual(['b']);
    expect(listTrash(entries, { query: '  ДОМ ' }).map((e) => e.id)).toEqual(['c', 'a']);
    // Поиск идёт и по ключу страницы.
    expect(listTrash(entries, { query: 'b.md' }).map((e) => e.id)).toEqual(['b']);
    expect(listTrash(entries, { sort: 'oldest' }).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(listTrash(entries, { query: 'нет такого' })).toEqual([]);
  });

  it('пустой и отсутствующий список дают пустой массив', () => {
    expect(listTrash([])).toEqual([]);
    expect(listTrash(undefined)).toEqual([]);
    expect(listTrash(null)).toEqual([]);
  });

  it('при равных датах порядок стабилен по id', () => {
    const same = [entry('b', T1), entry('a', T1)];
    expect(listTrash(same).map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('trash: purgeOlderThan', () => {
  it('оставляет записи не старше maxAgeMs, включая границу', () => {
    const entries: TrashEntry[] = [
      entry('old', T1),
      entry('mid', T2),
      entry('new', T3),
    ];
    const now = new Date(T3);
    const kept = purgeOlderThan(entries, now, 30 * 24 * 60 * 60 * 1000);
    expect(kept.map((e) => e.id)).toEqual(['mid', 'new']);
    // Вход не мутирован.
    expect(entries.map((e) => e.id)).toEqual(['old', 'mid', 'new']);
    expect(kept[0]).not.toBe(entries[1]);

    // Ровно на границе запись ещё хранится.
    const boundaryAge = Date.parse(T3) - Date.parse(T2);
    expect(purgeOlderThan(entries, now, boundaryAge).map((e) => e.id)).toEqual(['mid', 'new']);
    expect(purgeOlderThan(entries, now, boundaryAge - 1).map((e) => e.id)).toEqual(['new']);
  });

  it('отбрасывает записи с битой датой и принимает now строкой/числом', () => {
    const entries: TrashEntry[] = [entry('good', T2), entry('bad', 'не дата')];
    expect(purgeOlderThan(entries, T3, DEFAULT_TRASH_MAX_AGE_MS).map((e) => e.id)).toEqual(['good']);
    expect(purgeOlderThan(entries, Date.parse(T3), DEFAULT_TRASH_MAX_AGE_MS).map((e) => e.id)).toEqual(['good']);
  });

  it('при maxAgeMs=0 оставляет только записи ровно в момент now', () => {
    const entries = [entry('now', T3), entry('past', T2)];
    expect(purgeOlderThan(entries, T3, 0).map((e) => e.id)).toEqual(['now']);
  });

  it('бросает ошибку на отрицательный/нечисловой срок и битую дату now', () => {
    expect(() => purgeOlderThan([], T3, -1)).toThrow(/срок хранения/);
    expect(() => purgeOlderThan([], T3, Number.NaN)).toThrow(/срок хранения/);
    expect(() => purgeOlderThan([], 'мусор', 1000)).toThrow(/Некорректная дата/);
    expect(purgeOlderThan(undefined, T3, 1000)).toEqual([]);
  });
});

describe('trash: buildBackupManifest', () => {
  const NOW = '2025-03-10T00:00:00.000Z';
  const DAY = 24 * 60 * 60 * 1000;

  const files: BackupInput = [
    { name: 'backup-2025-03-09.zip', createdAt: '2025-03-09T00:00:00.000Z', size: 100 },
    { name: 'backup-2025-03-05.zip', createdAt: '2025-03-05T00:00:00.000Z', size: 110 },
    { name: 'backup-2025-02-20.zip', createdAt: '2025-02-20T00:00:00.000Z', size: 120 },
    { name: 'backup-2025-03-08.zip', createdAt: '2025-03-08T00:00:00.000Z', size: 130 },
  ];

  it('ротация keep N + maxAge: оставляет свежие в пределах лимитов, вход не мутирует', () => {
    const snapshot = JSON.parse(JSON.stringify(files));
    const manifest = buildBackupManifest(files, NOW, { keep: 2, maxAgeMs: 7 * DAY });

    expect(manifest.version).toBe(1);
    expect(manifest.createdAt).toBe(NOW);
    expect(manifest.keep).toBe(2);
    expect(manifest.maxAgeMs).toBe(7 * DAY);
    expect(manifest.manifestName).toBe(DEFAULT_MANIFEST_NAME);
    expect(manifest.kept.map((f) => f.name)).toEqual([
      'backup-2025-03-09.zip',
      'backup-2025-03-08.zip',
    ]);
    expect(manifest.removed.map((f) => f.name)).toEqual([
      'backup-2025-03-05.zip',
      'backup-2025-02-20.zip',
    ]);
    expect(manifest.latest).toBe('backup-2025-03-09.zip');
    expect(manifest.kept[0]).toEqual({
      name: 'backup-2025-03-09.zip',
      createdAt: '2025-03-09T00:00:00.000Z',
      size: 100,
    });
    // Вход не отсортирован и не изменён; объекты не переиспользуются.
    expect(files).toEqual(snapshot);
    expect(manifest.kept[0]).not.toBe((files as Array<Record<string, unknown>>)[0]);
  });

  it('только maxAge: отбрасывает старые, но сохраняет все свежие', () => {
    const manifest = buildBackupManifest(files, NOW, { keep: 10, maxAgeMs: 7 * DAY });
    expect(manifest.kept.map((f) => f.name)).toEqual([
      'backup-2025-03-09.zip',
      'backup-2025-03-08.zip',
      'backup-2025-03-05.zip',
    ]);
    expect(manifest.removed.map((f) => f.name)).toEqual(['backup-2025-02-20.zip']);
  });

  it('только keep: maxAgeMs=null и лимит количества', () => {
    const manifest = buildBackupManifest(files, NOW, { keep: 1 });
    expect(manifest.maxAgeMs).toBeNull();
    expect(manifest.kept.map((f) => f.name)).toEqual(['backup-2025-03-09.zip']);
    expect(manifest.removed).toHaveLength(3);
  });

  it('по умолчанию хранит DEFAULT_BACKUP_KEEP последних и не ограничивает возраст', () => {
    const many = Array.from({ length: DEFAULT_BACKUP_KEEP + 2 }, (_, i) => ({
      name: `b-${String(i).padStart(2, '0')}.zip`,
      createdAt: new Date(Date.parse(NOW) - i * DAY).toISOString(),
    }));
    const manifest = buildBackupManifest(many, NOW);
    expect(manifest.keep).toBe(DEFAULT_BACKUP_KEEP);
    expect(manifest.kept).toHaveLength(DEFAULT_BACKUP_KEEP);
    expect(manifest.kept[0].name).toBe('b-00.zip');
    expect(manifest.removed.map((f) => f.name)).toEqual(['b-10.zip', 'b-11.zip']);
  });

  it('keep=0 отправляет все бэкапы в removed', () => {
    const manifest = buildBackupManifest(files, NOW, { keep: 0 });
    expect(manifest.kept).toEqual([]);
    expect(manifest.removed).toHaveLength(4);
    expect(manifest.latest).toBeNull();
  });

  it('принимает словарь { имя: дата | описание }', () => {
    const manifest = buildBackupManifest(
      {
        'a.zip': '2025-03-09T00:00:00.000Z',
        'b.zip': { createdAt: '2025-02-01T00:00:00.000Z', size: 5 },
        'c.zip': new Date('2025-03-08T00:00:00.000Z'),
      },
      NOW,
      { keep: 2 },
    );
    expect(manifest.kept).toEqual([
      { name: 'a.zip', createdAt: '2025-03-09T00:00:00.000Z' },
      { name: 'c.zip', createdAt: '2025-03-08T00:00:00.000Z' },
    ]);
    expect(manifest.removed).toEqual([
      { name: 'b.zip', createdAt: '2025-02-01T00:00:00.000Z', size: 5 },
    ]);
  });

  it('принимает записи корзины как источник (id/pageKey + deletedAt)', () => {
    const manifest = buildBackupManifest(
      [
        { id: 't_new', pageKey: 'a.md', deletedAt: T3 },
        { id: 't_old', pageKey: 'b.md', deletedAt: T1 },
      ],
      NOW,
      { keep: 5 },
    );
    expect(manifest.kept).toEqual([
      { name: 't_new', createdAt: T3 },
      { name: 't_old', createdAt: T1 },
    ]);
  });

  it('пропускает битые элементы (без имени/даты) и не считает их в removed', () => {
    const manifest = buildBackupManifest(
      [
        { name: '', createdAt: NOW },
        { name: 'bad.zip', createdAt: 'не дата' },
        { name: 'ok.zip', createdAt: NOW },
      ],
      NOW,
      { keep: 5 },
    );
    expect(manifest.kept.map((f) => f.name)).toEqual(['ok.zip']);
    expect(manifest.removed).toEqual([]);
  });

  it('ровно на границе maxAgeMs бэкап сохраняется', () => {
    const atBoundary = buildBackupManifest(
      [{ name: 'b.zip', createdAt: '2025-03-03T00:00:00.000Z' }],
      NOW,
      { keep: 5, maxAgeMs: 7 * DAY },
    );
    expect(atBoundary.kept.map((f) => f.name)).toEqual(['b.zip']);
    const oneMsOver = buildBackupManifest(
      [{ name: 'b.zip', createdAt: '2025-03-01T00:00:00.000Z' }],
      NOW,
      { keep: 5, maxAgeMs: 7 * DAY },
    );
    expect(oneMsOver.removed.map((f) => f.name)).toEqual(['b.zip']);
  });

  it('пустой вход и параметры по умолчанию', () => {
    const m = buildBackupManifest(undefined, NOW, { manifestName: 'my-manifest.json' });
    expect(m).toMatchObject({
      version: 1,
      createdAt: NOW,
      keep: DEFAULT_BACKUP_KEEP,
      maxAgeMs: null,
      manifestName: 'my-manifest.json',
      kept: [],
      removed: [],
      latest: null,
    });
    expect(buildBackupManifest([], NOW).latest).toBeNull();
  });

  it('бросает ошибку на некорректные keep/maxAgeMs/дату', () => {
    expect(() => buildBackupManifest([], NOW, { keep: -1 })).toThrow(/keep/);
    expect(() => buildBackupManifest([], NOW, { keep: Number.NaN })).toThrow(/keep/);
    expect(() => buildBackupManifest([], NOW, { maxAgeMs: -5 })).toThrow(/срок хранения/);
    expect(() => buildBackupManifest([], 'мусор')).toThrow(/Некорректная дата/);
  });
});

describe('trash: сериализация', () => {
  const e: TrashEntry = {
    id: 't_1',
    pageKey: 'заметка.md',
    title: 'Заметка',
    deletedAt: T2,
    payload: JSON.stringify({ v: 1, page: samplePage() }),
  };

  it('serializeTrashEntry/parseTrashEntry делают roundtrip', () => {
    const json = serializeTrashEntry(e);
    expect(json).toBe(JSON.stringify(e));
    expect(parseTrashEntry(json)).toEqual(e);
  });

  it('parseTrashEntry отвергает мусор и неполные объекты', () => {
    expect(() => parseTrashEntry('не json')).toThrow(/Повреждённая запись/);
    expect(() => parseTrashEntry('null')).toThrow(/Повреждённая запись/);
    expect(() => parseTrashEntry(JSON.stringify({ id: 'x' }))).toThrow(/Повреждённая запись/);
    expect(() =>
      parseTrashEntry(JSON.stringify({ ...e, deletedAt: 'не дата' })),
    ).toThrow(/Повреждённая запись/);
  });

  it('serializeTrash/parseTrash сохраняют список и версию', () => {
    const list = [e, { ...e, id: 't_2', pageKey: 'другая.md' }];
    const json = serializeTrash(list);
    const parsed = JSON.parse(json) as { v: number; entries: TrashEntry[] };
    expect(parsed.v).toBe(1);
    expect(parsed.entries).toEqual(list);
    expect(parseTrash(json)).toEqual(list);
  });

  it('parseTrash понимает простой массив и пропускает битые элементы', () => {
    expect(parseTrash(JSON.stringify([e, { id: 'битый' }, null]))).toEqual([e]);
    expect(parseTrash(JSON.stringify([e]))).toEqual([e]);
  });

  it('parseTrash отвергает не-массив и битый JSON', () => {
    expect(() => parseTrash('не json')).toThrow(/Повреждённый файл/);
    expect(() => parseTrash('{}')).toThrow(/Повреждённый файл/);
    expect(() => parseTrash('{"entries":"нет"}')).toThrow(/Повреждённый файл/);
  });

  it('serializeTrash не мутирует вход и отбрасывает пустые элементы', () => {
    const list: TrashEntry[] = [e];
    serializeTrash([e, null as unknown as TrashEntry]);
    expect(list).toEqual([e]);
    expect(parseTrash(serializeTrash([e, null as unknown as TrashEntry]))).toEqual([e]);
  });

  it('запись корзины переживает полный цикл: softDelete → сериализация → корзина → restore', () => {
    const page = samplePage();
    const del = softDelete(page, T3);
    const stored = parseTrash(serializeTrash([del]));
    expect(stored).toHaveLength(1);
    expect(restore(stored[0])).toEqual(page);
  });
});
