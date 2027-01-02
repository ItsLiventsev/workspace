import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Page } from './types';

let instances: MockWorker[] = [];
let blobSources: string[] = [];
let urlSeq = 0;

class MockWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: Array<Record<string, unknown>> = [];
  terminated = false;

  constructor(public url: string) {
    instances.push(this);
  }

  postMessage(data: Record<string, unknown>): void {
    this.posted.push(data);
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  emitError(message = 'worker error'): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function page(id: string, title: string, text: string): Page {
  return {
    id,
    title,
    created: '2027-01-01T00:00:00.000Z',
    edited: '2027-01-01T00:00:00.000Z',
    blocks: [{ id: `${id}-b1`, type: 'p', text }],
  } as Page;
}

function stubBrowserWorkerEnv(): void {
  instances = [];
  blobSources = [];
  urlSeq = 0;
  vi.stubGlobal('Worker', MockWorker);
  vi.stubGlobal(
    'Blob',
    class {
      source: string;
      constructor(parts: string[]) {
        this.source = parts.join('');
        blobSources.push(this.source);
      }
    },
  );
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => `blob:mock-${++urlSeq}`),
    revokeObjectURL: vi.fn(),
  });
}

async function loadModule() {
  return await import('./searchWorker');
}

beforeEach(() => {
  vi.resetModules();
  vi.useRealTimers();
  vi.restoreAllMocks();
  stubBrowserWorkerEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('searchWorker', () => {
  it('находит совпадения в заголовке/блоке/тегах с учётом регистра', async () => {
    const { searchPagesSync } = await loadModule();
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
    vi.unstubAllGlobals();
    const { searchPagesInWorker } = await loadModule();
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];
    const groups = await searchPagesInWorker(pages, 'фонового');
    expect(groups).toHaveLength(1);
    expect(groups[0].matches[0].where).toBe('text');
    expect(await searchPagesInWorker(pages, '')).toEqual([]);
  });

  it('без Worker возвращает синхронный результат, не создавая воркер', async () => {
    vi.unstubAllGlobals();
    const { searchPagesInWorker, searchPagesSync } = await loadModule();
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];
    expect(await searchPagesInWorker(pages, 'фонового')).toEqual(
      searchPagesSync(pages, 'фонового'),
    );
    expect(instances).toHaveLength(0);
  });

  it('лениво создаёт один Worker и переиспользует его для последовательных запросов', async () => {
    const { searchPagesInWorker, searchPagesSync } = await loadModule();
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];
    expect(instances).toHaveLength(0);
    expect(blobSources).toHaveLength(0);

    const first = searchPagesInWorker(pages, 'фонового');
    expect(instances).toHaveLength(1);
    expect(blobSources).toHaveLength(1);
    const w = instances[0];
    expect(w.posted).toHaveLength(1);
    const req1 = w.posted[0];
    const groups1 = searchPagesSync(pages, 'фонового');
    w.emitMessage({ id: req1.id, groups: groups1 });
    expect(await first).toEqual(groups1);

    const second = searchPagesInWorker(pages, 'Заметка');
    expect(instances).toHaveLength(1);
    expect(blobSources).toHaveLength(1);
    expect(urlSeq).toBe(1);
    expect(w.posted).toHaveLength(2);
    const req2 = w.posted[1];
    expect(req2.id).not.toBe(req1.id);
    const groups2 = searchPagesSync(pages, 'Заметка');
    w.emitMessage({ id: req2.id, groups: groups2 });
    expect(await second).toEqual(groups2);
    expect(w.terminated).toBe(false);
  });

  it('сопоставляет параллельные запросы по request id (ответы приходят в обратном порядке)', async () => {
    const { searchPagesInWorker } = await loadModule();
    const pagesA = [page('A', 'Альфа', 'первый запрос')];
    const pagesB = [page('B', 'Бета', 'второй запрос')];

    const p1 = searchPagesInWorker(pagesA, 'первый');
    const p2 = searchPagesInWorker(pagesB, 'второй');
    expect(instances).toHaveLength(1);
    const w = instances[0];
    expect(w.posted).toHaveLength(2);
    const [req1, req2] = w.posted;
    expect(req1.id).not.toBe(req2.id);

    const groupB = [{ pageKey: 'B', matches: [{ where: 'text' as const, snippet: 'B' }] }];
    const groupA = [{ pageKey: 'A', matches: [{ where: 'text' as const, snippet: 'A' }] }];
    w.emitMessage({ id: req2.id, groups: groupB });
    w.emitMessage({ id: req1.id, groups: groupA });

    expect(await p1).toEqual(groupA);
    expect(await p2).toEqual(groupB);
  });

  it('при таймауте возвращает синхронный fallback и пересоздаёт Worker', async () => {
    vi.useFakeTimers();
    const { searchPagesInWorker, searchPagesSync } = await loadModule();
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];

    const pending = searchPagesInWorker(pages, 'фонового');
    expect(instances).toHaveLength(1);
    const first = instances[0];

    await vi.advanceTimersByTimeAsync(2600);
    expect(await pending).toEqual(searchPagesSync(pages, 'фонового'));
    expect(first.terminated).toBe(true);

    const next = searchPagesInWorker(pages, 'Заметка');
    expect(instances).toHaveLength(2);
    const second = instances[1];
    expect(second).not.toBe(first);
    const req = second.posted[0];
    const groups = searchPagesSync(pages, 'Заметка');
    second.emitMessage({ id: req.id, groups });
    expect(await next).toEqual(groups);
  });

  it('при ошибке Worker возвращает fallback и создаёт новый Worker для следующего запроса', async () => {
    const { searchPagesInWorker, searchPagesSync } = await loadModule();
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];

    const pending = searchPagesInWorker(pages, 'фонового');
    const first = instances[0];
    first.emitError('boom');
    expect(await pending).toEqual(searchPagesSync(pages, 'фонового'));
    expect(first.terminated).toBe(true);

    const next = searchPagesInWorker(pages, 'Заметка');
    expect(instances).toHaveLength(2);
    const second = instances[1];
    const req = second.posted[0];
    const groups = searchPagesSync(pages, 'Заметка');
    second.emitMessage({ id: req.id, groups });
    expect(await next).toEqual(groups);
  });

  it('при некорректном ответе Worker возвращает fallback', async () => {
    const { searchPagesInWorker, searchPagesSync } = await loadModule();
    const pages = [page('1', 'Заметка', 'Текст для фонового поиска')];
    const pending = searchPagesInWorker(pages, 'фонового');
    const w = instances[0];
    w.emitMessage({ id: w.posted[0].id, groups: 'not-an-array' });
    expect(await pending).toEqual(searchPagesSync(pages, 'фонового'));
  });
});
