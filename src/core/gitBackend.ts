import { tr } from './i18n';
/**
 * P2-20 (core): Git-бэкенд без библиотеки git.
 *
 * Чистые функции для экспорта страниц в Markdown-файлы с YAML-frontmatter,
 * обратного импорта, построения и применения плана синхронизации, имён
 * веток и сообщений коммита. Все результаты детерминированы: входной
 * порядок не влияет на имена файлов, порядок списков и хэши.
 */

import { parseMarkdown, serializeBlock } from './md';
import type { Page } from './types';

export type GitBackendErrorCode = 'INVALID_PATH' | 'INVALID_ARGUMENT';

export class GitBackendError extends Error {
  readonly code: GitBackendErrorCode;

  constructor(code: GitBackendErrorCode, message: string) {
    super(message);
    this.name = 'GitBackendError';
    this.code = code;
    Object.setPrototypeOf(this, GitBackendError.prototype);
  }
}

export interface GitFileInput {
  path: string;
  content?: string;
  hash?: string;
  size?: number;
  mtimeMs?: number;
}

export interface GitFile {
  /** Путь в репозитории, прямые слеши, без ведущего «/». */
  path: string;
  content: string;
  /** Стабильный хэш содержимого (16 hex-символов). */
  hash: string;
  /** Размер содержимого в байтах UTF-8. */
  size: number;
  mtimeMs?: number;
}

export interface GitManifestEntry {
  id: string;
  title: string;
  path: string;
  fileName: string;
  tags: string[];
  created: string;
  edited: string;
  parent: string;
  hash: string;
  size: number;
}

export interface GitManifest {
  version: 1;
  count: number;
  entries: GitManifestEntry[];
  hash: string;
}

export interface GitExportOptions {
  /** Подпапка в репозитории (например, `notes`). */
  folder?: string;
  /** Использовать `page.fileName`, если он задан (по умолчанию true). */
  preferFileName?: boolean;
}

export interface GitExportResult {
  files: GitFile[];
  manifest: GitManifest;
}

export interface GitMarkdownMeta {
  id: string;
  title: string;
  tags: string[];
  created: string;
  edited: string;
  parent: string;
  fileName: string;
  /** Прочие ключи frontmatter (например, из serializePage: icon, pinned, …). */
  extra: Record<string, unknown>;
}

export interface ParsedGitMarkdown {
  meta: GitMarkdownMeta;
  title: string;
  body: string;
}

export interface SyncConflict {
  path: string;
  local: GitFile;
  remote: GitFile;
}

export interface SyncPlan {
  /** Есть только локально — записать в удалённый репозиторий. */
  toWrite: GitFile[];
  /** Есть только удалённо — удалить из репозитория. */
  toDelete: GitFile[];
  /** Есть с обеих сторон, но хэши различаются. */
  conflicts: SyncConflict[];
  /** Есть с обеих сторон, хэши совпадают (локальная версия). */
  unchanged: GitFile[];
}

export type ConflictResolution = 'skip' | 'local' | 'remote';

export interface ApplySyncPlanOptions {
  /** Что делать с конфликтами: `skip` (по умолчанию), `local`, `remote`. */
  conflictResolution?: ConflictResolution;
}

export interface CommitMessageOptions {
  /** Заголовок первой строки (по умолчанию — сводка по плану). */
  title?: string;
  /** Максимум путей в каждом разделе (по умолчанию 50). */
  maxPaths?: number;
}

// ——— Общие хелперы ———

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Стабильный детерминированный хэш строки (16 hex-символов). */
export function stableHash(text: string): string {
  const src = typeof text === 'string' ? text : String(text ?? '');
  const a = fnv1a(src, 0x811c9dc5).toString(16).padStart(8, '0');
  const b = fnv1a(src, 0x9e3779b9).toString(16).padStart(8, '0');
  return `${a}${b}`;
}

