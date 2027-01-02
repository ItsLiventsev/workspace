import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import { searchPagesInWorker, searchPagesSync } from './searchWorker';

function page(id: string, title: string, text: string): Page {
  return {
    id,
    title,
    created: '2027-01-01T00:00:00.000Z',
    edited: '2027-01-01T00:00:00.000Z',
    blocks: [{ id: `${id}-b1`, type: 'p', text }],
  } as Page;
}

describe('searchWorker', () => {
  it('находит совпадения в заголовке/блоке/тегах с учётом регистра', () => {
    const pages = [
      { ...page('1', 'Проект Альфа', 'Заметка про производительность'), tags: ['alpha', 'work'] } as Page,
      page('2', 'Бета', 'Ничего общего'),
    ];
    const groups = searchPagesSync(pages, 'альфа');
    expect(groups).toHaveLength(1);
    expect(groups[0].pageKey).toBe('1');
    expect(groups[0].matches[0]).toMatchObject({ where: 'title' });
    expect(searchPagesSync(pages, 'производительность')[0].matches[0]).toMatchObject({
      where: 'text',
      blockId: '1-b1',
    });
    expect(searchPagesSync(pages, 'ALPHA', { caseSensitive: true })).toEqual([]);
  });

  it('асинхронный API возвращает результат через Worker или fallback', async () => {
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];
    const groups = await searchPagesInWorker(pages, 'фонового');
    expect(groups).toHaveLength(1);
    expect(groups[0].matches[0].where).toBe('text');
    expect(await searchPagesInWorker(pages, '')).toEqual([]);
  });
});
