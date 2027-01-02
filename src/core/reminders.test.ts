import { describe, expect, it } from 'vitest';
import {
  buildIcs,
  complete,
  completeAndRepeat,
  computeDueReminders,
  effectiveReminderTime,
  escapeIcsText,
  isValidReminderDate,
  nextOccurrence,
  parseDateTime,
  parseIcs,
  snooze,
  summarizeReminders,
  unescapeIcsText,
  type Reminder,
} from './reminders';

/** Локальная дата-время → ISO (UTC), чтобы тесты не зависели от пояса машины. */
function localIso(y: number, m: number, d: number, h = 9, min = 0): string {
  return new Date(y, m - 1, d, h, min, 0, 0).toISOString();
}

const NOW = new Date(2027, 0, 5, 12, 0, 0);

function base(partial: Partial<Reminder> & { id: string }): Reminder {
  return {
    pageId: 'p1',
    text: 'Задача',
    due: localIso(2027, 1, 5, 9, 0),
    done: false,
    ...partial,
  };
}

describe('разбор дат и времени', () => {
  it('разбирает ISO-дату с UTC', () => {
    expect(parseDateTime('2027-01-05T10:30:00Z', NOW)).toBe('2027-01-05T10:30:00.000Z');
  });

  it('разбирает ISO-дату со смещением часового пояса', () => {
    expect(parseDateTime('2027-01-05T10:30:00+03:00', NOW)).toBe('2027-01-05T07:30:00.000Z');
    expect(parseDateTime('2027-01-05T10:30:00+0300', NOW)).toBe('2027-01-05T07:30:00.000Z');
  });

  it('дата и время без пояса трактуются как локальные', () => {
    expect(parseDateTime('2027-01-05 10:30', NOW)).toBe(localIso(2027, 1, 5, 10, 30));
    expect(parseDateTime('2027-01-05T10:30', NOW)).toBe(localIso(2027, 1, 5, 10, 30));
  });

  it('понимает «сегодня», «завтра», «послезавтра» (время по умолчанию 09:00)', () => {
    expect(parseDateTime('сегодня', NOW)).toBe(localIso(2027, 1, 5, 9, 0));
    expect(parseDateTime('завтра', NOW)).toBe(localIso(2027, 1, 6, 9, 0));
    expect(parseDateTime('послезавтра', NOW)).toBe(localIso(2027, 1, 7, 9, 0));
  });

  it('понимает «через N дней» и время после даты', () => {
    expect(parseDateTime('через 3 дня', NOW)).toBe(localIso(2027, 1, 8, 9, 0));
    expect(parseDateTime('через 1 день в 14:30', NOW)).toBe(localIso(2027, 1, 6, 14, 30));
    expect(parseDateTime('завтра в 18:05', NOW)).toBe(localIso(2027, 1, 6, 18, 5));
  });

  it('понимает формат DD.MM.YYYY и дату без времени', () => {
    expect(parseDateTime('05.01.2027', NOW)).toBe(localIso(2027, 1, 5, 9, 0));
    expect(parseDateTime('25.12.2027 16:45', NOW)).toBe(localIso(2027, 12, 25, 16, 45));
    expect(parseDateTime('2027-03-10', NOW)).toBe(localIso(2027, 3, 10, 9, 0));
  });

  it('понимает время без даты как сегодняшнее', () => {
    expect(parseDateTime('14:30', NOW)).toBe(localIso(2027, 1, 5, 14, 30));
    expect(parseDateTime('в 08:15', NOW)).toBe(localIso(2027, 1, 5, 8, 15));
  });

  it('отклоняет несуществующие даты и некорректные значения', () => {
    expect(parseDateTime('2027-02-30', NOW)).toBeNull();
    expect(parseDateTime('32.13.2027', NOW)).toBeNull();
    expect(parseDateTime('25:00', NOW)).toBeNull();
    expect(parseDateTime('через -1 день', NOW)).toBeNull();
    expect(parseDateTime('', NOW)).toBeNull();
    expect(parseDateTime('произвольный текст', NOW)).toBeNull();
  });

  it('isValidReminderDate принимает ISO и YYYY-MM-DD', () => {
    expect(isValidReminderDate('2027-01-05')).toBe(true);
    expect(isValidReminderDate('2027-01-05T10:00:00.000Z')).toBe(true);
    expect(isValidReminderDate('мусор')).toBe(false);
    expect(isValidReminderDate('')).toBe(false);
  });
});

