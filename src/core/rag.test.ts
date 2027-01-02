import { describe, expect, it } from 'vitest';
import {
  buildRagIndex,
  buildRagPrompt,
  chunkPage,
  formatCitation,
  ragUrl,
  retrieve,
  retrieveBm25,
  type EmbeddingProvider,
  type RagHit,
} from './rag';
import { estimateTokens } from './modelRouter';
import type { BlockType, Page } from './types';

const mkPage = (
  id: string,
  title: string,
  blocks: Array<{ id: string; text: string; type?: BlockType }>,
  fileName?: string,
): Page => ({
  id,
  fileName,
  title,
  tags: [],
  blocks: blocks.map((b) => ({ id: b.id, type: b.type ?? 'p', text: b.text })),
});

const BUDGET_PAGES: Page[] = [
  mkPage('p1', 'Бюджет на квартал', [
    { id: 'b1', text: 'Расходы на аренду офиса.' },
    { id: 'b2', text: 'Доходы выросли.' },
    { id: 'b3', text: 'Офис открыт.' },
  ]),
  mkPage('p2', 'Рецепт борща', [
    { id: 'b1', text: 'Свёкла и капуста.' },
    { id: 'b2', text: 'Варить сорок минут.' },
  ]),
];

describe('chunkPage', () => {
  it('склеивает мелкие соседние блоки в один чанк и сохраняет ссылки на блоки', () => {
    const page = mkPage('p1', 'Страница', [
      { id: 'b1', text: 'Первый абзац.' },
      { id: 'b2', text: 'Второй абзац.' },
      { id: 'b3', text: 'Третий абзац.' },
    ]);
    const chunks = chunkPage(page, { maxTokens: 100 });
    expect(chunks).toHaveLength(1);
    const c = chunks[0];
    expect(c.id).toBe('p1::0');
    expect(c.index).toBe(0);
    expect(c.pageId).toBe('p1');
    expect(c.pageKey).toBe('p1');
    expect(c.pageTitle).toBe('Страница');
    expect(c.blockId).toBe('b1');
    expect(c.blockIds).toEqual(['b1', 'b2', 'b3']);
    expect(c.text).toContain('Первый абзац.');
    expect(c.text).toContain('Третий абзац.');
    expect(c.tokens).toBe(estimateTokens(c.text));
    expect(c.tokens).toBeGreaterThan(0);
  });

  it('разбивает блоки на отдельные чанки при тесном лимите токенов', () => {
    const page = mkPage('p1', 'Страница', [
      { id: 'b1', text: 'Первый абзац.' },
      { id: 'b2', text: 'Второй абзац.' },
      { id: 'b3', text: 'Третий абзац.' },
    ]);
    const chunks = chunkPage(page, { maxTokens: 8 });
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.blockId)).toEqual(['b1', 'b2', 'b3']);
    expect(chunks.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(chunks.map((c) => c.id)).toEqual(['p1::0', 'p1::1', 'p1::2']);
    for (const c of chunks) {
      expect(c.blockIds).toHaveLength(1);
      expect(c.tokens).toBeLessThanOrEqual(8);
    }
  });

  it('делит блок по абзацам (пустая строка) на части с тем же blockId', () => {
    const page = mkPage('p1', 'Страница', [{ id: 'b1', text: 'Альфа.\n\nБета.' }]);
    const chunks = chunkPage(page, { maxTokens: 4 });
    expect(chunks).toHaveLength(2);
    expect(chunks.map((c) => c.text)).toEqual(['Альфа.', 'Бета.']);
    expect(chunks.every((c) => c.blockId === 'b1')).toBe(true);
    expect(chunks.every((c) => c.blockIds.join() === 'b1')).toBe(true);
  });

  it('дробит слишком длинный абзац по предложениям/словам в пределах maxTokens', () => {
    const page = mkPage('p1', 'Страница', [
      { id: 'b1', text: 'Один два три. Четыре пять шесть семь.' },
    ]);
    const chunks = chunkPage(page, { maxTokens: 8 });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const c of chunks) {
      expect(c.blockId).toBe('b1');
      expect(c.blockIds).toEqual(['b1']);
      expect(c.tokens).toBe(estimateTokens(c.text));
      expect(c.tokens).toBeLessThanOrEqual(8);
    }
    const joined = chunks.map((c) => c.text).join(' ');
    expect(joined).toContain('Один');
    expect(joined).toContain('семь');
    // Ни один чанк не содержит весь длинный абзац целиком.
    expect(chunks.every((c) => c.text !== 'Один два три. Четыре пять шесть семь.')).toBe(true);
  });

  it('пропускает пустые блоки и служебные типы (canvas, db), но берёт todo', () => {
    const page = mkPage('p1', 'Страница', [
      { id: 'b1', text: 'Текст заметки' },
      { id: 'b2', text: '   ' },
      { id: 'c1', text: 'Не текст канваса', type: 'canvas' },
      { id: 'd1', text: 'Таблица', type: 'db' },
      { id: 't1', text: 'Купить хлеб', type: 'todo' },
    ]);
    const chunks = chunkPage(page, { maxTokens: 100 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].blockIds).toEqual(['b1', 't1']);
    expect(chunks[0].text).toContain('Текст заметки');
    expect(chunks[0].text).toContain('Купить хлеб');
    expect(chunks[0].text).not.toContain('канваса');
    expect(chunks[0].text).not.toContain('Таблица');
  });

  it('пустая страница → пустой список; без id используется fileName как ключ', () => {
    expect(chunkPage(mkPage('p0', 'Пусто', []))).toEqual([]);
    const page = mkPage('', 'Заметка', [{ id: 'b1', text: 'Текст.' }], 'notes-file');
    const chunks = chunkPage(page);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].pageKey).toBe('notes-file');
    expect(chunks[0].pageId).toBe('notes-file');
    expect(chunks[0].id).toBe('notes-file::0');
  });
});

