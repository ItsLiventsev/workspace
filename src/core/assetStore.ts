import { tr } from './i18n';
import type { Block, Page } from './types';

/**
 * P1-01: ассеты на диске вместо data URL.
 *
 * Модуль разбирает data URL, детерминированно раскладывает байты в `assets/<hash>.<ext>`
 * и подменяет ссылки в страницах/блоках. Файловые операции и хэширование инжектируются,
 * поэтому в тестах и в разных оболочках (Electron / web) используется один и тот же код.
 */

/** Разобранный data URL. */
export interface ParsedDataUrl {
  /** MIME-тип без параметров, в нижнем регистре (например, `image/png`). */
  mime: string;
  /** Декодированные байты полезной нагрузки. */
  bytes: Uint8Array;
  /** Исходная base64-строка без префикса или null, если нагрузка не была base64. */
  base64: string | null;
}

/** Допустимые типы ассетов: изображения, PDF, аудио и видео. */
const SAFE_MIME_RE = /^(?:image\/[a-z0-9.+-]+|application\/pdf|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)$/;

/** Допустимые хэши в имени файла (hex, base64url и т. п.). */
const HASH_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Расширение по MIME-типу для самых частых форматов. */
const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/x-icon': 'ico',
  'image/tiff': 'tiff',
  'application/pdf': 'pdf',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webaudio',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogv',
  'video/quicktime': 'mov',
};

/** Лимит одного ассета по умолчанию — 10 МиБ. */
export const DEFAULT_MAX_ASSET_BYTES = 10 * 1024 * 1024;

/** Лимит числа уникальных ассетов за один проход. */
export const DEFAULT_MAX_ASSETS = 500;

function encoder(): TextEncoder {
  return new TextEncoder();
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Нормализует MIME: отбрасывает параметры (`;charset=…`) и приводит к нижнему регистру. */
function normalizeMime(mime: string): string {
  return (mime ?? '').split(';')[0].trim().toLowerCase();
}

/** Разрешён ли MIME для хранения как ассет. */
export function isSafeAssetMime(mime: string): boolean {
  return SAFE_MIME_RE.test(normalizeMime(mime));
}

/**
 * Разбирает data URL: MIME, байты и (если есть) исходную base64-строку.
 * Бросает ошибку на не-data-URL, отсутствие запятой и битую base64/проценты.
 */
export function parseDataUrl(dataUrl: string): ParsedDataUrl {
  const raw = (dataUrl ?? '').trim();
  if (!/^data:/i.test(raw)) throw new Error(tr("Это не data URL"));
  const comma = raw.indexOf(',');
  if (comma < 0) throw new Error(tr("Повреждённый data URL: нет запятой"));
  const meta = raw.slice(5, comma);
  const body = raw.slice(comma + 1);

  const parts = meta.split(';').map((p) => p.trim());
  const isB64 = parts.length > 1 && parts[parts.length - 1].toLowerCase() === 'base64';
  if (isB64) parts.pop();
  const mime = parts[0] && parts[0].includes('/') ? parts[0].toLowerCase() : 'text/plain';

  if (isB64) {
    const clean = body.replace(/\s+/g, '');
    if (clean && !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
      throw new Error(tr("Повреждённый data URL: неверная base64"));
    }
    let bytes: Uint8Array;
    try {
      bytes = b64ToBytes(clean);
    } catch {
      throw new Error(tr("Повреждённый data URL: неверная base64"));
    }
    return { mime, bytes, base64: clean };
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(body);
  } catch {
    throw new Error(tr("Повреждённый data URL: неверная кодировка"));
  }
  return { mime, bytes: encoder().encode(decoded), base64: null };
}

/**
 * Расширение файла по MIME-типу (без точки, в нижнем регистре).
 * Для недопустимых MIME бросает ошибку — так ассет не попадёт на диск «как попало».
 */
export function normalizeAssetExt(mime: string): string {
  const m = normalizeMime(mime);
  if (!SAFE_MIME_RE.test(m)) throw new Error(tr("Недопустимый тип ассета: {0}", mime || 'пусто'));
  const known = MIME_EXT[m];
  if (known) return known;
  const sub = m
    .slice(m.indexOf('/') + 1)
    .replace(/\+.*$/, '')
    .replace(/^x-/, '')
    .replace(/^vnd\./, '');
  const ext = sub.replace(/[^a-z0-9]/g, '').slice(0, 10);
  return ext || 'bin';
}

/** Путь ассета в vault: `assets/<hash>.<ext>`. */
export function assetFileName(hash: string, ext: string): string {
  const h = (hash ?? '').trim();
  if (!HASH_RE.test(h)) throw new Error(tr("Некорректный хэш ассета"));
  const e = (ext ?? '')
    .trim()
    .replace(/^\.+/, '')
    .toLowerCase();
  if (!/^[a-z0-9]{1,10}$/.test(e)) throw new Error(tr("Некорректное расширение ассета"));
  return `assets/${h}.${e}`;
}

function normalizeAssetPath(fileName: string): string {
  const p = (fileName ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.includes('..') || /^data:/i.test(p) || /[\r\n)\]>]/.test(p)) {
    throw new Error(tr("Некорректный путь ассета"));
  }
  return p;
}

