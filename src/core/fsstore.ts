import { parsePage, serializePage, slugifyTitle, uniqueFileName } from './md';
import type { Store } from './store';
import type { Page } from './types';

export interface ItsnotesDesktopApi {
  chooseFolder(): Promise<string | null>;
  readFile(filePath: string): Promise<string | null>;
  writeFile(filePath: string, content: string): Promise<boolean>;
  listDir(dirPath: string): Promise<{ name: string; isDir: boolean; mtime: number }[]>;
  removeFile(filePath: string): Promise<boolean>;
}

declare global {
  interface Window {
    itsnotes?: ItsnotesDesktopApi;
  }
}

export function desktopApi(): ItsnotesDesktopApi | null {
  return typeof window !== 'undefined' && window.itsnotes ? window.itsnotes : null;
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
      out.push(page);
    }
    return out;
  }

  async savePage(page: Page): Promise<Page> {
    const title = slugifyTitle(page.title || 'Без названия');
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
    return { ...parsePage(md, page.id), fileName };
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
    return out;
  }

  async writeFile(path: string, content: string): Promise<void> {
    await this.api.writeFile(`${this.root}/${path}`, content);
  }
}