describe('buildRagIndex и retrieveBm25', () => {
  const index = buildRagIndex(BUDGET_PAGES, { maxTokens: 10 });

  it('строит индекс: чанки, документы, df и среднюю длину', () => {
    expect(index.n).toBe(5);
    expect(index.chunks).toHaveLength(5);
    expect(index.docs).toHaveLength(5);
    expect(index.avgLen).toBeGreaterThan(0);
    expect(index.df.size).toBeGreaterThan(0);
    expect(index.df.get('аренд')).toBe(1);
    expect(new Set(index.chunks.map((c) => c.id)).size).toBe(5);
    for (let i = 0; i < index.chunks.length; i += 1) {
      expect(index.docs[i].chunk).toBe(index.chunks[i]);
      expect(index.docs[i].len).toBeGreaterThan(0);
    }
    const empty = buildRagIndex([]);
    expect(empty.n).toBe(0);
    expect(empty.chunks).toEqual([]);
    expect(empty.avgLen).toBe(0);
  });

  it('находит релевантный фрагмент по словоформе и возвращает ссылки на страницу/блок', () => {
    const hits = retrieveBm25('аренда', index);
    expect(hits).toHaveLength(1);
    const hit = hits[0];
    expect(hit.pageId).toBe('p1');
    expect(hit.pageTitle).toBe('Бюджет на квартал');
    expect(hit.blockId).toBe('b1');
    expect(hit.blockIds).toEqual(['b1']);
    expect(hit.chunk.text).toContain('Расходы на аренду');
    expect(hit.score).toBeGreaterThan(0);
    expect(hit.bm25).toBe(hit.score);
    expect(hit.cosine).toBeUndefined();
    expect(hit.matchedTerms).toContain('аренд');
    expect(hit.url).toBe('itsnotes://page/p1#b1');
    expect(hit.citation).toBe('[Бюджет на квартал](itsnotes://page/p1#b1)');
    // «расход» (стем «расход») находит «Расходы» в том же фрагменте.
    const stemHits = retrieveBm25('расход', index);
    expect(stemHits[0].blockId).toBe('b1');
    expect(stemHits[0].matchedTerms).toContain('расход');
  });

  it('ранжирует по BM25, соблюдает limit и детерминирован при равных оценках', () => {
    const all = retrieveBm25('офис', index);
    expect(all.length).toBeGreaterThanOrEqual(2);
    const ids = all.map((h) => h.blockId);
    expect(ids).toContain('b1');
    expect(ids).toContain('b3');
    for (let i = 1; i < all.length; i += 1) {
      expect(all[i - 1].score).toBeGreaterThanOrEqual(all[i].score);
    }
    const again = retrieveBm25('офис', index);
    expect(again.map((h) => h.blockId)).toEqual(ids);
    expect(again.map((h) => h.score)).toEqual(all.map((h) => h.score));

    const top1 = retrieveBm25('офис', index, 1);
    expect(top1).toHaveLength(1);
    expect(top1[0].blockId).toBe(all[0].blockId);
    expect(retrieveBm25('офис', index, { limit: 0 })).toEqual([]);
    expect(retrieveBm25('офис', index, 1)[0].score).toBe(all[0].score);
  });

  it('пустой запрос, только стоп-слова и отсутствие совпадений → пустой список', () => {
    expect(retrieveBm25('', index)).toEqual([]);
    expect(retrieveBm25('   ', index)).toEqual([]);
    expect(retrieveBm25('и на в', index)).toEqual([]);
    expect(retrieveBm25('космодром', index)).toEqual([]);
    expect(retrieveBm25('аренда', buildRagIndex([]))).toEqual([]);
  });
});

