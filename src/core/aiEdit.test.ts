import { describe, expect, it } from 'vitest';
import {
  acceptAllEdits,
  acceptEdit,
  applyNextEdit,
  applyProposedEdit,
  applyRedoOnStack,
  applyUndoOnStack,
  applyUndoRecord,
  createChatStore,
  createReviewQueue,
  createUndoRecord,
  createUndoStack,
  extractDelta,
  makeSseParser,
  parseProposedEdits,
  parseSseChunk,
  pendingCount,
  pushUndo,
  rejectEdit,
} from './aiEdit';
import type { Block, Page } from './types';

function makePage(blocks: Array<Partial<Block>>): Page {
  return {
    id: 'p1',
    title: 'Заметка',
    tags: [],
    blocks: blocks.map((b, i) => ({
      id: b.id ?? `b${i + 1}`,
      type: b.type ?? 'p',
      text: b.text ?? '',
      ...b,
    })) as Block[],
  };
}

describe('parseProposedEdits', () => {
  it('разбирает JSON-массив правок find/replace и блочных правок', () => {
    const raw = JSON.stringify([
      { id: 'e1', blockId: 'b1', find: 'кот', replace: 'пёс' },
      { type: 'insert', blockId: 'b2', text: 'Новый абзац' },
      { type: 'delete', blockId: 'b3' },
      { type: 'replace', blockId: 'b1', text: 'Замена', block: { type: 'h2' } },
    ]);
    const res = parseProposedEdits(raw);
    expect(res.errors).toEqual([]);
    expect(res.edits).toHaveLength(4);
    expect(res.edits[0]).toEqual({ id: 'e1', blockId: 'b1', find: 'кот', replace: 'пёс' });
    expect(res.edits[1]).toEqual({ type: 'insert', blockId: 'b2', text: 'Новый абзац' });
    expect(res.edits[2]).toEqual({ type: 'delete', blockId: 'b3' });
    expect(res.edits[3]).toEqual({ type: 'replace', blockId: 'b1', text: 'Замена', block: { type: 'h2' } });
  });

  it('извлекает JSON из ```-блока с пояснительным текстом вокруг', () => {
    const raw = 'Вот правки:\n```json\n[{"find":"старое","replace":"новое"}]\n```\nГотово!';
    const res = parseProposedEdits(raw);
    expect(res.errors).toEqual([]);
    expect(res.edits).toEqual([{ find: 'старое', replace: 'новое' }]);
  });

  it('принимает объект { edits: [...] } и одиночную правку-object', () => {
    expect(parseProposedEdits({ edits: [{ find: 'a', replace: 'b' }] }).edits).toHaveLength(1);
    const single = parseProposedEdits({ type: 'delete', blockId: 'b1' });
    expect(single.errors).toEqual([]);
    expect(single.edits).toEqual([{ type: 'delete', blockId: 'b1' }]);
  });

  it('отбрасывает битые и неполные правки, накапливая ошибки', () => {
    const res = parseProposedEdits([
      { find: '', replace: 'x' },
      { find: 'ok', replace: 5 },
      { find: 'ok', replace: 'x', blockId: 7 },
      { type: 'move', blockId: 'b1' },
      { type: 'insert', blockId: '' , text: 'x' },
      { type: 'replace', blockId: 'b1' },
      null,
      { find: 'валидная', replace: '' },
    ]);
    expect(res.edits).toEqual([{ find: 'валидная', replace: '' }]);
    expect(res.errors.length).toBe(7);
    expect(res.errors[0]).toMatch(/find/);
    expect(res.errors.some((e) => /blockId/.test(e))).toBe(true);
    expect(res.errors.some((e) => /тип/i.test(e))).toBe(true);
  });

  it('возвращает ошибку на битый JSON и на неверные поля block', () => {
    expect(parseProposedEdits('{не json').edits).toEqual([]);
    expect(parseProposedEdits('{не json').errors[0]).toMatch(/JSON/i);
    const res = parseProposedEdits([{ type: 'insert', blockId: 'b1', block: { text: 42 } }]);
    expect(res.edits).toEqual([]);
    expect(res.errors[0]).toMatch(/block\.text/);
  });
});

