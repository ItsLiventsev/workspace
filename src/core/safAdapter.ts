import { tr } from './i18n';
/**
 * P2-18 (core): адаптер Android Storage Access Framework (SAF).
 *
 * Мост к системе (`SafBridge`) внедряется извне — в модуле нет реальных
 * обращений к Android/FS/сети. Адаптер работает только с относительными
 * путями внутри выбранного tree-URI (`content://…/tree/…`), сам собирает
 * document-URI для моста и защищает дерево от выхода за корень:
 * - любые сегменты `..` запрещены (path traversal);
 * - content URI чужого дерева отклоняются с кодом `OUTSIDE_ROOT`;
 * - размеры чтения/записи и глубины обхода ограничены.
 */

// ——— Коды ошибок ———

export type SafErrorCode =
  | 'INVALID_TREE_URI'
  | 'INVALID_PATH'
  | 'OUTSIDE_ROOT'
  | 'NOT_FOUND'
  | 'IS_DIRECTORY'
  | 'NOT_DIRECTORY'
  | 'TOO_LARGE'
  | 'LIMIT_EXCEEDED'
  | 'PERMISSION_DENIED'
  | 'BRIDGE_ERROR'
  | 'INVALID_ARGUMENT';

/** Ошибка адаптера SAF с машиночитаемым кодом. */
export class SafError extends Error {
  readonly code: SafErrorCode;
  readonly path?: string;
  readonly cause?: unknown;

  constructor(
    code: SafErrorCode,
    message: string,
    opts: { path?: string; cause?: unknown } = {},
  ) {
    super(message);
    this.name = 'SafError';
    this.code = code;
    this.path = opts.path;
    this.cause = opts.cause;
    // Прототип восстанавливаем вручную: нужно для instanceof после транспиляции.
    Object.setPrototypeOf(this, SafError.prototype);
  }
}

// ——— Типы моста и результатов ———

/** Запись каталога, которую возвращает мост. */
export interface SafBridgeEntry {
  name: string;
  /** URI элемента; если не задан — адаптер строит его из имени. */
  uri?: string;
  isDir: boolean;
  size?: number;
  mtimeMs?: number;
  mime?: string;
}

/** Метаданные элемента по версии моста. */
export interface SafBridgeStat {
  isDir: boolean;
  size?: number;
  mtimeMs?: number;
  mime?: string;
}

/**
 * Минимальный мост к Android SAF (или к его эмулятору в тестах).
 * Все методы получают готовый `content://` URI от адаптера.
 */
export interface SafBridge {
  list(uri: string): Promise<SafBridgeEntry[]>;
  read(uri: string): Promise<string>;
  write(uri: string, data: string): Promise<void>;
  mkdir(uri: string): Promise<void>;
  delete(uri: string): Promise<void>;
  /** `null`/`undefined` — элемент не найден. */
  stat(uri: string): Promise<SafBridgeStat | null | undefined>;
}

/** Элемент каталога в ответе адаптера (путь относительный, через «/»). */
export interface SafDirEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtimeMs?: number;
  mime?: string;
}

/** Запись снимка дерева (манифеста). */
export interface SafManifestEntry {
  path: string;
  isDir: boolean;
  size: number;
  mtimeMs?: number;
  mime?: string;
}

export interface SafManifestStats {
  entries: number;
  files: number;
  dirs: number;
  totalSize: number;
}

/** Детерминированный снимок дерева SAF. */
export interface SafManifest {
  version: 1;
  treeUri?: string;
  takenAt?: number;
  stats: SafManifestStats;
  entries: SafManifestEntry[];
  /** Стабильный хэш содержимого снимка (не зависит от порядка входа). */
  hash: string;
}

export interface SafManifestOptions {
  treeUri?: string;
  takenAt?: number;
}

