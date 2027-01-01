import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  buildTodayData,
  collectPinnedPages,
  collectRecentPages,
  collectTaggedPages,
  collectTaskTotals,
  collectTodayTags,
  daysBetween,
  daysOverdue,
  dueLabel,
  formatTodayLabel,
  pageForTask,
  setTodoChecked,
  todayIso,
  weekStart,
} from './today';

const p1: Page = {
  id: 'p1',
  fileName: 'work',
  title: 'Работа',
  tags: ['работа', 'план'],
  pinned: true,
  edited: '2027-01-04T10:00:00.000Z',
  created: '2027-01-01T10:00:00.000Z',
  blocks: [
    { id: 'b1', type: 'todo', text: 'Сделать отчёт @2027-01-05 !high' },
    { id: 'b2', type: 'todo', text: 'Отправить письмо @2027-01-05', checked: true },
    { id: 'b3', type: 'todo', text: 'Позвонить клиенту @2027-01-03 !med' },
  ],
};

const p2: Page = {
  id: 'p2',
  fileName: 'home',
  title: 'Дом',
  tags: ['дом'],
  edited: '2027-01-05T09:00:00.000Z',
  created: '2027-01-02T09:00:00.000Z',
  blocks: [
    { id: 'b1', type: 'todo', text: 'Купить продукты @2027-01-05 !low' },
    { id: 'b2', type: 'todo', text: 'Сходить в кино @2027-01-10' },
    { id: 'b3', type: 'todo', text: 'Без даты' },
    { id: 'b4', type: 'todo', text: 'Старое @2027-01-01', checked: true },
    { id: 'b5', type: 'p', text: 'Просто текст @2027-01-05 #инлайн' },
  ],
};

const p3: Page = {
  id: 'p3',
  title: 'Без тегов',
  tags: [],
  blocks: [],
};

const all: Page[] = [p1, p2];

describe('даты', () => {
  it('todayIso возвращает локальную дату YYYY-MM-DD', () => {
    expect(todayIso(new Date(2027, 0, 5, 23, 59, 59))).toBe('2027-01-05');
    expect(todayIso(new Date(2027, 11, 31, 0, 0, 1))).toBe('2027-12-31');
    expect(todayIso(new Date(Number.NaN))).toBe('');
  });

  it('formatTodayLabel: «день месяца год, день недели»', () => {
    expect(formatTodayLabel('2027-01-05')).toBe('5 января 2027, вторник');
    expect(formatTodayLabel('2027-01-02')).toBe('2 января 2027, суббота');
    expect(formatTodayLabel('2027-12-31')).toBe('31 декабря 2027, пятница');
    expect(formatTodayLabel('2027-02-30')).toBe('');
    expect(formatTodayLabel('')).toBe('');
  });

  it('daysBetween и daysOverdue считают разницу в календарных днях', () => {
    expect(daysBetween('2027-01-01', '2027-01-05')).toBe(4);
    expect(daysBetween('2027-01-05', '2027-01-01')).toBe(-4);
    expect(daysBetween('2027-01-05', '2027-01-05')).toBe(0);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2027-02-30', '2027-03-01')).toBeNull();
    expect(daysBetween('', '2027-01-01')).toBeNull();

    expect(daysOverdue('2027-01-03', '2027-01-05')).toBe(2);
    expect(daysOverdue('2027-01-05', '2027-01-05')).toBe(0);
    expect(daysOverdue('2027-01-10', '2027-01-05')).toBe(0);
    expect(daysOverdue('не дата', '2027-01-05')).toBe(0);
  });

  it('dueLabel подписывает срок относительно даты', () => {
    expect(dueLabel('2027-01-03', '2027-01-05')).toBe('просрочено на 2 дн.');
    expect(dueLabel('2027-01-05', '2027-01-05')).toBe('сегодня');
    expect(dueLabel('2027-01-06', '2027-01-05')).toBe('завтра');
    expect(dueLabel('2027-01-08', '2027-01-05')).toBe('через 3 дн.');
    expect(dueLabel('abc', '2027-01-05')).toBe('');
  });

  it('weekStart возвращает понедельник недели', () => {
    expect(weekStart('2027-01-05')).toBe('2027-01-04');
    expect(weekStart('2027-01-04')).toBe('2027-01-04');
    expect(weekStart('2027-01-03')).toBe('2026-12-28');
    expect(weekStart('2027-01-10')).toBe('2027-01-04');
    expect(weekStart('нет')).toBe('');
  });
});

