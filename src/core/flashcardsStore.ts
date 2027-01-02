import {
  cardStats,
  createCard,
  deserializeCards,
  dueCards,
  parseCards,
  reviewCard,
  serializeCards,
  type Card,
  type CardStats,
} from './flashcards';
import { tr } from './i18n';

/** Ключ localStorage для колоды карточек. */
export const CARDS_STORAGE_KEY = 'itsnotes.cards';

function storageOrNull(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Загружает колоду из localStorage; битый JSON и отсутствие хранилища → []. */
export function loadCards(storage: Storage | null = storageOrNull()): Card[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CARDS_STORAGE_KEY);
    return raw ? deserializeCards(raw) : [];
  } catch {
    return [];
  }
}

/** Сохраняет колоду в localStorage; ошибки квоты/приватного режима игнорируются. */
export function saveCards(cards: Card[], storage: Storage | null = storageOrNull()): void {
  if (!storage) return;
  try {
    storage.setItem(CARDS_STORAGE_KEY, serializeCards(Array.isArray(cards) ? cards : []));
  } catch {
    /* переполнение/запрет localStorage */
  }
}

/** Создаёт карточку из пары вопрос/ответ и возвращает новую колоду. */
export function addCardToDeck(
  cards: readonly Card[],
  question: string,
  answer: string,
  now: Date = new Date(),
): { cards: Card[]; card: Card | null } {
  const q = (question ?? '').trim();
  const a = (answer ?? '').trim();
  if (!q || !a) return { cards: [...cards], card: null };
  const card = createCard(q, a, now);
  return { cards: [...cards, card], card };
}

/**
 * Импортирует карточки из текста формата `Q: … / A: …` (несколько карточек
 * через `---`, `#card` или пустую строку). Возвращает новую колоду и число добавленных.
 */
export function importCardsToDeck(
  cards: readonly Card[],
  text: string,
  now: Date = new Date(),
): { cards: Card[]; added: number } {
  const parsed = parseCards(text ?? '');
  if (parsed.length === 0) return { cards: [...cards], added: 0 };
  const addedCards = parsed.map((p) => createCard(p.question, p.answer, now));
  return { cards: [...cards, ...addedCards], added: addedCards.length };
}

/**
 * Оценивает карточку (SM-2, grade 0..5) и возвращает обновлённую колоду.
 * Если карточки с таким id нет — колода возвращается без изменений.
 */
export function gradeDeckCard(
  cards: readonly Card[],
  id: string,
  grade: number,
  now: Date = new Date(),
): Card[] {
  let found = false;
  const next = cards.map((c) => {
    if (c.id !== id) return c;
    found = true;
    return reviewCard(c, grade, now);
  });
  return found ? next : [...cards];
}

/** Удаляет карточку по id. */
export function removeCardFromDeck(cards: readonly Card[], id: string): Card[] {
  return cards.filter((c) => c.id !== id);
}

/** Карточки к повторению на `now` (обёртка над dueCards). */
export function dueDeckCards(cards: readonly Card[], now: Date = new Date()): Card[] {
  return dueCards([...cards], now);
}

/** Статистика колоды на `now` (обёртка над cardStats). */
export function deckStats(cards: readonly Card[], now: Date = new Date()): CardStats {
  return cardStats([...cards], now);
}

/** Подпись результата для тоста: сколько карточек добавлено. */
export function addedCardsMessage(count: number): string {
  return tr("Добавлено карточек: {0}", count);
}
