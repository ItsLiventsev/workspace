import { tr } from './i18n';
import type { AppSettings } from './settings';
import type { Store } from './store';
import { basicAuth, davUrl, webdavPut, type FetchLike } from './webdav';
import type { MergeConflict } from './merge3';
import {
  loadSyncBases,
  mergeSyncContents,
  pruneSyncBases,
  saveSyncBases,
  setSyncBase,
  type SyncBases,
} from './syncMerge';

export interface SyncStateEntry {
  etag: string;
  hash: string;
}

export type SyncState = Record<string, SyncStateEntry>;

/** Выбор пользователя при конфликте: локальная, серверная или объединённая версия. */
export type ConflictChoice = 'local' | 'remote' | 'merged';

/** Подробности конфликта для askConflict / UI разрешения конфликтов. */
export interface SyncConflictInfo {
  path: string;
  /** Есть ли сохранённый базовый снимок (общий предок) для 3-way merge. */
  hasBase: boolean;
  base?: string;
  local: string;
  remote?: string;
  /** Результат merge3: автослияние или текст с маркерами конфликтов. */
  merged?: string;
  /** Пересекающиеся фрагменты (пусто при автослиянии и без base). */
  conflicts: MergeConflict[];
  /** true, если слияние чистое (для неконфликтного случая askConflict не вызывается). */
  autoMerged: boolean;
}

export interface SyncConflictDecision {
  choice: ConflictChoice;
  /** Итоговый текст (например, отредактированная объединённая версия). */
  text?: string;
}

export type SyncConflictAnswer = ConflictChoice | SyncConflictDecision;

export interface SyncOptions {
  fetchImpl?: FetchLike;
  /**
   * Ответ пользователя на конфликт.
   * Обратная совместимость: старый вид `(path) => 'local' | 'remote'`.
   * При наличии base передаётся info с результатом merge3 (merged / conflicts).
   */
  askConflict?: (
    path: string,
    info?: SyncConflictInfo,
  ) => Promise<SyncConflictAnswer> | SyncConflictAnswer;
  now?: () => Date;
  /** Использовать 3-way merge при наличии базового снимка (по умолчанию true). */
  useMerge?: boolean;
}

export interface SyncSummary {
  uploaded: number;
  downloaded: number;
  /** Файлы, слитые через 3-way merge (автоматически или по выбору «объединённая»). */
  merged: number;
  conflicts: number;
  skipped: number;
  errors: string[];
}

const STATE_KEY = 'itsnotes.webdav.state';

export function loadSyncState(): SyncState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SyncState) : {};
  } catch {
    return {};
  }
}

export function saveSyncState(s: SyncState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* переполнение localStorage — игнорируем */
  }
}

