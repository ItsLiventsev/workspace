import { describe, expect, it } from 'vitest';
import {
  addComment,
  addReply,
  approximateQuoteRange,
  commentAnchorLost,
  commentAtOffset,
  commentCount,
  commentLink,
  deleteComment,
  deleteReply,
  findCommentPage,
  findQuoteRange,
  formatCommentTime,
  normalizeComments,
  openComments,
  parseCommentHash,
  reanchorComments,
  resolvedComments,
  setCommentResolved,
  updateCommentText,
} from './comments';
import type { Page } from './types';

function page(extra: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    title: 'Страница',
    tags: [],
    blocks: [
      { id: 'b1', type: 'p', text: 'Первое предложение. Второе предложение про важное.' },
      { id: 'b2', type: 'p', text: 'Другой блок со словом важное.' },
    ],
    ...extra,
  };
}

describe('comments: базовые операции', () => {
  it('addComment добавляет комментарий с обрезанными полями', () => {
    const next = addComment(page(), { blockId: 'b1', quote: '  Второе предложение  ', text: '  Нужно уточнить  ' });
    expect(next.comments).toHaveLength(1);
    const c = next.comments![0];
    expect(c.blockId).toBe('b1');
    expect(c.quote).toBe('Второе предложение');
    expect(c.text).toBe('Нужно уточнить');
    expect(c.id).toMatch(/^c/);
    expect(c.createdAt).toBeTruthy();
    expect(c.resolved).toBeUndefined();
    expect(page().comments).toBeUndefined(); // исходная страница не мутируется
  });

  it('addComment игнорирует пустой текст', () => {
    const p = page();
    expect(addComment(p, { blockId: 'b1', quote: 'x', text: '   ' })).toBe(p);
  });

  it('updateCommentText меняет текст и не принимает пустой', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'Второе', text: 'старый' });
    const id = p.comments![0].id;
    const upd = updateCommentText(p, id, ' новый ');
    expect(upd.comments![0].text).toBe('новый');
    expect(updateCommentText(upd, id, '  ')).toBe(upd);
  });

  it('setCommentResolved и обратно', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'Первое', text: 'коммент' });
    const id = p.comments![0].id;
    const done = setCommentResolved(p, id, true);
    expect(done.comments![0].resolved).toBe(true);
    expect(openComments(done)).toHaveLength(0);
    expect(resolvedComments(done)).toHaveLength(1);
    expect(commentCount(done)).toBe(0);
    const back = setCommentResolved(done, id, false);
    expect(back.comments![0].resolved).toBeUndefined();
    expect(commentCount(back)).toBe(1);
  });

  it('deleteComment удаляет комментарий вместе с ответами', () => {
    let p = addComment(page(), { blockId: 'b1', quote: 'Первое', text: 'коммент' });
    const id = p.comments![0].id;
    p = addReply(p, id, 'ответ');
    expect(p.comments![0].replies).toHaveLength(1);
    const del = deleteComment(p, id);
    expect(del.comments).toEqual([]);
  });

  it('addReply добавляет и deleteReply удаляет ответы', () => {
    let p = addComment(page(), { blockId: 'b1', quote: 'Первое', text: 'коммент' });
    const id = p.comments![0].id;
    expect(addReply(p, id, '   ')).toBe(p);
    p = addReply(p, id, 'первый ответ');
    p = addReply(p, id, 'второй ответ');
    expect(p.comments![0].replies).toHaveLength(2);
    const replyId = p.comments![0].replies![0].id;
    p = deleteReply(p, id, replyId);
    expect(p.comments![0].replies).toHaveLength(1);
    expect(p.comments![0].replies![0].text).toBe('второй ответ');
  });

  it('операции с несуществующим id не меняют страницу', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'Первое', text: 'коммент' });
    expect(deleteComment(p, 'нет')).toBe(p);
    expect(setCommentResolved(p, 'нет', true)).toBe(p);
    expect(updateCommentText(p, 'нет', 'x')).toBe(p);
  });
});

