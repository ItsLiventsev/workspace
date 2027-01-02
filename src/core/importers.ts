import { tr } from './i18n';
/**
 * P2-16 (core): парсеры импорта заметок из чужих форматов.
 *
 * Все функции чистые и детерминированные: принимают уже распакованный список
 * файлов `{ path, content }` (без JSZip и без сети), возвращают единый
 * `ImportResult { pages, assets, warnings, stats }`. Битые данные не роняют
 * импорт — проблемные файлы/заметки пропускаются с предупреждением.
 *
 * Поддерживаются:
 * - Markdown-папка (`.md`/`.markdown`/`.txt` + вложения);
 * - Obsidian vault (wiki-ссылки `[[…]]`, `![[…]]`, теги, frontmatter, ассеты);
 * - Notion export (md + csv, имена с 32-символьным хэшем, вложенность папок);
 * - ENEX (XML Evernote: заметки, теги, даты, ресурсы);
 * - Samsung Notes (text/markdown эвристика с метаданными).
 */

import { parseMarkdown, parsePage, slugifyTitle, uniqueFileName } from './md';
import type { Block, Page } from './types';

/** Входной файл: путь внутри импортируемого набора и содержимое. */
export interface ImportFile {
  path: string;
  content: string | Uint8Array;
}

/** Импортированный бинарный или текстовый ресурс (data всегда base64). */
export interface ImportedAsset {
  path: string;
  /** Содержимое в base64. */
  data: string;
  encoding: 'base64';
  mime: string;
  size: number;
}

export interface ImportWarning {
  path?: string;
  message: string;
}

export interface ImportStats {
  files: number;
  pages: number;
  assets: number;
  warnings: number;
  /** Файлы, которые не были импортированы (скрытые, конфиги, битые). */
  skipped: number;
  /** Число импортированных CSV-таблиц (Notion). */
  tables: number;
  /** Суммарный объём текста страниц в символах. */
  chars: number;
}

export interface ImportResult {
  pages: Page[];
  assets: ImportedAsset[];
  warnings: ImportWarning[];
  stats: ImportStats;
}

export type ImportFormat = 'markdown' | 'obsidian' | 'notion' | 'enex' | 'samsung';

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  json: 'application/json',
  zip: 'application/zip',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
};

const MARKDOWN_EXTS = new Set(['md', 'markdown']);
const TEXT_EXTS = new Set(['txt']);
const HIDDEN_DIRS = new Set(['.obsidian', '.trash', '.git', 'node_modules', '__MACOSX']);

function encoder(): TextEncoder {
  return new TextEncoder();
}

function decoder(): TextDecoder {
  return new TextDecoder();
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function normalizePath(path: string): string {
  return (path ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .trim();
}

function splitPath(path: string): { dir: string; base: string; ext: string; stem: string } {
  const norm = normalizePath(path);
  const slash = norm.lastIndexOf('/');
  const dir = slash >= 0 ? norm.slice(0, slash) : '';
  const base = slash >= 0 ? norm.slice(slash + 1) : norm;
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return { dir, base, ext, stem };
}

function isHiddenPath(path: string): boolean {
  const norm = normalizePath(path);
  if (!norm) return true;
  const parts = norm.split('/');
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('.')) return true;
    if (HIDDEN_DIRS.has(part)) return true;
  }
  return false;
}

function stableId(prefix: string, key: string): string {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return `${prefix}-${h.toString(16)}`;
}

