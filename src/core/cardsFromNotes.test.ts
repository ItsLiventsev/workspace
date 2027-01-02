import { describe, expect, it } from 'vitest';
import type { AiSettings } from './ai';
import type { Page } from './types';
import {
  buildCardsPrompt,
  generateCardsFromNotes,
  pageToPlainText,
  parseGeneratedCards,
} from './cardsFromNotes';

const page: Page = {
  id: 'p1',
  title: 'Фотосинтез',
  tags: [],
  blocks: [
    { id: 'b1', type: 'p', text: 'Фотосинтез — процесс образования органических веществ из воды и углекислого газа на свету.' },
    { id: 'b2', type: 'p', text: 'Происходит в хлоропластах растений.' },
  ],
};

const ai: AiSettings = {
  enabled: true,
  provider: 'openai',
  baseUrl: 'https://api.example.test/v1',
  apiKey: 'sk-test',
  model: 'gpt-test',
};

describe('cardsFromNotes', () => {
  it('собирает текст страницы и промпт с требованием JSON', () => {
    const text = pageToPlainText(page);
    expect(text).toContain('Фотосинтез');
    expect(text).toContain('хлоропластах');
    const prompt = buildCardsPrompt(text, 5);
    expect(prompt).toContain('5');
    expect(prompt).toContain('"question"');
    expect(prompt).toContain('Фотосинтез');
  });

  it('разбирает JSON, fenced JSON, русские ключи и Q/A fallback', () => {
    expect(
      parseGeneratedCards('```json\n[{"question":"Где?","answer":"В хлоропластах"}]\n```'),
    ).toEqual([{ question: 'Где?', answer: 'В хлоропластах' }]);
    expect(parseGeneratedCards('Вот: [{"q":"2+2?","a":"4"}]')).toEqual([
      { question: '2+2?', answer: '4' },
    ]);
    expect(parseGeneratedCards('[{"вопрос":"Столица?","ответ":"Москва"}]')).toEqual([
      { question: 'Столица?', answer: 'Москва' },
    ]);
    expect(parseGeneratedCards('Q: Вопрос 1\nA: Ответ 1')).toEqual([
      { question: 'Вопрос 1', answer: 'Ответ 1' },
    ]);
    expect(parseGeneratedCards('')).toEqual([]);
  });

  it('генерирует карточки через mock fetch и отклоняет пустую заметку/выключенный ИИ', async () => {
    let body = '';
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      body = String(init.body ?? '');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '[{"question":"Что образуется?","answer":"Органические вещества"}]',
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const res = await generateCardsFromNotes(page, ai, { fetchImpl: fakeFetch });
    expect(res.ok).toBe(true);
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0].question).toContain('образуется');
    expect(body).toContain('Фотосинтез');

    const short = await generateCardsFromNotes(
      { ...page, blocks: [{ id: 'b', type: 'p', text: 'x' }] },
      ai,
    );
    expect(short.ok).toBe(false);
    expect(short.error).toContain('мало текста');

    const off = await generateCardsFromNotes(page, { ...ai, enabled: false });
    expect(off.ok).toBe(false);
    expect(off.error).toContain('не настроен');

    const badFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'не json' } }] }), { status: 200 })) as unknown as typeof fetch;
    const bad = await generateCardsFromNotes(page, ai, { fetchImpl: badFetch });
    expect(bad.ok).toBe(false);
  });
});
