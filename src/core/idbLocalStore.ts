import { tr } from './i18n';
import { LocalStore, type Store } from './store';
import { parsePage, serializePage, slugifyTitle, uniqueFileName } from './md';
import { hydrateAssetBlocks } from './assetStore';
import type { Page } from './types';
import {
  createIdbStore,
  loadFiles,
  loadPages,
  saveFiles,
  savePages,
  type AsyncStore,
  type PageRecord,
} from './idbStore';

/**
 * Браузерное хранилище itsnotes поверх IndexedDB.
 *
 * Отделяет страницы и файлы от localStorage (лимит 5–10 МБ) и переносит
 * существующие данные из localStorage при первом запуске. Если IndexedDB
 * недоступна, `createIdbLocalStore()` возвращает прежний LocalStore.
 * Все операции сериализуются очередью, чтобы параллельные автосохранения
 * не перезаписывали друг друга.
 */

const LS_PAGES = 'itsnotes.pages';
const LS_FILES = 'itsnotes.files';
const MIGRATED_KEY = 'itsnotes.idbMigrated';

function readLegacyPages(): PageRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LS_PAGES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is PageRecord =>
        !!p &&
        typeof p === 'object' &&
        typeof (p as PageRecord).fileName === 'string' &&
        typeof (p as PageRecord).md === 'string',
    );
  } catch {
    return [];
  }
}

function readLegacyFiles(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LS_FILES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export class IdbLocalStore implements Store {
  readonly kind = 'idb';
  /** Имя файла, уже выделенное новой странице в этой сессии (page.id → fileName). */
  private assigned = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();
  private ready: Promise<void>;

  constructor(private readonly backend: AsyncStore) {
    this.ready = this.migrateLegacy();
  }

  /** Переносит страницы/файлы старого localStorage-хранилища один раз. */
  private async migrateLegacy(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    try {
      if (localStorage.getItem(MIGRATED_KEY) === '1') return;
      const existing = await loadPages(this.backend);
      if (existing.length === 0) {
        const legacyPages = readLegacyPages();
        const legacyFiles = readLegacyFiles();
        if (legacyPages.length > 0) {
          await savePages(this.backend, legacyPages);
          await saveFiles(this.backend, legacyFiles);
        }
      }
      try {
        localStorage.setItem(MIGRATED_KEY, '1');
        localStorage.removeItem(LS_PAGES);
        localStorage.removeItem(LS_FILES);
      } catch {
        /* не смогли очистить legacy — данные уже в IndexedDB */
      }
    } catch {
      /* миграция не удалась: legacy остаётся, попробуем при следующем запуске */
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private hydrate(page: Page, fileName: string, files: Record<string, string>): Page {
    const blocks = page.blocks.map((b) => {
      if (b.type === 'canvas' && b.sketchFile) {
        const raw = files[b.sketchFile];
        if (raw) {
          try {
            return { ...b, sketch: JSON.parse(raw) };
          } catch {
            return b;
          }
        }
      }
      return b;
    });
    return { ...page, fileName, blocks: hydrateAssetBlocks(blocks, files) };
  }

  listPages(): Promise<Page[]> {
    return this.enqueue(async () => {
      await this.ready;
      const pages = await loadPages(this.backend);
      const files = await loadFiles(this.backend);
      return pages.map((p) => this.hydrate(parsePage(p.md, p.fileName), p.fileName, files));
    });
  }

  savePage(page: Page): Promise<Page> {
    return this.enqueue(async () => {
      await this.ready;
      const all = await loadPages(this.backend);
      const files = await loadFiles(this.backend);
      const title = slugifyTitle(page.title || tr("Без названия"));

      const blocks = page.blocks.map((b) => {
        if (b.type === 'canvas' && b.sketch) {
          const sketchFile = b.sketchFile ?? `sketches/${b.id}.json`;
          files[sketchFile] = JSON.stringify(b.sketch);
          return { ...b, sketchFile };
        }
        return b;
      });

      const md = serializePage({ ...page, title, blocks });

      let fileName = page.fileName;
      if (!fileName) fileName = this.assigned.get(page.id);
      if (!fileName) {
        const used = new Set(all.map((p) => p.fileName.replace(/\.md$/i, '')));
        fileName = `${uniqueFileName(title, used)}.md`;
      }
      if (page.id) this.assigned.set(page.id, fileName);

      const idx = all.findIndex((p) => p.fileName === fileName);
      const stored: PageRecord = { fileName, md };
      if (idx >= 0) all[idx] = stored;
      else all.push(stored);

      await savePages(this.backend, all);
      await saveFiles(this.backend, files);
      const parsed = parsePage(md, page.id);
      return { ...parsed, fileName, blocks: hydrateAssetBlocks(parsed.blocks, files) };
    });
  }

  deletePage(page: Page): Promise<void> {
    return this.enqueue(async () => {
      await this.ready;
      const all = await loadPages(this.backend);
      const next = all.filter(
        (p) =>
          p.fileName !== page.fileName && p.fileName !== `${slugifyTitle(page.title)}.md`,
      );
      await savePages(this.backend, next);
      if (page.id) this.assigned.delete(page.id);
    });
  }

  dump(): Promise<Record<string, string>> {
    return this.enqueue(async () => {
      await this.ready;
      const out: Record<string, string> = {};
      for (const p of await loadPages(this.backend)) out[`pages/${p.fileName}`] = p.md;
      const files = await loadFiles(this.backend);
      for (const [k, v] of Object.entries(files)) out[k] = v;
      return out;
    });
  }

  writeFile(path: string, content: string): Promise<void> {
    return this.enqueue(async () => {
      await this.ready;
      if (path.startsWith('pages/')) {
        const fileName = path.slice('pages/'.length);
        const all = await loadPages(this.backend);
        const idx = all.findIndex((p) => p.fileName === fileName);
        if (idx >= 0) all[idx] = { fileName, md: content };
        else all.push({ fileName, md: content });
        await savePages(this.backend, all);
        return;
      }
      const files = await loadFiles(this.backend);
      files[path] = content;
      await saveFiles(this.backend, files);
    });
  }
}

/** Браузерное хранилище: IndexedDB, а при недоступности — прежний localStorage. */
export function createIdbLocalStore(): Store {
  try {
    const backend = createIdbStore('itsnotes');
    if (backend.kind === 'idb') return new IdbLocalStore(backend);
  } catch {
    /* переходим на localStorage */
  }
  return new LocalStore();
}
