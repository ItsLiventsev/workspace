import { tr } from './i18n';
import { isAiConfigured, runChat, type AiSettings } from './ai';
import { parseCards } from './flashcards';
import type { Page } from './types';

export interface GeneratedCard {
  question: string;
  answer: string;
}

/** Текст страницы для генерации карточек: заголовок, абзацы, списки, таблицы. */
export function pageToPlainText(page: Page): string {
  if (!page) return '';
  const parts: string[] = [];
  if (page.title) parts.push(page.title);
  for (const b of page.blocks ?? []) {
    if (b.type === 'divider' || b.type === 'pagebreak' || b.type === 'canvas') continue;
    const text = String(b.text ?? '').trim();
    if (text) parts.push(text);
  }
  return parts.join('\n\n').trim();
}

/** Промпт для генерации Q/A-карточек по тексту заметки. */
export function buildCardsPrompt(text: string, count = 8): string {
  const n = Math.min(20, Math.max(1, Math.floor(Number.isFinite(count) ? count : 8)));
  const excerpt = (text ?? '').trim().slice(0, 12000);
  return [
    tr("Сгенерируй до {0} учебных карточек (вопрос и краткий ответ) только по тексту заметки ниже.", n),
    tr("Верни строго JSON-массив объектов вида [{\"question\":\"...\",\"answer\":\"...\"}] без пояснений и без markdown-обёртки."),
    tr("Не выдумывай факты, которых нет в тексте; вопросы формулируй по-русски, если текст на русском."),
    '',
    tr("Текст заметки:"),
    excerpt,
  ].join('\n');
}

function cleanQuestion(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** Разбирает ответ ИИ: JSON-массив (в т.ч. в ```json) или Q/A-блоки как fallback. */
export function parseGeneratedCards(content: string): GeneratedCard[] {
  let raw = String(content ?? '').trim();
  if (!raw) return [];
  const fence = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/.exec(raw);
  if (fence) raw = fence[1].trim();

  const tryParse = (source: string): GeneratedCard[] => {
    try {
      const parsed = JSON.parse(source) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
          ? ((parsed as { cards: unknown[] }).cards)
          : [];
      const out: GeneratedCard[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const question = cleanQuestion(r.question ?? r.q ?? r['\u0432\u043e\u043f\u0440\u043e\u0441']); // i18n-keep
        const answer = cleanQuestion(r.answer ?? r.a ?? r['\u043e\u0442\u0432\u0435\u0442']); // i18n-keep
        if (question && answer) out.push({ question, answer });
      }
      return out;
    } catch {
      return [];
    }
  };

  let cards = tryParse(raw);
  if (cards.length === 0) {
    const start = raw.indexOf('[');
    const end = raw.lastIndexOf(']');
    if (start >= 0 && end > start) cards = tryParse(raw.slice(start, end + 1));
  }
  if (cards.length === 0) {
    cards = parseCards(raw).map((c) => ({ question: c.question, answer: c.answer }));
  }
  // Дедупликация по паре вопрос+ответ (без учёта регистра).
  const seen = new Set<string>();
  return cards.filter((c) => {
    const key = `${c.question.toLowerCase()}\u0000${c.answer.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Генерирует карточки по странице через настроенный ИИ. */
export async function generateCardsFromNotes(
  page: Page,
  settings: AiSettings,
  opts: { count?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; cards: GeneratedCard[]; error?: string }> {
  const text = pageToPlainText(page);
  if (text.length < 20) {
    return { ok: false, cards: [], error: tr("В заметке слишком мало текста для генерации карточек") };
  }
  if (!isAiConfigured(settings)) {
    return {
      ok: false,
      cards: [],
      error: tr("ИИ не настроен: включите его и укажите модель/ключ в настройках"),
    };
  }
  const res = await runChat(
    settings,
    [
      {
        role: 'system',
        content: tr("Ты — помощник по созданию учебных карточек для интервального повторения."),
      },
      { role: 'user', content: buildCardsPrompt(text, opts.count ?? 8) },
    ],
    opts.fetchImpl,
  );
  if (!res.ok) {
    return { ok: false, cards: [], error: res.error || tr("Ошибка ИИ") };
  }
  const cards = parseGeneratedCards(res.content);
  if (cards.length === 0) {
    return { ok: false, cards: [], error: tr("Не удалось разобрать карточки из ответа ИИ") };
  }
  return { ok: true, cards };
}