function utf8Length(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i) ?? 0;
    if (code > 0xffff) i += 1;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function normalizeRepoPath(input: unknown): string {
  if (typeof input !== 'string') return '';
  let p = input.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p) return '';
  if (/[\u0000-\u001f\u007f]/.test(p)) return '';
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return '';
    parts.push(seg);
  }
  return parts.join('/');
}

const RESERVED_WIN = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function cleanFileBase(input: string): string {
  let base = (input ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/g, '');
  if (base.length > 80) base = base.slice(0, 80).trim().replace(/[. ]+$/g, '');
  if (!base) base = tr("Без названия");
  if (RESERVED_WIN.test(base)) base = `_${base}`;
  return base;
}

function cleanFolderSegment(segment: string): string {
  let base = (segment ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/g, '');
  if (base.length > 80) base = base.slice(0, 80).trim().replace(/[. ]+$/g, '');
  if (base && RESERVED_WIN.test(base)) base = `_${base}`;
  return base;
}

function sanitizeFolder(folder: unknown): string {
  if (folder === undefined || folder === null) return '';
  if (typeof folder !== 'string') {
    throw new GitBackendError('INVALID_PATH', tr("Папка должна быть строкой"));
  }
  const raw = folder.trim().replace(/\\/g, '/');
  if (!raw) return '';
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    throw new GitBackendError('INVALID_PATH', tr("Папка содержит управляющие символы"));
  }
  const out: string[] = [];
  for (const seg of raw.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      throw new GitBackendError('INVALID_PATH', tr("Папка не может содержать «..»: {0}", folder));
    }
    const clean = cleanFolderSegment(seg);
    if (!clean) {
      throw new GitBackendError('INVALID_PATH', tr("Недопустимый сегмент папки: {0}", seg));
    }
    out.push(clean);
  }
  return out.join('/');
}

function fileBaseName(fileName: unknown): string {
  if (typeof fileName !== 'string') return '';
  const norm = fileName.replace(/\\/g, '/');
  const slash = norm.lastIndexOf('/');
  let base = slash >= 0 ? norm.slice(slash + 1) : norm;
  base = base.trim().replace(/\.(md|markdown)$/i, '');
  return base;
}

function stemOfPath(path: string): string {
  const slash = path.lastIndexOf('/');
  const base = slash >= 0 ? path.slice(slash + 1) : path;
  return base.replace(/\.md$/i, '');
}