describe('выборка напоминаний', () => {
  const overdue = base({ id: 'overdue', due: localIso(2027, 1, 4, 10, 0) });
  const todayEarly = base({ id: 'today-early', due: localIso(2027, 1, 5, 9, 0) });
  const todayLate = base({ id: 'today-late', due: localIso(2027, 1, 5, 18, 0) });
  const soon = base({ id: 'soon', due: localIso(2027, 1, 8, 9, 0) });
  const later = base({ id: 'later', due: localIso(2027, 1, 20, 9, 0) });
  const done = base({ id: 'done', due: localIso(2027, 1, 4, 10, 0), done: true });
  const remindOverride = base({
    id: 'remind-override',
    due: localIso(2027, 1, 20, 9, 0),
    remindAt: localIso(2027, 1, 6, 9, 0),
  });
  const invalid = base({ id: 'invalid', due: 'не дата' });

  const all = [
    overdue,
    todayEarly,
    later,
    todayLate,
    soon,
    done,
    remindOverride,
    invalid,
  ];

  it('раскладывает по корзинам: просроченные, сегодня, скоро, позже, выполненные', () => {
    const buckets = computeDueReminders(all, NOW);
    expect(buckets.overdue.map((r) => r.id)).toEqual(['overdue']);
    expect(buckets.today.map((r) => r.id)).toEqual(['today-early', 'today-late']);
    expect(buckets.soon.map((r) => r.id)).toEqual(['remind-override', 'soon']);
    expect(buckets.later.map((r) => r.id)).toEqual(['later']);
    expect(buckets.done.map((r) => r.id)).toEqual(['done']);
  });

  it('soonDays сужает окно «скоро»', () => {
    const buckets = computeDueReminders(all, NOW, { soonDays: 1 });
    expect(buckets.soon.map((r) => r.id)).toEqual(['remind-override']);
    expect(buckets.later.map((r) => r.id)).toEqual(['soon', 'later']);
  });

  it('не мутирует исходные объекты и массив', () => {
    const snapshot = JSON.stringify(all);
    computeDueReminders(all, NOW);
    expect(JSON.stringify(all)).toBe(snapshot);
  });

  it('effectiveReminderTime учитывает remindAt', () => {
    expect(effectiveReminderTime(remindOverride)).toBe(
      new Date(localIso(2027, 1, 6, 9, 0)).getTime(),
    );
    expect(effectiveReminderTime(invalid)).toBeNull();
  });

  it('устойчива к пустому и некорректному входу', () => {
    const buckets = computeDueReminders([], NOW);
    expect(buckets).toEqual({ overdue: [], today: [], soon: [], later: [], done: [] });
  });
});