/** Wiki-встраивание ассета: `![[assets/<hash>.<ext>]]`. */
export function assetRef(fileName: string): string {
  return `![[${normalizeAssetPath(fileName)}]]`;
}

/** Markdown-ссылка на изображение: `![alt](assets/<hash>.<ext>)`. */
export function assetMarkdownRef(fileName: string, alt = ''): string {
  const safeAlt = (alt ?? '').replace(/[\[\]\r\n]/g, ' ').trim();
  return `![${safeAlt}](${normalizeAssetPath(fileName)})`;
}

/** SHA-256 байтов в hex — хэш по умолчанию для имён ассетов. */
export async function hashBytes(bytes: Uint8Array): Promise<string> {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || !c.subtle) throw new Error(tr("WebCrypto недоступен"));
  const digest = await c.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Параметры извлечения ассетов. Файловая запись и хэш инжектируются. */
export interface ExtractAssetOptions {
  /** Записать файл ассета по относительному пути `assets/...`. */
  writeFile: (fileName: string, bytes: Uint8Array) => Promise<void> | void;
  /** Хэш байтов (по умолчанию SHA-256 hex через WebCrypto). */
  hash?: (bytes: Uint8Array) => Promise<string> | string;
  /** Максимальный размер одного ассета в байтах (по умолчанию 10 МиБ). */
  maxBytes?: number;
  /** Максимальное число уникальных ассетов за проход (по умолчанию 500). */
  maxAssets?: number;
  /** Формат ссылки при замене data URL внутри markdown-текста: `![alt](…)` или `![[…]]`. */
  style?: 'embed' | 'wiki';
}

/** Уникальный сохранённый ассет (один на хэш). */
export interface ExtractedAsset {
  hash: string;
  fileName: string;
  mime: string;
  size: number;
  bytes: Uint8Array;
}

export type SkipReason = 'invalid' | 'unsafe-mime' | 'too-large' | 'limit';

/** Пропущенный data URL (остался без замены). */
export interface SkippedAsset {
  reason: SkipReason;
  mime?: string;
  size?: number;
  pageId?: string;
  blockId?: string;
}

/** Отчёт об извлечении вложений. */
export interface ExtractAssetsReport {
  /** Уникальные ассеты (дедупликация по хэшу). */
  assets: ExtractedAsset[];
  /** Обработанные страницы (пусто, если на вход подан массив блоков). */
  pages: Page[];
  /** Обработанные блоки (пусто, если на вход подан массив страниц). */
  blocks: Block[];
  /** Что не удалось сохранить и почему. */
  skipped: SkippedAsset[];
}

interface Ctx {
  pageId?: string;
  blockId?: string;
}

/**
 * Заменяет data URL в страницах или блоках на ссылки `assets/<hash>.<ext>`.
 * Вход не мутирует: возвращаются новые объекты. Одинаковые байты пишутся один раз.
 * Небезопасные MIME, слишком большие и битые data URL остаются как есть и попадают в `skipped`.
 */