export function hashText(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

/** Имя конфликт-копии: <имя>.conflict-<timestamp>.<ext> (расширение сохраняется). */
export function conflictPath(path: string, date = new Date()): string {
  const stamp = date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const slash = path.lastIndexOf('/');
  const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
  const file = slash >= 0 ? path.slice(slash + 1) : path;
  const dot = file.lastIndexOf('.');
  const base = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : '';
  return `${dir}${base}.conflict-${stamp}${ext}`;
}

export function parsePropfind(xml: string): { href: string; etag: string }[] {
  const out: { href: string; etag: string }[] = [];
  const blocks = xml.match(/<(?:[a-z0-9]+:)?response\b[\s\S]*?<\/(?:[a-z0-9]+:)?response>/gi) ?? [];
  for (const b of blocks) {
    const hrefM = /<(?:[a-z0-9]+:)?href\b[^>]*>([^<]*)<\/(?:[a-z0-9]+:)?href>/i.exec(b);
    if (!hrefM) continue;
    const etagM = /<(?:[a-z0-9]+:)?getetag\b[^>]*>([^<]*)<\/(?:[a-z0-9]+:)?getetag>/i.exec(b);
    const etag = (etagM?.[1] ?? '').replace(/&quot;/g, '"').trim().replace(/^"|"$/g, '');
    out.push({ href: hrefM[1].trim(), etag });
  }
  return out;
}

async function davList(
  url: string,
  user: string,
  pass: string,
  f: FetchLike,
): Promise<{ href: string; etag: string }[]> {
  const headers: Record<string, string> = {
    Depth: '1',
    'Content-Type': 'application/xml; charset=utf-8',
  };
  const a = basicAuth(user, pass);
  if (a) headers.Authorization = a;
  const res = await f(url, {
    method: 'PROPFIND',
    headers,
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>',
  });
  if (!(res.ok || res.status === 207)) throw new Error(`PROPFIND ${res.status}`);
  return parsePropfind(await res.text());
}

export async function listRemote(
  base: string,
  user: string,
  pass: string,
  f: FetchLike,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const folder of ['pages', 'sketches']) {
    let items: { href: string; etag: string }[] = [];
    try {
      items = await davList(`${base}/${folder}/`, user, pass, f);
    } catch {
      continue;
    }
    for (const it of items) {
      const href = it.href.replace(/\/+$/, '');
      if (href.endsWith(`/${folder}`)) continue;
      const name = decodeURIComponent(href.split('/').pop() ?? '');
      if (name) out[`${folder}/${name}`] = it.etag;
    }
  }
  return out;
}