describe('collectTaskTotals', () => {
  it('агрегирует все todo-блоки по всем страницам', () => {
    expect(collectTaskTotals(all, '2027-01-05')).toEqual({
      total: 7,
      open: 5,
      done: 2,
      withDue: 6,
      withoutDue: 1,
      today: 2,
      overdue: 1,
      byPriority: { high: 1, med: 1, low: 1, none: 4 },
    });
  });

  it('на другую дату меняются today/overdue, остальные счётчики те же', () => {
    const t = collectTaskTotals(all, '2027-01-03');
    expect(t.total).toBe(7);
    expect(t.today).toBe(1);
    expect(t.overdue).toBe(0);
  });

  it('некорректная дата и пустые страницы дают нули без исключения', () => {
    const t = collectTaskTotals(all, '2027-02-30');
    expect(t.today).toBe(0);
    expect(t.overdue).toBe(0);
    expect(t.total).toBe(7);
    expect(collectTaskTotals([], '2027-01-05')).toEqual({
      total: 0,
      open: 0,
      done: 0,
      withDue: 0,
      withoutDue: 0,
      today: 0,
      overdue: 0,
      byPriority: { high: 0, med: 0, low: 0, none: 0 },
    });
    expect(collectTaskTotals(null as unknown as Page[], '2027-01-05').total).toBe(0);
  });
});