function uniqueInsensitive(base: string, used: Set<string>): string {
  let candidate = base;
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base} ${i}`;
    i += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return '';
}

function pageTitle(page: Page): string {
  return typeof page.title === 'string' && page.title.trim() ? page.title : tr("Без названия");
}

// ——— Экспорт страниц ———

function yamlString(value: string): string {
  return JSON.stringify(value);
}

/**
 * Сериализует страницу в Markdown с YAML-frontmatter
 * (id/title/tags/created/edited/parent/fileName) и телом из блоков,
 * совместимым с `parseMarkdown`.
 */
export function serializeGitMarkdown(page: Page, fileName: string): string {
  const title = pageTitle(page);
  const tags = Array.isArray(page.tags) ? page.tags.map((t) => String(t)) : [];
  const lines = [
    '---',
    `id: ${yamlString(String(page.id ?? ''))}`,
    `title: ${yamlString(title)}`,
    `tags: ${JSON.stringify(tags)}`,
    `created: ${yamlString(asText(page.created))}`,
    `edited: ${yamlString(asText(page.edited))}`,
    `parent: ${yamlString(asText(page.parent))}`,
    `fileName: ${yamlString(fileName)}`,
    '---',
  ];
  const body = (page.blocks ?? [])
    .map((b) => (b ? serializeBlock(b) : ''))
    .filter((s) => s !== '')
    .join('\n\n');
  return `${lines.join('\n')}\n\n${body ? `${body}\n` : ''}`;
}

/**
 * Детерминированный экспорт страниц в набор Git-файлов и манифест.
 * Страницы сортируются по заголовку и id до назначения имён, поэтому
 * результат не зависит от входного порядка; имена файлов безопасны и
 * уникальны без учёта регистра.
 */
export function pagesToGitFiles(
  pages: readonly Page[],
  opts: GitExportOptions = {},
): GitExportResult {
  const folder = sanitizeFolder(opts.folder);
  const preferFileName = opts.preferFileName !== false;
  const list = [...(pages ?? [])].filter((p): p is Page => Boolean(p && typeof p === 'object'));
  const sorted = list.sort(
    (a, b) =>
      compareText(String(a.title ?? ''), String(b.title ?? '')) ||
      compareText(String(a.id ?? ''), String(b.id ?? '')),
  );

  const used = new Set<string>();
  const files: GitFile[] = [];
  const entries: GitManifestEntry[] = [];

  for (const page of sorted) {
    const title = pageTitle(page);
    const tags = Array.isArray(page.tags) ? page.tags.map((t) => String(t)) : [];
    const preferredBase = preferFileName ? fileBaseName(page.fileName) : '';
    const base = cleanFileBase(preferredBase || title);
    const stem = uniqueInsensitive(base, used);
    const fileName = `${stem}.md`;
    const path = folder ? `${folder}/${fileName}` : fileName;
    const content = serializeGitMarkdown(page, fileName);
    const hash = stableHash(content);
    const size = utf8Length(content);

    files.push({ path, content, hash, size });
    entries.push({
      id: String(page.id ?? ''),
      title,
      path,
      fileName,
      tags,
      created: asText(page.created),
      edited: asText(page.edited),
      parent: asText(page.parent),
      hash,
      size,
    });
  }

  files.sort((a, b) => compareText(a.path, b.path));
  entries.sort((a, b) => compareText(a.path, b.path));
  const manifestHash = stableHash(
    entries.map((e) => `${e.path}\t${e.hash}`).join('\n'),
  );
  const manifest: GitManifest = {
    version: 1,
    count: entries.length,
    entries,
    hash: manifestHash,
  };
  return { files, manifest };
}

// ——— Разбор Markdown и импорт ———

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function splitFrontmatter(text: string): { header: string | null; body: string } {
  const src = stripBom(typeof text === 'string' ? text : '');
  const lines = src.split(/\r?\n/);
  if ((lines[0] ?? '').trim() !== '---') return { header: null, body: src };
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if ((lines[i] ?? '').trim() === '---') {
      end = i;
      break;
    }
  }
  if (end < 0) return { header: null, body: src };
  const header = lines.slice(1, end).join('\n');
  let bodyLines = lines.slice(end + 1);
  if (bodyLines.length > 0 && bodyLines[0] === '') bodyLines = bodyLines.slice(1);
  return { header, body: bodyLines.join('\n') };
}

function parseQuotedScalar(raw: string): string | null {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'string' ? parsed : raw.slice(1, -1);
    } catch {
      return raw.slice(1, -1);
    }
  }
  if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'")) {
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  return null;
}

function splitFlowList(inner: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] ?? '';
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === ',') {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur.trim());
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    const quoted = parseQuotedScalar(part);
    out.push(quoted !== null ? quoted : part);
  }
  return out;
}

function parseYamlScalar(input: string): unknown {
  const raw = input.trim();
  if (!raw) return '';
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (raw.startsWith('[') && raw.endsWith(']')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x));
    } catch {
      /* нестрогий JSON — разберём вручную */
    }
    const inner = raw.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowList(inner);
  }
  const quoted = parseQuotedScalar(raw);
  if (quoted !== null) return quoted;
  return raw;
}

function firstHeading(body: string): string {
  const m = /^#\s+(.+)$/m.exec(body);
  return m && m[1] ? m[1].trim() : '';
}

/**
 * Разбирает Markdown с YAML-frontmatter в `{ meta, title, body }`.
 * Понимает как файлы этого модуля, так и вывод `serializePage` из `md.ts`;
 * файлы без frontmatter тоже допустимы (заголовок берётся из `# …`).
 */
