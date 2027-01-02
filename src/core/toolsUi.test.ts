import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import type { TrashEntry } from './trash';
import type { Reminder } from './reminders';
import {
  REMINDERS_STORAGE_KEY,
  TRASH_STORAGE_KEY,
  addReminder,
  buildPresentationExport,
  capturePageFromText,
  createReminderFromInput,
  decryptEnvelopeText,
  describeCapture,
  encryptPageEnvelope,
  exportCurrentPageHtml,
  exportVaultBundle,
  formatReminderTime,
  importTextToPage,
  loadReminders,
  loadTrashEntries,
  pageFromDecryptedText,
  reminderBuckets,
  removeReminder,
  restoredPageFromEntry,
  safeFileBase,
  safeImportPath,
  saveReminders,
  saveTrashEntries,
  setReminderDone,
  trashAfterDelete,
  trashAfterPurge,
  trashAfterRemove,
} from './toolsUi';
import { softDelete } from './trash';

function page(over: Partial<Page> = {}): Page {
  return {
    id: 'p_1',
    title: 'Моя заметка',
    fileName: 'Моя заметка.md',
    tags: ['дом'],
    blocks: [{ id: 'b1', type: 'p', text: 'Привет' }],
    ...over,
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const NOW = new Date(2027, 0, 5, 12, 0, 0);

describe('toolsUi: хранилище корзины и напоминаний', () => {
  it('сохраняет и загружает корзину, битые данные дают пустой список', () => {
    const storage = memoryStorage();
    const entry = softDelete(page(), NOW);
    saveTrashEntries([entry], storage);
    expect(storage.getItem(TRASH_STORAGE_KEY)).toContain('t_p_1');
    expect(loadTrashEntries(storage)).toEqual([entry]);

    storage.setItem(TRASH_STORAGE_KEY, 'не json');
    expect(loadTrashEntries(storage)).toEqual([]);
    expect(loadTrashEntries(null)).toEqual([]);
  });

  it('сохраняет и загружает напоминания, пропуская битые записи', () => {
    const storage = memoryStorage();
    const reminders: Reminder[] = [
      { id: 'r1', pageId: 'p1', text: 'Позвонить', due: NOW.toISOString(), done: false, priority: 'high' },
      { id: 'r2', pageId: '', text: 'Отчёт', due: NOW.toISOString(), done: true, recurrence: 'weekly' },
    ];
    saveReminders(reminders, storage);
    expect(storage.getItem(REMINDERS_STORAGE_KEY)).toContain('"v":1');
    expect(loadReminders(storage)).toEqual(reminders);

    storage.setItem(
      REMINDERS_STORAGE_KEY,
      JSON.stringify({ v: 1, reminders: [...reminders, { id: 'x' }, null, { id: 'bad', text: 't', due: 'нет' }] }),
    );
    expect(loadReminders(storage)).toEqual(reminders);
    storage.setItem(REMINDERS_STORAGE_KEY, 'мусор');
    expect(loadReminders(storage)).toEqual([]);
    expect(loadReminders(undefined)).toEqual([]);
  });
});

describe('toolsUi: корзина', () => {
  it('trashAfterDelete кладёт свежую запись первой и не дублирует ту же', () => {
    const first = softDelete(page({ id: 'p1' }), '2027-01-01T00:00:00.000Z');
    const list = trashAfterDelete([], page({ id: 'p1' }), '2027-01-02T00:00:00.000Z');
    expect(list).toHaveLength(1);
    expect(list[0].id).toContain('p1');
    const withOld = trashAfterDelete([first], page({ id: 'p2' }), '2027-01-02T00:00:00.000Z');
    expect(withOld.map((e) => e.pageKey)).toEqual(['Моя заметка.md', 'Моя заметка.md']);
    expect(withOld[0].id).toContain('p2');
  });

  it('trashAfterRemove и trashAfterPurge фильтруют записи', () => {
    const a = softDelete(page({ id: 'a', fileName: 'a.md' }), '2027-01-01T00:00:00.000Z');
    const b = softDelete(page({ id: 'b', fileName: 'b.md' }), '2027-01-04T00:00:00.000Z');
    expect(trashAfterRemove([a, b], a.id)).toEqual([b]);
    expect(trashAfterPurge([a, b], NOW, 48 * 60 * 60 * 1000).map((e) => e.id)).toEqual([b.id]);
  });

  it('restoredPageFromEntry восстанавливает страницу и разрешает конфликт id/fileName', () => {
    const original = page();
    const entry = softDelete(original, NOW);
    const free = restoredPageFromEntry(entry, [page({ id: 'other', fileName: 'other.md' })]);
    expect(free).toEqual(original);

    const conflict = restoredPageFromEntry(entry, [original]);
    expect(conflict.id).not.toBe(original.id);
    expect(conflict.fileName).toBeUndefined();
    expect(conflict.title).toBe(original.title);
    expect(conflict.blocks).toEqual(original.blocks);
  });
});

describe('toolsUi: быстрый захват', () => {
  it('capturePageFromText собирает страницу с токенами и новым id', () => {
    const res = capturePageFromText('Купить молоко @завтра #Дом !high\n- [ ] Хлеб', NOW);
    expect(res.page).not.toBeNull();
    expect(res.capture.valid).toBe(true);
    expect(res.page!.id).not.toMatch(/^qc-/);
    expect(res.page!.title).toBe('Купить молоко');
    expect(res.page!.tags).toEqual(['дом']);
    expect(res.page!.properties).toMatchObject({ priority: 'high' });
    expect(res.page!.blocks).toHaveLength(1);
    expect(res.capture.bodyBlocks).toHaveLength(1);
  });

  it('невалидный ввод не создаёт страницу, describeCapture отдаёт ошибку', () => {
    const res = capturePageFromText('   ', NOW);
    expect(res.page).toBeNull();
    expect(res.capture.valid).toBe(false);
    expect(describeCapture(res.capture)).toMatch(/Пустой/);
  });

  it('describeCapture перечисляет разобранные атрибуты', () => {
    const res = capturePageFromText('Отчёт !med //Работа @2027-02-10', NOW);
    const text = describeCapture(res.capture);
    expect(text).toContain('срок:');
    expect(text).toContain('приоритет: med');
    expect(text).toContain('раздел: Работа');
    expect(describeCapture(null)).toBe('');
  });
});

describe('toolsUi: импорт и экспорт', () => {
  it('importTextToPage создаёт новую страницу из Markdown с заголовком и frontmatter', () => {
    const res = importTextToPage('# Заголовок\n\nТекст абзаца\n\n- [ ] Задача', 'Импорт', NOW);
    expect(res.page).not.toBeNull();
    expect(res.stats?.pages).toBe(1);
    expect(res.page!.title).toBe('Импорт');
    expect(res.page!.fileName).toBeUndefined();
    expect(res.page!.created).toBe(NOW.toISOString());
    expect(res.page!.blocks.map((b) => b.type)).toContain('todo');
    expect(res.page!.id).toBeTruthy();
  });

  it('importTextToPage берёт title из frontmatter, если название не задано', () => {
    const res = importTextToPage('---\ntitle: "Из файла"\ntags: ["a"]\n---\n\nТело', '', NOW);
    expect(res.page!.title).toBe('Из файла');
    expect(res.page!.tags).toEqual(['a']);
  });

  it('importTextToPage отклоняет пустой текст и чистит путь', () => {
    expect(importTextToPage('   ', 'X').error).toMatch(/Введите/);
    expect(importTextToPage('\n', 'X').page).toBeNull();
    expect(safeImportPath('Отчёт/2027?')).toBe('Отчёт_2027_.md');
    expect(safeImportPath('')).toBe('Импорт.md');
  });

  it('экспортные хелперы собирают HTML страницы и полный бандл vault', () => {
    const pages = [page(), page({ id: 'p2', title: 'Вторая', fileName: 'Вторая.md', tags: [] })];
    const html = exportCurrentPageHtml(pages[0]);
    expect(html).toContain('Моя заметка');
    expect(html).toContain('<html lang="ru">');

    const bundle = exportVaultBundle(pages, NOW);
    expect(bundle.json).toContain('itsnotes-vault');
    expect(bundle.json).toContain(NOW.toISOString());
    expect(bundle.html).toContain('Вторая');
    const files = Object.keys(bundle.markdownZip);
    expect(files.some((f) => f.endsWith('index.md'))).toBe(true);
    expect(files.filter((f) => f.endsWith('.md'))).toHaveLength(3);
    expect(safeFileBase('Моя заметка!')).toBe('моя-заметка');
    expect(safeFileBase('***')).toBe('itsnotes');
  });
});

describe('toolsUi: напоминания', () => {
  it('createReminderFromInput разбирает дату и валидирует ввод', () => {
    const ok = createReminderFromInput({ text: 'Позвонить', due: 'завтра 10:00', pageId: 'p1' }, NOW);
    expect(ok.error).toBeUndefined();
    expect(ok.reminder).not.toBeNull();
    expect(ok.reminder!.text).toBe('Позвонить');
    expect(ok.reminder!.pageId).toBe('p1');
    expect(ok.reminder!.done).toBe(false);
    expect(ok.reminder!.due).toBe(new Date(2027, 0, 6, 10, 0, 0, 0).toISOString());

    expect(createReminderFromInput({ text: ' ', due: 'завтра', pageId: '' }, NOW).error).toMatch(/текст/);
    expect(createReminderFromInput({ text: 'X', due: '', pageId: '' }, NOW).error).toMatch(/срок/);
    expect(createReminderFromInput({ text: 'X', due: 'не дата', pageId: '' }, NOW).error).toMatch(/разобрать/);
  });

  it('добавление, завершение (в т.ч. повтор) и удаление напоминаний', () => {
    const base: Reminder = { id: 'r1', pageId: 'p1', text: 'Задача', due: NOW.toISOString(), done: false };
    let list = addReminder([], base);
    expect(list).toHaveLength(1);
    list = setReminderDone(list, 'r1', true);
    expect(list[0].done).toBe(true);
    list = setReminderDone(list, 'r1', false);
    expect(list[0].done).toBe(false);
    expect(removeReminder(list, 'r1')).toEqual([]);
    expect(setReminderDone(list, 'нет', true)).toEqual(list);

    const recurring = addReminder(list, { ...base, id: 'r2', recurrence: 'daily' });
    const afterDone = setReminderDone(recurring, 'r2', true);
    expect(afterDone).toHaveLength(3);
    expect(afterDone.find((r) => r.id === 'r2')!.done).toBe(true);
    const follow = afterDone[2];
    expect(follow.done).toBe(false);
    expect(follow.id).not.toBe('r2');
    expect(Date.parse(follow.due)).toBeGreaterThan(Date.parse(base.due));
  });

  it('reminderBuckets раскладывает по корзинам, formatReminderTime форматирует локально', () => {
    const overdue: Reminder = { id: 'a', pageId: '', text: 'Старое', due: '2027-01-01T09:00:00.000Z', done: false };
    const today: Reminder = { id: 'b', pageId: '', text: 'Сегодня', due: new Date(2027, 0, 5, 15, 0, 0).toISOString(), done: false };
    const buckets = reminderBuckets([overdue, today], NOW);
    expect(buckets.overdue.map((r) => r.id)).toEqual(['a']);
    expect(buckets.today.map((r) => r.id)).toEqual(['b']);
    expect(formatReminderTime(new Date(2027, 0, 5, 9, 5).toISOString())).toBe('05.01.2027 09:05');
    expect(formatReminderTime('мусор')).toBe('');
  });
});

describe('toolsUi: шифрование заметок', () => {
  const FAST = { iterations: 1000 };

  it('шифрует страницу в конверт itsnote1 и расшифровывает обратно', async () => {
    const original = page({ title: 'Секрет', blocks: [{ id: 'b1', type: 'p', text: 'Личный текст' }] });
    const envelope = await encryptPageEnvelope(original, 'пароль', FAST);
    expect(envelope.startsWith('itsnote1.')).toBe(true);
    const text = await decryptEnvelopeText(envelope, 'пароль');
    expect(text).toContain('Личный текст');
    expect(text).toContain('title: "Секрет"');

    await expect(decryptEnvelopeText(envelope, 'неверный')).rejects.toThrow(/Не удалось расшифровать/);
    await expect(decryptEnvelopeText('не конверт', 'пароль')).rejects.toThrow(/Неверный формат/);
  });

  it('pageFromDecryptedText создаёт новую страницу с заголовком и блоками', () => {
    const md = '---\ntitle: "Секрет"\n---\n\n# Привет\n\nТекст';
    const restored = pageFromDecryptedText(md, NOW);
    expect(restored.title).toBe('Секрет');
    expect(restored.fileName).toBeUndefined();
    expect(restored.created).toBe(NOW.toISOString());
    expect(restored.blocks.some((b) => b.text.includes('Текст'))).toBe(true);

    const plain = pageFromDecryptedText('Просто строка текста', NOW);
    expect(plain.title).toBe('Просто строка текста');
    expect(plain.blocks[0].text).toContain('Просто строка текста');
  });
});

describe('toolsUi: презентация', () => {
  it('buildPresentationExport собирает HTML, имя файла и статистику', () => {
    const p = page({
      title: 'Доклад',
      blocks: [
        { id: 'h1', type: 'h1', text: 'Раздел 1' },
        { id: 'p1', type: 'p', text: 'Текст слайда' },
        { id: 'h2', type: 'h2', text: 'Раздел 2' },
        { id: 'p2', type: 'p', text: 'Ещё текст' },
      ],
    });
    const res = buildPresentationExport(p);
    expect(res.slides).toBe(3); // титул + 2 раздела
    expect(res.filename).toBe('доклад-presentation.html');
    expect(res.html).toContain('<!DOCTYPE html>');
    expect(res.html).toContain('Текст слайда');
    expect(res.stats.slides).toBe(3);
    expect(res.stats.words).toBeGreaterThan(0);
  });
});
