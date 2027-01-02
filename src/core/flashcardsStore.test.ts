import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CARDS_STORAGE_KEY,
  addCardToDeck,
  deckStats,
  dueDeckCards,
  gradeDeckCard,
  importCardsToDeck,
  loadCards,
  removeCardFromDeck,
  saveCards,
} from './flashcardsStore';
import type { Card } from './flashcards';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  } as Storage;
}

describe('flashcardsStore', () => {
  let prev: Storage | undefined;
  beforeEach(() => {
    prev = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
  });
  afterEach(() => {
    if (prev === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else (globalThis as { localStorage?: Storage }).localStorage = prev;
  });

  it('добавляет карточку и сохраняет колоду в localStorage', () => {
    const { cards, card } = addCardToDeck([], ' Что такое SM-2? ', ' Алгоритм повторений ', new Date('2027-01-02T00:00:00Z'));
    expect(card).not.toBeNull();
    expect(card?.question).toBe('Что такое SM-2?');
    expect(card?.answer).toBe('Алгоритм повторений');
    expect(cards).toHaveLength(1);
    saveCards(cards);
    const loaded = loadCards();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].question).toBe('Что такое SM-2?');
    expect(localStorage.getItem(CARDS_STORAGE_KEY)).toContain('"version": 1');
  });

  it('не добавляет пустые карточки', () => {
    const { cards, card } = addCardToDeck([], '   ', 'Ответ');
    expect(card).toBeNull();
    expect(cards).toEqual([]);
  });

  it('импортирует несколько карточек из Q/A-текста', () => {
    const text = 'Q: 2+2?\nA: 4\n---\nQ: Столица России?\nA: Москва';
    const { cards, added } = importCardsToDeck([], text, new Date('2027-01-02T00:00:00Z'));
    expect(added).toBe(2);
    expect(cards.map((c) => c.question)).toEqual(['2+2?', 'Столица России?']);
    expect(importCardsToDeck(cards, 'ничего полезного').added).toBe(0);
  });

  it('оценивает карточку по SM-2 и переносит срок повторения', () => {
    const now = new Date('2027-01-02T00:00:00Z');
    const { cards, card } = addCardToDeck([], 'Вопрос', 'Ответ', now);
    const id = card!.id;
    expect(dueDeckCards(cards, now).map((c) => c.id)).toEqual([id]);

    const reviewed = gradeDeckCard(cards, id, 5, now);
    expect(reviewed[0].reps).toBe(1);
    expect(reviewed[0].interval).toBe(1);
    expect(dueDeckCards(reviewed, now)).toHaveLength(0);
    expect(dueDeckCards(reviewed, new Date('2027-01-03T00:00:01Z'))).toHaveLength(1);
    // Исходная карточка не мутирует
    expect(cards[0].reps).toBe(0);
    // Неизвестный id — колода без изменений
    expect(gradeDeckCard(reviewed, 'nope', 5, now)).toEqual(reviewed);
  });

  it('удаляет карточку и считает статистику', () => {
    const now = new Date('2027-01-02T00:00:00Z');
    let { cards } = addCardToDeck([], 'Q1', 'A1', now);
    ({ cards } = addCardToDeck(cards, 'Q2', 'A2', now));
    const stats = deckStats(cards, now);
    expect(stats.total).toBe(2);
    expect(stats.due).toBe(2);
    expect(stats.fresh).toBe(2);
    const next = removeCardFromDeck(cards, cards[0].id);
    expect(next).toHaveLength(1);
    expect(next[0].question).toBe('Q2');
    // Битый JSON в хранилище не роняет загрузку.
    localStorage.setItem(CARDS_STORAGE_KEY, '{битый');
    expect(loadCards()).toEqual([]);
  });
});