describe('страницы: недавние, избранные, с тегами, теги', () => {
  it('collectRecentPages сохраняет порядок recentKeys и добирает свежие', () => {
    expect(collectRecentPages(all, ['work'], 2).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(collectRecentPages(all, ['home'], 1).map((p) => p.id)).toEqual(['p2']);
    expect(collectRecentPages(all, ['p2'], 2).map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(collectRecentPages(all).map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(collectRecentPages(all, ['нет такой', 'work']).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(collectRecentPages(all, ['work'], 0)).toEqual([]);
    expect(collectRecentPages([], ['work'])).toEqual([]);
    expect(collectRecentPages(all, ['work'])[0]).toBe(p1);
  });

  it('collectPinnedPages возвращает только избранные, свежие сверху, с лимитом', () => {
    expect(collectPinnedPages(all).map((p) => p.id)).toEqual(['p1']);
    expect(collectPinnedPages(all, 0)).toEqual([]);
    expect(collectPinnedPages([p2, p3])).toEqual([]);
  });

  it('collectTaggedPages отбирает страницы с тегами (включая инлайн)', () => {
    expect(collectTaggedPages([p1, p2, p3]).map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(collectTaggedPages([p1, p2, p3], 1).map((p) => p.id)).toEqual(['p2']);
    expect(collectTaggedPages([p3])).toEqual([]);

    const inlineOnly: Page = {
      id: 'p4',
      title: 'Инлайн',
      tags: [],
      blocks: [{ id: 'b', type: 'p', text: 'текст #тег' }],
    };
    expect(collectTaggedPages([inlineOnly]).map((p) => p.id)).toEqual(['p4']);
  });

  it('collectTodayTags считает теги по всем страницам и ограничивает список', () => {
    const tags = collectTodayTags([p1, p2, p3]);
    expect(tags.map((t) => t.tag)).toEqual(['дом', 'инлайн', 'план', 'работа']);
    expect(tags.every((t) => t.count === 1)).toBe(true);
    expect(collectTodayTags([p1, p2], 2).map((t) => t.tag)).toEqual(['дом', 'инлайн']);
    expect(collectTodayTags([p1, p2], 0)).toEqual([]);
    expect(collectTodayTags([])).toEqual([]);
  });
});

describe('buildTodayData', () => {
  it('собирает задачи, агрегаты, страницы и теги на выбранную дату', () => {
    const data = buildTodayData(all, { date: '2027-01-05', recentKeys: ['work'] });
    expect(data.date).toBe('2027-01-05');
    expect(data.label).toBe('5 января 2027, вторник');
    expect(data.tasks.date).toBe('2027-01-05');
    expect(data.tasks.counts).toEqual({ open: 2, overdue: 1, done: 1 });
    expect(data.tasks.open.map((t) => t.text)).toEqual(['Сделать отчёт', 'Купить продукты']);
    expect(data.tasks.overdue.map((t) => t.text)).toEqual(['Позвонить клиенту']);
    expect(data.tasks.done.map((t) => t.text)).toEqual(['Отправить письмо']);
    expect(data.totals.total).toBe(7);
    expect(data.recent.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(data.pinned.map((p) => p.id)).toEqual(['p1']);
    expect(data.tagged.map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(data.tags.length).toBe(4);
    expect(data.empty).toBe(false);
  });

  it('без даты берёт сегодня из now, некорректная дата тоже заменяется на сегодня', () => {
    const now = new Date(2027, 0, 5, 12, 0, 0);
    expect(buildTodayData(all, { now }).date).toBe('2027-01-05');
    expect(buildTodayData(all, { now, date: '2027-02-30' }).date).toBe('2027-01-05');
    expect(buildTodayData(all, { now, date: ' 2027-01-05 ' }).date).toBe('2027-01-05');
    expect(buildTodayData(all, { now }).label).toBe('5 января 2027, вторник');
  });

  it('пустой vault даёт пустые секции и empty=true', () => {
    const data = buildTodayData([], { date: '2027-01-05' });
    expect(data.empty).toBe(true);
    expect(data.tasks.counts).toEqual({ open: 0, overdue: 0, done: 0 });
    expect(data.recent).toEqual([]);
    expect(data.pinned).toEqual([]);
    expect(data.tagged).toEqual([]);
    expect(data.tags).toEqual([]);
    expect(data.totals.total).toBe(0);
    expect(data.label).toBe('5 января 2027, вторник');

    expect(buildTodayData(null as unknown as Page[], { date: '2027-01-05' }).empty).toBe(true);
  });
});

describe('pageForTask и setTodoChecked', () => {
  it('pageForTask находит страницу задачи', () => {
    const data = buildTodayData(all, { date: '2027-01-05' });
    expect(pageForTask(all, data.tasks.open[0])?.id).toBe('p1');
    expect(pageForTask(all, data.tasks.overdue[0])?.id).toBe('p1');
    expect(pageForTask(all, null)).toBeUndefined();
    expect(pageForTask([], data.tasks.open[0])).toBeUndefined();
  });

  it('setTodoChecked меняет только нужный todo-блок и не мутирует исходные данные', () => {
    const next = setTodoChecked(all, 'p1', 'b1', true);
    expect(next).not.toBe(all);
    expect(next[0]).not.toBe(p1);
    expect(next[1]).toBe(p2);
    expect(next[0].blocks[0]).toMatchObject({ id: 'b1', type: 'todo', checked: true });
    expect(next[0].blocks[1]).toBe(p1.blocks[1]);
    expect(next[0].blocks[2]).toBe(p1.blocks[2]);
    // Исходные страницы не изменились.
    expect(p1.blocks[0].checked).toBeUndefined();
    expect(all[0]).toBe(p1);

    const back = setTodoChecked(next, 'p1', 'b2', false);
    expect(back[0].blocks[1].checked).toBe(false);

    // Без изменений возвращается тот же массив.
    expect(setTodoChecked(all, 'p1', 'b1', false)).toBe(all);
    expect(setTodoChecked(all, 'p1', 'b5', true)).toBe(all);
    expect(setTodoChecked(all, 'p2', 'b5', true)).toBe(all);
    expect(setTodoChecked(all, 'нет', 'b1', true)).toBe(all);
    expect(setTodoChecked([], 'p1', 'b1', true)).toEqual([]);
    expect(setTodoChecked(null as unknown as Page[], 'p1', 'b1', true)).toEqual([]);
  });
});
