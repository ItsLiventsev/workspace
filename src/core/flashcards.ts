/**
 * Карточки для интервального повторения (flashcards): разбор текста,
 * модель карточки, планировщик SM-2 и JSON-сериализация. Без UI.
 */
import { newId } from './ids';

/* ------------------------------------------------------------------ */
/* Модель                                                              */
/* ------------------------------------------------------------------ */

export interface Card {
  id: string;
  question: string;
  answer: string;
  /** Следующий показ (ISO-время). */
  due: string;
  /** Интервал в днях. */
  interval: number;
  /** Коэффициент лёгкости (ease factor), по умолчанию 2.5. */
  ease: number;
  /** Число успешных повторений подряд. */
  reps: number;
  /** Число провалов (grade < 3). */
  lapses: number;
}

export interface ParsedCard {
  question: string;
  answer: string;
}

const DAY_MS = 86400000;
export const MIN_EASE = 1.3;
export const DEFAULT_EASE = 2.5;

/* ------------------------------------------------------------------ */
/* Разбор блоков-карточек                                              */
/* ------------------------------------------------------------------ */

const MARKER_RE = /^\s*#card\b[^\n]*$/i;
const HR_RE = /^\s*---+\s*$/;

/**
 * Разбирает текст с блоками-карточками. Поддерживаются:
 *   - заголовок блока `#card` (или разделитель `---`);
 *   - пары `Q:`/`A:` и русские `В:`/`О:` (регистр не важен);
 *   - многострочные ответы до следующей метки или конца блока.
 * Блоки без вопроса или ответа пропускаются. Чистая функция.
 */