describe('snooze и complete', () => {
  it('snooze сдвигает remindAt на N минут от now, не меняя due', () => {
    const rem = base({ id: 'r1', due: localIso(2027, 1, 5, 9, 0) });
    const snoozed = snooze(rem, 10, NOW);
    expect(snoozed.remindAt).toBe(new Date(NOW.getTime() + 10 * 60_000).toISOString());
    expect(snoozed.due).toBe(rem.due);
    expect(snoozed.text).toBe(rem.text);
    expect(rem.remindAt).toBeUndefined();
    expect(snoozed).not.toBe(rem);
  });

  it('snooze принимает конкретный момент Date', () => {
    const rem = base({ id: 'r1' });
    const until = new Date('2027-01-06T08:00:00.000Z');
    expect(snooze(rem, until, NOW).remindAt).toBe(until.toISOString());
  });

  it('snooze с некорректной задержкой возвращает копию без изменений', () => {
    const rem = base({ id: 'r1', remindAt: localIso(2027, 1, 5, 11, 0) });
    const snoozed = snooze(rem, Number.NaN, NOW);
    expect(snoozed.remindAt).toBe(rem.remindAt);
    expect(snoozed).not.toBe(rem);
  });

  it('complete отмечает выполненной новую копию', () => {
    const rem = base({ id: 'r1', done: false });
    const done = complete(rem);
    expect(done.done).toBe(true);
    expect(rem.done).toBe(false);
    expect(done).not.toBe(rem);
  });
});

describe('повторяющиеся задачи', () => {
  it('daily сдвигает срок на сутки и сбрасывает done', () => {
    const rem = base({
      id: 'r1',
      due: '2027-01-05T09:00:00.000Z',
      remindAt: '2027-01-05T08:45:00.000Z',
      recurrence: 'daily',
      done: true,
    });
    const next = nextOccurrence(rem);
    expect(next).not.toBeNull();
    expect(next?.due).toBe('2027-01-06T09:00:00.000Z');
    expect(next?.remindAt).toBe('2027-01-06T08:45:00.000Z');
    expect(next?.done).toBe(false);
    expect(rem.done).toBe(true);
    expect(rem.due).toBe('2027-01-05T09:00:00.000Z');
  });

  it('weekly сдвигает срок на 7 дней', () => {
    const rem = base({ id: 'r1', due: '2027-01-05T09:00:00.000Z', recurrence: 'weekly' });
    expect(nextOccurrence(rem)?.due).toBe('2027-01-12T09:00:00.000Z');
  });

  it('monthly переносит на тот же день следующего месяца', () => {
    const rem = base({ id: 'r1', due: '2027-01-15T09:00:00.000Z', recurrence: 'monthly' });
    expect(nextOccurrence(rem)?.due).toBe('2027-02-15T09:00:00.000Z');
  });

  it('monthly ограничивает день последним днём короткого месяца', () => {
    const jan31 = base({ id: 'r1', due: '2027-01-31T09:00:00.000Z', recurrence: 'monthly' });
    expect(nextOccurrence(jan31)?.due).toBe('2027-02-28T09:00:00.000Z');
    const leap = base({ id: 'r2', due: '2028-01-31T09:00:00.000Z', recurrence: 'monthly' });
    expect(nextOccurrence(leap)?.due).toBe('2028-02-29T09:00:00.000Z');
    const dec31 = base({ id: 'r3', due: '2027-12-31T09:00:00.000Z', recurrence: 'monthly' });
    expect(nextOccurrence(dec31)?.due).toBe('2028-01-31T09:00:00.000Z');
  });

  it('для непериодической задачи или невалидного срока возвращает null', () => {
    expect(nextOccurrence(base({ id: 'r1', recurrence: null }))).toBeNull();
    expect(nextOccurrence(base({ id: 'r2' }))).toBeNull();
    expect(nextOccurrence(base({ id: 'r3', recurrence: 'daily', due: 'плохо' }))).toBeNull();
  });

  it('completeAndRepeat возвращает завершённую копию и следующее вхождение', () => {
    const rem = base({ id: 'r1', due: '2027-01-05T09:00:00.000Z', recurrence: 'daily' });
    const res = completeAndRepeat(rem);
    expect(res.completed.done).toBe(true);
    expect(res.completed.due).toBe(rem.due);
    expect(res.next?.done).toBe(false);
    expect(res.next?.due).toBe('2027-01-06T09:00:00.000Z');
  });
});

