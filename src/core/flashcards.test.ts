import { describe, expect, it } from 'vitest';
import {
  CARDS_SCHEMA_VERSION,
  DEFAULT_EASE,
  MIN_EASE,
  cardStats,
  createCard,
  deserializeCards,
  dueCards,
  normalizeCard,
  parseCards,
  reviewCard,
  serializeCards,
  type Card,
} from './flashcards';

const NOW = new Date('2027-01-10T12:00:00.000Z');

describe('flashcards: parseCards', () => {
  it('разбирает блоки #card с Q:/A:', () => {
    const text = ['#card', 'Q: Что такое SM-2?', 'A: Алгоритм интервального повторения', '', '#card', 'Q: 2+2?', 'A: 4'].join('\n');
    expect(parseCards(text)).toEqual([
      { question: 'Что такое SM-2?', answer: 'Алгоритм интервального повторения' },
      { question: '2+2?', answer: '4' },
    ]);
  });

  it('поддерживает русские метки В:/О: и многострочный ответ', () => {
    const text = ['#card', 'В: Столица России?', 'О: Москва', 'Крупнейший город', '', '#card', 'В: Вопрос 2', 'О: Ответ 2'].join('\n');
    expect(parseCards(text)).toEqual([
      { question: 'Столица России?', answer: 'Москва\nКрупнейший город' },
      { question: 'Вопрос 2', answer: 'Ответ 2' },
    ]);
  });

  it('разбирает блоки без маркеров, разделённые пустой строкой', () => {
    const text = 'Q: один\nA: два\n\nQ: три\nA: четыре';
    expect(parseCards(text)).toEqual([
      { question: 'один', answer: 'два' },
      { question: 'три', answer: 'четыре' },
    ]);
  });

  it('пропускает блоки без ответа или вопроса и устойчив к пустому входу', () => {
    const text = ['#card', 'Q: только вопрос', '', '#card', 'A: только ответ', '', '#card', 'Q: норм', 'A: ок'].join('\n');
    expect(parseCards(text)).toEqual([{ question: 'норм', answer: 'ок' }]);
    expect(parseCards('')).toEqual([]);
    expect(parseCards('просто текст')).toEqual([]);
  });

  it('поддерживает разделитель ---, CRLF, нижний регистр и многострочный вопрос', () => {
    const text = 'q: Вопрос\r\nпродолжение вопроса\r\na: Ответ\r\n---\r\nв: Русский вопрос\r\nо: Русский ответ';
    expect(parseCards(text)).toEqual([
      { question: 'Вопрос\nпродолжение вопроса', answer: 'Ответ' },
      { question: 'Русский вопрос', answer: 'Русский ответ' },
    ]);
  });

  it('не принимает нестроковый вход и умеет смешанные метки', () => {
    expect(parseCards(null as unknown as string)).toEqual([]);
    expect(parseCards('Q. вопрос\nA. ответ')).toEqual([{ question: 'вопрос', answer: 'ответ' }]);
  });
});

describe('flashcards: createCard', () => {
  it('создаёт карточку с начальными значениями SM-2', () => {
    const card = createCard('  Вопрос?  ', '  Ответ  ', NOW);
    expect(card.id.length).toBeGreaterThan(0);
    expect(card.question).toBe('Вопрос?');
    expect(card.answer).toBe('Ответ');
    expect(card.due).toBe(NOW.toISOString());
    expect(card.interval).toBe(0);
    expect(card.ease).toBe(DEFAULT_EASE);
    expect(card.reps).toBe(0);
    expect(card.lapses).toBe(0);
  });
});

