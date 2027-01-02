import { describe, expect, it } from 'vitest';
import { parsePage } from './md';
import {
  buildMeetingNotes,
  extractActionItems,
  extractDecisions,
  extractParticipants,
  extractTopics,
  parseTranscript,
  toMeetingPageMarkdown,
  type MeetingNotes,
} from './meetingNotes';

describe('meetingNotes: parseTranscript — plain text', () => {
  const plain = [
    '[00:05] Анна: Добрый день, начнём встречу.',
    '[00:12] Борис: Да, повестка готова.',
    'Участники: Анна, Борис и Вика',
    'Тема: релиз',
    'Решили: перенести релиз на пятницу',
    'Задача: подготовить отчёт @Анна до 2027-03-20',
  ].join('\n');

  it('определяет формат plain и выделяет говорящих и время', () => {
    const parsed = parseTranscript(plain);
    expect(parsed.format).toBe('plain');
    expect(parsed.segments).toHaveLength(6);
    expect(parsed.segments[0]).toEqual({
      start: 5,
      speaker: 'Анна',
      text: 'Добрый день, начнём встречу.',
    });
    expect(parsed.segments[1].start).toBe(12);
    expect(parsed.segments[1].speaker).toBe('Борис');
    expect(parsed.speakers).toEqual(['Анна', 'Борис']);
  });

  it('служебные строки не считаются репликами говорящих', () => {
    const parsed = parseTranscript(plain);
    const topic = parsed.segments[2];
    expect(topic.speaker).toBeUndefined();
    expect(topic.text).toBe('Участники: Анна, Борис и Вика');
    expect(parsed.segments[4].speaker).toBeUndefined();
    expect(parsed.segments[4].text).toBe('Решили: перенести релиз на пятницу');
  });

  it('строки без спикера продолжают реплику, а пустая строка разделяет', () => {
    const parsed = parseTranscript('Анна: первая строка\nвторая строка\n\nОтдельная строка');
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0]).toMatchObject({
      speaker: 'Анна',
      text: 'первая строка вторая строка',
    });
    expect(parsed.segments[1]).toEqual({ text: 'Отдельная строка' });
  });

  it('пустой ввод и BOM/CRLF обрабатываются безопасно', () => {
    expect(parseTranscript('')).toEqual({ format: 'plain', segments: [], speakers: [], text: '' });
    const parsed = parseTranscript('\uFEFFАнна: привет\r\nБорис: пока\r\n');
    expect(parsed.format).toBe('plain');
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.speakers).toEqual(['Анна', 'Борис']);
  });
});

describe('meetingNotes: parseTranscript — SRT', () => {
  const srt = [
    '1',
    '00:00:01,000 --> 00:00:04,500',
    'Анна: Начинаем встречу.',
    '',
    '2',
    '00:00:05,000 --> 00:00:07,250',
    'Борис: Хорошо, продолжаем.',
    '',
  ].join('\n');

  it('распознаёт SRT, время в секундах и спикеров', () => {
    const parsed = parseTranscript(srt);
    expect(parsed.format).toBe('srt');
    expect(parsed.segments).toEqual([
      { start: 1, end: 4.5, speaker: 'Анна', text: 'Начинаем встречу.' },
      { start: 5, end: 7.25, speaker: 'Борис', text: 'Хорошо, продолжаем.' },
    ]);
    expect(parsed.speakers).toEqual(['Анна', 'Борис']);
  });

  it('склеивает многострочный cue и снимает теги', () => {
    const parsed = parseTranscript(
      ['1', '00:01:00,000 --> 00:01:05,000', '<i>Привет</i>', 'мир', ''].join('\n'),
    );
    expect(parsed.format).toBe('srt');
    expect(parsed.segments[0]).toMatchObject({ start: 60, end: 65, text: 'Привет мир' });
    expect(parsed.segments[0].speaker).toBeUndefined();
  });
});