function mimeFor(ext: string): string {
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function decodeText(content: string | Uint8Array): string {
  return typeof content === 'string' ? content : decoder().decode(content);
}

function bytesOf(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? encoder().encode(content) : content;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function decodeEntities(text: string): string {
  return (text ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&');
}

/** Внутренний сборщик результата импорта. */
class Collector {
  pages: Page[] = [];
  assets: ImportedAsset[] = [];
  warnings: ImportWarning[] = [];
  skipped = 0;
  tables = 0;
  chars = 0;
  files = 0;
  private usedPageNames = new Set<string>();
  private usedAssetPaths = new Set<string>();

  warn(message: string, path?: string): void {
    this.warnings.push(path ? { path, message } : { message });
  }

  uniquePageName(title: string): string {
    const base = uniqueFileName(slugifyTitle(title), this.usedPageNames);
    return `${base}.md`;
  }

  uniqueAssetPath(prefix: string, baseName: string): string {
    const clean = baseName.replace(/[<>:"|?*\u0000-\u001f]/g, '_') || 'asset';
    const dir = prefix ? `${prefix.replace(/\/+$/, '')}/` : '';
    let candidate = `${dir}${clean}`;
    if (!this.usedAssetPaths.has(candidate)) {
      this.usedAssetPaths.add(candidate);
      return candidate;
    }
    const dot = clean.lastIndexOf('.');
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    let i = 2;
    while (this.usedAssetPaths.has(`${dir}${stem} ${i}${ext}`)) i += 1;
    candidate = `${dir}${stem} ${i}${ext}`;
    this.usedAssetPaths.add(candidate);
    return candidate;
  }

  addPage(page: Page): void {
    this.pages.push(page);
    for (const b of page.blocks ?? []) this.chars += (b.text ?? '').length;
  }

  addAsset(path: string, content: string | Uint8Array, ext: string): ImportedAsset {
    const bytes = bytesOf(content);
    const asset: ImportedAsset = {
      path,
      data: bytesToBase64(bytes),
      encoding: 'base64',
      mime: mimeFor(ext),
      size: bytes.length,
    };
    this.assets.push(asset);
    return asset;
  }

  result(): ImportResult {
    return {
      pages: this.pages,
      assets: this.assets,
      warnings: this.warnings,
      stats: {
        files: this.files,
        pages: this.pages.length,
        assets: this.assets.length,
        warnings: this.warnings.length,
        skipped: this.skipped,
        tables: this.tables,
        chars: this.chars,
      },
    };
  }
}

function ensureBlocks(blocks: Block[], idKey: string): Block[] {
  return blocks.length ? blocks : [{ id: stableId('b', idKey), type: 'p', text: '' }];
}

function titleFromStem(stem: string): string {
  return (stem ?? '').trim() || tr("Без названия");
}

// ——— 1. Markdown-папка ———

export interface MarkdownFolderOptions {
  /** Префикс источника для детерминированных id (по умолчанию 'md'). */
  source?: string;
  /** Импортировать `.txt` как markdown-страницы (по умолчанию true). */
  includeTxt?: boolean;
}

/**
 * Импорт markdown-папки: каждый `.md`/`.markdown` (и `.txt`, если включено)
 * становится страницей, остальные файлы — ассетами.
 */
export function importMarkdownFolder(
  files: ImportFile[],
  opts: MarkdownFolderOptions = {},
): ImportResult {
  const col = new Collector();
  const source = opts.source ?? 'md';
  const includeTxt = opts.includeTxt !== false;
  col.files = files?.length ?? 0;

  for (const file of files ?? []) {
    const path = normalizePath(file?.path ?? '');
    if (!path || isHiddenPath(path)) {
      col.skipped += 1;
      continue;
    }
    const { base, ext } = splitPath(path);
    const isMd = MARKDOWN_EXTS.has(ext);
    const isTxt = TEXT_EXTS.has(ext);
    if (isMd || (isTxt && includeTxt)) {
      try {
        const raw = stripBom(decodeText(file.content));
        if (!raw.trim()) {
          col.warn(tr("Пустой файл пропущен"), path);
          col.skipped += 1;
          continue;
        }
        const page = parsePage(raw, stableId(source, path));
        if (page.title === tr("Без названия")) page.title = titleFromStem(splitPath(path).stem);
        page.fileName = col.uniquePageName(page.title);
        col.addPage(page);
      } catch (e) {
        col.warn(tr("Не удалось разобрать файл: {0}", e instanceof Error ? e.message : String(e)), path);
        col.skipped += 1;
      }
      continue;
    }
    // Вложения
    try {
      const assetPath = col.uniqueAssetPath('', base);
      col.addAsset(assetPath, file.content, ext);
    } catch (e) {
      col.warn(tr("Не удалось прочитать вложение: {0}", e instanceof Error ? e.message : String(e)), path);
      col.skipped += 1;
    }
  }
  return col.result();
}

// ——— 2. Obsidian vault ———

/** Заменяет wiki-ссылки Obsidian на обычные markdown-ссылки (вне блоков кода). */
export function convertObsidianLinks(
  md: string,
  assetMap: Record<string, string> = {},
): { text: string; links: string[] } {
  const links: string[] = [];
  const lines = (md ?? '').split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;

  const convertSegment = (segment: string): string => {
    // Встраивания: ![[file.png|alias]] или ![[Заметка]]
    let res = segment.replace(/!\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
      const parts = inner.split('|');
      const targetRaw = (parts[0] ?? '').trim();
      const alias = (parts[1] ?? '').trim();
      const target = targetRaw.split('#')[0]?.trim() ?? '';
      const mapped = assetMap[target] ?? assetMap[target.toLowerCase()];
      if (mapped) {
        return `![${alias || target}](${mapped})`;
      }
      links.push(targetRaw);
      return `[${alias || targetRaw}](${targetRaw}.md)`;
    });
    // Обычные ссылки: [[Цель#Раздел|алиас]]
    res = res.replace(/(?<!!)\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
      const parts = inner.split('|');
      const targetRaw = (parts[0] ?? '').trim();
      const alias = (parts[1] ?? '').trim();
      const hashIdx = targetRaw.indexOf('#');
      const target = (hashIdx >= 0 ? targetRaw.slice(0, hashIdx) : targetRaw).trim();
      const heading = hashIdx >= 0 ? targetRaw.slice(hashIdx) : '';
      links.push(targetRaw);
      const label = alias || target || heading.replace(/^#/, '') || targetRaw;
      const href = target.endsWith('.md') ? `${target}${heading}` : `${target}.md${heading}`;
      return `[${label}](${href})`;
    });
    return res;
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    out.push(inFence ? line : convertSegment(line));
  }
  return { text: out.join('\n'), links };
}

/** Теги вида `#тег` в теле заметки Obsidian (вне кода и заголовков). */
export function extractInlineTags(md: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  const lines = (md ?? '').split(/\r?\n/);
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^\s*#{1,6}\s/.test(line)) continue;
    const re = /(^|[\s(])#([\p{L}\p{N}_/-]+)/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      const tag = (m[2] ?? '').trim();
      if (!tag || /^\d+$/.test(tag)) continue;
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        tags.push(tag);
      }
    }
  }
  return tags;
}

/**
 * Импорт Obsidian vault: `.obsidian/**` и скрытые файлы пропускаются,
 * вложения кладутся в `assets/`, wiki-ссылки конвертируются в markdown,
 * инлайн-теги добавляются к тегам страницы.
 */
export function importObsidianVault(files: ImportFile[]): ImportResult {
  const col = new Collector();
  const list = files ?? [];
  col.files = list.length;

  // Первый проход: ассеты, чтобы встраивания `![[img.png]]` ссылались на их пути.
  const assetMap: Record<string, string> = {};
  for (const file of list) {
    const path = normalizePath(file?.path ?? '');
    if (!path || isHiddenPath(path)) continue;
    const { base, ext } = splitPath(path);
    if (MARKDOWN_EXTS.has(ext) || TEXT_EXTS.has(ext)) continue;
    try {
      const assetPath = col.uniqueAssetPath('assets', base);
      col.addAsset(assetPath, file.content, ext);
      assetMap[base] = assetPath;
      assetMap[base.toLowerCase()] = assetPath;
    } catch (e) {
      col.warn(tr("Не удалось прочитать вложение: {0}", e instanceof Error ? e.message : String(e)), path);
      col.skipped += 1;
    }
  }

  // Второй проход: заметки.
  for (const file of list) {
    const path = normalizePath(file?.path ?? '');
    if (!path) {
      col.skipped += 1;
      continue;
    }
    if (isHiddenPath(path)) {
      col.skipped += 1;
      continue;
    }
    const { base, ext, stem } = splitPath(path);
    if (!MARKDOWN_EXTS.has(ext) && !TEXT_EXTS.has(ext)) continue;
    try {
      const raw = stripBom(decodeText(file.content));
      if (!raw.trim()) {
        col.warn(tr("Пустая заметка пропущена"), path);
        col.skipped += 1;
        continue;
      }
      const converted = convertObsidianLinks(raw, assetMap);
      const inlineTags = extractInlineTags(raw);
      const page = parsePage(converted.text, stableId('obs', path));
      if (page.title === tr("Без названия")) page.title = titleFromStem(stem);
      const tags = [...(page.tags ?? [])];
      const lower = new Set(tags.map((t) => t.toLowerCase()));
      for (const t of inlineTags) {
        if (!lower.has(t.toLowerCase())) {
          lower.add(t.toLowerCase());
          tags.push(t);
        }
      }
      page.tags = tags;
      page.fileName = col.uniquePageName(page.title || base);
      col.addPage(page);
    } catch (e) {
      col.warn(tr("Не удалось разобрать заметку: {0}", e instanceof Error ? e.message : String(e)), path);
      col.skipped += 1;
    }
  }
  return col.result();
}

// ——— 3. Notion export ———

/** Разбирает CSV (RFC 4180-подобно: кавычки, удвоенные кавычки, переводы строк). */
export function parseCsv(text: string): string[][] {
  const src = stripBom(text ?? '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r') {
      if (src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      i += 1;
      continue;
    }
    if (ch === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Убираем полностью пустые хвостовые строки.
  while (rows.length && rows[rows.length - 1]!.every((c) => c.trim() === '')) rows.pop();
  return rows;
}

function csvCell(value: string): string {
  return (value ?? '')
    .replace(/\r?\n/g, '<br>')
    .replace(/\|/g, '\\|')
    .trim();
}

/** Матрица CSV → markdown-таблица. */
export function csvToMarkdownTable(rows: string[][]): string {
  if (!rows.length) return '';
  const width = Math.max(1, ...rows.map((r) => r.length));
  const line = (r: string[]): string => {
    const cells: string[] = [];
    for (let i = 0; i < width; i++) cells.push(csvCell(r[i] ?? ''));
    return `| ${cells.join(' | ')} |`;
  };
  const out: string[] = [];
  out.push(line(rows[0] ?? []));
  out.push(`| ${Array.from({ length: width }, () => '---').join(' | ')} |`);
  for (let i = 1; i < rows.length; i++) out.push(line(rows[i] ?? []));
  return out.join('\n');
}

/** Убирает хвостовой 32-символьный хэш Notion из имени файла/папки. */
export function cleanNotionName(name: string): string {
  const trimmed = (name ?? '').trim();
  const cleaned = trimmed.replace(/[\s_-]+[0-9a-f]{32}$/i, '').trim();
  return cleaned || trimmed || tr("Без названия");
}

/**
 * Импорт экспорта Notion: `.md` → страницы (с восстановлением родителя по
 * папке), `.csv` → страницы с блоком-таблицей, остальные файлы → ассеты.
 */
export function importNotionExport(files: ImportFile[]): ImportResult {
  const col = new Collector();
  const list = files ?? [];
  col.files = list.length;

  // Ассеты.
  for (const file of list) {
    const path = normalizePath(file?.path ?? '');
    if (!path || isHiddenPath(path)) {
      if (path) col.skipped += 1;
      continue;
    }
    const { ext } = splitPath(path);
    if (MARKDOWN_EXTS.has(ext) || ext === 'csv' || TEXT_EXTS.has(ext)) continue;
    try {
      const assetPath = col.uniqueAssetPath('assets', splitPath(path).base);
      col.addAsset(assetPath, file.content, ext);
    } catch (e) {
      col.warn(tr("Не удалось прочитать вложение: {0}", e instanceof Error ? e.message : String(e)), path);
      col.skipped += 1;
    }
  }

  const titleToId = new Map<string, string>();
  const pendingParents: Array<{ page: Page; dir: string }> = [];

  for (const file of list) {
    const path = normalizePath(file?.path ?? '');
    if (!path || isHiddenPath(path)) continue;
    const { dir, ext, stem } = splitPath(path);
    if (MARKDOWN_EXTS.has(ext) || TEXT_EXTS.has(ext)) {
      try {
        const raw = stripBom(decodeText(file.content));
        if (!raw.trim()) {
          col.warn(tr("Пустой файл пропущен"), path);
          col.skipped += 1;
          continue;
        }
        const page = parsePage(raw, stableId('notion', path));
        if (page.title === tr("Без названия")) page.title = cleanNotionName(stem);
        page.fileName = col.uniquePageName(page.title);
        col.addPage(page);
        titleToId.set(cleanNotionName(stem).toLowerCase(), page.id);
        titleToId.set(page.title.toLowerCase(), page.id);
        if (dir) {
          const dirName = dir.split('/').pop() ?? dir;
          pendingParents.push({ page, dir: cleanNotionName(dirName).toLowerCase() });
        }
      } catch (e) {
        col.warn(tr("Не удалось разобрать страницу: {0}", e instanceof Error ? e.message : String(e)), path);
        col.skipped += 1;
      }
      continue;
    }
    if (ext === 'csv') {
      try {
        const raw = stripBom(decodeText(file.content));
        if (!raw.trim()) {
          col.warn(tr("Пустая CSV-таблица пропущена"), path);
          col.skipped += 1;
          continue;
        }
        const rows = parseCsv(raw);
        if (!rows.length) {
          col.warn(tr("CSV не содержит строк"), path);
          col.skipped += 1;
          continue;
        }
        const width = Math.max(...rows.map((r) => r.length));
        if (rows.some((r) => r.length !== width)) {
          col.warn(tr("Строки CSV разной длины — ячейки дополнены пустыми"), path);
        }
        const title = cleanNotionName(stem);
        const table = csvToMarkdownTable(rows);
        const page: Page = {
          id: stableId('notion-csv', path),
          title,
          tags: [],
          blocks: ensureBlocks([{ id: stableId('b', path), type: 'table', text: table }], path),
          fileName: col.uniquePageName(title),
          properties: { source: 'notion-csv' },
        };
        col.tables += 1;
        col.addPage(page);
        titleToId.set(title.toLowerCase(), page.id);
        titleToId.set(cleanNotionName(stem).toLowerCase(), page.id);
        if (dir) {
          const dirName = dir.split('/').pop() ?? dir;
          pendingParents.push({ page, dir: cleanNotionName(dirName).toLowerCase() });
        }
      } catch (e) {
        col.warn(tr("Не удалось разобрать CSV: {0}", e instanceof Error ? e.message : String(e)), path);
        col.skipped += 1;
      }
      continue;
    }
  }

  // Восстанавливаем родителя: папка с именем страницы → parent = id этой страницы.
  for (const { page, dir } of pendingParents) {
    const parentId = titleToId.get(dir);
    if (parentId && parentId !== page.id) page.parent = parentId;
  }

  return col.result();
}

// ——— 4. ENEX (Evernote) ———

/** Простейшая конвертация HTML из `<en-note>` в markdown-строки. */
export function enexHtmlToMarkdown(html: string): string {
  let s = html ?? '';
  s = s.replace(/<\s*br\s*\/?>/gi, '\n');
  s = s.replace(/<\s*li[^>]*>/gi, '\n- ');
  s = s.replace(/<\s*\/li\s*>/gi, '');
  s = s.replace(/<\s*(?:h1)[^>]*>/gi, '\n# ');
  s = s.replace(/<\s*(?:h2)[^>]*>/gi, '\n## ');
  s = s.replace(/<\s*(?:h3)[^>]*>/gi, '\n### ');
  s = s.replace(/<\s*\/h[1-6]\s*>/gi, '\n\n');
  s = s.replace(/<\s*\/?(?:div|p)[^>]*>/gi, '\n');
  s = s.replace(/<\s*(?:b|strong)[^>]*>/gi, '**');
  s = s.replace(/<\s*\/\s*(?:b|strong)\s*>/gi, '**');
  s = s.replace(/<\s*(?:i|em)[^>]*>/gi, '*');
  s = s.replace(/<\s*\/\s*(?:i|em)\s*>/gi, '*');
  s = s.replace(/<\s*a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\s*\/\s*a\s*>/gi, '[$2]($1)');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  s = s.replace(/\r\n?/g, '\n');
  s = s.replace(/[ \t]+\n/g, '\n');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function enexDateToIso(raw: string): string | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/i.exec((raw ?? '').trim());
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s] = m;
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}.000Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : iso;
}

function tagText(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(block);
  if (!m) return null;
  let inner = (m[1] ?? '').trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(inner);
  if (cdata) inner = cdata[1] ?? '';
  return decodeEntities(inner);
}

/**
 * Импорт ENEX (XML Evernote). Разбор толерантный (регулярные выражения, без DOM):
 * битые заметки пропускаются с предупреждением, ресурсы извлекаются в ассеты.
 */
export function importEnex(files: ImportFile[]): ImportResult {
  const col = new Collector();
  const list = files ?? [];
  col.files = list.length;

  for (const file of list) {
    const path = normalizePath(file?.path ?? '');
    if (!path) {
      col.skipped += 1;
      continue;
    }
    const { base, ext } = splitPath(path);
    if (ext && ext !== 'enex' && !TEXT_EXTS.has(ext)) continue;
    const xml = stripBom(decodeText(file.content));
    if (!xml.trim()) {
      col.warn(tr("Пустой ENEX-файл пропущен"), path);
      col.skipped += 1;
      continue;
    }
    const noteBlocks = xml.match(/<note\b[^>]*>[\s\S]*?<\/note>/gi) ?? [];
    if (!noteBlocks.length) {
      col.warn(tr("В ENEX-файле не найдено заметок"), path);
      col.skipped += 1;
      continue;
    }
    let imported = 0;
    for (let idx = 0; idx < noteBlocks.length; idx++) {
      const block = noteBlocks[idx] ?? '';
      try {
        const titleRaw = tagText(block, 'title');
        const title = (titleRaw ?? '').trim() || tr("Заметка {0}", idx + 1);
        const contentRaw = tagText(block, 'content');
        if (contentRaw === null) {
          col.warn(tr("Заметка ENEX без содержимого пропущена"), path);
          col.skipped += 1;
          continue;
        }
        const enNote = /<en-note\b[^>]*>([\s\S]*?)<\/en-note>/i.exec(contentRaw);
        const innerHtml = enNote ? (enNote[1] ?? '') : contentRaw;
        let md = enexHtmlToMarkdown(innerHtml);

        // Ресурсы заметки → ассеты; изображения встраиваются в текст.
        const resources = block.match(/<resource\b[^>]*>[\s\S]*?<\/resource>/gi) ?? [];
        for (let r = 0; r < resources.length; r++) {
          const res = resources[r] ?? '';
          const mime = (tagText(res, 'mime') ?? '').trim().toLowerCase();
          const dataM = /<data\b[^>]*>([\s\S]*?)<\/data>/i.exec(res);
          if (!dataM) continue;
          const b64 = (dataM[1] ?? '').replace(/\s+/g, '');
          if (!b64) continue;
          const attrs = /<resource-attributes\b[^>]*>([\s\S]*?)<\/resource-attributes>/i.exec(res);
          const fileNameRaw = attrs ? tagText(attrs[1] ?? '', 'file-name') : null;
          const extGuess = mime.includes('/') ? (mime.split('/')[1] ?? '').replace(/^x-/, '') : '';
          let fileName = (fileNameRaw ?? '').trim();
          if (!fileName) fileName = `resource-${idx + 1}-${r + 1}.${extGuess || 'bin'}`;
          const assetPath = col.uniqueAssetPath('assets', fileName);
          col.assets.push({
            path: assetPath,
            data: b64,
            encoding: 'base64',
            mime: mimeFor(extGuess) === 'application/octet-stream' && mime ? mime : mime || mimeFor(extGuess),
            size: Math.floor((b64.length * 3) / 4),
          });
          if (mime.startsWith('image/')) {
            md += `\n\n![${fileName}](${assetPath})`;
          }
        }

        const tags = [...block.matchAll(/<tag\b[^>]*>([\s\S]*?)<\/tag>/gi)]
          .map((m) => decodeEntities((m[1] ?? '').trim()))
          .filter(Boolean);
        const created = enexDateToIso(tagText(block, 'created') ?? '');
        const updated = enexDateToIso(tagText(block, 'updated') ?? '');
        const id = stableId('enex', `${path}#${idx}#${title}`);
        const blocks = ensureBlocks(parseMarkdown(md), id);
        const page: Page = {
          id,
          title,
          tags,
          blocks,
          ...(created ? { created } : {}),
          ...(updated ? { edited: updated } : {}),
          fileName: col.uniquePageName(title),
          properties: { source: `enex:${base}` },
        };
        col.addPage(page);
        imported += 1;
      } catch (e) {
        col.warn(tr("Не удалось разобрать заметку ENEX: {0}", e instanceof Error ? e.message : String(e)), path);
        col.skipped += 1;
      }
    }
    if (imported === 0) col.warn(tr("Ни одна заметка ENEX не импортирована"), path);
  }
  return col.result();
}

// ——— 5. Samsung Notes (text/markdown эвристика) ———

function normalizeLooseDate(raw: string): string | undefined {
  const value = (raw ?? '').trim();
  if (!value) return undefined;
  // YYYY.MM.DD HH:mm
  const dotted = /^(\d{4})[.](\d{1,2})[.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (dotted) {
    const [, y, mo, d, h, mi, s] = dotted;
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h ?? '0').padStart(2, '0')}:${mi ?? '00'}:${s ?? '00'}.000Z`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? undefined : iso;
  }
  // DD.MM.YYYY HH:mm
  const ru = /^(\d{1,2})[.](\d{1,2})[.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (ru) {
    const [, d, mo, y, h, mi, s] = ru;
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h ?? '0').padStart(2, '0')}:${mi ?? '00'}:${s ?? '00'}.000Z`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? undefined : iso;
  }
  // DD/MM/YYYY
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(value);
  if (slash) {
    const [, d, mo, y, h, mi] = slash;
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h ?? '0').padStart(2, '0')}:${mi ?? '00'}:00.000Z`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? undefined : iso;
  }
  // ISO / DD.MM.YYYY — через общий парсер таймлайна не тянем зависимость, проверяем Date.
  const isoGuess = value.replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}/.test(isoGuess)) {
    const dt = new Date(/Z$|[+-]\d{2}:?\d{2}$/.test(isoGuess) ? isoGuess : `${isoGuess}Z`);
    return Number.isNaN(dt.getTime()) ? undefined : dt.toISOString();
  }
  return undefined;
}

function parseMetadataHeader(text: string): {
  meta: Record<string, string>;
  body: string;
} {
  const lines = text.split(/\r?\n/);
  const meta: Record<string, string> = {};
  // YAML frontmatter (--- ... ---), встречается в markdown-заметках.
  if ((lines[0] ?? '').trim() === '---') {
    const end = lines.findIndex((l, idx) => idx > 0 && l.trim() === '---');
    if (end > 0) {
      for (let j = 1; j < end; j++) {
        const fm = /^\s*([^:#]+?)\s*:\s*(.*)$/.exec(lines[j] ?? '');
        if (!fm) continue;
        const key = (fm[1] ?? '').trim().toLowerCase();
        const rawVal = (fm[2] ?? '').trim().replace(/^["']|["']$/g, '');
        if (key && rawVal) meta[key] = rawVal;
      }
      return { meta, body: lines.slice(end + 1).join('\n') };
    }
  }
  let i = 0;
  for (; i < lines.length && i < 10; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      if (Object.keys(meta).length) {
        i += 1;
        break;
      }
      continue;
    }
    const m = /^\s*(Title|Заголовок|Created|Дата|Date|Updated|Изменено|Tags|Теги|Author|Автор)\s*:\s*(.*)$/i.exec(line);
    if (!m) break;
    const key = (m[1] ?? '').toLowerCase();
    const val = (m[2] ?? '').trim();
    if (val) meta[key] = val;
  }
  const body = i >= lines.length ? '' : lines.slice(i).join('\n');
  return { meta, body };
}

/**
 * Импорт Samsung Notes (экспорт в текст/markdown): заголовок, дата, теги
 * берутся из ведущих строк `Title:`, `Created:`/`Date:`, `Tags:`, автор — из
 * `Author:`; если метаданных нет, заголовок берётся из имени файла, а дата —
 * из шаблона `_YYYYMMDD_HHmmss` в имени.
 */
export function importSamsungNotes(files: ImportFile[]): ImportResult {
  const col = new Collector();
  const list = files ?? [];
  col.files = list.length;

  for (const file of list) {
    const path = normalizePath(file?.path ?? '');
    if (!path || isHiddenPath(path)) {
      col.skipped += 1;
      continue;
    }
    const { base, ext, stem } = splitPath(path);
    if (!TEXT_EXTS.has(ext) && !MARKDOWN_EXTS.has(ext)) {
      try {
        col.addAsset(col.uniqueAssetPath('assets', base), file.content, ext);
      } catch (e) {
        col.warn(tr("Не удалось прочитать вложение: {0}", e instanceof Error ? e.message : String(e)), path);
        col.skipped += 1;
      }
      continue;
    }
    const raw = stripBom(decodeText(file.content));
    if (!raw.trim()) {
      col.warn(tr("Пустая заметка пропущена"), path);
      col.skipped += 1;
      continue;
    }
    try {
      // Markdown с frontmatter (например, заметка в формате itsnotes) — разбираем целиком.
      if (/^---[ \t]*\r?\n/.test(raw)) {
        const parsed = parsePage(raw, stableId('samsung', path));
        if (parsed.title === tr("Без названия")) parsed.title = titleFromStem(stem);
        parsed.fileName = col.uniquePageName(parsed.title);
        col.addPage(parsed);
        continue;
      }
      const { meta, body } = parseMetadataHeader(raw);
      const content = body.trim() ? body : raw;
      const metaTitle = meta.title || meta[tr("заголовок")];
      let title = (metaTitle ?? '').trim();
      if (!title) {
        title = stem
          .replace(/[_ -]*\d{8}[_ -]\d{4,6}$/, '')
          .replace(/[_ -]+$/, '')
          .trim();
      }
      if (!title) title = tr("Без названия");

      const createdRaw =
        meta.created ?? meta[tr("дата")] ?? meta.date ?? meta.updated ?? meta[tr("изменено")] ?? '';
      let created = normalizeLooseDate(createdRaw);
      if (!created) {
        const m = /(\d{4})(\d{2})(\d{2})[_ -](\d{2})(\d{2})(\d{2})/.exec(stem);
        if (m) {
          const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
          if (!Number.isNaN(new Date(iso).getTime())) created = iso;
        }
      }
      const tagsRaw = meta.tags ?? meta[tr("теги")] ?? '';
      const tags = tagsRaw
        .split(/[,;#]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const author = (meta.author ?? meta[tr("автор")] ?? '').trim();
      const id = stableId('samsung', path);
      const blocks = ensureBlocks(parseMarkdown(content), id);
      const page: Page = {
        id,
        title,
        tags,
        blocks,
        ...(created ? { created } : {}),
        fileName: col.uniquePageName(title),
        ...(author ? { properties: { author } } : {}),
      };
      col.addPage(page);
    } catch (e) {
      col.warn(tr("Не удалось разобрать заметку Samsung Notes: {0}", e instanceof Error ? e.message : String(e)), path);
      col.skipped += 1;
    }
  }
  return col.result();
}

// ——— Единый интерфейс ———

/** Импортирует набор файлов выбранным парсером. */
export function importFiles(
  files: ImportFile[],
  format: ImportFormat,
  opts: MarkdownFolderOptions = {},
): ImportResult {
  switch (format) {
    case 'obsidian':
      return importObsidianVault(files);
    case 'notion':
      return importNotionExport(files);
    case 'enex':
      return importEnex(files);
    case 'samsung':
      return importSamsungNotes(files);
    case 'markdown':
    default:
      return importMarkdownFolder(files, opts);
  }
}

/** Определяет формат импорта по составу файлов (эвристика, без сети). */
export function detectImportFormat(files: ImportFile[]): ImportFormat {
  const list = files ?? [];
  const has = (pred: (path: string, ext: string) => boolean): boolean =>
    list.some((f) => {
      const p = normalizePath(f?.path ?? '');
      return pred(p, splitPath(p).ext);
    });
  if (has((_p, ext) => ext === 'enex')) return 'enex';
  if (has((p) => p.includes('.obsidian/') || p.startsWith('.obsidian/'))) return 'obsidian';
  if (has((p, ext) => ext === 'csv' || /[\s_-][0-9a-f]{32}\.md$/i.test(p))) return 'notion';
  if (has((p, ext) => (ext === 'txt' || ext === 'md') && /\bTitle\s*:/i.test(decodeTextSafe(list, p)))) {
    return 'samsung';
  }
  return 'markdown';
}

function decodeTextSafe(list: ImportFile[], path: string): string {
  const f = list.find((x) => normalizePath(x?.path ?? '') === path);
  if (!f) return '';
  try {
    return decodeText(f.content).slice(0, 400);
  } catch {
    return '';
  }
}