describe('flashcards: reviewCard (SM-2)', () => {
  it('первый успешный ответ: интервал 1 день и reps = 1', () => {
    const card = createCard('Q', 'A', NOW);
    const next = reviewCard(card, 4, NOW);
    expect(next.interval).toBe(1);
    expect(next.reps).toBe(1);
    expect(next.lapses).toBe(0);
    expect(next.ease).toBe(2.5);
    expect(next.due).toBe('2027-01-11T12:00:00.000Z');
    // Исходная карточка не изменилась.
    expect(card.reps).toBe(0);
    expect(card.interval).toBe(0);
  });

  it('второй успешный ответ даёт 6 дней, третий — интервал * ease', () => {
    let card = createCard('Q', 'A', NOW);
    card = reviewCard(card, 5, NOW); // ease 2.6, interval 1
    expect(card.ease).toBe(2.6);
    card = reviewCard(card, 5, NOW); // reps 2, interval 6, ease 2.7
    expect(card.reps).toBe(2);
    expect(card.interval).toBe(6);
    expect(card.ease).toBe(2.7);
    card = reviewCard(card, 4, NOW); // ease 2.7 (q=4 без изменения), interval round(6*2.7)=16
    expect(card.reps).toBe(3);
    expect(card.interval).toBe(16);
    expect(card.due).toBe('2027-01-26T12:00:00.000Z');
  });

  it('провал (grade < 3): reps = 0, интервал 1 день, lapses + 1, ease снижается', () => {
    const card: Card = { ...createCard('Q', 'A', NOW), reps: 3, interval: 16, ease: 2.5 };
    const next = reviewCard(card, 2, NOW);
    expect(next.reps).toBe(0);
    expect(next.interval).toBe(1);
    expect(next.lapses).toBe(1);
    expect(next.ease).toBe(2.18);
    expect(next.due).toBe('2027-01-11T12:00:00.000Z');
  });

  it('ease не опускается ниже 1.3, grade обрезается до 0..5', () => {
    const card: Card = { ...createCard('Q', 'A', NOW), ease: 1.3 };
    expect(reviewCard(card, 0, NOW).ease).toBe(MIN_EASE);
    expect(reviewCard(createCard('Q', 'A', NOW), 99, NOW).ease).toBe(2.6);
    expect(reviewCard(createCard('Q', 'A', NOW), -5, NOW).lapses).toBe(1);
  });

  it('повторные провалы накапливают lapses, а дробная оценка округляется', () => {
    let card: Card = { ...createCard('Q', 'A', NOW), ease: 1.3, reps: 2, interval: 6 };
    card = reviewCard(card, 4.4, NOW); // округляется до 4 — успех
    expect(card.reps).toBe(3);
    expect(card.lapses).toBe(0);
    const graded = reviewCard(createCard('Q', 'A', NOW), 2.6, NOW); // округляется до 3 — успех
    expect(graded.reps).toBe(1);
    expect(graded.lapses).toBe(0);
    expect(graded.ease).toBe(2.36);
    const failed1 = reviewCard(card, 0, NOW);
    const failed2 = reviewCard(failed1, 1, NOW);
    expect(failed2.lapses).toBe(2);
    expect(failed2.ease).toBe(MIN_EASE);
    // Некорректный объект возвращается как есть.
    expect(reviewCard(null as unknown as Card, 4, NOW)).toBeNull();
  });
});

describe('flashcards: dueCards и cardStats', () => {
  function cardAt(daysOffset: number, interval = 1, reps = 1): Card {
    return {
      id: `c${daysOffset}-${interval}`,
      question: 'Q',
      answer: 'A',
      due: new Date(NOW.getTime() + daysOffset * 86400000).toISOString(),
      interval,
      ease: 2.5,
      reps,
      lapses: 0,
    };
  }

  it('dueCards возвращает просроченные и сегодняшние, сортирует по due', () => {
    const future = cardAt(2);
    const dueToday = cardAt(0);
    const overdue = cardAt(-3);
    const result = dueCards([future, dueToday, overdue], NOW);
    expect(result.map((c) => c.id)).toEqual([overdue.id, dueToday.id]);
    expect(dueCards([], NOW)).toEqual([]);
  });

  it('dueCards пропускает карточки с битой или отсутствующей датой', () => {
    const valid = cardAt(-1);
    const broken: Card = { ...cardAt(0), id: 'broken', due: 'не дата' };
    const empty: Card = { ...cardAt(0), id: 'empty', due: '' };
    expect(dueCards([broken, valid, empty], NOW).map((c) => c.id)).toEqual([valid.id]);
    expect(dueCards(null as unknown as Card[], NOW)).toEqual([]);
  });

  it('cardStats считает total/due/fresh/learning/mature/reviews/lapses/avgEase', () => {
    const cards: Card[] = [
      cardAt(-1, 0, 0), // новая, к повторению
      cardAt(-1, 5, 2), // в изучении, к повторению
      cardAt(5, 30, 4), // освоенная
    ];
    const stats = cardStats(cards, NOW);
    expect(stats.total).toBe(3);
    expect(stats.due).toBe(2);
    expect(stats.fresh).toBe(1);
    expect(stats.learning).toBe(2);
    expect(stats.mature).toBe(1);
    expect(stats.reviews).toBe(6);
    expect(stats.lapses).toBe(0);
    expect(stats.avgEase).toBe(2.5);
    expect(cardStats([], NOW)).toEqual({
      total: 0,
      due: 0,
      fresh: 0,
      learning: 0,
      mature: 0,
      reviews: 0,
      lapses: 0,
      avgEase: 0,
    });
  });
});