describe('meetingNotes: parseTranscript — WebVTT', () => {
  const vtt = [
    'WEBVTT',
    '',
    'NOTE служебный комментарий',
    'не должен попасть в сегменты',
    '',
    '00:01.000 --> 00:03.500',
    '<v Анна>Привет, коллеги!',
    '',
    'cue-2',
    '00:04.000 --> 00:06.000',
    '<v Борис>Добрый день.',
    '',
  ].join('\n');

  it('распознаёт WebVTT, пропускает NOTE и извлекает голос из <v>', () => {
    const parsed = parseTranscript(vtt);
    expect(parsed.format).toBe('vtt');
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0]).toEqual({
      start: 1,
      end: 3.5,
      speaker: 'Анна',
      text: 'Привет, коллеги!',
    });
    expect(parsed.segments[1]).toEqual({
      start: 4,
      end: 6,
      speaker: 'Борис',
      text: 'Добрый день.',
    });
    expect(parsed.speakers).toEqual(['Анна', 'Борис']);
  });

  it('WebVTT с таймкодами часов и HTML-сущностями', () => {
    const parsed = parseTranscript(
      ['WEBVTT', '', '01:00:00.500 --> 01:00:02.000', '&lt;тест&gt; &amp; текст', ''].join('\n'),
    );
    expect(parsed.format).toBe('vtt');
    expect(parsed.segments[0]).toMatchObject({ start: 3600.5, end: 3602, text: '<тест> & текст' });
  });

  it('WEBVTT без реплик даёт пустые сегменты', () => {
    const parsed = parseTranscript('WEBVTT\n\nNOTE только комментарий\n');
    expect(parsed.format).toBe('vtt');
    expect(parsed.segments).toEqual([]);
    expect(parsed.speakers).toEqual([]);
  });
});

describe('meetingNotes: эвристики заметок', () => {
  const transcript = [
    '# Планёрка по релизу',
    'Дата: 15.03.2027',
    'Участники: Анна, Борис и Вика',
    'Анна: Тема: релиз',
    'Тема: бюджет',
    'Обсуждали маркетинг',
    'Борис: Решили: перенести релиз на пятницу',
    'Договорились, что бюджет утвердим в четверг.',
    'Decision: launch in May',
    'Задача: подготовить отчёт @Анна до 2027-03-20',
    'Поручено: Иван — проверить тесты к пятнице',
    'Борис подготовит презентацию до 2027-03-25',
    'Иван, отправь письмо клиенту до 20.03.2027',
    'Нужно подготовить смету к 15.03',
    'Alice will prepare the slides by Friday',
    'Action item: Bob will review the PR by Monday',
  ].join('\n');

  const parsed = parseTranscript(transcript);

  it('extractParticipants объединяет говорящих и список участников', () => {
    expect(extractParticipants(parsed)).toEqual(['Анна', 'Борис', 'Вика']);
  });

  it('extractTopics берёт заголовки и маркеры тем, без повторов', () => {
    expect(extractTopics(parsed)).toEqual([
      'Планёрка по релизу',
      'релиз',
      'бюджет',
      'маркетинг',
    ]);
  });

  it('extractDecisions понимает русские и английские маркеры решений', () => {
    expect(extractDecisions(parsed)).toEqual([
      'перенести релиз на пятницу',
      'бюджет утвердим в четверг',
      'launch in May',
    ]);
  });

  it('extractActionItems извлекает текст, исполнителя и срок', () => {
    const items = extractActionItems(parsed);
    expect(items).toEqual([
      { text: 'подготовить отчёт', assignee: 'Анна', due: 'до 2027-03-20' },
      { text: 'проверить тесты', assignee: 'Иван', due: 'к пятнице' },
      { text: 'подготовит презентацию', assignee: 'Борис', due: 'до 2027-03-25' },
      { text: 'отправь письмо клиенту', assignee: 'Иван', due: 'до 20.03.2027' },
      { text: 'подготовить смету', due: 'к 15.03' },
      { text: 'prepare the slides', assignee: 'Alice', due: 'by Friday' },
      { text: 'review the PR', assignee: 'Bob', due: 'by Monday' },
    ]);
  });

  it('buildMeetingNotes собирает заметки и извлекает заголовок и дату из текста', () => {
    const notes = buildMeetingNotes(parsed);
    expect(notes.title).toBe('Планёрка по релизу');
    expect(notes.date).toBe('2027-03-15');
    expect(notes.participants).toEqual(['Анна', 'Борис', 'Вика']);
    expect(notes.topics).toEqual(['Планёрка по релизу', 'релиз', 'бюджет', 'маркетинг']);
    expect(notes.decisions).toContain('перенести релиз на пятницу');
    expect(notes.actionItems).toHaveLength(7);
  });

  it('опции title/date переопределяют извлечённые значения', () => {
    const notes = buildMeetingNotes(transcript, { title: 'Своё название', date: '2027-04-01' });
    expect(notes.title).toBe('Своё название');
    expect(notes.date).toBe('2027-04-01');
  });

  it('дедупликация задач и решений не зависит от регистра', () => {
    const dup = parseTranscript(
      ['Задача: сделать отчёт', 'TODO: Сделать отчёт', 'Решили: запуск', 'Решение: Запуск'].join('\n'),
    );
    expect(extractActionItems(dup)).toEqual([{ text: 'сделать отчёт' }]);
    expect(extractDecisions(dup)).toEqual(['запуск']);
  });

  it('пустой транскрипт даёт пустые заметки', () => {
    const notes = buildMeetingNotes('');
    expect(notes).toEqual({ participants: [], topics: [], decisions: [], actionItems: [] });
  });

  it('условия назначения: скобки с ответственным и @упоминание', () => {
    const p = parseTranscript(
      [
        'Задача: проверить сборку (ответственный: Мария) @Пётр до 2027-05-01',
        'Задача: обновить документацию (assignee: Олег)',
      ].join('\n'),
    );
    const items = extractActionItems(p);
    expect(items[0]).toEqual({ text: 'проверить сборку', assignee: 'Пётр', due: 'до 2027-05-01' });
    expect(items[1]).toEqual({ text: 'обновить документацию', assignee: 'Олег' });
  });
});

