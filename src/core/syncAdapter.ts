import { tr } from './i18n';
/**
 * P2-19 (core): абстракция синхронизации.
 *
 * - `SyncAdapter` — общий интерфейс хранилища (name, capabilities, pull/push/list/stat);
 * - `FolderAdapter` — адаптер папки поверх инъектируемого `FolderBackend`
 *   (в тестах и офлайн — `createMemoryFolder`);
 * - `WebDavAdapter` — WebDAV-заглушка без сети: весь ввод-вывод идёт через
 *   инъектируемый `WebDavTransport`;
 * - `planDelta` — план синхронизации по ETag/хэшам с учётом базового состояния;
 * - `DeltaQueue` — очередь изменённых файлов с debounce, retry и событиями конфликтов;
 * - `SyncStatus` / `SyncStatusTracker` — состояние синхронизации и прогресс.
 */

import { parsePropfind } from './sync';

// ——— Общие типы ———

/** Хэш содержимого (djb2, hex) — детерминированно и без зависимостей. */
export function hashContent(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export interface SyncCapabilities {
  read: boolean;
  write: boolean;
  etag: boolean;
  delete?: boolean;
}

export interface RemoteFileMeta {
  path: string;
  etag: string;
  hash?: string;
  size?: number;
  modifiedAt?: string;
}

export interface PulledFile {
  path: string;
  content: string;
  etag: string;
  hash: string;
}

export interface PushResult {
  ok: boolean;
  etag?: string;
  conflict?: boolean;
  status?: number;
  error?: string;
}

export interface SyncAdapter {
  readonly name: string;
  readonly capabilities: SyncCapabilities;
  pull(path: string): Promise<PulledFile | null>;
  push(path: string, content: string, opts?: { baseEtag?: string }): Promise<PushResult>;
  list(prefix?: string): Promise<RemoteFileMeta[]>;
  stat(path: string): Promise<RemoteFileMeta | null>;
}

// ——— Адаптер папки ———

export interface FolderFileStat {
  path: string;
  etag: string;
  size: number;
  modifiedAt: number;
}

export interface FolderBackend {
  read(path: string): Promise<string | null>;
  write(path: string, content: string): Promise<void>;
  remove?(path: string): Promise<void>;
  list(): Promise<string[]>;
  stat(path: string): Promise<FolderFileStat | null>;
}

export interface MemoryFolder extends FolderBackend {
  /** Снимок содержимого папки (путь → текст). */
  snapshot(): Record<string, string>;
}

interface MemoryEntry {
  content: string;
  version: number;
  modifiedAt: number;
}

/**
 * Учебная/офлайн-папка в памяти. `now` инъектируется для детерминированных
 * метаданных; ETag меняется при каждой записи (версия + хэш содержимого).
 */
export function createMemoryFolder(
  initial: Record<string, string> = {},
  now: () => number = () => 0,
): MemoryFolder {
  const files = new Map<string, MemoryEntry>();
  let version = 0;
  for (const [path, content] of Object.entries(initial)) {
    version += 1;
    files.set(path, { content, version, modifiedAt: now() });
  }
  const etagOf = (path: string, entry: MemoryEntry): string =>
    `v${entry.version}-${hashContent(entry.content)}`;

  return {
    async read(path: string): Promise<string | null> {
      return files.get(path)?.content ?? null;
    },
    async write(path: string, content: string): Promise<void> {
      version += 1;
      files.set(path, { content, version, modifiedAt: now() });
    },
    async remove(path: string): Promise<void> {
      files.delete(path);
    },
    async list(): Promise<string[]> {
      return [...files.keys()].sort();
    },
    async stat(path: string): Promise<FolderFileStat | null> {
      const entry = files.get(path);
      if (!entry) return null;
      return {
        path,
        etag: etagOf(path, entry),
        size: entry.content.length,
        modifiedAt: entry.modifiedAt,
      };
    },
    snapshot(): Record<string, string> {
      const out: Record<string, string> = {};
      for (const path of [...files.keys()].sort()) out[path] = files.get(path)?.content ?? '';
      return out;
    },
  };
}

/** Адаптер синхронизации поверх папки (локальной или виртуальной). */
export class FolderAdapter implements SyncAdapter {
  readonly name: string;
  readonly capabilities: SyncCapabilities = { read: true, write: true, etag: true, delete: true };

  constructor(
    private readonly backend: FolderBackend,
    name = 'folder',
  ) {
    this.name = name;
  }

  async pull(path: string): Promise<PulledFile | null> {
    const content = await this.backend.read(path);
    if (content === null) return null;
    const st = await this.backend.stat(path);
    return {
      path,
      content,
      etag: st?.etag ?? `h-${hashContent(content)}`,
      hash: hashContent(content),
    };
  }

  async push(
    path: string,
    content: string,
    opts: { baseEtag?: string } = {},
  ): Promise<PushResult> {
    const current = await this.backend.stat(path);
    if (opts.baseEtag !== undefined) {
      if (!current || current.etag !== opts.baseEtag) {
        return { ok: false, conflict: true, ...(current ? { etag: current.etag } : {}) };
      }
    }
    await this.backend.write(path, content);
    const next = await this.backend.stat(path);
    return { ok: true, ...(next ? { etag: next.etag } : {}) };
  }

  async list(prefix = ''): Promise<RemoteFileMeta[]> {
    const paths = (await this.backend.list()).filter((p) => !prefix || p.startsWith(prefix));
    paths.sort();
    const out: RemoteFileMeta[] = [];
    for (const path of paths) {
      const st = await this.backend.stat(path);
      if (!st) continue;
      out.push({
        path,
        etag: st.etag,
        size: st.size,
        modifiedAt: new Date(st.modifiedAt).toISOString(),
      });
    }
    return out;
  }

  async stat(path: string): Promise<RemoteFileMeta | null> {
    const st = await this.backend.stat(path);
    if (!st) return null;
    return {
      path,
      etag: st.etag,
      size: st.size,
      modifiedAt: new Date(st.modifiedAt).toISOString(),
    };
  }
}

// ——— WebDAV-заглушка (транспорт инъектируется, сеть не используется) ———

export interface WebDavTransportRequest {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface WebDavTransportResponse {
  status: number;
  headers?: Record<string, string>;
  body?: string;
}

export type WebDavTransport = (req: WebDavTransportRequest) => Promise<WebDavTransportResponse>;

export interface WebDavAdapterOptions {
  baseUrl: string;
  transport?: WebDavTransport;
  authorization?: string;
  name?: string;
}

const PROPFIND_BODY =
  '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>';

/**
 * WebDAV-адаптер без встроенной сети: методы обращаются только к переданному
 * `transport`. Без транспорта вызовы завершаются понятной ошибкой.
 */
export class WebDavAdapter implements SyncAdapter {
  readonly name: string;
  readonly capabilities: SyncCapabilities = { read: true, write: true, etag: true, delete: false };
  private readonly baseUrl: string;
  private readonly transport?: WebDavTransport;
  private readonly authorization?: string;

  constructor(opts: WebDavAdapterOptions) {
    this.baseUrl = (opts.baseUrl ?? '').replace(/\/+$/, '');
    this.transport = opts.transport;
    this.authorization = opts.authorization;
    this.name = opts.name ?? 'webdav';
  }

  private requireTransport(): WebDavTransport {
    if (!this.transport) {
      throw new Error(tr("WebDAV-транспорт не задан: сеть отключена"));
    }
    return this.transport;
  }

  private encodePath(path: string): string {
    const clean = (path ?? '').replace(/^\/+/, '');
    return clean
      .split('/')
      .filter((s) => s.length > 0)
      .map((s) => encodeURIComponent(s))
      .join('/');
  }

  private urlFor(path: string, dir = false): string {
    const rel = this.encodePath(path);
    const url = rel ? `${this.baseUrl}/${rel}` : `${this.baseUrl}/`;
    return dir && !url.endsWith('/') ? `${url}/` : url;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      ...(this.authorization ? { Authorization: this.authorization } : {}),
      ...extra,
    };
  }

  private relFromHref(href: string): string {
    let path = (href ?? '').trim();
    path = path.replace(/^https?:\/\/[^/]+/i, '');
    path = path.replace(/[?#].*$/, '');
    try {
      path = decodeURIComponent(path);
    } catch {
      /* оставляем как есть */
    }
    const basePath = this.baseUrl.replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '');
    if (basePath && path.startsWith(basePath)) path = path.slice(basePath.length);
    return path.replace(/^\/+|\/+$/g, '');
  }

  async pull(path: string): Promise<PulledFile | null> {
    const transport = this.requireTransport();
    const res = await transport({
      method: 'GET',
      url: this.urlFor(path),
      headers: this.headers(),
    });
    if (res.status === 404 || res.status === 410) return null;
    if (res.status < 200 || res.status >= 300) throw new Error(`GET ${res.status}`);
    const content = res.body ?? '';
    const meta = await this.stat(path);
    const etagHeader = res.headers?.ETag ?? res.headers?.etag;
    const etag = meta?.etag ?? (etagHeader ? etagHeader.replace(/^"|"$/g, '') : `h-${hashContent(content)}`);
    return { path, content, etag, hash: hashContent(content) };
  }

  async push(
    path: string,
    content: string,
    opts: { baseEtag?: string } = {},
  ): Promise<PushResult> {
    const transport = this.requireTransport();
    const extra: Record<string, string> = {
      'Content-Type': 'text/markdown; charset=utf-8',
      ...(opts.baseEtag ? { 'If-Match': opts.baseEtag } : {}),
    };
    const res = await transport({
      method: 'PUT',
      url: this.urlFor(path),
      headers: this.headers(extra),
      body: content,
    });
    if (res.status === 412) {
      const current = await this.stat(path);
      return { ok: false, conflict: true, status: res.status, ...(current ? { etag: current.etag } : {}) };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, status: res.status };
    }
    const etagHeader = res.headers?.ETag ?? res.headers?.etag;
    let etag = etagHeader ? etagHeader.replace(/^"|"$/g, '') : undefined;
    if (!etag) {
      const current = await this.stat(path);
      etag = current?.etag;
    }
    return { ok: true, status: res.status, ...(etag ? { etag } : {}) };
  }

  async list(prefix = ''): Promise<RemoteFileMeta[]> {
    const transport = this.requireTransport();
    const cleanPrefix = (prefix ?? '').replace(/^\/+/, '');
    let dir = '';
    let namePrefix = cleanPrefix;
    if (cleanPrefix) {
      if (cleanPrefix.endsWith('/')) {
        dir = cleanPrefix.replace(/\/+$/, '');
        namePrefix = cleanPrefix;
      } else {
        const slash = cleanPrefix.lastIndexOf('/');
        dir = slash >= 0 ? cleanPrefix.slice(0, slash) : '';
        namePrefix = cleanPrefix;
      }
    }
    const res = await transport({
      method: 'PROPFIND',
      url: this.urlFor(dir, true),
      headers: this.headers({ Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }),
      body: PROPFIND_BODY,
    });
    if (res.status !== 207 && (res.status < 200 || res.status >= 300)) {
      throw new Error(`PROPFIND ${res.status}`);
    }
    const entries = parsePropfind(res.body ?? '');
    const out: RemoteFileMeta[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const rel = this.relFromHref(entry.href);
      if (!rel) continue; // сама папка
      if (entry.href.trim().endsWith('/')) continue; // подпапка
      if (namePrefix && !rel.startsWith(namePrefix)) continue;
      if (seen.has(rel)) continue;
      seen.add(rel);
      out.push({ path: rel, etag: entry.etag });
    }
    out.sort((a, b) => a.path.localeCompare(b.path));
    return out;
  }

  async stat(path: string): Promise<RemoteFileMeta | null> {
    const transport = this.requireTransport();
    const res = await transport({
      method: 'PROPFIND',
      url: this.urlFor(path),
      headers: this.headers({ Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' }),
      body: PROPFIND_BODY,
    });
    if (res.status === 404 || res.status === 410) return null;
    if (res.status !== 207 && (res.status < 200 || res.status >= 300)) {
      throw new Error(`PROPFIND ${res.status}`);
    }
    const entries = parsePropfind(res.body ?? '');
    const first = entries[0];
    if (!first) return null;
    return { path, etag: first.etag };
  }
}

// ——— План синхронизации (delta) ———

export interface LocalFileState {
  path: string;
  hash: string;
  etag?: string;
}

export interface BaseFileState {
  etag?: string;
  hash?: string;
}

export type DeltaKind = 'upload' | 'download' | 'skip' | 'conflict' | 'delete-local' | 'delete-remote';

export interface DeltaItem {
  kind: DeltaKind;
  path: string;
  reason: string;
  local?: LocalFileState;
  remote?: RemoteFileMeta;
}

export interface DeltaPlan {
  items: DeltaItem[];
  uploads: DeltaItem[];
  downloads: DeltaItem[];
  conflicts: DeltaItem[];
  deletesLocal: DeltaItem[];
  deletesRemote: DeltaItem[];
  skips: DeltaItem[];
  counts: Record<DeltaKind, number>;
}

function normalizeLocal(
  local: Record<string, LocalFileState> | LocalFileState[],
): Map<string, LocalFileState> {
  const map = new Map<string, LocalFileState>();
  const entries: Array<[string, LocalFileState]> = Array.isArray(local)
    ? local.map((l) => [l.path, l])
    : Object.entries(local ?? {});
  for (const [key, val] of entries) {
    const path = val.path || key;
    map.set(path, { ...val, path });
  }
  return map;
}

function normalizeRemote(
  remote: Record<string, RemoteFileMeta> | RemoteFileMeta[],
): Map<string, RemoteFileMeta> {
  const map = new Map<string, RemoteFileMeta>();
  const entries: Array<[string, RemoteFileMeta]> = Array.isArray(remote)
    ? remote.map((r) => [r.path, r])
    : Object.entries(remote ?? {});
  for (const [key, val] of entries) {
    const path = val.path || key;
    map.set(path, { ...val, path });
  }
  return map;
}

function sameVersion(
  a: { hash?: string; etag?: string },
  b: { hash?: string; etag?: string },
): boolean {
  if (a.hash !== undefined && b.hash !== undefined) return a.hash === b.hash;
  if (a.etag !== undefined && b.etag !== undefined) return a.etag === b.etag;
  return false;
}

function changedFromBase(
  current: { hash?: string; etag?: string },
  base: BaseFileState,
): boolean {
  if (base.hash !== undefined && current.hash !== undefined) return current.hash !== base.hash;
  if (base.etag !== undefined && current.etag !== undefined) return current.etag !== base.etag;
  return true;
}

function hasBaseInfo(base: BaseFileState | undefined): base is BaseFileState {
  return !!base && (base.hash !== undefined || base.etag !== undefined);
}

/**
 * Строит план синхронизации:
 * - без базового состояния: только локально → upload, только на сервере → download,
 *   одинаковое содержимое/ETag → skip, разное → conflict;
 * - с базовым состоянием: изменено только локально → upload, только сервер →
 *   download, оба изменились: одинаково → skip, иначе conflict; удаление
 *   распространяется (delete-local / delete-remote), а удаление против правки — conflict.
 */
export function planDelta(
  local: Record<string, LocalFileState> | LocalFileState[],
  remote: Record<string, RemoteFileMeta> | RemoteFileMeta[],
  base: Record<string, BaseFileState> = {},
): DeltaPlan {
  const locals = normalizeLocal(local);
  const remotes = normalizeRemote(remote);
  const paths = [...new Set([...locals.keys(), ...remotes.keys(), ...Object.keys(base ?? {})])].sort();
  const items: DeltaItem[] = [];

  for (const path of paths) {
    const l = locals.get(path);
    const r = remotes.get(path);
    const b = base?.[path];

    if (!hasBaseInfo(b)) {
      if (l && !r) {
        items.push({ kind: 'upload', path, reason: tr("только локально"), local: l });
      } else if (!l && r) {
        items.push({ kind: 'download', path, reason: tr("только на сервере"), remote: r });
      } else if (l && r) {
        if (sameVersion(l, r)) {
          items.push({ kind: 'skip', path, reason: tr("без изменений"), local: l, remote: r });
        } else {
          items.push({
            kind: 'conflict',
            path,
            reason: tr("разные версии без базового состояния"),
            local: l,
            remote: r,
          });
        }
      } else {
        items.push({ kind: 'skip', path, reason: tr("нет файла") });
      }
      continue;
    }

    if (l && r) {
      const localChanged = changedFromBase(l, b);
      const remoteChanged = changedFromBase(r, b);
      if (!localChanged && !remoteChanged) {
        items.push({ kind: 'skip', path, reason: tr("без изменений"), local: l, remote: r });
      } else if (localChanged && !remoteChanged) {
        items.push({ kind: 'upload', path, reason: tr("изменено локально"), local: l, remote: r });
      } else if (!localChanged && remoteChanged) {
        items.push({ kind: 'download', path, reason: tr("изменено на сервере"), local: l, remote: r });
      } else if (sameVersion(l, r)) {
        items.push({ kind: 'skip', path, reason: tr("одинаковые правки"), local: l, remote: r });
      } else {
        items.push({
          kind: 'conflict',
          path,
          reason: tr("изменено и локально, и на сервере"),
          local: l,
          remote: r,
        });
      }
      continue;
    }

    if (l && !r) {
      if (changedFromBase(l, b)) {
        items.push({
          kind: 'conflict',
          path,
          reason: tr("изменено локально, удалено на сервере"),
          local: l,
        });
      } else {
        items.push({ kind: 'delete-local', path, reason: tr("удалено на сервере"), local: l });
      }
      continue;
    }

    if (!l && r) {
      if (changedFromBase(r, b)) {
        items.push({
          kind: 'conflict',
          path,
          reason: tr("удалено локально, изменено на сервере"),
          remote: r,
        });
      } else {
        items.push({ kind: 'delete-remote', path, reason: tr("удалено локально"), remote: r });
      }
      continue;
    }

    items.push({ kind: 'skip', path, reason: tr("удалено с обеих сторон") });
  }

  const counts: Record<DeltaKind, number> = {
    upload: 0,
    download: 0,
    skip: 0,
    conflict: 0,
    'delete-local': 0,
    'delete-remote': 0,
  };
  for (const item of items) counts[item.kind] += 1;

  return {
    items,
    uploads: items.filter((i) => i.kind === 'upload'),
    downloads: items.filter((i) => i.kind === 'download'),
    conflicts: items.filter((i) => i.kind === 'conflict'),
    deletesLocal: items.filter((i) => i.kind === 'delete-local'),
    deletesRemote: items.filter((i) => i.kind === 'delete-remote'),
    skips: items.filter((i) => i.kind === 'skip'),
    counts,
  };
}

// ——— Очередь изменений (debounce / retry / конфликты) ———

export interface QueueConflict {
  path: string;
  localHash: string;
  attempts: number;
  remoteEtag?: string;
}

export interface QueuedChange {
  path: string;
  content: string;
  hash: string;
  enqueuedAt: number;
  updatedAt: number;
  attempts: number;
  nextAttemptAt: number;
  baseEtag?: string;
  /** Конфликт: элемент не выдаётся в `due` до разрешения. */
  conflict?: boolean;
  /** Исчерпаны попытки: элемент не выдаётся в `due`. */
  failed?: boolean;
}

export interface DeltaQueueOptions {
  /** Задержка склейки изменений, мс (по умолчанию 300). */
  debounceMs?: number;
  /** Максимум попыток перед сдачей (по умолчанию 3). */
  maxRetries?: number;
  /** Базовая задержка повтора, мс (по умолчанию 1000, экспоненциально). */
  retryDelayMs?: number;
  /** Источник времени (для детерминированных тестов). */
  now?: () => number;
  /** Событие конфликта при `fail(path, { conflict: true })`. */
  onConflict?: (conflict: QueueConflict) => void;
  /** Событие исчерпания попыток. */
  onGiveUp?: (item: QueuedChange) => void;
}

/** Очередь изменённых файлов с debounce, повторами и разрешением конфликтов. */
export class DeltaQueue {
  private readonly items = new Map<string, QueuedChange>();
  private readonly debounceMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly now: () => number;
  private readonly onConflict?: (conflict: QueueConflict) => void;
  private readonly onGiveUp?: (item: QueuedChange) => void;

  constructor(opts: DeltaQueueOptions = {}) {
    this.debounceMs = Math.max(0, opts.debounceMs ?? 300);
    this.maxRetries = Math.max(1, Math.floor(opts.maxRetries ?? 3));
    this.retryDelayMs = Math.max(0, opts.retryDelayMs ?? 1000);
    this.now = opts.now ?? (() => Date.now());
    this.onConflict = opts.onConflict;
    this.onGiveUp = opts.onGiveUp;
  }

  /** Число элементов в очереди. */
  get size(): number {
    return this.items.size;
  }

  /**
   * Добавляет/обновляет изменение файла. Повторное изменение того же пути
   * склеивается: содержимое заменяется, таймер debounce перезапускается,
   * попытки и флаги сбрасываются.
   */
  enqueue(path: string, content: string, opts: { baseEtag?: string } = {}): QueuedChange {
    if (!path || !path.trim()) throw new Error(tr("Пустой путь файла"));
    const now = this.now();
    const existing = this.items.get(path);
    const item: QueuedChange = existing
      ? {
          ...existing,
          content,
          hash: hashContent(content),
          updatedAt: now,
          attempts: 0,
          nextAttemptAt: now + this.debounceMs,
          ...(opts.baseEtag !== undefined ? { baseEtag: opts.baseEtag } : {}),
        }
      : {
          path,
          content,
          hash: hashContent(content),
          enqueuedAt: now,
          updatedAt: now,
          attempts: 0,
          nextAttemptAt: now + this.debounceMs,
          ...(opts.baseEtag !== undefined ? { baseEtag: opts.baseEtag } : {}),
        };
    delete item.conflict;
    delete item.failed;
    this.items.set(path, item);
    return { ...item };
  }

  get(path: string): QueuedChange | null {
    const item = this.items.get(path);
    return item ? { ...item } : null;
  }

  /** Все элементы очереди в детерминированном порядке (по пути). */
  pending(): QueuedChange[] {
    return [...this.items.values()]
      .map((i) => ({ ...i }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  /** Элементы, готовые к отправке: не конфликтные, не сдавшиеся, срок вышел. */
  due(now: number = this.now()): QueuedChange[] {
    return [...this.items.values()]
      .filter((i) => !i.conflict && !i.failed && i.nextAttemptAt <= now)
      .map((i) => ({ ...i }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  /** Ближайший момент, когда появится готовый элемент (null — очередь пуста/заблокирована). */
  nextDueAt(): number | null {
    let min: number | null = null;
    for (const i of this.items.values()) {
      if (i.conflict || i.failed) continue;
      if (min === null || i.nextAttemptAt < min) min = i.nextAttemptAt;
    }
    return min;
  }

  /** Успешная отправка: элемент удаляется из очереди. */
  ack(path: string): boolean {
    return this.items.delete(path);
  }

  /**
   * Неудачная отправка. Конфликт помечает элемент и вызывает `onConflict`;
   * обычная ошибка увеличивает счётчик попыток и планирует повтор с
   * экспоненциальной задержкой; после `maxRetries` элемент помечается
   * `failed` и вызывается `onGiveUp`.
   */
  fail(
    path: string,
    opts: { conflict?: boolean; remoteEtag?: string; now?: number } = {},
  ): QueuedChange | null {
    const item = this.items.get(path);
    if (!item) return null;
    const now = opts.now ?? this.now();
    item.attempts += 1;
    if (opts.conflict) {
      item.conflict = true;
      this.items.set(path, item);
      const copy = { ...item };
      this.onConflict?.({
        path,
        localHash: item.hash,
        attempts: item.attempts,
        ...(opts.remoteEtag !== undefined ? { remoteEtag: opts.remoteEtag } : {}),
      });
      return copy;
    }
    if (item.attempts >= this.maxRetries) {
      item.failed = true;
      this.items.set(path, item);
      const copy = { ...item };
      this.onGiveUp?.(copy);
      return copy;
    }
    const delay = this.retryDelayMs * 2 ** (item.attempts - 1);
    item.nextAttemptAt = now + delay;
    this.items.set(path, item);
    return { ...item };
  }

  /**
   * Разрешение конфликта: `local` — повторить отправку локальной версии
   * (сбрасывает счётчик и планирует немедленно), `drop` — убрать из очереди.
   */
  resolveConflict(
    path: string,
    strategy: 'local' | 'drop',
    opts: { now?: number } = {},
  ): QueuedChange | null {
    const item = this.items.get(path);
    if (!item) return null;
    if (strategy === 'drop') {
      this.items.delete(path);
      return { ...item };
    }
    delete item.conflict;
    delete item.failed;
    item.attempts = 0;
    item.nextAttemptAt = opts.now ?? this.now();
    this.items.set(path, item);
    return { ...item };
  }

  clear(): void {
    this.items.clear();
  }

  stats(): { pending: number; conflicts: number; failed: number } {
    let conflicts = 0;
    let failed = 0;
    for (const i of this.items.values()) {
      if (i.conflict) conflicts += 1;
      if (i.failed) failed += 1;
    }
    return { pending: this.items.size, conflicts, failed };
  }
}

// ——— Статус синхронизации ———

export type SyncPhase = 'idle' | 'syncing' | 'ok' | 'error';

export interface SyncProgress {
  done: number;
  total: number;
}

export interface SyncStatus {
  phase: SyncPhase;
  /** ISO-время последней успешной синхронизации. */
  lastSyncAt: string | null;
  progress: SyncProgress;
  /** Текст ошибки для phase === 'error'. */
  error?: string;
}

function cloneStatus(s: SyncStatus): SyncStatus {
  return {
    ...s,
    progress: { ...s.progress },
  };
}

function normalizeTotal(total: number): number {
  return Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
}

function clampDone(done: number, total: number): number {
  const d = Number.isFinite(done) && done > 0 ? Math.floor(done) : 0;
  return total > 0 ? Math.min(d, total) : d;
}

export function createSyncStatus(): SyncStatus {
  return { phase: 'idle', lastSyncAt: null, progress: { done: 0, total: 0 } };
}

export function startSyncStatus(status: SyncStatus, total: number): SyncStatus {
  const t = normalizeTotal(total);
  return {
    phase: 'syncing',
    lastSyncAt: status.lastSyncAt,
    progress: { done: 0, total: t },
  };
}

export function updateSyncProgress(status: SyncStatus, done: number): SyncStatus {
  const total = status.progress.total;
  return {
    ...status,
    phase: status.phase === 'idle' ? 'syncing' : status.phase,
    progress: { done: clampDone(done, total), total },
  };
}

export function finishSyncStatus(status: SyncStatus, at: Date = new Date()): SyncStatus {
  const total = status.progress.total;
  return {
    phase: 'ok',
    lastSyncAt: Number.isNaN(at.getTime()) ? status.lastSyncAt : at.toISOString(),
    progress: { done: total, total },
  };
}

export function failSyncStatus(status: SyncStatus, message: string): SyncStatus {
  return {
    phase: 'error',
    lastSyncAt: status.lastSyncAt,
    progress: { ...status.progress },
    error: message || tr("Ошибка синхронизации"),
  };
}

/** Процент выполнения (0–100; 0 при total = 0). */
export function syncProgressPercent(status: SyncStatus): number {
  const { done, total } = status.progress;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

/** Удобная обёртка-контроллер с инъекцией часов для детерминированных тестов. */
export class SyncStatusTracker {
  private state: SyncStatus = createSyncStatus();

  constructor(private readonly now: () => Date = () => new Date()) {}

  get status(): SyncStatus {
    return cloneStatus(this.state);
  }

  start(total: number): SyncStatus {
    this.state = startSyncStatus(this.state, total);
    return cloneStatus(this.state);
  }

  progress(done: number): SyncStatus {
    this.state = updateSyncProgress(this.state, done);
    return cloneStatus(this.state);
  }

  succeed(at?: Date): SyncStatus {
    this.state = finishSyncStatus(this.state, at ?? this.now());
    return cloneStatus(this.state);
  }

  fail(message: string): SyncStatus {
    this.state = failSyncStatus(this.state, message);
    return cloneStatus(this.state);
  }
}