describe('applyProposedEdit', () => {
  it('find/replace без blockId заменяет первое вхождение в первом подходящем блоке и не мутирует страницу', () => {
    const page = makePage([{ id: 'b1', text: 'Привет мир' }, { id: 'b2', text: 'мир и ещё мир' }]);
    const snapshot = JSON.parse(JSON.stringify(page));
    const res = applyProposedEdit(page, { find: 'мир', replace: 'свет' });
    expect(res.applied).toBe(true);
    expect(res.page.blocks[0].text).toBe('Привет свет');
    expect(res.page.blocks[1].text).toBe('мир и ещё мир');
    expect(page).toEqual(snapshot);
    expect(res.page).not.toBe(page);
  });

  it('find/replace с blockId меняет только указанный блок и поддерживает $ в замене', () => {
    const page = makePage([{ id: 'b1', text: 'цена 100' }, { id: 'b2', text: 'цена 100' }]);
    const res = applyProposedEdit(page, { blockId: 'b2', find: '100', replace: '$& рублей' });
    expect(res.applied).toBe(true);
    expect(res.page.blocks[0].text).toBe('цена 100');
    expect(res.page.blocks[1].text).toBe('цена $& рублей');
    const miss = applyProposedEdit(page, { blockId: 'b2', find: '200', replace: 'x' });
    expect(miss.applied).toBe(false);
    expect(miss.reason).toMatch(/не найден/i);
    expect(miss.page).toBe(page);
  });

  it('find/replace с одинаковым replace не считается применением', () => {
    const page = makePage([{ id: 'b1', text: 'текст' }]);
    const res = applyProposedEdit(page, { find: 'текст', replace: 'текст' });
    expect(res.applied).toBe(false);
    expect(res.reason).toMatch(/не изменится/i);
  });

  it('insert вставляет блок после указанного, сохраняет patch и генерирует уникальный id', () => {
    const page = makePage([
      { id: 'b1', text: 'Первый' },
      { id: 'b2', text: 'Второй' },
    ]);
    const res = applyProposedEdit(page, {
      type: 'insert',
      blockId: 'b1',
      block: { type: 'h2', text: 'Заголовок', checked: true, id: 'b2' },
    });
    expect(res.applied).toBe(true);
    expect(res.page.blocks).toHaveLength(3);
    expect(res.page.blocks[0].id).toBe('b1');
    const inserted = res.page.blocks[1];
    expect(inserted.type).toBe('h2');
    expect(inserted.text).toBe('Заголовок');
    expect(inserted.checked).toBe(true);
    expect(inserted.id).not.toBe('b2');
    expect(res.page.blocks[2].id).toBe('b2');
    // Исходная страница не изменилась.
    expect(page.blocks).toHaveLength(2);
  });

  it('insert с blockId "end" добавляет блок в конец страницы', () => {
    const page = makePage([{ id: 'b1', text: 'Один' }]);
    const res = applyProposedEdit(page, { type: 'insert', blockId: 'end', text: 'Два' });
    expect(res.applied).toBe(true);
    expect(res.page.blocks.map((b) => b.text)).toEqual(['Один', 'Два']);
    expect(res.page.blocks[1].type).toBe('p');
  });

  it('replace заменяет текст и тип блока, сохраняя его id и позицию', () => {
    const page = makePage([
      { id: 'b1', type: 'p', text: 'Старый' },
      { id: 'b2', type: 'todo', text: 'Задача', checked: false },
    ]);
    const res = applyProposedEdit(page, {
      type: 'replace',
      blockId: 'b2',
      text: 'Готово',
      block: { type: 'p', checked: true },
    });
    expect(res.applied).toBe(true);
    expect(res.page.blocks[1]).toEqual({ id: 'b2', type: 'p', text: 'Готово', checked: true });
    expect(res.page.blocks[0].text).toBe('Старый');
    expect(page.blocks[1].text).toBe('Задача');
  });

  it('delete удаляет блок; для отсутствующего блока возвращает причину', () => {
    const page = makePage([{ id: 'b1', text: '1' }, { id: 'b2', text: '2' }]);
    const ok = applyProposedEdit(page, { type: 'delete', blockId: 'b1' });
    expect(ok.applied).toBe(true);
    expect(ok.page.blocks.map((b) => b.id)).toEqual(['b2']);
    expect(page.blocks).toHaveLength(2);
    const miss = applyProposedEdit(page, { type: 'delete', blockId: 'нет' });
    expect(miss.applied).toBe(false);
    expect(miss.reason).toMatch(/не найден/i);
  });
});