describe('meetingNotes: toMeetingPageMarkdown', () => {
  const notes: MeetingNotes = {
    title: 'Планёрка "Релиз"',
    date: '2027-03-15',
    participants: ['Анна', 'Борис'],
    topics: ['релиз', 'бюджет'],
    decisions: ['перенести релиз на пятницу'],
    actionItems: [
      { text: 'подготовить отчёт', assignee: 'Анна', due: 'до 2027-03-20' },
      { text: 'проверить тесты' },
    ],
  };

  it('содержит frontmatter, разделы и чек-лист задач', () => {
    const md = toMeetingPageMarkdown(notes);
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('title: "Планёрка \\"Релиз\\""');
    expect(md).toContain('date: "2027-03-15"');
    expect(md).toContain('tags: ["встреча", "конспект"]');
    expect(md).toContain('participants: ["Анна", "Борис"]');
    expect(md).toContain('## Участники');
    expect(md).toContain('- Анна');
    expect(md).toContain('## Темы');
    expect(md).toContain('## Решения');
    expect(md).toContain('## Задачи');
    expect(md).toContain('- [ ] подготовить отчёт — @Анна — до 2027-03-20');
    expect(md).toContain('- [ ] проверить тесты\n');
  });

  it('результат детерминирован и совместим с parsePage', () => {
    const first = toMeetingPageMarkdown(notes);
    const second = toMeetingPageMarkdown(notes);
    expect(first).toBe(second);

    const page = parsePage(first);
    expect(page.title).toBe('Планёрка "Релиз"');
    expect(page.tags).toEqual(['встреча', 'конспект']);
    expect(page.blocks.some((b) => b.type === 'todo')).toBe(true);
  });

  it('пустые заметки дают заглушки вместо разделов без данных', () => {
    const md = toMeetingPageMarkdown({ participants: [], topics: [], decisions: [], actionItems: [] });
    expect(md).toContain('title: "Заметки встречи"');
    expect(md).not.toContain('**Дата:**');
    expect(md).toContain('_данных нет_');
    expect(md.endsWith('\n')).toBe(true);
  });
});
