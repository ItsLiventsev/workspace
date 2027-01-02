import { tr } from './i18n';
import { parsePage, serializePage, slugifyTitle, uniqueFileName } from './md';
import { hydrateAssetBlocks, isAssetRef } from './assetStore';
import type { Store } from './store';
import type { Page } from './types';

/** Хранилище секретов Electron (ключи ИИ, пароли WebDAV): шифруется в main через safeStorage. */
export interface ItsnotesSecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<boolean>;
  delete(key: string): Promise<boolean>;
}

/** Событие об изменении файлов в папке-vault (с debounce в main). */
export interface VaultChangeEvent {
  /** Относительные пути изменённых файлов (через «/»). */
  files: string[];
  /** Время события, мс Unix epoch. */
  at: number;
  /** true, если ОС не сообщила имя файла — нужен полный перескан папки. */
  unknown?: boolean;
}

export interface ItsnotesDesktopApi {
  chooseFolder(): Promise<string | null>;
  readFile(filePath: string): Promise<string | null>;
  writeFile(filePath: string, content: string): Promise<boolean>;
  listDir(dirPath: string): Promise<{ name: string; isDir: boolean; mtime: number }[]>;
  removeFile(filePath: string): Promise<boolean>;
  /** Безопасное хранение секретов; отсутствует в старых сборках и в web-режиме. */
  secretStore?: ItsnotesSecretStore;
  /** Запуск/остановка наблюдения за папкой-vault (null — остановить). */
  watchVault?(root: string | null): Promise<boolean>;
  /** Подписка на изменения файлов vault; возвращает функцию отписки. */
  onVaultChanged?(callback: (event: VaultChangeEvent) => void): () => void;
  /** Команды меню Electron: callback(action, payload); возвращает функцию отписки. */
  onMenuAction?(callback: (action: string, payload?: unknown) => void): () => void;
  /** Последняя открытая папка-vault (хранится в main), если есть. */
  getVaultRoot?(): Promise<string | null>;
  /** Версия приложения из Electron main. */
  getAppVersion?(): Promise<string | null>;
  /** Открыть папку данных пользователя в проводнике. */
  openUserData?(): Promise<boolean>;
}

declare global {
  interface Window {
    itsnotes?: ItsnotesDesktopApi;
  }
}

export function desktopApi(): ItsnotesDesktopApi | null {
  return typeof window !== 'undefined' && window.itsnotes ? window.itsnotes : null;
}

/** Ключи секретов, которые приложение хранит в secretStore. */
export const SECRET_KEYS = {
  aiApiKey: 'ai.apiKey',
  webdavPassword: 'webdav.password',
} as const;

const SECRET_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const RESERVED_SECRET_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_VAULT_EVENT_FILES = 500;

/** Нормализует ключ секрета: обрезает пробелы и проверяет допустимые символы ('' — неверный ключ). */
export function normalizeSecretKey(key: unknown): string {
  if (typeof key !== 'string') return '';
  const k = key.trim();
  if (!SECRET_KEY_RE.test(k) || RESERVED_SECRET_KEYS.has(k)) return '';
  return k;
}

/** Хранилище секретов Electron или null в web-режиме / старых сборках. */
export function secretStoreApi(
  api: ItsnotesDesktopApi | null = desktopApi(),
): ItsnotesSecretStore | null {
  const store = api?.secretStore;
  if (
    !store ||
    typeof store.get !== 'function' ||
    typeof store.set !== 'function' ||
    typeof store.delete !== 'function'
  ) {
    return null;
  }
  return store;
}

/** Нормализует путь к папке-vault: обрезает пробелы и завершающие слеши, сохраняя корень диска («C:\»). */
export function normalizeVaultRootPath(root: unknown): string {
  if (typeof root !== 'string') return '';
  const t = root.trim();
  if (!t) return '';
  return /^[A-Za-z]:[\\/]$/.test(t) ? t : t.replace(/[\\/]+$/, '');
}

/** Приводит событие watcher к предсказуемому виду: прямые слеши, без дублей и пустых путей, сортировка. */
export function normalizeVaultEvent(raw: unknown, now: number = Date.now()): VaultChangeEvent {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const files: string[] = [];
  if (Array.isArray(o.files)) {
    for (const v of o.files) {
      if (typeof v !== 'string') continue;
      const p = v.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
      if (!p || seen.has(p)) continue;
      seen.add(p);
      files.push(p);
      if (files.length >= MAX_VAULT_EVENT_FILES) break;
    }
  }
  files.sort();
  const at = typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : now;
  return {
    files,
    at,
    ...(o.unknown === true ? { unknown: true } : {}),
  };
}

/** Файловое хранилище Electron: папка vault на диске (pages/*.md + sketches/*.json). */
export class FolderStore implements Store {
  readonly kind = 'folder';
  /** Имя файла, уже выделенное новой странице в этой сессии (page.id → fileName). */
  private assigned = new Map<string, string>();

  constructor(
    private root: string,
    private api: ItsnotesDesktopApi,
  ) {}

  private pagesDir(): string {
    return `${this.root}/pages`;
  }

  private async listMdNames(): Promise<string[]> {
    const entries = await this.api.listDir(this.pagesDir());
    return entries
      .filter((e) => !e.isDir && e.name.toLowerCase().endsWith('.md'))
      .map((e) => e.name);
  }