describe('comments: поиск цитаты и попадание курсора', () => {
  it('findQuoteRange находит точное и регистронезависимое совпадение', () => {
    const text = 'Первое предложение. Второе предложение.';
    expect(findQuoteRange(text, 'Второе')).toEqual({ start: 20, end: 26 });
    expect(findQuoteRange(text, 'второе')).toEqual({ start: 20, end: 26 });
    expect(findQuoteRange(text, 'нет такого')).toBeNull();
    expect(findQuoteRange(text, '  ')).toBeNull();
  });

  it('findQuoteRange работает с несколькими пробелами и повторяющимся фрагментом (первое вхождение)', () => {
    const text = 'слово слово';
    expect(findQuoteRange(text, 'слово')).toEqual({ start: 0, end: 5 });
  });

  it('commentAtOffset возвращает комментарий, чья цитата покрывает смещение', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'Второе предложение', text: 'к1' });
    p.comments = [...p.comments!, { ...addComment(page(), { blockId: 'b1', quote: 'важное', text: 'к2', }).comments![0] }];
    const text = p.blocks[0].text;
    const entry = p.comments![0];
    const off = text.indexOf('Второе') + 3;
    expect(commentAtOffset(p.comments!, 'b1', off, text)?.id).toBe(entry.id);
    expect(commentAtOffset(p.comments!, 'b1', 0, text)).toBeUndefined();
    // другой блок — не попадает
    expect(commentAtOffset(p.comments!, 'b2', 1, p.blocks[1].text)).toBeUndefined();
    // решённый комментарий не активен
    const resolved = setCommentResolved(p, entry.id, true);
    expect(commentAtOffset(resolved.comments!, 'b1', off, text)).toBeUndefined();
  });
});

describe('comments: нормализация и время', () => {
  it('normalizeComments отбрасывает битые записи и чистит ответы', () => {
    expect(normalizeComments(undefined)).toBeUndefined();
    expect(normalizeComments([])).toBeUndefined();
    expect(normalizeComments('строка' as unknown)).toBeUndefined();
    const res = normalizeComments([
      null,
      { text: '' },
      {
        id: 'c1',
        blockId: 'b1',
        quote: 'цитата',
        text: 'комментарий',
        resolved: true,
        replies: [{ text: 'ок', id: 'r1' }, { text: '' }, null],
      },
    ]);
    expect(res).toHaveLength(1);
    expect(res![0]).toMatchObject({ id: 'c1', blockId: 'b1', quote: 'цитата', text: 'комментарий', resolved: true });
    expect(res![0].replies).toHaveLength(1);
    expect(res![0].replies![0].text).toBe('ок');
  });

  it('formatCommentTime: сегодня — ЧЧ:ММ, другой день — ДД.ММ', () => {
    const now = new Date(2027, 0, 10, 15, 30);
    expect(formatCommentTime(new Date(2027, 0, 10, 9, 5).toISOString(), now)).toMatch(/^09:05$/);
    expect(formatCommentTime(new Date(2027, 0, 9, 9, 5).toISOString(), now)).toMatch(/^09\.01 09:05$/);
    expect(formatCommentTime('', now)).toBe('');
    expect(formatCommentTime('не дата', now)).toBe('');
  });
});