describe('applyNextEdit и режим Review', () => {
  it('applyNextEdit применяет правку по индексу и возвращает rest без неё', () => {
    const page = makePage([{ id: 'b1', text: 'раз два' }]);
    const edits = [
      { find: 'раз', replace: '1' },
      { type: 'insert' as const, blockId: 'b1', text: 'три' },
    ];
    const applied = applyNextEdit(page, edits, 0);
    expect(applied.applied).toBe(true);
    expect(applied.edit).toEqual(edits[0]);
    expect(applied.rest).toEqual([edits[1]]);
    expect(applied.page.blocks[0].text).toBe('1 два');
    const second = applyNextEdit(applied.page, applied.rest, 0);
    expect(second.applied).toBe(true);
    expect(second.rest).toEqual([]);
    expect(second.page.blocks.map((b) => b.text)).toEqual(['1 два', 'три']);
    const out = applyNextEdit(page, edits, 5);
    expect(out.applied).toBe(false);
    expect(out.edit).toBeNull();
    expect(out.rest).toEqual(edits);
  });

  it('createReviewQueue назначает уникальные id и считает pending', () => {
    const queue = createReviewQueue([
      { find: 'a', replace: 'b' },
      { id: 'same', find: 'c', replace: 'd' },
      { id: 'same', find: 'e', replace: 'f' },
    ]);
    expect(queue.items).toHaveLength(3);
    const ids = queue.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[1]).toBe('same');
    expect(queue.items.every((i) => i.status === 'pending')).toBe(true);
    expect(pendingCount(queue)).toBe(3);
  });

  it('acceptEdit применяет одну правку, acceptAll — все pending, reject не применяется', () => {
    const page = makePage([{ id: 'b1', text: 'альфа бета гамма' }]);
    let queue = createReviewQueue([
      { find: 'альфа', replace: 'АЛЬФА' },
      { find: 'бета', replace: 'БЕТА' },
      { find: 'гамма', replace: 'ГАММА' },
    ]);
    const [id1, id2, id3] = queue.items.map((i) => i.id);

    const first = acceptEdit(page, queue, id1);
    expect(first.applied).toBe(true);
    expect(first.page.blocks[0].text).toBe('АЛЬФА бета гамма');
    expect(pendingCount(first.queue)).toBe(2);
    queue = first.queue;

    // Повторное принятие той же правки не применяется.
    const again = acceptEdit(first.page, queue, id1);
    expect(again.applied).toBe(false);
    expect(again.reason).toMatch(/уже принята/i);

    // Отклонённая правка не применяется.
    queue = rejectEdit(queue, id2);
    expect(queue.items[1].status).toBe('rejected');
    const rejected = acceptEdit(first.page, queue, id2);
    expect(rejected.applied).toBe(false);
    expect(rejected.page.blocks[0].text).toBe('АЛЬФА бета гамма');

    const all = acceptAllEdits(first.page, queue);
    expect(all.applied).toBe(1);
    expect(all.failed).toEqual([]);
    expect(all.page.blocks[0].text).toBe('АЛЬФА бета ГАММА');
    expect(all.queue.items[2].status).toBe('accepted');
    expect(pendingCount(all.queue)).toBe(0);
    // Исходная страница не мутировала.
    expect(page.blocks[0].text).toBe('альфа бета гамма');
  });

  it('acceptAllEdits сообщает о неприменимых правках и оставляет их pending', () => {
    const page = makePage([{ id: 'b1', text: 'один' }]);
    const queue = createReviewQueue([
      { find: 'нет-такого', replace: 'x' },
      { find: 'один', replace: 'два' },
    ]);
    const res = acceptAllEdits(page, queue);
    expect(res.applied).toBe(1);
    expect(res.page.blocks[0].text).toBe('два');
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].id).toBe(queue.items[0].id);
    expect(pendingCount(res.queue)).toBe(1);
    const unknown = acceptEdit(page, queue, 'нет-id');
    expect(unknown.applied).toBe(false);
  });
});