export async function extractDataUriAssets(
  input: Page[] | Block[],
  opts: ExtractAssetOptions,
): Promise<ExtractAssetsReport> {
  if (!opts || typeof opts.writeFile !== 'function') {
    throw new Error(tr("Нужна функция записи файла writeFile"));
  }
  const hashFn = opts.hash ?? hashBytes;
  const maxBytes = Number.isFinite(opts.maxBytes) ? Number(opts.maxBytes) : DEFAULT_MAX_ASSET_BYTES;
  const maxAssets = Number.isFinite(opts.maxAssets) ? Math.max(0, Math.floor(Number(opts.maxAssets))) : DEFAULT_MAX_ASSETS;
  const style = opts.style ?? 'embed';

  const list: Array<Page | Block> = Array.isArray(input) ? input : [];
  const first = list[0] as Partial<Page> | undefined;
  const inputIsPages = !!first && Array.isArray(first.blocks);

  const byHash = new Map<string, ExtractedAsset>();
  const assets: ExtractedAsset[] = [];
  const skipped: SkippedAsset[] = [];
  const pagesOut: Page[] = [];
  const blocksOut: Block[] = [];

  const skip = (reason: SkipReason, ctx: Ctx, extra: { mime?: string; size?: number } = {}): void => {
    skipped.push({
      reason,
      ...(extra.mime !== undefined ? { mime: extra.mime } : {}),
      ...(extra.size !== undefined ? { size: extra.size } : {}),
      ...(ctx.pageId !== undefined ? { pageId: ctx.pageId } : {}),
      ...(ctx.blockId !== undefined ? { blockId: ctx.blockId } : {}),
    });
  };

  async function storeDataUrl(dataUrl: string, ctx: Ctx): Promise<string | null> {
    let parsed: ParsedDataUrl;
    try {
      parsed = parseDataUrl(dataUrl);
    } catch {
      skip('invalid', ctx);
      return null;
    }
    const size = parsed.bytes.length;
    if (!isSafeAssetMime(parsed.mime)) {
      skip('unsafe-mime', ctx, { mime: parsed.mime, size });
      return null;
    }
    if (size > maxBytes) {
      skip('too-large', ctx, { mime: parsed.mime, size });
      return null;
    }
    const rawHash = await hashFn(parsed.bytes);
    const hash = String(rawHash ?? '').trim();
    const existing = byHash.get(hash);
    if (existing) return existing.fileName;
    if (assets.length >= maxAssets) {
      skip('limit', ctx, { mime: parsed.mime, size });
      return null;
    }
    const ext = normalizeAssetExt(parsed.mime);
    const fileName = assetFileName(hash, ext);
    await opts.writeFile(fileName, parsed.bytes);
    const asset: ExtractedAsset = { hash, fileName, mime: parsed.mime, size, bytes: parsed.bytes };
    byHash.set(hash, asset);
    assets.push(asset);
    return fileName;
  }

  function imageLink(fileName: string, alt: string): string {
    return style === 'wiki' ? assetRef(fileName) : assetMarkdownRef(fileName, alt);
  }

  async function replaceInline(text: string, ctx: Ctx): Promise<string> {
    // 1) Markdown-картинки с data URL.
    let out = '';
    let last = 0;
    const imgRe = /!\[([^\]]*)\]\((data:[^)\s]+)\)/g;
    for (let m = imgRe.exec(text); m; m = imgRe.exec(text)) {
      out += text.slice(last, m.index);
      const fileName = await storeDataUrl(m[2], ctx);
      out += fileName ? imageLink(fileName, m[1]) : m[0];
      last = m.index + m[0].length;
    }
    out += text.slice(last);

    // 2) PDF-блок в markdown-комментарии: `<!-- itsnotes:pdf data:… -->`.
    let out2 = '';
    let last2 = 0;
    const pdfRe = /(<!--\s*itsnotes:pdf\s+)(data:[^\s]+?)(\s*-->)/g;
    for (let m = pdfRe.exec(out); m; m = pdfRe.exec(out)) {
      out2 += out.slice(last2, m.index);
      const fileName = await storeDataUrl(m[2], ctx);
      out2 += fileName ? `${m[1]}${fileName}${m[3]}` : m[0];
      last2 = m.index + m[0].length;
    }
    out2 += out.slice(last2);
    return out2;
  }

  async function processBlock(block: Block, pageId?: string): Promise<Block> {
    const ctx: Ctx = { ...(pageId !== undefined ? { pageId } : {}), blockId: block.id };
    const next: Block = { ...block };
    if (typeof next.src === 'string' && /^data:/i.test(next.src.trim())) {
      const fileName = await storeDataUrl(next.src.trim(), ctx);
      if (fileName) next.src = fileName;
    }
    if (typeof next.text === 'string' && /data:/i.test(next.text)) {
      next.text = await replaceInline(next.text, ctx);
    }
    return next;
  }

  if (inputIsPages) {
    for (const rawPage of list as Page[]) {
      const blocks: Block[] = [];
      for (const b of rawPage.blocks ?? []) blocks.push(await processBlock(b, rawPage.id));
      pagesOut.push({ ...rawPage, blocks });
    }
  } else {
    for (const b of list as Block[]) blocksOut.push(await processBlock(b));
  }

  return { assets, pages: pagesOut, blocks: blocksOut, skipped };
}