export interface SafWalkOptions {
  /** Максимальная глубина вложенности (потомки корня — глубина 1). */
  maxDepth?: number;
  /** Максимум записей (файлов и папок). */
  maxEntries?: number;
  /** Включать папки в результат (по умолчанию true). */
  includeDirs?: boolean;
  /** Фильтр записей результата (обход при этом не прекращается). */
  filter?: (entry: SafManifestEntry) => boolean;
}

export interface SafAdapterOptions {
  /** Корневой tree-URI, выданный пользователем в диалоге SAF. */
  treeUri: string;
  /** Максимальный размер файла для readText/writeText (байт UTF-8). По умолчанию 5 МиБ. */
  maxFileSize?: number;
  /** Максимальная глубина walk по умолчанию (16). */
  maxDepth?: number;
  /** Максимум записей walk по умолчанию (10 000). */
  maxEntries?: number;
}

export interface SafAdapter {
  readonly treeUri: string;
  readonly rootUri: string;
  readonly maxFileSize: number;
  /** Преобразует относительный путь (или URI этого дерева) в document-URI. */
  resolve(path?: string): string;
  listDir(path?: string): Promise<SafDirEntry[]>;
  readText(path: string, opts?: { maxSize?: number }): Promise<string>;
  writeText(path: string, text: string, opts?: { ensureParents?: boolean }): Promise<void>;
  delete(path: string, opts?: { recursive?: boolean }): Promise<boolean>;
  ensureDir(path?: string): Promise<void>;
  walk(path?: string, opts?: SafWalkOptions): Promise<SafManifestEntry[]>;
  snapshot(path?: string, opts?: { takenAt?: number }): Promise<SafManifest>;
}

export const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024;
export const DEFAULT_MAX_DEPTH = 16;
export const DEFAULT_MAX_ENTRIES = 10_000;

// ——— Чистые хелперы URI и путей ———

const CONTENT_URI_RE = /^content:\/\/[A-Za-z0-9._-]+(?:\/[^\s\u0000-\u001f\u007f]*)?$/i;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const MAX_SEGMENT_LENGTH = 255;
const MAX_PATH_LENGTH = 4096;

/** Проверяет синтаксисcontent URI (`content://authority[/path]`). */
export function isContentUri(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!value || value.length > MAX_PATH_LENGTH) return false;
  return CONTENT_URI_RE.test(value);
}

interface TreeTarget {
  authority: string;
  treeId: string;
}