describe('flashcards: сериализация JSON', () => {
  it('сериализация и десериализация сохраняют карточки', () => {
    const cards = [reviewCard(createCard('Вопрос 1', 'Ответ 1', NOW), 4, NOW), createCard('Вопрос 2', 'Ответ 2', NOW)];
    const json = serializeCards(cards);
    const parsed = JSON.parse(json);
    expect(parsed.version).toBe(CARDS_SCHEMA_VERSION);
    expect(deserializeCards(json)).toEqual(cards);
  });

  it('битый JSON и будущая версия дают пустой список', () => {
    expect(deserializeCards('{не json')).toEqual([]);
    expect(deserializeCards('')).toEqual([]);
    expect(deserializeCards(JSON.stringify({ version: 999, cards: [createCard('Q', 'A', NOW)] }))).toEqual([]);
  });

  it('принимает массив без конверта и пропускает невалидные записи', () => {
    const card = createCard('Q', 'A', NOW);
    const raw = [card, { question: '', answer: 'x' }, null, { question: 'Q2', answer: 'A2' }];
    const result = deserializeCards(JSON.stringify(raw));
    expect(result.length).toBe(2);
    expect(result[0]).toEqual(card);
    expect(result[1].question).toBe('Q2');
    expect(result[1].ease).toBe(DEFAULT_EASE);
    expect(result[1].id.length).toBeGreaterThan(0);
  });

  it('normalizeCard отбрасывает пустые вопросы/ответы и чинит числовые поля', () => {
    expect(normalizeCard({ question: ' ', answer: 'A' })).toBeNull();
    expect(normalizeCard({ question: 'Q', answer: 'A', ease: -1, interval: -5, reps: -2 })).toMatchObject({
      ease: DEFAULT_EASE,
      interval: 0,
      reps: 0,
    });
  });

  it('normalizeCard восстанавливает битую дату, обрезает строки и сохраняет id', () => {
    const card = normalizeCard({
      id: '  my-id  ',
      question: '  Q  ',
      answer: '  A  ',
      due: 'битая дата',
      interval: '7',
      ease: '2.1',
      reps: '3.9',
      lapses: '1.2',
    });
    expect(card).toEqual({
      id: 'my-id',
      question: 'Q',
      answer: 'A',
      due: new Date(0).toISOString(),
      interval: 7,
      ease: 2.1,
      reps: 3,
      lapses: 1,
    });
    expect(normalizeCard(42)).toBeNull();
    expect(normalizeCard({ question: 1, answer: 'A' })).toBeNull();
  });

  it('serializeCards помещает конверт с версией и переживает пустой набор', () => {
    expect(JSON.parse(serializeCards([]))).toEqual({ version: CARDS_SCHEMA_VERSION, cards: [] });
    expect(deserializeCards(serializeCards([]))).toEqual([]);
    expect(deserializeCards('null')).toEqual([]);
    expect(deserializeCards('{"cards": "не массив"}')).toEqual([]);
  });
});