export function parseGitMarkdown(text: string): ParsedGitMarkdown {
  const { header, body } = splitFrontmatter(text);
  const raw: Record<string, unknown> = {};
  if (header !== null) {
    for (const line of header.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const m = /^([\p{L}\p{N}_-]+)\s*:\s*(.*)$/u.exec(trimmed);
      if (!m) continue;
      const key = m[1] ?? '';
      if (!key) continue;
      raw[key] = parseYamlScalar(m[2] ?? '');
    }
  }

  const known = new Set(['id', 'title', 'tags', 'created', 'edited', 'parent', 'fileName']);
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!known.has(key)) extra[key] = value;
  }

  let tags: string[] = [];
  if (Array.isArray(raw.tags)) {
    tags = raw.tags.map((t) => String(t));
  } else if (typeof raw.tags === 'string' && raw.tags.trim()) {
    tags = raw.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  }

  const meta: GitMarkdownMeta = {
    id: asText(raw.id),
    title: asText(raw.title),
    tags,
    created: asText(raw.created),
    edited: asText(raw.edited),
    parent: asText(raw.parent),
    fileName: asText(raw.fileName),
    extra,
  };
  const title = meta.title.trim() ? meta.title : firstHeading(body) || tr("Без названия");
  return { meta, title, body };
}

const EXTRA_RESERVED = new Set(['icon', 'iconColor', 'pinned', 'kind']);

/**
 * Обратный импорт: Markdown-файлы → страницы приложения. Не-markdown файлы,
 * пустые файлы и файлы без содержимого пропускаются; порядок страниц
 * детерминирован путём файла.
 */
export function gitFilesToPages(files: readonly GitFileInput[]): Page[] {
  const mdFiles = (files ?? [])
    .filter((f): f is GitFileInput => Boolean(f && typeof f === 'object'))
    .map((f) => ({ ...f, path: normalizeRepoPath(f.path) }))
    .filter((f) => Boolean(f.path) && f.path.toLowerCase().endsWith('.md'))
    .sort((a, b) => compareText(a.path, b.path));

  const pages: Page[] = [];
  const usedIds = new Set<string>();

  for (const file of mdFiles) {
    const content = typeof file.content === 'string' ? file.content : '';
    if (!content.trim()) continue;
    const parsed = parseGitMarkdown(content);
    const { meta } = parsed;

    let id = meta.id || `git-${stableHash(file.path).slice(0, 12)}`;
    if (usedIds.has(id)) {
      let n = 2;
      let candidate = `git-${stableHash(`${file.path}#${n}`).slice(0, 12)}`;
      while (usedIds.has(candidate)) {
        n += 1;
        candidate = `git-${stableHash(`${file.path}#${n}`).slice(0, 12)}`;
      }
      id = candidate;
    }
    usedIds.add(id);

    const fallbackName = file.path.slice(file.path.lastIndexOf('/') + 1);
    const fileName = meta.fileName || fallbackName;
    const headingMatch = /^#\s+(.+)$/m.exec(parsed.body);
    const heading = headingMatch && headingMatch[1] ? headingMatch[1].trim() : '';
    const title = meta.title.trim()
      ? meta.title
      : heading || stemOfPath(fileName) || tr("Без названия");

    let blocks = parseMarkdown(parsed.body);
    if (blocks.length === 0) {
      blocks = [{ id: `b-${stableHash(`${id}:0`).slice(0, 10)}`, type: 'p', text: '' }];
    }

    const page: Page = {
      id,
      title,
      tags: [...meta.tags],
      blocks,
      fileName,
      ...(meta.created ? { created: meta.created } : {}),
      ...(meta.edited ? { edited: meta.edited } : {}),
      ...(meta.parent ? { parent: meta.parent } : {}),
    };

    const extra = meta.extra;
    const icon = asText(extra.icon);
    if (icon) page.icon = icon;
    const iconColor = asText(extra.iconColor);
    if (iconColor) page.iconColor = iconColor;
    if (extra.pinned === true || extra.pinned === 'true') page.pinned = true;
    if (extra.kind === 'board') page.kind = 'board';

    const props: Record<string, string> = {};
    for (const [key, value] of Object.entries(extra)) {
      if (EXTRA_RESERVED.has(key)) continue;
      if (value === undefined || value === null) continue;
      if (!/^[\p{L}\p{N}_-]+$/u.test(key)) continue;
      if (Array.isArray(value)) props[key] = value.map(String).join(', ');
      else if (typeof value === 'object') props[key] = JSON.stringify(value);
      else props[key] = String(value);
    }
    if (Object.keys(props).length > 0) page.properties = props;

    pages.push(page);
  }
  return pages;
}

