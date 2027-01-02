import { describe, expect, it } from 'vitest';
import type { AiSettings } from './ai';
import type { Page } from './types';
import { answerFromNotes, extractiveAnswer } from './askNotes';
import { buildRagIndex, retrieveBm25 } from './rag';

const pages: Page[] = [
  {
    id: 'p1',
    title: 'План релиза',
    tags: [],
    blocks: [
      { id: 'b1', type: 'p', text: 'Релиз itsnotes назначен на пятницу. Ответственный — Иван.' },
      { id: 'b2', type: 'p', text: 'После релиза нужно обновить документацию и проверить WebDAV.' },
    ],
  },
  {
    id: 'p2',
    title: 'Рецепт',
    tags: [],
    blocks: [{ id: 'b3', type: 'p', text: 'Борщ варят из свёклы, капусты и картофеля.' }],
  },
];

const ai: AiSettings = {
  enabled: true,
  provider: 'openai',
  baseUrl: 'https://api.example.test/v1',
  apiKey: 'sk-test',
  model: 'gpt-test',
};

describe('askNotes', () => {
  it('офлайн возвращает выжимку с найденными фрагментами и без ИИ', async () => {
    const res = await answerFromNotes('Когда релиз itsnotes?', pages, null);
    expect(res.usedAi).toBe(false);
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits[0].pageTitle).toBe('План релиза');
    expect(res.answer).toContain('[1]');
    expect(res.answer).toContain('пятницу');
    expect(extractiveAnswer([])).toBe('');
  });

  it('сообщает, если в заметках ничего не найдено, и на пустой вопрос', async () => {
    const none = await answerFromNotes('совершенно несуществующий термин xyzzz', pages, null);
    expect(none.hits).toEqual([]);
    expect(none.answer).toContain('не нашлось');
    expect((await answerFromNotes('  ', pages, null)).error).toBeTruthy();
  });

  it('с ИИ отправляет RAG-промпт с цитатами и возвращает ответ модели', async () => {
    let body = '';
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      body = String(init.body ?? '');
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Релиз в пятницу [1].' } }] }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const res = await answerFromNotes('Когда релиз?', pages, ai, { fetchImpl: fakeFetch });
    expect(res.usedAi).toBe(true);
    expect(res.answer).toContain('пятницу');
    expect(body).toContain('Фрагменты');
    expect(body).toContain('itsnotes://page/');
  });

  it('при ошибке ИИ откатывается на офлайн-выжимку', async () => {
    const badFetch = (async () => new Response('err', { status: 500 })) as unknown as typeof fetch;
    const res = await answerFromNotes('Когда релиз?', pages, ai, { fetchImpl: badFetch });
    expect(res.usedAi).toBe(false);
    expect(res.error).toBeTruthy();
    expect(res.answer).toContain('пятницу');
  });

  it('принимает готовый индекс и лимит', async () => {
    const index = buildRagIndex(pages);
    expect(retrieveBm25('релиз', index, { limit: 1 })).toHaveLength(1);
    const res = await answerFromNotes('релиз', pages, null, { index, limit: 1 });
    expect(res.hits).toHaveLength(1);
  });
});