  async listPages(): Promise<Page[]> {
    const out: Page[] = [];
    const names = await this.listMdNames();
    for (const name of names) {
      const md = await this.api.readFile(`${this.pagesDir()}/${name}`);
      if (md == null) continue;
      const page = parsePage(md, name);
      page.fileName = name;
      for (const b of page.blocks) {
        if (b.type === 'canvas' && b.sketchFile) {
          const raw = await this.api.readFile(`${this.root}/${b.sketchFile}`);
          if (raw) {
            try {
              b.sketch = JSON.parse(raw);
            } catch {
              /* битый json — пропускаем */
            }
          }
        }
      }
      // Ассеты изображений/PDF/медиа читаем из assets/ и подставляем в src для показа.
      const assetFiles: Record<string, string> = {};
      for (const b of page.blocks) {
        const ref = b.srcAsset ?? (isAssetRef(b.src) ? b.src.trim() : '');
        if (!ref || assetFiles[ref] !== undefined) continue;
        const raw = await this.api.readFile(`${this.root}/${ref}`);
        if (typeof raw === 'string') assetFiles[ref] = raw;
      }
      page.blocks = hydrateAssetBlocks(page.blocks, assetFiles);
      out.push(page);
    }
    return out;
  }

  async savePage(page: Page): Promise<Page> {
    const title = slugifyTitle(page.title || tr("Без названия"));
    const names = await this.listMdNames();

    // Новая страница всегда получает свободное имя файла: совпадение названий
    // («Без названия», «Встреча» и т.п.) не должно перезаписывать чужой файл.
    let fileName = page.fileName;
    if (!fileName) fileName = this.assigned.get(page.id);
    if (!fileName) {
      const used = new Set(names.map((n) => n.replace(/\.md$/i, '')));
      fileName = `${uniqueFileName(title, used)}.md`;
    }
    if (page.id) this.assigned.set(page.id, fileName);

    const blocks = page.blocks.map((b) => {
      if (b.type === 'canvas' && b.sketch) {
        const sketchFile = b.sketchFile ?? `sketches/${b.id}.json`;
        return { ...b, sketchFile };
      }
      return b;
    });

    for (const b of blocks) {
      if (b.type === 'canvas' && b.sketch && b.sketchFile) {
        await this.api.writeFile(`${this.root}/${b.sketchFile}`, JSON.stringify(b.sketch));
      }
    }

    const md = serializePage({ ...page, title, blocks });
    await this.api.writeFile(`${this.pagesDir()}/${fileName}`, md);
    const saved = parsePage(md, page.id);
    const hydrated = saved.blocks.map((pb) => {
      if (!isAssetRef(pb.src)) return pb;
      const ref = pb.src;
      const orig = page.blocks.find(
        (ob) =>
          ob.srcAsset === ref ||
          (ob.type === pb.type &&
            ob.caption === pb.caption &&
            typeof ob.src === 'string' &&
            /^data:/i.test(ob.src)),
      );
      if (orig && typeof orig.src === 'string' && /^data:/i.test(orig.src)) {
        return { ...pb, src: orig.src, srcAsset: ref };
      }
      return { ...pb, srcAsset: ref };
    });
    return { ...saved, fileName, blocks: hydrated };
  }

  async deletePage(page: Page): Promise<void> {
    const name = page.fileName ?? `${slugifyTitle(page.title)}.md`;
    await this.api.removeFile(`${this.pagesDir()}/${name}`);
  }

  async dump(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const pageNames = await this.listMdNames();
    for (const name of pageNames) {
      const md = await this.api.readFile(`${this.pagesDir()}/${name}`);
      if (md != null) out[`pages/${name}`] = md;
    }
    const sketches = await this.api.listDir(`${this.root}/sketches`);
    for (const e of sketches) {
      if (e.isDir) continue;
      const raw = await this.api.readFile(`${this.root}/sketches/${e.name}`);
      if (raw != null) out[`sketches/${e.name}`] = raw;
    }
    // Ассеты вложений (data URL-содержимое, вынесенное из .md).
    try {
      const assets = await this.api.listDir(`${this.root}/assets`);
      for (const e of assets) {
        if (e.isDir) continue;
        const raw = await this.api.readFile(`${this.root}/assets/${e.name}`);
        if (raw != null) out[`assets/${e.name}`] = raw;
      }
    } catch {
      /* папки assets/ может не быть */
    }
    // Sidecar-файлы `.base`: в корне vault и в папке bases/.
    try {
      const rootEntries = await this.api.listDir(this.root);
      for (const e of rootEntries) {
        if (e.isDir || !/\.base$/i.test(e.name)) continue;
        const raw = await this.api.readFile(`${this.root}/${e.name}`);
        if (raw != null) out[e.name] = raw;
      }
    } catch {
      /* папка могла быть недоступна */
    }
    try {
      const baseEntries = await this.api.listDir(`${this.root}/bases`);
      for (const e of baseEntries) {
        if (e.isDir || !/\.base$/i.test(e.name)) continue;
        const raw = await this.api.readFile(`${this.root}/bases/${e.name}`);
        if (raw != null) out[`bases/${e.name}`] = raw;
      }
    } catch {
      /* папки bases/ может не быть */
    }
    return out;
  }

  async writeFile(path: string, content: string): Promise<void> {
    await this.api.writeFile(`${this.root}/${path}`, content);
  }
}