describe('comments: переякоривание цитат после правок', () => {
  it('findQuoteRange находит цитату с другими пробелами/переносами', () => {
    const text = 'Первое предложение про важное дело.';
    expect(findQuoteRange(text, 'предложение   про')).toEqual({ start: 7, end: 22 });
    expect(findQuoteRange('строка\nвторая строка', 'строка вторая')).toEqual({ start: 0, end: 13 });
  });

  it('approximateQuoteRange находит сохранившийся фрагмент после правки текста', () => {
    // Цитата есть целиком — возвращается точный диапазон.
    const intact = 'Первое предложение. Второе предложение про важное обновлённое.';
    expect(approximateQuoteRange(intact, 'Второе предложение про важное')).toEqual({
      start: 20,
      end: 49,
    });
    // Слово «важное» удалено — находится усечённый префикс «Второе предложение про».
    const edited = 'Первое предложение. Второе предложение про обновлённое.';
    expect(approximateQuoteRange(edited, 'Второе предложение про важное')).toEqual({
      start: 20,
      end: 42,
    });
    expect(approximateQuoteRange(intact, 'совсем нет такого')).toBeNull();
  });

  it('reanchorComments обновляет цитату под новый текст блока', () => {
    let p = addComment(page(), { blockId: 'b1', quote: 'Второе предложение про важное', text: 'к' });
    // В тексте появилось слово внутри цитаты — точное совпадение пропало.
    p = { ...p, blocks: p.blocks.map((b) => (b.id === 'b1' ? { ...b, text: 'Первое предложение. Второе предложение про очень важное.' } : b)) };
    p = reanchorComments(p);
    expect(p.comments![0].quote).toBe('Второе предложение про');
    expect(findQuoteRange(p.blocks[0].text, p.comments![0].quote)).not.toBeNull();
  });

  it('reanchorComments не трогает страницу без изменений и без комментариев', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'Второе предложение', text: 'к' });
    expect(reanchorComments(p)).toBe(p);
    const empty = page();
    expect(reanchorComments(empty)).toBe(empty);
  });

  it('commentAnchorLost определяет потерянный якорь', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'Второе предложение', text: 'к' });
    const c = p.comments![0];
    expect(commentAnchorLost(p, c)).toBe(false);
    const edited = { ...p, blocks: p.blocks.map((b) => (b.id === 'b1' ? { ...b, text: 'Совсем другой текст.' } : b)) };
    expect(commentAnchorLost(edited, c)).toBe(true);
    expect(commentAnchorLost(p, { ...c, blockId: 'нет' })).toBe(true);
  });

  it('reanchorComments с approximate:false не усекает цитату при вводе текста', () => {
    let p = addComment(page(), { blockId: 'b1', quote: 'Второе предложение про важное', text: 'к' });
    p = {
      ...p,
      blocks: p.blocks.map((b) =>
        b.id === 'b1' ? { ...b, text: 'Первое предложение. Второе предложение про очень важное.' } : b,
      ),
    };
    // При вводе (approximate:false) цитата остаётся прежней и не «обрезается».
    const duringTyping = reanchorComments(p, { approximate: false });
    expect(duringTyping).toBe(p);
    expect(duringTyping.comments![0].quote).toBe('Второе предложение про важное');
    // При открытии страницы (approximate по умолчанию) — приближённое переякоривание.
    const onOpen = reanchorComments(p);
    expect(onOpen.comments![0].quote).toBe('Второе предложение про');
  });

  it('reanchorComments с approximate:false всё же уточняет регистр/пробелы точного совпадения', () => {
    const p = addComment(page(), { blockId: 'b1', quote: 'второе   предложение', text: 'к' });
    const next = reanchorComments(p, { approximate: false });
    expect(next.comments![0].quote).toBe('Второе предложение');
  });
});

describe('comments: deep-link', () => {
  it('commentLink собирает ссылку и заменяет прежний hash', () => {
    expect(commentLink('https://example.com/itsnotes.html#comment=old', 'c12')).toBe(
      'https://example.com/itsnotes.html#comment=c12',
    );
    expect(commentLink('file:///C:/app.html', 'c 1')).toBe('file:///C:/app.html#comment=c%201');
  });

  it('parseCommentHash извлекает id и возвращает null для прочих hash', () => {
    expect(parseCommentHash('#comment=c12')).toBe('c12');
    expect(parseCommentHash('#comment=c%201&x=1')).toBe('c 1');
    expect(parseCommentHash('#section')).toBeNull();
    expect(parseCommentHash('')).toBeNull();
  });

  it('findCommentPage находит страницу по id комментария', () => {
    const p1 = addComment(page({ id: 'p1' }), { blockId: 'b1', quote: 'Первое', text: 'к' });
    const p2 = addComment(page({ id: 'p2' }), { blockId: 'b2', quote: 'Другой', text: 'к2' });
    const id = p2.comments![0].id;
    expect(findCommentPage([p1, p2], id)?.id).toBe('p2');
    expect(findCommentPage([p1, p2], 'нет')).toBeUndefined();
    expect(findCommentPage([p1], null)).toBeUndefined();
  });
});