describe('один undo для ИИ-правки', () => {
  it('createUndoRecord сохраняет before/after/pageId и подпись по умолчанию', () => {
    const before = makePage([{ id: 'b1', text: 'до' }]);
    const after = makePage([{ id: 'b1', text: 'после' }]);
    const rec = createUndoRecord(before, after);
    expect(rec.pageId).toBe('p1');
    expect(rec.label).toBe('ИИ-правка');
    expect(applyUndoRecord(rec)).toBe(before);
    expect(createUndoRecord(before, after, 'Сводка').label).toBe('Сводка');
  });

  it('applyUndoOnStack откатывает к предыдущему снимку, redo возвращает, новый push сбрасывает redo', () => {
    let stack = createUndoStack<Page>(10);
    const p0 = makePage([{ id: 'b1', text: '0' }]);
    const p1 = makePage([{ id: 'b1', text: '1' }]);
    const p2 = makePage([{ id: 'b1', text: '2' }]);
    stack = pushUndo(stack, p0);
    stack = pushUndo(stack, p1);

    const u1 = applyUndoOnStack(stack, p2);
    expect(u1.changed).toBe(true);
    expect(u1.state).toBe(p1);
    const u2 = applyUndoOnStack(u1.stack, u1.state as Page);
    expect(u2.state).toBe(p0);
    const u3 = applyUndoOnStack(u2.stack, u2.state as Page);
    expect(u3.changed).toBe(false);
    expect(u3.state).toBeUndefined();

    const r1 = applyRedoOnStack(u2.stack, p0);
    expect(r1.changed).toBe(true);
    expect(r1.state).toBe(p1);

    // Новая ветка после undo очищает future.
    const branched = pushUndo(u1.stack, p0);
    expect(branched.future).toEqual([]);
    expect(applyRedoOnStack(branched, p1).changed).toBe(false);
  });

  it('UndoStack соблюдает лимит снимков', () => {
    let stack = createUndoStack<number>(3);
    for (const n of [1, 2, 3, 4, 5]) stack = pushUndo(stack, n);
    expect(stack.past).toEqual([3, 4, 5]);
    const u = applyUndoOnStack(stack, 6);
    expect(u.state).toBe(5);
    stack = u.stack;
    stack = applyUndoOnStack(stack, 5).stack;
    expect(stack.past).toEqual([3]);
  });
});