function decodePart(part: string | undefined): string | null {
  if (typeof part !== 'string' || part === '') return null;
  try {
    const decoded = decodeURIComponent(part);
    if (!decoded || CONTROL_RE.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function parseTreeUri(uri: string): TreeTarget | null {
  if (!isContentUri(uri)) return null;
  const clean = uri.split(/[?#]/)[0] ?? '';
  const m = /^content:\/\/([^/]+)\/(.*)$/i.exec(clean);
  if (!m) return null;
  const authority = m[1] ?? '';
  const segments = (m[2] ?? '').split('/');
  if (segments[0] !== 'tree') return null;
  const treeId = decodePart(segments[1]);
  if (!treeId) return null;
  if (segments.length > 2) {
    // Допускаем `…/tree/<id>/document/<id>` только если документ внутри дерева.
    if (segments[2] !== 'document' || !segments[3]) return null;
    const docId = decodePart(segments[3]);
    if (!docId) return null;
    if (docId !== treeId && !docId.startsWith(`${treeId}/`)) return null;
  }
  return { authority, treeId };
}

function parseDocumentUri(uri: string): { authority: string; docId: string } | null {
  if (!isContentUri(uri)) return null;
  const clean = uri.split(/[?#]/)[0] ?? '';
  const m = /^content:\/\/([^/]+)\/(.*)$/i.exec(clean);
  if (!m) return null;
  const authority = m[1] ?? '';
  const segments = (m[2] ?? '').split('/');
  if (segments[0] === 'tree' && segments[1]) {
    if (segments[2] === 'document' && segments[3]) {
      const docId = decodePart(segments[3]);
      return docId ? { authority, docId } : null;
    }
    if (segments.length === 2) {
      const docId = decodePart(segments[1]);
      return docId ? { authority, docId } : null;
    }
    return null;
  }
  if (segments[0] === 'document' && segments[1]) {
    const docId = decodePart(segments[1]);
    return docId ? { authority, docId } : null;
  }
  return null;
}

/**
 * Нормализует относительный путь внутри дерева SAF.
 * Возвращает `''` для корня, `null` — для недопустимого пути:
 * сегменты `..`, управляющие символы, слишком длинные сегменты.
 * Обратные слеши трактуются как разделители (чтобы `..\x` не проскочил).
 */
export function normalizeSafPath(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  if (input.length > MAX_PATH_LENGTH) return null;
  const raw = input.trim();
  if (!raw) return '';
  if (CONTROL_RE.test(raw)) return null;
  const unified = raw.replace(/\\/g, '/');
  const parts: string[] = [];
  for (const seg of unified.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return null;
    if (seg.length > MAX_SEGMENT_LENGTH) return null;
    parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Безопасно соединяет базовый путь и сегменты.
 * Бросает `SafError('INVALID_PATH')`, если базовый путь недопустим или
 * сегмент содержит разделитель, `..`, управляющие символы.
 */
export function joinSafPath(
  base: string,
  ...segments: Array<string | null | undefined>
): string {
  const normBase = normalizeSafPath(base ?? '');
  if (normBase === null) {
    throw new SafError('INVALID_PATH', tr("Некорректный базовый путь: {0}", String(base)), {
      path: String(base),
    });
  }
  const parts = normBase ? normBase.split('/') : [];
  for (const segment of segments) {
    if (segment === null || segment === undefined || segment === '') continue;
    if (typeof segment !== 'string') {
      throw new SafError('INVALID_PATH', tr("Сегмент пути должен быть строкой"));
    }
    if (segment === '.') continue;
    if (segment === '..') {
      throw new SafError('INVALID_PATH', tr("Переход по «..» запрещён"), { path: segment });
    }
    if (/[\\/\u0000-\u001f\u007f]/.test(segment)) {
      throw new SafError('INVALID_PATH', tr("Сегмент содержит недопустимый символ: {0}", segment), {
        path: segment,
      });
    }
    if (!segment.trim() || segment.length > MAX_SEGMENT_LENGTH) {
      throw new SafError('INVALID_PATH', tr("Недопустимое имя сегмента: «{0}»", segment), {
        path: segment,
      });
    }
    parts.push(segment);
  }
  return parts.join('/');
}

/**
 * Превращает content URI (в пределах выбранного дерева) или относительный
 * путь в нормализованный относительный путь. `''` — корень дерева,
 * `null` — URI вне дерева или некорректный путь.
 */
export function toRelativeSafPath(value: unknown, treeUri: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return '';
  if (/^content:\/\//i.test(raw)) {
    if (!isContentUri(raw)) return null;
    if (typeof treeUri !== 'string') return null;
    const tree = parseTreeUri(treeUri);
    if (!tree) return null;
    const parsed = parseDocumentUri(raw);
    if (!parsed || parsed.authority !== tree.authority) return null;
    const { docId } = parsed;
    if (docId === tree.treeId) return '';
    const prefix = `${tree.treeId}/`;
    if (!docId.startsWith(prefix)) return null;
    return normalizeSafPath(docId.slice(prefix.length));
  }
  return normalizeSafPath(raw);
}

// ——— MIME ———

const MIME_TO_EXT: Record<string, string> = {
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/x-markdown': 'md',
  'text/html': 'html',
  'text/css': 'css',
  'text/csv': 'csv',
  'text/xml': 'xml',
  'text/javascript': 'js',
  'text/yaml': 'yaml',
  'application/json': 'json',
  'application/ld+json': 'json',
  'application/xml': 'xml',
  'application/javascript': 'js',
  'application/x-javascript': 'js',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/gzip': 'gz',
  'application/x-tar': 'tar',
  'application/x-yaml': 'yaml',
  'application/toml': 'toml',
  'application/sql': 'sql',
  'application/rtf': 'rtf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

const TEXT_MIME_EXACT = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/xhtml+xml',
  'application/javascript',
  'application/ecmascript',
  'application/x-javascript',
  'application/x-www-form-urlencoded',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/sql',
  'application/graphql',
  'application/rtf',
  'image/svg+xml',
]);

function normalizeMime(mime: unknown): string {
  if (typeof mime !== 'string') return '';
  return mime.split(';')[0]?.trim().toLowerCase() ?? '';
}

/** Расширение (без точки) по MIME-типу; `''` — неизвестный тип. */
export function mimeToExt(mime: unknown): string {
  const base = normalizeMime(mime);
  if (!base) return '';
  const mapped = MIME_TO_EXT[base];
  if (mapped) return mapped;
  if (base.endsWith('+json')) return 'json';
  if (base.endsWith('+xml')) return 'xml';
  return '';
}

/**
 * true — бинарный (или неизвестный/пустой) MIME-тип.
 * Текстовыми считаются `text/*`, `+json`, `+xml` и известные текстовые
 * application-типы.
 */
export function isBinaryMime(mime: unknown): boolean {
  const base = normalizeMime(mime);
  if (!base) return true;
  if (base.startsWith('text/')) return false;
  if (base.endsWith('+json') || base.endsWith('+xml')) return false;
  if (TEXT_MIME_EXACT.has(base)) return false;
  return true;
}

// ——— Стабильный хэш и манифест ———

function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function stableHash(text: string): string {
  const a = fnv1a(text, 0x811c9dc5).toString(16).padStart(8, '0');
  const b = fnv1a(text, 0x9e3779b9).toString(16).padStart(8, '0');
  return `${a}${b}`;
}

function comparePath(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function safeSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function normalizeManifestEntry(raw: SafManifestEntry): SafManifestEntry | null {
  const path = normalizeSafPath(raw?.path ?? '');
  if (path === null || path === '') return null;
  const entry: SafManifestEntry = {
    path,
    isDir: raw.isDir === true,
    size: safeSize(raw.size),
  };
  if (typeof raw.mtimeMs === 'number' && Number.isFinite(raw.mtimeMs)) {
    entry.mtimeMs = raw.mtimeMs;
  }
  if (typeof raw.mime === 'string' && raw.mime.trim()) {
    entry.mime = raw.mime.trim().toLowerCase();
  }
  return entry;
}

/**
 * Чистый конструктор манифеста снимка: нормализует и сортирует записи,
 * считает статистику и стабильный хэш (не зависит от порядка входа).
 */
export function buildSafManifest(
  entries: readonly SafManifestEntry[],
  opts: SafManifestOptions = {},
): SafManifest {
  const byPath = new Map<string, SafManifestEntry>();
  for (const raw of entries ?? []) {
    if (!raw || typeof raw !== 'object') continue;
    const norm = normalizeManifestEntry(raw);
    if (norm) byPath.set(norm.path, norm);
  }
  const sorted = [...byPath.values()].sort((a, b) => comparePath(a.path, b.path));
  let files = 0;
  let dirs = 0;
  let totalSize = 0;
  for (const e of sorted) {
    if (e.isDir) dirs += 1;
    else {
      files += 1;
      totalSize += e.size;
    }
  }
  const hashInput = sorted
    .map((e) => `${e.path}\t${e.isDir ? 'd' : 'f'}\t${e.size}\t${e.mtimeMs ?? ''}\t${e.mime ?? ''}`)
    .join('\n');
  const manifest: SafManifest = {
    version: 1,
    stats: { entries: sorted.length, files, dirs, totalSize },
    entries: sorted,
    hash: stableHash(hashInput),
  };
  if (typeof opts.treeUri === 'string' && opts.treeUri) manifest.treeUri = opts.treeUri;
  if (typeof opts.takenAt === 'number' && Number.isFinite(opts.takenAt)) {
    manifest.takenAt = opts.takenAt;
  }
  return manifest;
}

// ——— Адаптер ———

function validatePositiveInt(value: unknown, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new SafError('INVALID_ARGUMENT', tr("{0} должен быть неотрицательным числом", name));
  }
  return Math.floor(value);
}

function utf8Length(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  // Запасной подсчёт без TextEncoder (старые окружения).
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i) ?? 0;
    if (code > 0xffff) i += 1;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function bridgeErrorToSaf(error: unknown, op: string, uri: string, path?: string): SafError {
  if (error instanceof SafError) return error;
  const obj = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = typeof obj.code === 'string' ? obj.code.toUpperCase() : '';
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'ENOENT' || code === 'NOT_FOUND' || code === 'NOTFOUND') {
    return new SafError('NOT_FOUND', tr("Элемент не найден: {0}", path ?? uri), { path, cause: error });
  }
  if (code === 'EISDIR' || code === 'IS_DIRECTORY') {
    return new SafError('IS_DIRECTORY', tr("Ожидался файл, получена папка: {0}", path ?? uri), {
      path,
      cause: error,
    });
  }
  if (code === 'ENOTDIR' || code === 'NOT_DIRECTORY') {
    return new SafError('NOT_DIRECTORY', tr("Ожидалась папка: {0}", path ?? uri), {
      path,
      cause: error,
    });
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'PERMISSION_DENIED' || code === 'SECURITY') {
    return new SafError('PERMISSION_DENIED', tr("Нет доступа ({0}): {1}", op, path ?? uri), {
      path,
      cause: error,
    });
  }
  return new SafError('BRIDGE_ERROR', tr("Ошибка моста SAF ({0}): {1}", op, message), {
    path,
    cause: error,
  });
}

function parentOf(rel: string): string {
  const idx = rel.lastIndexOf('/');
  return idx > 0 ? rel.slice(0, idx) : '';
}

function validEntryName(name: unknown): name is string {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return false;
  if (name.length > MAX_SEGMENT_LENGTH) return false;
  if (/[\\/\u0000-\u001f\u007f]/.test(name)) return false;
  return true;
}

/**
 * Создаёт безопасный адаптер над внедрённым мостом SAF.
 * Все пути API — относительные внутри `options.treeUri`.
 */
export function createSafAdapter(bridge: SafBridge, options: SafAdapterOptions): SafAdapter {
  if (!bridge || typeof bridge !== 'object') {
    throw new SafError('INVALID_ARGUMENT', tr("Не передан мост SAF"));
  }
  for (const fn of ['list', 'read', 'write', 'mkdir', 'delete', 'stat'] as const) {
    if (typeof (bridge as unknown as Record<string, unknown>)[fn] !== 'function') {
      throw new SafError('INVALID_ARGUMENT', tr("Мост SAF не реализует метод {0}", fn));
    }
  }
  if (!options || typeof options !== 'object') {
    throw new SafError('INVALID_ARGUMENT', tr("Не переданы параметры адаптера SAF"));
  }
  const treeUri = options.treeUri;
  if (typeof treeUri !== 'string') {
    throw new SafError('INVALID_TREE_URI', tr("Не передан tree-URI выбранного дерева"));
  }
  const target = parseTreeUri(treeUri);
  if (!target) {
    throw new SafError('INVALID_TREE_URI', tr("Некорректный tree-URI: {0}", treeUri));
  }
  const tree = target;
  const treeNormalized = treeUri.trim();
  const maxFileSize = validatePositiveInt(
    options.maxFileSize,
    DEFAULT_MAX_FILE_SIZE,
    'maxFileSize',
  );
  const defaultMaxDepth = validatePositiveInt(options.maxDepth, DEFAULT_MAX_DEPTH, 'maxDepth');
  const defaultMaxEntries = validatePositiveInt(
    options.maxEntries,
    DEFAULT_MAX_ENTRIES,
    'maxEntries',
  );
  const rootUri = `content://${tree.authority}/tree/${encodeURIComponent(tree.treeId)}/document/${encodeURIComponent(tree.treeId)}`;

  function docUri(rel: string): string {
    const docId = rel ? `${tree.treeId}/${rel}` : tree.treeId;
    return `content://${tree.authority}/tree/${encodeURIComponent(tree.treeId)}/document/${encodeURIComponent(docId)}`;
  }

  function resolveInput(input: unknown): string {
    if (input === undefined || input === null || input === '') return '';
    if (typeof input !== 'string') {
      throw new SafError('INVALID_PATH', tr("Путь должен быть строкой"));
    }
    const trimmed = input.trim();
    if (!trimmed) return '';
    if (/^content:\/\//i.test(trimmed)) {
      if (!isContentUri(trimmed)) {
        throw new SafError('INVALID_PATH', tr("Некорректный content URI: {0}", trimmed), {
          path: trimmed,
        });
      }
      const rel = toRelativeSafPath(trimmed, treeNormalized);
      if (rel === null) {
        throw new SafError('OUTSIDE_ROOT', tr("URI вне выбранного дерева: {0}", trimmed), {
          path: trimmed,
        });
      }
      return rel;
    }
    const norm = normalizeSafPath(trimmed);
    if (norm === null) {
      throw new SafError('INVALID_PATH', tr("Некорректный путь: {0}", input), { path: input });
    }
    return norm;
  }

  async function callBridge<T>(
    op: string,
    uri: string,
    path: string | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw bridgeErrorToSaf(error, op, uri, path);
    }
  }

  async function statAt(rel: string): Promise<SafBridgeStat | null> {
    const uri = docUri(rel);
    const st = await callBridge('stat', uri, rel, () => bridge.stat(uri));
    if (st === null || st === undefined) return null;
    if (typeof st !== 'object') {
      throw new SafError('BRIDGE_ERROR', tr("stat вернул некорректный результат: {0}", rel), {
        path: rel,
      });
    }
    const out: SafBridgeStat = { isDir: st.isDir === true, size: safeSize(st.size) };
    if (typeof st.mtimeMs === 'number' && Number.isFinite(st.mtimeMs)) out.mtimeMs = st.mtimeMs;
    if (typeof st.mime === 'string' && st.mime.trim()) out.mime = st.mime.trim().toLowerCase();
    return out;
  }

  async function listInternal(rel: string): Promise<SafDirEntry[]> {
    const uri = docUri(rel);
    const st = await statAt(rel);
    if (!st) {
      throw new SafError('NOT_FOUND', tr("Каталог не найден: {0}", rel || '/'), { path: rel });
    }
    if (!st.isDir) {
      throw new SafError('NOT_DIRECTORY', tr("Не папка: {0}", rel || '/'), { path: rel });
    }
    const raw = await callBridge('list', uri, rel, () => bridge.list(uri));
    if (!Array.isArray(raw)) {
      throw new SafError('BRIDGE_ERROR', tr("list вернул некорректный результат: {0}", rel || '/'), {
        path: rel,
      });
    }
    const seen = new Set<string>();
    const result: SafDirEntry[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      if (!validEntryName(item.name)) continue;
      if (seen.has(item.name)) continue;
      seen.add(item.name);
      const path = joinSafPath(rel, item.name);
      const entry: SafDirEntry = {
        name: item.name,
        path,
        isDir: item.isDir === true,
        size: safeSize(item.size),
      };
      if (typeof item.mtimeMs === 'number' && Number.isFinite(item.mtimeMs)) {
        entry.mtimeMs = item.mtimeMs;
      }
      if (typeof item.mime === 'string' && item.mime.trim()) {
        entry.mime = item.mime.trim().toLowerCase();
      }
      result.push(entry);
    }
    result.sort((a, b) => comparePath(a.path, b.path));
    return result;
  }

  async function ensureDirInternal(rel: string): Promise<void> {
    if (!rel) return;
    const parts = rel.split('/');
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const st = await statAt(current);
      if (st) {
        if (!st.isDir) {
          throw new SafError('NOT_DIRECTORY', tr("Не папка: {0}", current), { path: current });
        }
        continue;
      }
      const uri = docUri(current);
      await callBridge('mkdir', uri, current, () => bridge.mkdir(uri));
    }
  }

  async function deleteTree(rel: string, depth: number, maxDepth: number): Promise<void> {
    if (depth > maxDepth) {
      throw new SafError('LIMIT_EXCEEDED', tr("Превышена глубина удаления: {0}", rel), { path: rel });
    }
    const children = await listInternal(rel);
    for (const child of children) {
      if (child.isDir) {
        await deleteTree(child.path, depth + 1, maxDepth);
      } else {
        const uri = docUri(child.path);
        await callBridge('delete', uri, child.path, () => bridge.delete(uri));
      }
    }
    const dirUri = docUri(rel);
    await callBridge('delete', dirUri, rel, () => bridge.delete(dirUri));
  }

  const adapter: SafAdapter = {
    treeUri: treeNormalized,
    rootUri,
    maxFileSize,

    resolve(path?: string): string {
      return docUri(resolveInput(path));
    },

    async listDir(path = ''): Promise<SafDirEntry[]> {
      const rel = resolveInput(path);
      return listInternal(rel);
    },

    async readText(path: string, opts: { maxSize?: number } = {}): Promise<string> {
      const rel = resolveInput(path);
      const max =
        opts.maxSize === undefined ? maxFileSize : validatePositiveInt(opts.maxSize, maxFileSize, 'maxSize');
      const uri = docUri(rel);
      const st = await statAt(rel);
      if (!st) {
        throw new SafError('NOT_FOUND', tr("Файл не найден: {0}", rel || '/'), { path: rel });
      }
      if (st.isDir) {
        throw new SafError('IS_DIRECTORY', tr("Ожидался файл, получена папка: {0}", rel), { path: rel });
      }
      const size = st.size ?? 0;
      if (size > max) {
        throw new SafError('TOO_LARGE', tr("Файл слишком большой: {0} > {1} байт", size, max), {
          path: rel,
        });
      }
      const data = await callBridge('read', uri, rel, () => bridge.read(uri));
      if (typeof data !== 'string') {
        throw new SafError('BRIDGE_ERROR', tr("read вернул не строку: {0}", rel), { path: rel });
      }
      if (utf8Length(data) > max) {
        throw new SafError('TOO_LARGE', tr("Содержимое превышает лимит {0} байт", max), { path: rel });
      }
      return data;
    },

    async writeText(
      path: string,
      text: string,
      opts: { ensureParents?: boolean } = {},
    ): Promise<void> {
      if (typeof text !== 'string') {
        throw new SafError('INVALID_ARGUMENT', tr("Текст для записи должен быть строкой"));
      }
      const rel = resolveInput(path);
      if (!rel) {
        throw new SafError('INVALID_PATH', tr("Нельзя записать файл в корень дерева"), { path: '' });
      }
      const bytes = utf8Length(text);
      if (bytes > maxFileSize) {
        throw new SafError('TOO_LARGE', tr("Текст слишком большой: {0} > {1} байт", bytes, maxFileSize), {
          path: rel,
        });
      }
      const st = await statAt(rel);
      if (st?.isDir) {
        throw new SafError('IS_DIRECTORY', tr("Ожидался файл, получена папка: {0}", rel), { path: rel });
      }
      if (opts.ensureParents !== false) {
        const parent = parentOf(rel);
        if (parent) await ensureDirInternal(parent);
      }
      const uri = docUri(rel);
      await callBridge('write', uri, rel, () => bridge.write(uri, text));
    },

    async delete(path: string, opts: { recursive?: boolean } = {}): Promise<boolean> {
      const rel = resolveInput(path);
      if (!rel) {
        throw new SafError('INVALID_PATH', tr("Нельзя удалить корень дерева"), { path: '' });
      }
      const st = await statAt(rel);
      if (!st) return false;
      if (st.isDir) {
        if (!opts.recursive) {
          throw new SafError(
            'IS_DIRECTORY',
            tr("Это папка; для удаления укажите recursive: true — {0}", rel),
            { path: rel },
          );
        }
        await deleteTree(rel, 1, defaultMaxDepth);
        return true;
      }
      const uri = docUri(rel);
      await callBridge('delete', uri, rel, () => bridge.delete(uri));
      return true;
    },

    async ensureDir(path = ''): Promise<void> {
      const rel = resolveInput(path);
      await ensureDirInternal(rel);
    },

    async walk(path = '', opts: SafWalkOptions = {}): Promise<SafManifestEntry[]> {
      const startRel = resolveInput(path);
      const maxDepth =
        opts.maxDepth === undefined
          ? defaultMaxDepth
          : validatePositiveInt(opts.maxDepth, defaultMaxDepth, 'maxDepth');
      const maxEntries =
        opts.maxEntries === undefined
          ? defaultMaxEntries
          : validatePositiveInt(opts.maxEntries, defaultMaxEntries, 'maxEntries');
      const includeDirs = opts.includeDirs !== false;
      const filter = typeof opts.filter === 'function' ? opts.filter : null;

      const collected: SafManifestEntry[] = [];
      const visit = async (dirRel: string, depth: number): Promise<void> => {
        if (depth > maxDepth) {
          const sub = await listInternal(dirRel);
          if (sub.length > 0) {
            throw new SafError(
              'LIMIT_EXCEEDED',
              tr("Превышена глубина обхода {0}: {1}", maxDepth, dirRel || '/'),
              { path: dirRel },
            );
          }
          return;
        }
        const children = await listInternal(dirRel);
        for (const child of children) {
          if (collected.length >= maxEntries) {
            throw new SafError(
              'LIMIT_EXCEEDED',
              tr("Превышен лимит записей обхода: {0}", maxEntries),
              { path: child.path },
            );
          }
          const entry: SafManifestEntry = {
            path: child.path,
            isDir: child.isDir,
            size: child.size,
          };
          if (child.mtimeMs !== undefined) entry.mtimeMs = child.mtimeMs;
          if (child.mime !== undefined) entry.mime = child.mime;
          collected.push(entry);
          if (child.isDir) {
            if (depth >= maxDepth) {
              const sub = await listInternal(child.path);
              if (sub.length > 0) {
                throw new SafError(
                  'LIMIT_EXCEEDED',
                  tr("Превышена глубина обхода {0}: {1}", maxDepth, child.path),
                  { path: child.path },
                );
              }
            } else {
              await visit(child.path, depth + 1);
            }
          }
        }
      };

      // Проверяем, что стартовый путь существует и является папкой.
      const startUri = docUri(startRel);
      void startUri;
      const startStat = await statAt(startRel);
      if (!startStat) {
        throw new SafError('NOT_FOUND', tr("Каталог не найден: {0}", startRel || '/'), {
          path: startRel,
        });
      }
      if (!startStat.isDir) {
        throw new SafError('NOT_DIRECTORY', tr("Не папка: {0}", startRel || '/'), { path: startRel });
      }

      await visit(startRel, 1);
      collected.sort((a, b) => comparePath(a.path, b.path));
      return collected.filter((e) => {
        if (!includeDirs && e.isDir) return false;
        return filter ? filter(e) : true;
      });
    },

    async snapshot(path = '', opts: { takenAt?: number } = {}): Promise<SafManifest> {
      const entries = await adapter.walk(path);
      return buildSafManifest(entries, {
        treeUri: treeNormalized,
        ...(opts.takenAt !== undefined ? { takenAt: opts.takenAt } : {}),
      });
    },
  };

  return adapter;
}