export function parseCards(text: string): ParsedCard[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');

  // Разбиваем на блоки по #card и ---; если маркеров нет — по пустым строкам.
  const hasMarkers = lines.some((l) => MARKER_RE.test(l) || HR_RE.test(l));
  const blocks: string[][] = [];
  if (hasMarkers) {
    let cur: string[] = [];
    for (const line of lines) {
      if (MARKER_RE.test(line) || HR_RE.test(line)) {
        if (cur.some((l) => l.trim())) blocks.push(cur);
        cur = [];
      } else {
        cur.push(line);
      }
    }
    if (cur.some((l) => l.trim())) blocks.push(cur);
  } else {
    let cur: string[] = [];
    for (const line of lines) {
      if (!line.trim()) {
        if (cur.length) blocks.push(cur);
        cur = [];
      } else {
        cur.push(line);
      }
    }
    if (cur.length) blocks.push(cur);
  }

  const out: ParsedCard[] = [];
  const qRe = /^\s*(?:Q|В)\s*[:.]\s*(.*)$/i;
  const aRe = /^\s*(?:A|О)\s*[:.]\s*(.*)$/i;

  for (const block of blocks) {
    let question = '';
    let answer = '';
    let mode: 'none' | 'q' | 'a' = 'none';
    for (const line of block) {
      const qm = qRe.exec(line);
      const am = aRe.exec(line);
      if (qm) {
        mode = 'q';
        question = question ? `${question}\n${qm[1].trim()}` : qm[1].trim();
      } else if (am) {
        mode = 'a';
        answer = answer ? `${answer}\n${am[1].trim()}` : am[1].trim();
      } else if (mode === 'a') {
        const part = line.trim();
        if (part) answer = answer ? `${answer}\n${part}` : part;
      } else if (mode === 'q') {
        const part = line.trim();
        if (part) question = question ? `${question}\n${part}` : part;
      }
    }
    if (question && answer) out.push({ question, answer });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Создание и планирование SM-2                                        */
/* ------------------------------------------------------------------ */

/** Создаёт новую карточку, готовую к показу в момент `now`. */
export function createCard(question: string, answer: string, now: Date = new Date()): Card {
  const q = (question ?? '').trim();
  const a = (answer ?? '').trim();
  const due = now instanceof Date && !Number.isNaN(now.getTime()) ? now.toISOString() : new Date(0).toISOString();
  return {
    id: newId('c'),
    question: q,
    answer: a,
    due,
    interval: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Планирует повторение карточки по SM-2.
 * `grade` — оценка 0..5 (дробные/выходящие за диапазон — округляются/обрезаются).
 * grade < 3 — провал: reps = 0, интервал 1 день, lapses + 1, ease уменьшается.
 * grade >= 3 — успех: интервалы 1 → 6 → round(interval * ease), ease растёт.
 * Возвращает новую карточку, исходная не изменяется.
 */
export function reviewCard(card: Card, grade: number, now: Date = new Date()): Card {
  if (!card || typeof card !== 'object') return card;
  const g = Math.max(0, Math.min(5, Math.round(Number.isFinite(grade) ? grade : 0)));
  const quality = g;
  const prevEase = Number.isFinite(card.ease) && card.ease > 0 ? card.ease : DEFAULT_EASE;
  let ease = prevEase + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (ease < MIN_EASE) ease = MIN_EASE;
  ease = round2(ease);

  let interval: number;
  let reps: number;
  let lapses = Number.isFinite(card.lapses) ? card.lapses : 0;

  if (g < 3) {
    reps = 0;
    lapses += 1;
    interval = 1;
  } else {
    const prevInterval = Number.isFinite(card.interval) && card.interval > 0 ? card.interval : 0;
    if (!Number.isFinite(card.reps) || card.reps <= 0) {
      reps = 1;
      interval = 1;
    } else if (card.reps === 1) {
      reps = 2;
      interval = 6;
    } else {
      reps = card.reps + 1;
      interval = Math.max(1, Math.round(prevInterval * ease));
    }
  }

  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : 0;
  return {
    ...card,
    due: new Date(base + interval * DAY_MS).toISOString(),
    interval,
    ease,
    reps,
    lapses,
  };
}

/** Карточки к повторению на момент `now` (due <= now), сначала самые просроченные. */
export function dueCards(cards: Card[], now: Date = new Date()): Card[] {
  if (!Array.isArray(cards)) return [];
  const t = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : Date.now();
  return cards
    .filter((c): c is Card => !!c && typeof c === 'object' && !!c.due)
    .filter((c) => {
      const d = Date.parse(c.due);
      return Number.isFinite(d) && d <= t;
    })
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
}

/* ------------------------------------------------------------------ */
/* Статистика                                                          */
/* ------------------------------------------------------------------ */

export interface CardStats {
  /** Всего карточек. */
  total: number;
  /** К повторению на момент now. */
  due: number;
  /** Ещё не повторялись (reps === 0). */
  fresh: number;
  /** В изучении: интервал < 21 дня. */
  learning: number;
  /** Освоенные: интервал >= 21 дня. */
  mature: number;
  /** Суммарно успешных повторений (reps). */
  reviews: number;
  /** Суммарно провалов. */
  lapses: number;
  /** Средний ease (0, если карточек нет). */
  avgEase: number;
}

/** Сводная статистика по набору карточек на момент `now`. */
export function cardStats(cards: Card[], now: Date = new Date()): CardStats {
  const list = (Array.isArray(cards) ? cards : []).filter((c): c is Card => !!c && typeof c === 'object');
  const due = dueCards(list, now).length;
  let fresh = 0;
  let learning = 0;
  let mature = 0;
  let reviews = 0;
  let lapses = 0;
  let easeSum = 0;
  for (const c of list) {
    const reps = Number.isFinite(c.reps) ? c.reps : 0;
    const interval = Number.isFinite(c.interval) ? c.interval : 0;
    if (reps <= 0) fresh += 1;
    if (interval >= 21) mature += 1;
    else learning += 1;
    reviews += reps;
    lapses += Number.isFinite(c.lapses) ? c.lapses : 0;
    easeSum += Number.isFinite(c.ease) ? c.ease : DEFAULT_EASE;
  }
  return {
    total: list.length,
    due,
    fresh,
    learning,
    mature,
    reviews,
    lapses,
    avgEase: list.length ? round2(easeSum / list.length) : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Сериализация JSON                                                   */
/* ------------------------------------------------------------------ */

/** Версия формата сериализации карточек. */
export const CARDS_SCHEMA_VERSION = 1;

/** Сериализует карточки в JSON с версией формата. */
export function serializeCards(cards: Card[]): string {
  const list = (Array.isArray(cards) ? cards : []).filter((c): c is Card => !!c && typeof c === 'object');
  return JSON.stringify({ version: CARDS_SCHEMA_VERSION, cards: list }, null, 2);
}

/** Приводит сырой объект к Card; невалидная запись → null. */
export function normalizeCard(raw: unknown): Card | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const question = typeof r.question === 'string' ? r.question.trim() : '';
  const answer = typeof r.answer === 'string' ? r.answer.trim() : '';
  if (!question || !answer) return null;
  const dueRaw = typeof r.due === 'string' && Number.isFinite(Date.parse(r.due)) ? r.due : new Date(0).toISOString();
  const interval = Number.isFinite(Number(r.interval)) ? Math.max(0, Number(r.interval)) : 0;
  const ease = Number.isFinite(Number(r.ease)) && Number(r.ease) > 0 ? Number(r.ease) : DEFAULT_EASE;
  const reps = Number.isFinite(Number(r.reps)) ? Math.max(0, Math.floor(Number(r.reps))) : 0;
  const lapses = Number.isFinite(Number(r.lapses)) ? Math.max(0, Math.floor(Number(r.lapses))) : 0;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : newId('c');
  return { id, question, answer, due: dueRaw, interval, ease, reps, lapses };
}

/**
 * Читает карточки из JSON (формат `{ version, cards }` или просто массив).
 * Битый JSON и неизвестные версии → пустой массив; невалидные записи пропускаются.
 */
export function deserializeCards(json: string): Card[] {
  if (typeof json !== 'string' || !json.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.version === 'number' && obj.version > CARDS_SCHEMA_VERSION) {
      return [];
    }
    if (Array.isArray(obj.cards)) rawList = obj.cards;
  }
  const out: Card[] = [];
  for (const raw of rawList) {
    const card = normalizeCard(raw);
    if (card) out.push(card);
  }
  return out;
}