async function davGet(url: string, user: string, pass: string, f: FetchLike): Promise<string | null> {
  const headers: Record<string, string> = {};
  const a = basicAuth(user, pass);
  if (a) headers.Authorization = a;
  try {
    const res = await f(url, { method: 'GET', headers });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function davEtag(url: string, user: string, pass: string, f: FetchLike): Promise<string> {
  try {
    const headers: Record<string, string> = {
      Depth: '0',
      'Content-Type': 'application/xml; charset=utf-8',
    };
    const a = basicAuth(user, pass);
    if (a) headers.Authorization = a;
    const res = await f(url, {
      method: 'PROPFIND',
      headers,
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>',
    });
    if (!(res.ok || res.status === 207)) return '';
    const items = parsePropfind(await res.text());
    return items[0]?.etag ?? '';
  } catch {
    return '';
  }
}

async function mkcol(url: string, user: string, pass: string, f: FetchLike): Promise<void> {
  const headers: Record<string, string> = {};
  const a = basicAuth(user, pass);
  if (a) headers.Authorization = a;
  try {
    await f(url, { method: 'MKCOL', headers });
  } catch {
    /* папка уже есть или сервер не поддерживает MKCOL — не критично */
  }
}

/**
 * Двусторонняя синхронизация сторежки с WebDAV-папкой `<url>/itsnotes`:
 * - локальные изменения уходят на сервер (PUT, If-Match по сохранённому ETag),
 * - серверные изменения приходят локально (GET + writeFile),
 * - при конфликте с сохранённым базовым снимком выполняется 3-way merge
 *   (непересекающиеся правки сливаются автоматически, пересекающиеся — через
 *   askConflict с результатом merge3 и маркерами), затем сохраняется конфликт-копия.
 *   Без базового снимка — прежнее поведение: вопрос «локально / сервер».
 */
export async function syncWithWebDav(
  store: Store,
  settings: AppSettings,
  opts: SyncOptions = {},
): Promise<SyncSummary> {
  const f = opts.fetchImpl ?? fetch;
  const user = settings.webdavUser;
  const pass = settings.webdavPass;
  const now = opts.now ?? (() => new Date());
  const useMerge = opts.useMerge !== false;
  const summary: SyncSummary = {
    uploaded: 0,
    downloaded: 0,
    merged: 0,
    conflicts: 0,
    skipped: 0,
    errors: [],
  };

  if (!settings.webdavUrl.trim()) throw new Error(tr("Не указан адрес WebDAV"));
  const base = davUrl(settings.webdavUrl, 'itsnotes');

  await mkcol(base, user, pass, f);
  await mkcol(`${base}/pages`, user, pass, f);
  await mkcol(`${base}/sketches`, user, pass, f);

  const local = await store.dump();
  const remote = await listRemote(base, user, pass, f);
  const state = loadSyncState();
  const nextState: SyncState = { ...state };
  const bases: SyncBases = loadSyncBases();

  const paths = new Set<string>([...Object.keys(local), ...Object.keys(remote)]);

  for (const path of paths) {
    const lc = local[path];
    const re = remote[path];
    const st = state[path];
    const lh = lc !== undefined ? hashText(lc) : null;
    const localChanged = lc !== undefined && (!st || st.hash !== lh);
    const remoteChanged = re !== undefined && (!st || st.etag !== re);
    const fileUrl = `${base}/${path}`;

    /**
     * Разрешение конфликта (локально и на сервере разные версии).
     * При наличии base — merge3(base, local, remote): чистое слияние применяется
     * автоматически; при пересечениях спрашиваем askConflict и сохраняем
     * конфликт-копию. Без base — прежний выбор «локальная / серверная».
     */
    const resolveConflict = async (remoteContent: string | null): Promise<void> => {
      const localText = lc as string;
      const baseText = bases[path];
      const hasRemote = remoteContent != null;
      const outcome =
        useMerge && baseText !== undefined && hasRemote
          ? mergeSyncContents({ base: baseText, local: localText, remote: remoteContent as string })
          : null;

      // Автослияние непересекающихся правок: без вопроса и без конфликт-копии.
      if (outcome && outcome.status === 'merged') {
        const mergedText = outcome.text;
        await store.writeFile(path, mergedText);
        const put = await webdavPut(fileUrl, user, pass, mergedText, re, f);
        if (put.ok) {
          summary.merged += 1;
          setSyncBase(bases, path, mergedText);
          nextState[path] = {
            etag: await davEtag(fileUrl, user, pass, f),
            hash: hashText(mergedText),
          };
        } else {
          summary.errors.push(`${path}: PUT ${put.status}`);
        }
        return;
      }

      summary.conflicts += 1;
      const info: SyncConflictInfo = {
        path,
        hasBase: baseText !== undefined,
        ...(baseText !== undefined ? { base: baseText } : {}),
        local: localText,
        ...(hasRemote ? { remote: remoteContent as string } : {}),
        ...(outcome ? { merged: outcome.text, conflicts: outcome.conflicts } : { conflicts: [] }),
        autoMerged: false,
      };
      const raw = opts.askConflict ? await opts.askConflict(path, info) : 'local';
      const decision: SyncConflictDecision =
        typeof raw === 'string'
          ? { choice: raw }
          : raw && typeof raw === 'object'
            ? raw
            : { choice: 'local' };
      const choice: ConflictChoice =
        decision.choice === 'remote' || decision.choice === 'merged' ? decision.choice : 'local';
      const cp = conflictPath(path, now());

      if (choice === 'remote' && hasRemote) {
        const remoteText = remoteContent as string;
        await store.writeFile(cp, localText);
        await store.writeFile(path, remoteText);
        summary.downloaded += 1;
        setSyncBase(bases, path, remoteText);
        setSyncBase(bases, cp, localText);
        nextState[path] = { etag: re ?? '', hash: hashText(remoteText) };
        nextState[cp] = { etag: '', hash: hashText(localText) };
        return;
      }

      if (choice === 'merged' && (decision.text !== undefined || outcome)) {
        const mergedText = decision.text !== undefined ? decision.text : (outcome as { text: string }).text;
        if (hasRemote) await store.writeFile(cp, remoteContent as string);
        await store.writeFile(path, mergedText);
        const put = await webdavPut(fileUrl, user, pass, mergedText, re, f);
        if (put.ok) summary.merged += 1;
        else summary.errors.push(`${path}: PUT ${put.status}`);
        setSyncBase(bases, path, mergedText);
        if (hasRemote) setSyncBase(bases, cp, remoteContent as string);
        nextState[path] = { etag: await davEtag(fileUrl, user, pass, f), hash: hashText(mergedText) };
        if (hasRemote) nextState[cp] = { etag: '', hash: hashText(remoteContent as string) };
        return;
      }

      // 'local' (и прежний default): локальная версия уходит на сервер,
      // серверная сохраняется конфликт-копией.
      if (hasRemote) await store.writeFile(cp, remoteContent as string);
      const put = await webdavPut(fileUrl, user, pass, localText, re, f);
      if (put.ok) summary.uploaded += 1;
      else summary.errors.push(`${path}: PUT ${put.status}`);
      setSyncBase(bases, path, localText);
      if (hasRemote) setSyncBase(bases, cp, remoteContent as string);
      nextState[path] = { etag: await davEtag(fileUrl, user, pass, f), hash: lh ?? '' };
      if (hasRemote) nextState[cp] = { etag: '', hash: hashText(remoteContent as string) };
    };

    try {
      if (lc !== undefined && re === undefined) {
        const put = await webdavPut(fileUrl, user, pass, lc, undefined, f);
        if (put.ok) {
          summary.uploaded += 1;
          setSyncBase(bases, path, lc);
          nextState[path] = { etag: await davEtag(fileUrl, user, pass, f), hash: lh ?? '' };
        } else {
          summary.errors.push(`${path}: PUT ${put.status}`);
        }
        continue;
      }

      if (lc === undefined && re !== undefined) {
        const content = await davGet(fileUrl, user, pass, f);
        if (content == null) {
          summary.errors.push(tr("{0}: GET не удался", path));
        } else {
          await store.writeFile(path, content);
          summary.downloaded += 1;
          setSyncBase(bases, path, content);
          nextState[path] = { etag: re, hash: hashText(content) };
        }
        continue;
      }

      if (lc === undefined || re === undefined) continue;

      if (!localChanged && !remoteChanged) {
        // файл не менялся — при отсутствии снимка (старое состояние) запоминаем текущий
        if (bases[path] === undefined) setSyncBase(bases, path, lc);
        summary.skipped += 1;
        continue;
      }

      if (localChanged && !remoteChanged) {
        const put = await webdavPut(fileUrl, user, pass, lc, re, f);
        if (put.ok) {
          summary.uploaded += 1;
          setSyncBase(bases, path, lc);
          nextState[path] = { etag: await davEtag(fileUrl, user, pass, f), hash: lh ?? '' };
        } else if (put.conflict) {
          await resolveConflict(await davGet(fileUrl, user, pass, f));
        } else {
          summary.errors.push(`${path}: PUT ${put.status}`);
        }
        continue;
      }

      if (!localChanged && remoteChanged) {
        const content = await davGet(fileUrl, user, pass, f);
        if (content == null) {
          summary.errors.push(tr("{0}: GET не удался", path));
        } else if (hashText(content) === lh) {
          // содержимое фактически не изменилось — только обновляем ETag в состоянии
          if (bases[path] === undefined) setSyncBase(bases, path, lc);
          nextState[path] = { etag: re, hash: lh ?? '' };
          summary.skipped += 1;
        } else {
          await store.writeFile(path, content);
          summary.downloaded += 1;
          setSyncBase(bases, path, content);
          nextState[path] = { etag: re, hash: hashText(content) };
        }
        continue;
      }

      // изменились и локально, и на сервере
      const content = await davGet(fileUrl, user, pass, f);
      if (content != null && hashText(content) === lh) {
        setSyncBase(bases, path, lc);
        nextState[path] = { etag: re, hash: lh ?? '' };
        summary.skipped += 1;
        continue;
      }
      await resolveConflict(content);
    } catch (e) {
      summary.errors.push(`${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Снимки удалённых/пропавших путей больше не нужны.
  pruneSyncBases(bases, new Set(Object.keys(nextState)));
  saveSyncState(nextState);
  saveSyncBases(bases);
  return summary;
}