describe('чат в доке (createChatStore)', () => {
  it('добавляет сообщения с id/createdAt, обновляет, очищает и отдаёт копии', () => {
    const store = createChatStore(10);
    const first = store.add({ role: 'user', text: 'Привет' });
    expect(first.id).toBeTruthy();
    expect(first.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const second = store.add({
      role: 'assistant',
      text: 'Вот правка',
      pendingEdits: [{ find: 'а', replace: 'б' }],
    });
    expect(second.pendingEdits).toHaveLength(1);
    expect(store.list().map((m) => m.role)).toEqual(['user', 'assistant']);

    const list = store.list();
    list[0].text = 'испорчено';
    expect(store.list()[0].text).toBe('Привет');

    expect(store.update(second.id, { text: 'Исправлено', pendingEdits: [] })).toBe(true);
    expect(store.list()[1].text).toBe('Исправлено');
    expect(store.list()[1].pendingEdits).toBeUndefined();
    expect(store.update('нет-такого', { text: 'x' })).toBe(false);

    store.clear();
    expect(store.list()).toEqual([]);
  });

  it('обрезает историю по max, сохраняя последние сообщения', () => {
    const store = createChatStore(3);
    for (let i = 1; i <= 5; i++) store.add({ role: 'user', text: `m${i}` });
    expect(store.list().map((m) => m.text)).toEqual(['m3', 'm4', 'm5']);
  });

  it('save/load выполняет roundtrip, а битые данные не ломают хранилище', () => {
    const store = createChatStore(5);
    store.add({ id: 'm1', role: 'user', text: 'вопрос', createdAt: '2027-01-01T10:00:00.000Z' });
    store.add({ id: 'm2', role: 'assistant', text: 'ответ', pendingEdits: [{ type: 'delete', blockId: 'b1' }] });
    const json = store.save();

    const other = createChatStore(5);
    expect(other.load(json)).toBe(2);
    expect(other.list().map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(other.list()[1].pendingEdits).toEqual([{ type: 'delete', blockId: 'b1' }]);
    expect(other.list()[0].createdAt).toBe('2027-01-01T10:00:00.000Z');

    // Битый JSON и мусор: 0 загружено, прежние данные остаются.
    expect(other.load('{сломано')).toBe(0);
    expect(other.load('')).toBe(0);
    expect(other.list()).toHaveLength(2);

    // Часть записей битая — корректные загружаются, лишние обрезаются по max.
    const mixed = JSON.stringify([
      { role: 'user', text: 'ok' },
      { role: 'неизвестно', text: 'плохо' },
      { role: 'assistant', text: 123 },
      null,
      { role: 'system', text: 'система' },
      { role: 'user', text: 'лишнее' },
    ]);
    const small = createChatStore(2);
    expect(small.load(mixed)).toBe(2);
    expect(small.list().map((m) => m.role)).toEqual(['system', 'user']);
  });
});

describe('потоковый ответ SSE и extractDelta', () => {
  it('makeSseParser разбирает несколько событий, event:, комментарии и [DONE]', () => {
    const parser = makeSseParser();
    const events = [
      ...parser.feed(': комментарий\n\ndata: {"a":1}\n\nevent: delta\ndata: привет\n\n'),
      ...parser.flush(),
    ];
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ event: 'message', data: '{"a":1}', done: false });
    expect(events[1]).toEqual({ event: 'delta', data: 'привет', done: false });

    const done = parseSseChunk('data: [DONE]\n\n');
    expect(done).toHaveLength(1);
    expect(done[0].done).toBe(true);
    expect(done[0].data).toBe('[DONE]');
  });

  it('переносит строки и CRLF через границы чанков и склеивает многострочные data', () => {
    const parser = makeSseParser();
    const out = [];
    // Чанк обрывается посреди строки и посреди CRLF.
    out.push(...parser.feed('da'));
    out.push(...parser.feed('ta: первая строка\r'));
    out.push(...parser.feed('\ndata: вторая строка\r\n'));
    expect(out).toEqual([]);
    out.push(...parser.feed('\r\n'));
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      event: 'message',
      data: 'первая строка\nвторая строка',
      done: false,
    });
    out.push(...parser.feed('event: delta\r\ndata: третье\r\n\r\n'));
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual({ event: 'delta', data: 'третье', done: false });
    expect(parser.flush()).toEqual([]);
  });

  it('flush завершает последнее событие без пустой строки и сбрасывает состояние reset', () => {
    const parser = makeSseParser();
    expect(parser.feed('data: без конца')).toEqual([]);
    const flushed = parser.flush();
    expect(flushed).toEqual([{ event: 'message', data: 'без конца', done: false }]);
    expect(parser.flush()).toEqual([]);

    parser.feed('event: x\ndata: 1\n\n');
    parser.reset();
    expect(parser.flush()).toEqual([]);
    const single = parseSseChunk('data: раз\n\ndata: два\n');
    expect(single.map((e) => e.data)).toEqual(['раз', 'два']);
  });

  it('extractDelta достаёт content из чанка OpenAI и устойчив к ошибкам', () => {
    expect(extractDelta('{"choices":[{"delta":{"content":"Привет"}}]}')).toBe('Привет');
    expect(extractDelta('{"choices":[{"delta":{"content":""}}]}')).toBe('');
    expect(extractDelta('{"choices":[{"delta":{"role":"assistant"}}]}')).toBe('');
    expect(extractDelta('{"choices":[{"message":{"content":"готово"}}]}')).toBe('готово');
    expect(extractDelta('{"choices":[{"text":"legacy"}]}')).toBe('legacy');
    expect(extractDelta('data: {"choices":[{"delta":{"content":"ok"}}]}')).toBe('ok');
    expect(extractDelta('{"choices":[{"delta":{"content":[{"type":"text","text":"а"},{"type":"text","text":"б"}]}}]}')).toBe('аб');
    expect(extractDelta('[DONE]')).toBe('');
    expect(extractDelta('не json')).toBe('');
    expect(extractDelta('{"choices":[]}')).toBe('');
    expect(extractDelta('null')).toBe('');
  });
});
