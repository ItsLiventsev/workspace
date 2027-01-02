import { tr } from './i18n';
import { isAiConfigured, runChat, type AiSettings } from './ai';
import {
  buildRagIndex,
  buildRagPrompt,
  retrieveBm25,
  type RagHit,
  type RagIndex,
} from './rag';
import type { Page } from './types';

export interface AskOptions {
  limit?: number;
  index?: RagIndex;
  fetchImpl?: typeof fetch;
}

export interface AskResult {
  answer: string;
  hits: RagHit[];
  usedAi: boolean;
  error?: string;
}

/** Офлайн-ответ без модели: выдержки из лучших найденных фрагментов с номерами. */
export function extractiveAnswer(hits: RagHit[], maxHits = 3): string {
  const list = (Array.isArray(hits) ? hits : []).slice(0, Math.max(0, maxHits));
  if (list.length === 0) return '';
  return list
    .map((h, i) => {
      const text = String(h.chunk?.text ?? '').trim().replace(/\s+/g, ' ');
      return `[${i + 1}] ${text}`;
    })
    .join('\n\n');
}

/** Находит фрагменты и строит ответ: через ИИ с цитатами, либо офлайн-выжимку. */
export async function answerFromNotes(
  query: string,
  pages: Page[],
  settings: AiSettings | null | undefined,
  opts: AskOptions = {},
): Promise<AskResult> {
  const q = String(query ?? '').trim();
  if (!q) return { answer: '', hits: [], usedAi: false, error: tr("Введите вопрос") };
  const index = opts.index ?? buildRagIndex(pages);
  const limit = typeof opts.limit === 'number' && Number.isFinite(opts.limit) ? Math.max(1, Math.floor(opts.limit)) : 5;
  const hits = retrieveBm25(q, index, { limit });
  if (hits.length === 0) {
    return {
      answer: tr("В заметках не нашлось подходящих фрагментов."),
      hits: [],
      usedAi: false,
    };
  }
  if (!settings || !isAiConfigured(settings)) {
    return { answer: extractiveAnswer(hits), hits, usedAi: false };
  }
  const prompt = buildRagPrompt(q, hits, { maxHits: 5, maxCharsPerHit: 700 });
  const res = await runChat(
    settings,
    [
      {
        role: 'system',
        content: tr("Ты — помощник по личным заметкам. Отвечай кратко и опирайся только на приведённые фрагменты."),
      },
      { role: 'user', content: prompt },
    ],
    opts.fetchImpl,
  );
  if (!res.ok) {
    return {
      answer: extractiveAnswer(hits),
      hits,
      usedAi: false,
      error: res.error || tr("Ошибка ИИ"),
    };
  }
  return { answer: res.content, hits, usedAi: true };
}