// ——— Синхронизация ———

function normalizeGitFile(input: GitFileInput): GitFile | null {
  if (!input || typeof input !== 'object') return null;
  const path = normalizeRepoPath(input.path);
  if (!path) return null;
  const content = typeof input.content === 'string' ? input.content : '';
  const hash =
    typeof input.hash === 'string' && input.hash.trim()
      ? input.hash.trim()
      : stableHash(content);
  const size =
    typeof input.size === 'number' && Number.isFinite(input.size) && input.size >= 0
      ? Math.floor(input.size)
      : utf8Length(content);
  const file: GitFile = { path, content, hash, size };
  if (typeof input.mtimeMs === 'number' && Number.isFinite(input.mtimeMs)) {
    file.mtimeMs = input.mtimeMs;
  }
  return file;
}

function toFileMap(files: readonly GitFileInput[] | null | undefined): Map<string, GitFile> {
  const map = new Map<string, GitFile>();
  for (const input of files ?? []) {
    const file = normalizeGitFile(input);
    if (file) map.set(file.path, file);
  }
  return map;
}

/**
 * Строит детерминированный план синхронизации между локальным набором
 * файлов и удалённым репозиторием: расхождения определяются по хэшу
 * содержимого (если хэш не задан — он считается по content).
 */
export function buildSyncPlan(
  localFiles: readonly GitFileInput[] | null | undefined,
  remoteFiles: readonly GitFileInput[] | null | undefined,
): SyncPlan {
  const localMap = toFileMap(localFiles);
  const remoteMap = toFileMap(remoteFiles);
  const paths = [...new Set([...localMap.keys(), ...remoteMap.keys()])].sort(compareText);

  const toWrite: GitFile[] = [];
  const toDelete: GitFile[] = [];
  const conflicts: SyncConflict[] = [];
  const unchanged: GitFile[] = [];

  for (const path of paths) {
    const local = localMap.get(path);
    const remote = remoteMap.get(path);
    if (local && !remote) {
      toWrite.push(local);
    } else if (!local && remote) {
      toDelete.push(remote);
    } else if (local && remote) {
      if (local.hash === remote.hash) unchanged.push(local);
      else conflicts.push({ path, local, remote });
    }
  }
  return { toWrite, toDelete, conflicts, unchanged };
}

