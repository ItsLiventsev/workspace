import { tr } from './i18n';
import { newId } from './ids';
import { parsePage, serializePage, slugifyTitle, uniqueFileName } from './md';
import { hydrateAssetBlocks } from './assetStore';
import type { Page } from './types';

export interface Store {
  readonly kind: string;
  listPages(): Promise<Page[]>;
  savePage(page: Page): Promise<Page>;
  deletePage(page: Page): Promise<void>;
  /** Все файлы сторежки (pages/*.md, sketches/*.json) — для ZIP-экспорта и синхронизации. */
  dump(): Promise<Record<string, string>>;
  /** Записать файл сторежки напрямую (pull при синхронизации, конфликт-копии). */
  writeFile(path: string, content: string): Promise<void>;
}

const LS_PAGES = 'itsnotes.pages';
const LS_FILES = 'itsnotes.files';

interface StoredPage {
  fileName: string;
  md: string;
}

function readAll(): StoredPage[] {
  try {
    const raw = localStorage.getItem(LS_PAGES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredPage[]) : [];
  } catch {
    return [];
  }
}

function writeAll(pages: StoredPage[]): void {
  try {
    localStorage.setItem(LS_PAGES, JSON.stringify(pages));
  } catch {
    /* переполнение localStorage — молча игнорируем */
  }
}

function readFiles(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LS_FILES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeFiles(files: Record<string, string>): void {
  try {
    localStorage.setItem(LS_FILES, JSON.stringify(files));
  } catch {
    /* переполнение localStorage — молча игнорируем */
  }
}

/**
 * Браузерное хранилище: страницы — обычные .md-тексты с frontmatter,
 * скетчи — JSON-файлы (sketches/*.json). Всё лежит в localStorage и
 * работает в любом браузере, включая file://. Для папки на диске —
 * отдельный стореж (File System Access API / Electron), добавлен позже.
 */
export class LocalStore implements Store {
  readonly kind = 'local';
  /** Имя файла, уже выделенное новой странице в этой сессии (page.id → fileName). */
  private assigned = new Map<string, string>();

  private hydrate(page: Page, fileName: string): Page {
    const files = readFiles();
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

  async listPages(): Promise<Page[]> {
    return readAll().map((p) => this.hydrate(parsePage(p.md, p.fileName), p.fileName));
  }

  async savePage(page: Page): Promise<Page> {
    const all = readAll();
    const files = readFiles();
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

    // Новая страница (без fileName) всегда получает свободное имя файла:
    // раньше две страницы «Без названия» перезаписывали один и тот же файл.
    // Повторное сохранение той же новой страницы до присвоения fileName
    // переиспользует уже выделенное имя через карту assigned.
    let fileName = page.fileName;
    if (!fileName) fileName = this.assigned.get(page.id);
    if (!fileName) {
      const used = new Set(all.map((p) => p.fileName.replace(/\.md$/i, '')));
      fileName = `${uniqueFileName(title, used)}.md`;
    }
    if (page.id) this.assigned.set(page.id, fileName);

    const idx = all.findIndex((p) => p.fileName === fileName);
    const stored: StoredPage = { fileName, md };
    if (idx >= 0) all[idx] = stored;
    else all.push(stored);
    writeAll(all);
    writeFiles(files);

    const parsed = parsePage(md, page.id);
    return { ...parsed, fileName, blocks: hydrateAssetBlocks(parsed.blocks, files) };
  }

  async deletePage(page: Page): Promise<void> {
    const all = readAll().filter(
      (p) =>
        p.fileName !== page.fileName && p.fileName !== `${slugifyTitle(page.title)}.md`,
    );
    writeAll(all);
    if (page.id) this.assigned.delete(page.id);
  }

  async dump(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const p of readAll()) out[`pages/${p.fileName}`] = p.md;
    const files = readFiles();
    for (const [k, v] of Object.entries(files)) out[k] = v;
    return out;
  }

  async writeFile(path: string, content: string): Promise<void> {
    if (path.startsWith('pages/')) {
      const fileName = path.slice('pages/'.length);
      const all = readAll();
      const idx = all.findIndex((p) => p.fileName === fileName);
      if (idx >= 0) all[idx] = { fileName, md: content };
      else all.push({ fileName, md: content });
      writeAll(all);
      return;
    }
    const files = readFiles();
    files[path] = content;
    writeFiles(files);
  }
}

export function createLocalStore(): Store {
  return new LocalStore();
}

// ——— Демо-страница (создаётся при первом запуске, пока стор пуст) ———

export const DEMO_TITLE = tr("Добро пожаловать в itsnotes");

export function demoMarkdown(): string {
  return [
    '---',
    tr("title: \"Добро пожаловать в itsnotes\""),
    'tags: ["itsnotes"]',
    '---',
    '',
    '# itsnotes',
    '',
    tr("Печатайте / — откроется меню блоков. Работают Markdown-сокращения: # заголовок, - список, 1. нумерация, [] задача, > цитата, ``` код, --- разделитель."),
    '',
    tr("## Что уже умеет"),
    '',
    tr("- Блоки и /-меню"),
    tr("- Канвас пером, фигуры, слои, ластик"),
    tr("- Файлы страниц — обычные .md с frontmatter"),
    '',
    tr("- [ ] Попробовать меню блоков"),
    '',
    tr("> Ctrl+Z и Ctrl+Shift+Z — отмена и повтор"),
    '',
    '```',
    'node build.mjs',
    'npm test',
    '```',
    '',
    tr("> [!note] Канвас для рисования — в блоке ниже."),
    '',
  ].join('\n');
}

export function makeDemoPage(): Page {
  const page = parsePage(demoMarkdown(), newId('p'));
  page.created = new Date().toISOString();
  page.edited = page.created;
  return page;
}