describe('сводка по задачам', () => {
  it('считает итоги, корзины, приоритеты и ближайшее напоминание', () => {
    const list: Reminder[] = [
      base({ id: 'a', due: '2027-01-04T09:00:00.000Z', priority: 'high' }),
      base({ id: 'b', due: '2027-01-05T09:00:00.000Z', priority: 'med' }),
      base({ id: 'c', due: '2027-01-08T09:00:00.000Z', priority: 'low' }),
      base({ id: 'd', due: '2027-01-20T09:00:00.000Z' }),
      base({ id: 'e', due: '2027-01-02T09:00:00.000Z', done: true, priority: 'high' }),
    ];
    const now = new Date('2027-01-05T12:00:00.000Z');
    // Сроки заданы в UTC; границы дня зависят от локального пояса,
    // поэтому проверяем инварианты, а не конкретные корзины.
    const summary = summarizeReminders(list, now);
    expect(summary.total).toBe(5);
    expect(summary.done).toBe(1);
    expect(summary.open).toBe(4);
    expect(summary.byPriority).toEqual({ high: 2, med: 1, low: 1, none: 1 });
    expect(summary.overdue + summary.today + summary.soon + summary.later).toBe(4);
    expect(summary.next).toBeDefined();
    expect(summary.next?.done).toBe(false);
  });

  it('на локальных датах даёт точные счётчики', () => {
    const list: Reminder[] = [
      base({ id: 'overdue', due: localIso(2027, 1, 4, 9, 0) }),
      base({ id: 'today', due: localIso(2027, 1, 5, 9, 0) }),
      base({ id: 'soon', due: localIso(2027, 1, 7, 9, 0) }),
      base({ id: 'later', due: localIso(2027, 2, 1, 9, 0) }),
      base({ id: 'done', due: localIso(2027, 1, 4, 9, 0), done: true }),
    ];
    const summary = summarizeReminders(list, NOW);
    expect(summary.total).toBe(5);
    expect(summary.open).toBe(4);
    expect(summary.done).toBe(1);
    expect(summary.overdue).toBe(1);
    expect(summary.today).toBe(1);
    expect(summary.soon).toBe(1);
    expect(summary.later).toBe(1);
    expect(summary.next?.id).toBe('overdue');
    expect(summary.byPriority.none).toBe(5);
  });

  it('пустой список даёт нулевую сводку без next', () => {
    const summary = summarizeReminders([], NOW);
    expect(summary.total).toBe(0);
    expect(summary.open).toBe(0);
    expect(summary.next).toBeUndefined();
  });
});