/** Детерминированная заглушка эмбеддингов: 3 смысловые оси. */
function fakeEmbed(text: string): number[] {
  const s = text.toLowerCase();
  return [
    /финанс|бюджет|деньг|отчёт/.test(s) ? 1 : 0,
    /кот|кошк|животн|питомец|барсик/.test(s) ? 1 : 0,
    0.1,
  ];
}

describe('retrieve (асинхронный, с эмбеддингами)', () => {
  const petPages: Page[] = [
    mkPage('pet', 'Заметка о питомце', [{ id: 'b1', text: 'У меня живёт кот Барсик.' }]),
    mkPage('fin', 'Финансы', [{ id: 'b1', text: 'Отчёт по бюджету за месяц.' }]),
  ];

  it('без провайдера совпадает с BM25-поиском', async () => {
    const index = buildRagIndex(BUDGET_PAGES, { maxTokens: 10 });
    const sync = retrieveBm25('аренда', index);
    const asyncHits = await retrieve('аренда', index);
    expect(asyncHits.map((h) => h.blockId)).toEqual(sync.map((h) => h.blockId));
    expect(asyncHits.map((h) => h.score)).toEqual(sync.map((h) => h.score));
    expect(asyncHits[0].cosine).toBeUndefined();
    expect(await retrieve('аренда', index, 1)).toHaveLength(1);
  });

  it('с провайдером находит семантически близкий чанк без лексического совпадения', async () => {
    const index = buildRagIndex(petPages);
    expect(index.n).toBe(2);
    const calls: string[][] = [];
    const provider: EmbeddingProvider = {
      async embed(texts: string[]): Promise<number[][]> {
        calls.push(texts.slice());
        return texts.map(fakeEmbed);
      },
    };
    const lexical = retrieveBm25('домашнее животное', index);
    expect(lexical).toEqual([]);

    const hits = await retrieve('домашнее животное', index, { embeddingProvider: provider });
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe('домашнее животное');
    expect(calls[0]).toHaveLength(index.chunks.length + 1);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    const top = hits[0];
    expect(top.pageId).toBe('pet');
    expect(top.blockId).toBe('b1');
    expect(top.bm25).toBe(0);
    expect(top.matchedTerms).toEqual([]);
    expect(top.cosine).toBeDefined();
    expect(top.cosine as number).toBeGreaterThan(0.99);
    expect(top.score).toBeCloseTo(0.4 * (top.cosine as number), 10);
    expect(top.citation).toContain('itsnotes://page/pet#b1');

    // Ограничение limit работает и в гибридном режиме.
    const one = await retrieve('домашнее животное', index, {
      embeddingProvider: provider,
      limit: 1,
    });
    expect(one).toHaveLength(1);
    expect(one[0].pageId).toBe('pet');
  });

  it('гибридный скоринг сочетает BM25 и косинус, учитывает вес', async () => {
    const index = buildRagIndex(petPages);
    const provider: EmbeddingProvider = { async embed(texts) { return texts.map(fakeEmbed); } };
    // Лексический запрос «бюджет» находит финансовый чанк; вес эмбеддингов 0.5 добавляет косинус.
    const hits = await retrieve('бюджет', index, {
      embeddingProvider: provider,
      embeddingWeight: 0.5,
    });
    const fin = hits.find((h) => h.pageId === 'fin');
    const pet = hits.find((h) => h.pageId === 'pet');
    expect(fin).toBeDefined();
    expect(fin?.bm25).toBeGreaterThan(0);
    expect(fin?.cosine).toBeGreaterThan(0.9);
    expect(fin?.score).toBeCloseTo(0.5 * 1 + 0.5 * (fin?.cosine as number), 10);
    expect(pet).toBeDefined();
    expect(pet?.bm25).toBe(0);
    expect(pet?.score).toBeCloseTo(0.5 * (pet?.cosine as number), 10);
    expect((fin?.score as number) > (pet?.score as number)).toBe(true);

    // embeddingWeight=1 — чистый косинус: чанк без косинуса исключается.
    const semantic = await retrieve('бюджет', index, {
      embeddingProvider: provider,
      embeddingWeight: 1,
    });
    expect(semantic[0].pageId).toBe('fin');
    expect(semantic[0].score).toBeCloseTo(semantic[0].cosine as number, 10);
  });

  it('принимает готовые эмбеддинги чанков и не пересчитывает их', async () => {
    const index = buildRagIndex(petPages);
    const embeddings = index.chunks.map((c) => fakeEmbed(c.text));
    const calls: string[][] = [];
    const provider: EmbeddingProvider = {
      async embed(texts: string[]) {
        calls.push(texts.slice());
        return texts.map(fakeEmbed);
      },
    };
    const hits = await retrieve('домашнее животное', index, {
      embeddingProvider: provider,
      embeddings,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(['домашнее животное']);
    expect(hits[0].pageId).toBe('pet');
  });

  it('при ошибке провайдера или некорректных векторах тихо откатывается к BM25', async () => {
    const index = buildRagIndex(BUDGET_PAGES, { maxTokens: 10 });
    const failing: EmbeddingProvider = {
      async embed() {
        throw new Error('сеть недоступна');
      },
    };
    const fallback = await retrieve('аренда', index, { embeddingProvider: failing });
    expect(fallback).toHaveLength(1);
    expect(fallback[0].blockId).toBe('b1');
    expect(fallback[0].cosine).toBeUndefined();

    const broken: EmbeddingProvider = {
      async embed(texts) {
        return texts.map(() => [Number.NaN, 1]);
      },
    };
    const fallback2 = await retrieve('аренда', index, { embeddingProvider: broken });
    expect(fallback2[0].blockId).toBe('b1');

    const wrongLength: EmbeddingProvider = {
      async embed() {
        return [[1, 0, 0]];
      },
    };
    const fallback3 = await retrieve('аренда', index, { embeddingProvider: wrongLength });
    expect(fallback3[0].blockId).toBe('b1');
  });
});

describe('buildRagPrompt и форматирование цитат', () => {
  const index = buildRagIndex(BUDGET_PAGES, { maxTokens: 10 });

  it('собирает промпт с вопросом и цитатами в формате [Название](itsnotes://page/key#block)', () => {
    const hits = retrieveBm25('офис', index);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const prompt = buildRagPrompt('Где находится офис?', hits);
    expect(prompt).toContain('Вопрос: Где находится офис?');
    expect(prompt).toContain('Фрагменты:');
    expect(prompt).toContain(`[1] ${hits[0].citation}`);
    expect(prompt).toContain(`[2] ${hits[1].citation}`);
    expect(prompt).toContain('[1] [Бюджет на квартал](itsnotes://page/p1#');
    expect(prompt).toContain('Расходы на аренду офиса.');
    expect(prompt).toContain('Офис открыт.');
    expect(prompt).toContain('опираясь только на приведённые фрагменты');
  });

  it('учитывает maxHits и maxCharsPerHit, цитата каждого фрагмента на месте', () => {
    const hits = retrieveBm25('офис', index);
    const limited = buildRagPrompt('офис', hits, { maxHits: 1 });
    expect(limited).toContain('[1] ');
    expect(limited).not.toContain('[2] ');
    const first = hits[0];
    expect(limited).toContain(first.citation);

    const short = buildRagPrompt('офис', hits, { maxHits: 1, maxCharsPerHit: 10 });
    expect(short).toContain('…');
    expect(short).toContain(first.citation);
    const fullText = hits[0].chunk.text;
    expect(short).not.toContain(fullText);
    expect(short.length).toBeLessThan(buildRagPrompt('офис', hits, { maxHits: 1 }).length);
  });

  it('без фрагментов сообщает об отсутствии источников и не содержит ссылок', () => {
    const prompt = buildRagPrompt('что нового?', []);
    expect(prompt).toContain('Вопрос: что нового?');
    expect(prompt).toContain('Фрагменты не найдены');
    // Ссылок на конкретные источники нет (в инструкции остаётся лишь образец формата).
    expect(prompt).not.toContain('[1] ');
    expect(prompt).not.toContain('page/p1');
    expect(prompt).not.toContain('Фрагменты:');
    const maxZero = buildRagPrompt('офис', retrieveBm25('офис', index), { maxHits: 0 });
    expect(maxZero).toContain('Фрагменты не найдены');
  });

  it('форматирует и экранирует ссылки itsnotes', () => {
    expect(ragUrl('page 1', 'b#1')).toBe('itsnotes://page/page%201#b%231');
    expect(formatCitation('Смета [2026]', 'page 1', 'b#1')).toBe(
      '[Смета \\[2026\\]](itsnotes://page/page%201#b%231)',
    );
    expect(formatCitation('', 'k', 'b')).toBe('[Без названия](itsnotes://page/k#b)');
    expect(formatCitation('Первая\nстрока', 'k', 'b')).toBe(
      '[Первая строка](itsnotes://page/k#b)',
    );
  });

  it('hit.citation согласован с formatCitation и url', () => {
    const hits: RagHit[] = retrieveBm25('аренда', index);
    for (const h of hits) {
      expect(h.citation).toBe(formatCitation(h.pageTitle, h.pageKey, h.blockId));
      expect(h.url).toBe(ragUrl(h.pageKey, h.blockId));
      expect(h.citation).toContain(`](${h.url})`);
    }
  });
});