function setOwn(obj: Record<string, string>, key: string, value: string): void {
  Object.defineProperty(obj, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

/**
 * Применяет план к абстрактной карте файлов `path → content`, возвращая
 * новую карту (вход не мутируется). Конфликты по умолчанию пропускаются.
 */
export function applySyncPlan(
  files: Readonly<Record<string, string>>,
  plan: SyncPlan,
  opts: ApplySyncPlanOptions = {},
): Record<string, string> {
  const resolution = opts.conflictResolution ?? 'skip';
  if (resolution !== 'skip' && resolution !== 'local' && resolution !== 'remote') {
    throw new RangeError(tr("Неизвестное разрешение конфликта: {0}", String(resolution)));
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(files ?? {})) {
    setOwn(result, key, String(value));
  }
  for (const file of plan?.toWrite ?? []) {
    setOwn(result, file.path, file.content);
  }
  for (const file of plan?.toDelete ?? []) {
    if (Object.prototype.hasOwnProperty.call(result, file.path)) delete result[file.path];
  }
  for (const conflict of plan?.conflicts ?? []) {
    if (resolution === 'local') setOwn(result, conflict.path, conflict.local.content);
    else if (resolution === 'remote') setOwn(result, conflict.path, conflict.remote.content);
  }
  return result;
}

// ——— Ветки и коммиты ———

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
};

function transliterate(text: string): string {
  let out = '';
  for (const ch of text.toLowerCase()) {
    const mapped = TRANSLIT[ch];
    out += mapped !== undefined ? mapped : ch;
  }
  return out;
}

function slugifyBranchPart(text: string): string {
  const lower = transliterate(text ?? '').toLowerCase();
  let slug = lower.replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  if (slug.length > 50) slug = slug.slice(0, 50).replace(/-+$/g, '');
  return slug;
}

/**
 * Имя ветки из заголовка: транслитерация кириллицы, нижний регистр,
 * дефисы вместо пробелов и знаков. Пустой/неприводимый заголовок даёт
 * `notes-update`. Опционально добавляется префикс (`notes` → `notes/…`).
 */
export function branchNameFromTitle(
  title: string,
  opts: { prefix?: string } = {},
): string {
  const slug = slugifyBranchPart(title ?? '') || 'notes-update';
  const prefixRaw = typeof opts.prefix === 'string' ? opts.prefix : '';
  const prefixParts = prefixRaw
    .split('/')
    .map((part) => slugifyBranchPart(part))
    .filter(Boolean);
  return prefixParts.length > 0 ? `${prefixParts.join('/')}/${slug}` : slug;
}

function uniqueSortedPaths(items: ReadonlyArray<{ path: string }>): string[] {
  return [...new Set(items.map((i) => i.path))].sort(compareText);
}

/**
 * Детерминированное сообщение коммита по плану синхронизации: сводка в
 * первой строке и списки путей в теле (не более `maxPaths` на раздел).
 * Для пустого плана возвращает `sync: нет изменений`.
 */
export function commitMessageForPlan(
  plan: SyncPlan,
  opts: CommitMessageOptions = {},
): string {
  const toWrite = uniqueSortedPaths(plan?.toWrite ?? []);
  const toDelete = uniqueSortedPaths(plan?.toDelete ?? []);
  const conflicts = uniqueSortedPaths(plan?.conflicts ?? []);
  const maxPaths =
    typeof opts.maxPaths === 'number' && Number.isFinite(opts.maxPaths) && opts.maxPaths >= 0
      ? Math.floor(opts.maxPaths)
      : 50;

  const total = toWrite.length + toDelete.length + conflicts.length;
  if (total === 0) {
    return opts.title && opts.title.trim() ? opts.title.trim() : tr("sync: нет изменений");
  }
  const header =
    opts.title && opts.title.trim()
      ? opts.title.trim()
      : tr("sync: записать {0}, удалить {1}, конфликтов {2}", toWrite.length, toDelete.length, conflicts.length);

  const lines: string[] = [header];
  const section = (label: string, paths: string[]): void => {
    if (paths.length === 0) return;
    lines.push('', `${label} (${paths.length}):`);
    const shown = paths.slice(0, maxPaths);
    for (const p of shown) lines.push(`- ${p}`);
    if (paths.length > shown.length) lines.push(tr("- … ещё {0}", paths.length - shown.length));
  };
  section(tr("Записано"), toWrite);
  section(tr("Удалено"), toDelete);
  section(tr("Конфликты"), conflicts);
  return lines.join('\n');
}