/** Ссылка на ассет в vault: `assets/<hash>.<ext>`. */
export const ASSET_REF_RE = /^assets\/[A-Za-z0-9_-]{1,128}\.[a-z0-9]{1,10}$/i;

/** Похоже ли значение на путь ассета в vault. */
export function isAssetRef(value: unknown): value is string {
  return typeof value === 'string' && ASSET_REF_RE.test(value.trim());
}

/**
 * Подставляет data URL из файлов vault в блоки изображений/PDF/медиа.
 * В блоке остаётся `srcAsset` (что записывается в `.md`), а `src` получает
 * содержимое ассета для отображения. Неизвестные/битые ассеты не ломают страницу.
 */
export function hydrateAssetBlocks(blocks: Block[], files: Record<string, string>): Block[] {
  if (!blocks || blocks.length === 0) return blocks;
  return blocks.map((b) => {
    if (
      b.type !== 'image' &&
      b.type !== 'pdf' &&
      b.type !== 'audio' &&
      b.type !== 'video'
    ) {
      return b;
    }
    const ref = b.srcAsset ?? (isAssetRef(b.src) ? b.src.trim() : '');
    if (!ref) return b;
    const raw = files[ref];
    if (typeof raw === 'string' && /^data:/i.test(raw)) {
      return { ...b, src: raw, srcAsset: ref };
    }
    return { ...b, srcAsset: ref };
  });
}

/**
 * Сохраняет data URL как ассет `assets/<hash>.<ext>` через переданную функцию
 * записи строки (Electron/IndexedDB/localStorage). Возвращает путь ассета или
 * null, если MIME недопустим, файл слишком велик или data URL повреждён.
 */
export async function saveAssetDataUrl(
  dataUrl: string,
  writeFile: (fileName: string, content: string) => Promise<void> | void,
  opts: { maxBytes?: number; hash?: (bytes: Uint8Array) => Promise<string> | string } = {},
): Promise<string | null> {
  if (typeof dataUrl !== 'string' || !/^data:/i.test(dataUrl.trim())) return null;
  try {
    const raw = dataUrl.trim();
    const parsed = parseDataUrl(raw);
    if (!isSafeAssetMime(parsed.mime)) return null;
    const limit = Number.isFinite(opts.maxBytes)
      ? Math.max(0, Number(opts.maxBytes))
      : DEFAULT_MAX_ASSET_BYTES;
    if (parsed.bytes.length > limit) return null;
    const hash = String(await (opts.hash ?? hashBytes)(parsed.bytes)).trim();
    const fileName = assetFileName(hash, normalizeAssetExt(parsed.mime));
    await writeFile(fileName, raw);
    return fileName;
  } catch {
    return null;
  }
}
