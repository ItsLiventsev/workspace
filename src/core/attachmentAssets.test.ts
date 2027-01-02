import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  hydrateAssetBlocks,
  isAssetRef,
  saveAssetDataUrl,
} from './assetStore';
import { parsePage, serializePage } from './md';
import { IdbLocalStore } from './idbLocalStore';
import { createMemoryStore } from './idbStore';
import type { Block, Page } from './types';

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 8, 9];
const PNG_URL = `data:image/png;base64,${Buffer.from(PNG_BYTES).toString('base64')}`;

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  } as Storage;
}

describe('вложения: вынос data URL в assets/', () => {
  let prev: Storage | undefined;
  beforeEach(() => {
    prev = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
  });
  afterEach(() => {
    if (prev === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else (globalThis as { localStorage?: Storage }).localStorage = prev;
  });

  it('saveAssetDataUrl сохраняет файл assets/<hash>.png и дедуплицирует по содержимому', async () => {
    const written = new Map<string, string>();
    const write = async (name: string, content: string) => void written.set(name, content);
    const ref = await saveAssetDataUrl(PNG_URL, write);
    expect(ref).toMatch(/^assets\/[0-9a-f]{64}\.png$/);
    expect(isAssetRef(ref)).toBe(true);
    expect(written.get(ref as string)).toBe(PNG_URL);
    const again = await saveAssetDataUrl(PNG_URL, write);
    expect(again).toBe(ref);
    expect(written.size).toBe(1);
  });

  it('saveAssetDataUrl отклоняет недопустимый MIME, слишком большой файл и не-data URL', async () => {
    const write = async () => {};
    expect(await saveAssetDataUrl('data:text/html;base64,PGI+eDwvYj4=', write)).toBeNull();
    expect(await saveAssetDataUrl('https://example.com/a.png', write)).toBeNull();
    expect(await saveAssetDataUrl(PNG_URL, write, { maxBytes: 4 })).toBeNull();
    expect(writtenCount(await saveAssetDataUrl('data:application/pdf;base64,JVBERi0=', write))).toBe(1);
  });

  it('hydrateAssetBlocks подставляет data URL и сохраняет srcAsset', () => {
    const ref = 'assets/abc.png';
    const blocks: Block[] = [{ id: 'b1', type: 'image', text: '', src: ref, caption: 'Скан' }];
    const [hydrated] = hydrateAssetBlocks(blocks, { [ref]: PNG_URL });
    expect(hydrated.src).toBe(PNG_URL);
    expect(hydrated.srcAsset).toBe(ref);
    // Без файла блок не ломается и сохраняет ссылку на ассет.
    const [missing] = hydrateAssetBlocks(blocks, {});
    expect(missing.srcAsset).toBe(ref);
    expect(missing.src).toBe(ref);
  });

  it('serializePage пишет в .md путь ассета, а не data URL', () => {
    const page: Page = {
      id: 'p1',
      title: 'Скан',
      tags: [],
      blocks: [
        { id: 'b1', type: 'image', text: '', src: PNG_URL, srcAsset: 'assets/abc.png', caption: 'Скан' },
        { id: 'b2', type: 'pdf', text: '', src: 'data:application/pdf;base64,JVBERi0=', srcAsset: 'assets/doc.pdf' },
      ],
    };
    const md = serializePage(page);
    expect(md).toContain('![Скан](assets/abc.png)');
    expect(md).toContain('<!-- itsnotes:pdf assets/doc.pdf -->');
    expect(md).not.toContain('data:image/png');
    expect(md).not.toContain('data:application/pdf');
    const parsed = parsePage(md, 'Скан.md');
    expect(parsed.blocks[0].src).toBe('assets/abc.png');
  });

  it('IdbLocalStore выносит вложение в assets/ и восстанавливает data URL при чтении', async () => {
    const backend = createMemoryStore();
    const store = new IdbLocalStore(backend);
    const ref = await saveAssetDataUrl(PNG_URL, (name, content) =>
      store.writeFile(name, content),
    );
    expect(ref).toBeTruthy();
    const page: Page = {
      id: 'p1',
      title: 'Скан',
      tags: [],
      blocks: [{ id: 'b1', type: 'image', text: '', src: PNG_URL, srcAsset: ref as string, caption: 'Скан' }],
    };
    await store.savePage(page);
    const dump = await store.dump();
    expect(dump[`pages/Скан.md`]).toContain(ref as string);
    expect(dump[`pages/Скан.md`]).not.toContain('data:image/png');
    expect(dump[ref as string]).toBe(PNG_URL);

    const [loaded] = await store.listPages();
    expect(loaded.blocks[0].srcAsset).toBe(ref);
    expect(loaded.blocks[0].src).toBe(PNG_URL);
  });
});

function writtenCount(value: string | null): number {
  return value ? 1 : 0;
}
