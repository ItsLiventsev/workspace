import { describe, expect, it } from 'vitest';
import {
  addDays,
  dailyNoteTemplate,
  dailyNoteTitle,
  dateFromLink,
  dateTokenValue,
  extractDateLinks,
  getMonthRange,
  getWeekRange,
  localIsoDate,
  normalizeIsoDate,
  parseLocalDate,
  replaceDateTokens,
  weekNoteTitle,
  weekdayKey,
} from './journal';

describe('journal: локальные даты', () => {
  it('localIsoDate берёт локальные компоненты без UTC-сдвига', () => {
    // Поздний вечер локального времени не должен «уехать» на следующий день.
    expect(localIsoDate(new Date(2027, 0, 2, 23, 59, 59))).toBe('2027-01-02');
    // Раннее утро не должно «уехать» на предыдущий день.
    expect(localIsoDate(new Date(2027, 0, 2, 0, 0, 1))).toBe('2027-01-02');
    expect(localIsoDate(new Date(NaN))).toBe('');
  });

  it('parseLocalDate и normalizeIsoDate отсекают несуществующие даты', () => {
    const dt = parseLocalDate('2027-01-02');
    expect(dt).not.toBeNull();
    expect(dt!.getFullYear()).toBe(2027);
    expect(dt!.getMonth()).toBe(0);
    expect(dt!.getDate()).toBe(2);
    expect(parseLocalDate('2027-02-30')).toBeNull();
    expect(parseLocalDate('2027-13-01')).toBeNull();
    expect(parseLocalDate('не дата')).toBeNull();
    expect(normalizeIsoDate('  2027-01-02 ')).toBe('2027-01-02');
    expect(normalizeIsoDate('2027-02-29')).toBeNull();
    expect(normalizeIsoDate('')).toBeNull();
  });

  it('addDays работает через границы месяцев и лет', () => {
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2027-03-01', 0)).toBe('2027-03-01');
    expect(addDays('bad', 1)).toBeNull();
  });

  it('localIsoDate и addDays корректно ведут себя на границах месяцев и високосном годе', () => {
    expect(localIsoDate(new Date(2027, 8, 5))).toBe('2027-09-05');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2027-01-01', Number.NaN)).toBeNull();
    expect(addDays('2027-01-01', Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('parseLocalDate не принимает мусор и неполные даты', () => {
    expect(parseLocalDate('')).toBeNull();
    expect(parseLocalDate('2027-1-2')).toBeNull();
    expect(parseLocalDate('2027-00-10')).toBeNull();
    expect(parseLocalDate('2027-01-00')).toBeNull();
    expect(parseLocalDate('2027-01-32')).toBeNull();
  });
});

describe('journal: ссылки на даты', () => {
  it('dateFromLink распознаёт [[YYYY-MM-DD]] и голую дату', () => {
    expect(dateFromLink('[[2027-03-15]]')).toBe('2027-03-15');
    expect(dateFromLink(' [[ 2027-03-15 ]] ')).toBe('2027-03-15');
    expect(dateFromLink('2027-03-15')).toBe('2027-03-15');
    expect(dateFromLink('[[2027-02-30]]')).toBeNull();
    expect(dateFromLink('[[заметка]]')).toBeNull();
    expect(dateFromLink('')).toBeNull();
  });

  it('extractDateLinks возвращает уникальные валидные ссылки в порядке появления', () => {
    const text =
      'Планы на [[2027-01-02]], затем [[2027-01-01]] и снова [[2027-01-02]]; ' +
      'битая [[2027-02-30]] и не-дата [[идея]].';
    expect(extractDateLinks(text)).toEqual(['2027-01-02', '2027-01-01']);
    expect(extractDateLinks('')).toEqual([]);
    expect(extractDateLinks('без ссылок')).toEqual([]);
  });
});

describe('journal: токены дат', () => {
  const now = new Date(2027, 0, 15, 10, 30, 0);

  it('dateTokenValue знает @today/@сегодня/@вчера/@завтра и смещения', () => {
    expect(dateTokenValue('@today')).toEqual({ token: 'today', offset: 0 });
    expect(dateTokenValue('today')).toEqual({ token: 'today', offset: 0 });
    expect(dateTokenValue('@сегодня')).toEqual({ token: 'сегодня', offset: 0 });
    expect(dateTokenValue('@Вчера')).toEqual({ token: 'вчера', offset: -1 });
    expect(dateTokenValue('@завтра')).toEqual({ token: 'завтра', offset: 1 });
    expect(dateTokenValue('@послезавтра')).toBeNull();
  });

  it('replaceDateTokens подставляет ссылки относительно now', () => {
    expect(replaceDateTokens('Сегодня @today, вчера @вчера, завтра @завтра', now)).toBe(
      'Сегодня [[2027-01-15]], вчера [[2027-01-14]], завтра [[2027-01-16]]',
    );
    expect(replaceDateTokens('@TODAY и @Сегодня', now)).toBe('[[2027-01-15]] и [[2027-01-15]]');
  });

  it('replaceDateTokens не трогает токены внутри слов и после @', () => {
    expect(replaceDateTokens('почта user@today.ru и @todayx', now)).toBe(
      'почта user@today.ru и @todayx',
    );
    expect(replaceDateTokens('', now)).toBe('');
    expect(replaceDateTokens('без токенов', now)).toBe('без токенов');
  });

  it('замена на границе месяца и года', () => {
    expect(replaceDateTokens('@вчера @завтра', new Date(2027, 0, 1, 12))).toBe(
      '[[2026-12-31]] [[2027-01-02]]',
    );
  });

  it('replaceDateTokens работает после пунктуации, в скобках и в конце строки', () => {
    expect(replaceDateTokens('(@today), [@завтра]!', now)).toBe('([[2027-01-15]]), [[[2027-01-16]]]!');
    expect(replaceDateTokens('встреча @вчера', now)).toBe('встреча [[2027-01-14]]');
    // Второй токен стоит сразу после @ и не заменяется.
    expect(replaceDateTokens('@today@вчера', now)).toBe('[[2027-01-15]]@вчера');
    expect(replaceDateTokens('@today_1 и @вчера2', now)).toBe('@today_1 и @вчера2');
  });
});

describe('journal: ежедневные заметки', () => {
  it('dailyNoteTitle возвращает нормализованную ISO-дату', () => {
    expect(dailyNoteTitle('2027-01-02')).toBe('2027-01-02');
    expect(dailyNoteTitle(' 2027-01-02 ')).toBe('2027-01-02');
    expect(dailyNoteTitle('2027-02-30')).toBe('');
  });

  it('weekdayKey определяет день недели', () => {
    expect(weekdayKey('2027-01-04')).toBe('mon');
    expect(weekdayKey('2027-01-02')).toBe('sat');
    expect(weekdayKey('2027-01-03')).toBe('sun');
    expect(weekdayKey('2027-01-05')).toBe('tue');
    expect(weekdayKey('2027-01-06')).toBe('wed');
    expect(weekdayKey('2027-01-07')).toBe('thu');
    expect(weekdayKey('2027-01-08')).toBe('fri');
    expect(weekdayKey('bad')).toBeNull();
  });

  it('dailyNoteTemplate выбирает шаблон рабочего дня и выходных', () => {
    const workday = dailyNoteTemplate('2027-01-04');
    expect(workday.id).toBe('daily-workday');
    // {{date}} подставляется общим форматтером шаблонов (ru-RU: ДД.ММ.ГГГГ).
    expect(workday.title).toBe('Дневник 04.01.2027');
    const weekend = dailyNoteTemplate('2027-01-02');
    expect(weekend.id).toBe('daily-weekend');
    expect(weekend.title).toBe('Дневник 02.01.2027');
    expect(weekend.title).not.toContain('{{');
    for (const b of [...workday.blocks, ...weekend.blocks]) {
      expect(b.text).not.toContain('{{');
    }
  });

  it('dailyNoteTemplate для невалидной даты возвращает шаблон рабочего дня без подстановки', () => {
    const tpl = dailyNoteTemplate('2027-02-30');
    expect(tpl.id).toBe('daily-workday');
    expect(tpl.title).toContain('{{date}}');
    expect(tpl.blocks.some((b) => (b.text ?? '').includes('{{date}}'))).toBe(true);
    expect(dailyNoteTemplate('')).toMatchObject({ id: 'daily-workday' });
  });

  it('dailyNoteTemplate не мутирует переданные шаблоны и встроенный набор', () => {
    const custom = {
      mon: {
        id: 'custom-mon',
        title: 'Пн {{date}}',
        hint: 'Свой',
        tags: ['свой'],
        blocks: [{ type: 'p' as const, text: 'Текст {{title}}' }],
      },
    };
    const first = dailyNoteTemplate('2027-01-04', custom);
    first.tags.push('лишний');
    first.blocks[0].text = 'испорчено';
    const second = dailyNoteTemplate('2027-01-04', custom);
    expect(second.tags).toEqual(['свой']);
    expect(second.blocks[0].text).toBe('Текст 2027-01-04');
    expect(custom.mon.tags).toEqual(['свой']);
    expect(custom.mon.blocks[0].text).toBe('Текст {{title}}');
  });

  it('dailyNoteTemplate поддерживает переопределение дня недели', () => {
    const custom = {
      mon: {
        id: 'custom-mon',
        title: 'Понедельник {{date}}',
        hint: 'Свой шаблон',
        tags: ['свои'],
        blocks: [{ type: 'p' as const, text: 'Заметка на {{date}}' }],
      },
    };
    const tpl = dailyNoteTemplate('2027-01-04', custom);
    expect(tpl.id).toBe('custom-mon');
    expect(tpl.tags).toEqual(['свои']);
    expect(tpl.blocks[0].text).toBe('Заметка на 04.01.2027');
    // Вторник не переопределён — остаётся встроенный.
    expect(dailyNoteTemplate('2027-01-05', custom).id).toBe('daily-workday');
  });

  it('dailyNoteTemplate подставляет {{title}} датой заметки', () => {
    const custom = {
      sun: {
        id: 'custom-sun',
        title: 'Итоги {{title}}',
        hint: 'Воскресный',
        tags: [],
        blocks: [{ type: 'p' as const, text: 'Дата: {{date}}' }],
      },
    };
    const tpl = dailyNoteTemplate('2027-01-03', custom);
    expect(tpl.title).toBe('Итоги 2027-01-03');
    expect(tpl.blocks[0].text).toBe('Дата: 03.01.2027');
  });
});

describe('journal: диапазоны недели и месяца', () => {
  it('getWeekRange возвращает понедельник–воскресенье', () => {
    expect(getWeekRange('2027-01-02')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(getWeekRange('2027-01-04')).toEqual({ start: '2027-01-04', end: '2027-01-10' });
    expect(getWeekRange('bad')).toBeNull();
  });

  it('getMonthRange возвращает первое и последнее число месяца', () => {
    expect(getMonthRange('2027-02-10')).toEqual({ start: '2027-02-01', end: '2027-02-28' });
    expect(getMonthRange('2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(getMonthRange('2027-12-31')).toEqual({ start: '2027-12-01', end: '2027-12-31' });
    expect(getMonthRange('bad')).toBeNull();
  });

  it('weekNoteTitle использует начало недели', () => {
    expect(weekNoteTitle('2027-01-02')).toBe('Неделя 2026-12-28');
    expect(weekNoteTitle('2027-01-04')).toBe('Неделя 2027-01-04');
    expect(weekNoteTitle('bad')).toBe('');
  });
});