describe('ICS: экранирование и сериализация', () => {
  it('escapeIcsText экранирует обратный слеш, переводы строк, ; и ,', () => {
    expect(escapeIcsText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
    expect(escapeIcsText('строка\r\nвторая')).toBe('строка\\nвторая');
  });

  it('unescapeIcsText восстанавливает исходный текст', () => {
    const original = 'Отчёт; сдать, к 10:00\nи не забыть \\ детали';
    expect(unescapeIcsText(escapeIcsText(original))).toBe(original);
  });

  it('buildIcs содержит обязательные поля VCALENDAR и VEVENT', () => {
    const rem = base({
      id: 'r1',
      pageId: 'page-1',
      blockId: 'b-7',
      text: 'Сдать отчёт',
      due: '2027-01-05T09:00:00.000Z',
      priority: 'high',
      recurrence: 'weekly',
    });
    const ics = buildIcs([rem], { now: new Date('2027-01-01T00:00:00.000Z') });
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('UID:r1@itsnotes');
    expect(ics).toContain('DTSTAMP:20270101T000000Z');
    expect(ics).toContain('DTSTART:20270105T090000Z');
    expect(ics).toContain('SUMMARY:Сдать отчёт');
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain(
      'DESCRIPTION:itsnotes:page=page-1\\;block=b-7\\;priority=high\\;recurrence=weekly',
    );
    expect(ics).toContain('END:VEVENT');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('buildIcs экранирует и складывает длинные строки, а parseIcs их читает обратно', () => {
    const longText = `Очень длинный заголовок, с запятой; и точкой с запятой ${'x'.repeat(90)}`;
    const rem = base({ id: 'long-id', text: longText, due: '2027-01-05T09:00:00.000Z' });
    const ics = buildIcs([rem], { now: new Date('2027-01-01T00:00:00.000Z') });
    // В файле есть сложенная строка продолжения.
    expect(ics).toMatch(/\r\n [^ ]/);
    const parsed = parseIcs(ics);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].text).toBe(longText);
    expect(parsed[0].due).toBe('2027-01-05T09:00:00.000Z');
    expect(parsed[0].id).toBe('long-id');
  });

  it('buildIcs пропускает напоминания с невалидным due и подставляет название', () => {
    const ics = buildIcs(
      [base({ id: 'bad', due: 'не дата' }), base({ id: 'empty', text: '', due: '2027-01-05T09:00:00.000Z' })],
      { now: new Date('2027-01-01T00:00:00.000Z') },
    );
    expect(ics).not.toContain('UID:bad@itsnotes');
    expect(ics).toContain('SUMMARY:Без названия');
  });

  it('parseIcs восстанавливает метаданные и игнорирует пустой/битый ввод', () => {
    expect(parseIcs('')).toEqual([]);
    expect(parseIcs('не ICS')).toEqual([]);
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:task-42@itsnotes',
      'DTSTART:20270105T090000Z',
      'SUMMARY:Позвонить\\, клиенту\\; срочно',
      'DESCRIPTION:itsnotes:page=page%201;priority=med',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:broken',
      'SUMMARY:Без даты',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:task-42@itsnotes',
      'DTSTART:20270106T090000Z',
      'SUMMARY:Дубликат',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const parsed = parseIcs(ics);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe('task-42');
    expect(parsed[0].pageId).toBe('page 1');
    expect(parsed[0].priority).toBe('med');
    expect(parsed[0].text).toBe('Позвонить, клиенту; срочно');
    expect(parsed[0].done).toBe(false);
  });

  it('parseIcs понимает плавающее локальное время и дату без времени', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:floating',
      'DTSTART:20270105T103000',
      'SUMMARY:Плавающее',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:all-day',
      'DTSTART;VALUE=DATE:20270105',
      'SUMMARY:Весь день',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\n');
    const parsed = parseIcs(ics);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].due).toBe(localIso(2027, 1, 5, 10, 30));
    expect(parsed[1].due).toBe('2027-01-05T00:00:00.000Z');
  });

  it('round-trip buildIcs → parseIcs сохраняет основные поля', () => {
    const reminders: Reminder[] = [
      base({
        id: 'one',
        pageId: 'p-1',
        blockId: 'b-1',
        text: 'Проверить почту; ответить, если нужно',
        due: '2027-01-05T09:00:00.000Z',
        priority: 'low',
        recurrence: 'monthly',
      }),
      base({ id: 'two', pageId: 'p-2', text: 'Без метаданных', due: '2027-02-01T00:00:00.000Z' }),
    ];
    const parsed = parseIcs(buildIcs(reminders, { now: new Date('2027-01-01T00:00:00.000Z') }));
    expect(parsed.map((r) => r.id)).toEqual(['one', 'two']);
    expect(parsed[0].pageId).toBe('p-1');
    expect(parsed[0].blockId).toBe('b-1');
    expect(parsed[0].priority).toBe('low');
    expect(parsed[0].recurrence).toBe('monthly');
    expect(parsed[0].text).toBe('Проверить почту; ответить, если нужно');
    expect(parsed[0].due).toBe('2027-01-05T09:00:00.000Z');
    expect(parsed[1].pageId).toBe('p-2');
    expect(parsed[1].due).toBe('2027-02-01T00:00:00.000Z');
  });
});
