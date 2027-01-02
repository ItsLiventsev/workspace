import type { Page } from './types';

export interface WorkerSearchMatch {
  where: 'title' | 'text' | 'tag';
  snippet: string;
  blockId?: string;
}

export interface WorkerSearchGroup {
  pageKey: string;
  matches: WorkerSearchMatch[];
}

export interface WorkerSearchOptions {
  caseSensitive?: boolean;
  maxMatchesPerPage?: number;
}

function pageKeyOf(p: Page): string {
  return p.fileName ?? p.id;
}

function makeSnippet(text: string, query: string, caseSensitive: boolean): string {
  const hay = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const at = hay.indexOf(needle);
  if (at < 0) return text.slice(0, 140);
  const start = Math.max(0, at - 48);
  const end = Math.min(text.length, at + query.length + 72);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

/** Синхронная реализация поиска — используется как fallback и в Worker. */
export function searchPagesSync(
  pages: Page[],
  query: string,
  options: WorkerSearchOptions = {},
): WorkerSearchGroup[] {
  const q = (query ?? '').trim();
  if (!q) return [];
  const caseSensitive = options.caseSensitive === true;
  const limit = Math.max(1, Math.min(20, Math.floor(options.maxMatchesPerPage ?? 5)));
  const needle = caseSensitive ? q : q.toLowerCase();
  const groups: WorkerSearchGroup[] = [];
  for (const page of pages) {
    const matches: WorkerSearchMatch[] = [];
    const title = page.title ?? '';
    const hayTitle = caseSensitive ? title : title.toLowerCase();
    if (hayTitle.includes(needle)) {
      matches.push({ where: 'title', snippet: title });
    }
    const tags: string[] = Array.isArray((page as unknown as { tags?: string[] }).tags)
      ? ((page as unknown as { tags?: string[] }).tags as string[])
      : [];
    for (const tag of tags) {
      const hay = caseSensitive ? tag : tag.toLowerCase();
      if (matches.length < limit && hay.includes(needle)) {
        matches.push({ where: 'tag', snippet: tag });
      }
    }
    for (const block of page.blocks ?? []) {
      if (matches.length >= limit) break;
      const text = block.text ?? '';
      const hay = caseSensitive ? text : text.toLowerCase();
      if (hay.includes(needle)) {
        matches.push({
          where: 'text',
          snippet: makeSnippet(text, q, caseSensitive),
          ...(block.id ? { blockId: block.id } : {}),
        });
      }
    }
    if (matches.length > 0) groups.push({ pageKey: pageKeyOf(page), matches });
  }
  return groups;
}

/**
 * Самодостаточная функция для Blob-воркера (не зависит от внешних модулей).
 * Дублирует базовый поиск по заголовку/тегам/блокам для фонового потока.
 */
function workerTask(payload: {
  id: number;
  pages: Array<{
    pageKey: string;
    title: string;
    tags: string[];
    blocks: Array<{ id?: string; text?: string }>;
  }>;
  query: string;
  caseSensitive: boolean;
  limit: number;
}): { id: number; groups: WorkerSearchGroup[] } {
  const { pages, query, caseSensitive, limit } = payload;
  const needle = caseSensitive ? query : query.toLowerCase();
  const groups: WorkerSearchGroup[] = [];
  const snippet = (text: string): string => {
    const hay = caseSensitive ? text : text.toLowerCase();
    const at = hay.indexOf(needle);
    if (at < 0) return text.slice(0, 140);
    const start = Math.max(0, at - 48);
    const end = Math.min(text.length, at + query.length + 72);
    return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
  };
  for (const page of pages) {
    const matches: WorkerSearchMatch[] = [];
    const titleHay = caseSensitive ? page.title : page.title.toLowerCase();
    if (titleHay.includes(needle)) matches.push({ where: 'title', snippet: page.title });
    for (const tag of page.tags) {
      const tagHay = caseSensitive ? tag : tag.toLowerCase();
      if (matches.length < limit && tagHay.includes(needle)) matches.push({ where: 'tag', snippet: tag });
    }
    for (const block of page.blocks) {
      if (matches.length >= limit) break;
      const text = block.text ?? '';
      const hay = caseSensitive ? text : text.toLowerCase();
      if (hay.includes(needle)) {
        matches.push({
          where: 'text',
          snippet: snippet(text),
          ...(block.id ? { blockId: block.id } : {}),
        });
      }
    }
    if (matches.length) groups.push({ pageKey: page.pageKey, matches });
  }
  return { id: payload.id, groups };
}

let workerSeq = 0;

/**
 * Ищет страницы в Web Worker (Blob URL), не блокируя UI на больших vault.
 * При отсутствии Worker/Blob/ошибке/таймауте возвращает синхронный fallback.
 */
export function searchPagesInWorker(
  pages: Page[],
  query: string,
  options: WorkerSearchOptions = {},
): Promise<WorkerSearchGroup[]> {
  const q = (query ?? '').trim();
  if (!q) return Promise.resolve([]);
  const syncFallback = () => searchPagesSync(pages, q, options);
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(syncFallback());
  }
  try {
    const limit = Math.max(1, Math.min(20, Math.floor(options.maxMatchesPerPage ?? 5)));
    const payloadPages = pages.map((p) => ({
      pageKey: pageKeyOf(p),
      title: p.title ?? '',
      tags: Array.isArray((p as unknown as { tags?: string[] }).tags)
        ? ((p as unknown as { tags?: string[] }).tags as string[])
        : [],
      blocks: (p.blocks ?? []).map((b) => ({ id: b.id, text: b.text ?? '' })),
    }));
    const source = `const workerTask = ${workerTask.toString()};
self.onmessage = (e) => { self.postMessage(workerTask(e.data)); };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const id = ++workerSeq;
    const worker = new Worker(url);
    return new Promise<WorkerSearchGroup[]>((resolve) => {
      let settled = false;
      const done = (groups: WorkerSearchGroup[]) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          worker.terminate();
        } catch {
          /* уже завершён */
        }
        URL.revokeObjectURL(url);
        resolve(groups);
      };
      const timer = setTimeout(() => done(syncFallback()), 2500);
      worker.onmessage = (e: MessageEvent) => {
        const data = e.data as { id?: number; groups?: WorkerSearchGroup[] } | null;
        if (data && data.id === id && Array.isArray(data.groups)) done(data.groups);
        else done(syncFallback());
      };
      worker.onerror = () => done(syncFallback());
      worker.postMessage({
        id,
        pages: payloadPages,
        query: q,
        caseSensitive: options.caseSensitive === true,
        limit,
      });
    });
  } catch {
    return Promise.resolve(syncFallback());
  }
}
