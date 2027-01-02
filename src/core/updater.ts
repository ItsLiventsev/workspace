import { tr } from './i18n';
/**
 * Проверка обновлений itsnotes по GitHub Releases API.
 *
 * Никаких зависимостей и никакой автоустановки: модуль только сравнивает
 * версии, выбирает подходящий релиз по каналу (stable/beta/nightly) и
 * возвращает структурированный результат для UI.
 */

export type UpdateChannel = 'stable' | 'beta' | 'nightly';

export const UPDATE_CHANNELS: readonly UpdateChannel[] = ['stable', 'beta', 'nightly'];
export const DEFAULT_UPDATE_CHANNEL: UpdateChannel = 'stable';

export const GITHUB_REPO = 'ItsLiventsev/workspace';
export const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;

/** Версия-заглушка для веба/тестов; в Electron актуальную версию даёт main через IPC. */
export const FALLBACK_APP_VERSION = '0.1.0';

export function isUpdateChannel(v: unknown): v is UpdateChannel {
  return v === 'stable' || v === 'beta' || v === 'nightly';
}

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

/** Разбирает semver с необязательным префиксом v и суффиксом +build. */
export function parseVersion(input: unknown): ParsedVersion | null {
  if (typeof input !== 'string') return null;
  const m = input.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.').filter((s) => s.length > 0) : [],
  };
}

export function normalizeVersion(input: string): string {
  return input.trim().replace(/^v/i, '');
}

export function isPrereleaseVersion(version: string): boolean {
  const p = parseVersion(version);
  return !!p && p.prerelease.length > 0;
}

/**
 * Сравнение версий по semver: <0 — a старее b, 0 — равны, >0 — a новее b.
 * Некорректные версии считаются равными (0), чтобы не предлагать случайное обновление.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (pa[key] !== pb[key]) return pa[key] > pb[key] ? 1 : -1;
  }
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const max = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < max; i++) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null) {
      if (nx !== ny) return nx > ny ? 1 : -1;
    } else if (nx !== null) {
      return -1;
    } else if (ny !== null) {
      return 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

/** true, если latest новее current. */
export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

/** Допускает ли канал релиз с такой версией/признаком prerelease. */
export function channelAllows(
  channel: UpdateChannel,
  version: string,
  releasePrerelease = false,
): boolean {
  if (channel === 'nightly') return true;
  const pre = isPrereleaseVersion(version);
  if (channel === 'stable') return !pre && !releasePrerelease;
  // beta: стабильные, beta/rc; nightly/alpha/dev — только в nightly.
  if (!pre && !releasePrerelease) return true;
  const parsed = parseVersion(version);
  const id = parsed ? parsed.prerelease.join('.') : '';
  return !/(nightly|alpha|dev)/i.test(id);
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
  contentType: string;
}

export interface ReleaseInfo {
  tagName: string;
  version: string;
  title: string;
  htmlUrl: string;
  notes: string;
  publishedAt: string;
  prerelease: boolean;
  draft: boolean;
  assets: ReleaseAsset[];
}

function isAllowedReleaseUrl(url: string): boolean {
  return url.startsWith(`https://github.com/${GITHUB_REPO}/releases`);
}

/** Разбирает объект релиза GitHub API; возвращает null для мусора/чужих ссылок. */
export function parseGithubRelease(raw: unknown): ReleaseInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const tag = typeof o.tag_name === 'string' ? o.tag_name : '';
  const version = normalizeVersion(tag);
  if (!version || !parseVersion(version)) return null;
  const htmlUrl = typeof o.html_url === 'string' ? o.html_url : '';
  if (!isAllowedReleaseUrl(htmlUrl)) return null;
  const assetsRaw = Array.isArray(o.assets) ? o.assets : [];
  const assets: ReleaseAsset[] = [];
  for (const item of assetsRaw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    const url = typeof a.browser_download_url === 'string' ? a.browser_download_url : '';
    const name = typeof a.name === 'string' ? a.name : '';
    if (!url || !name || !url.startsWith('https://github.com/')) continue;
    assets.push({
      name,
      url,
      size: typeof a.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
      contentType: typeof a.content_type === 'string' ? a.content_type : '',
    });
  }
  return {
    tagName: tag,
    version,
    title: typeof o.name === 'string' && o.name.trim() ? o.name : tag,
    htmlUrl,
    notes: typeof o.body === 'string' ? o.body : '',
    publishedAt: typeof o.published_at === 'string' ? o.published_at : '',
    prerelease: o.prerelease === true,
    draft: o.draft === true,
    assets,
  };
}

export type UpdateStatus =
  | 'available'
  | 'up-to-date'
  | 'skipped'
  | 'no-releases'
  | 'rate-limit'
  | 'error'
  | 'unsupported';

export interface CheckResult {
  status: UpdateStatus;
  currentVersion: string;
  latest?: ReleaseInfo;
  checkedAt: number;
  message?: string;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}

export type FetchLike = (
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

export interface CheckUpdateOptions {
  currentVersion?: string;
  channel?: UpdateChannel;
  skippedVersion?: string;
  timeoutMs?: number;
  now?: number;
  fetchImpl?: FetchLike | null;
}

/** Проверка обновлений по GitHub Releases API. Без сети/в вебе клиент не вызывается. */
export async function checkForUpdate(opts: CheckUpdateOptions = {}): Promise<CheckResult> {
  const currentVersion = opts.currentVersion ?? FALLBACK_APP_VERSION;
  const channel = isUpdateChannel(opts.channel) ? opts.channel : DEFAULT_UPDATE_CHANNEL;
  const now = opts.now ?? Date.now();
  const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 8000;
  const fetchImpl =
    opts.fetchImpl !== undefined
      ? opts.fetchImpl
      : typeof fetch === 'function'
        ? (fetch as unknown as FetchLike)
        : null;

  if (!fetchImpl) {
    return {
      status: 'unsupported',
      currentVersion,
      checkedAt: now,
      message: tr("Проверка обновлений недоступна в этой среде."),
    };
  }

  const url =
    channel === 'stable'
      ? `${GITHUB_API_BASE}/releases/latest`
      : `${GITHUB_API_BASE}/releases?per_page=20`;

  let response: FetchResponseLike;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'itsnotes-updater',
        },
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  } catch {
    return {
      status: 'error',
      currentVersion,
      checkedAt: now,
      message: tr("Не удалось связаться с GitHub. Проверьте подключение к сети."),
    };
  }

  if (response.status === 404) {
    return {
      status: 'no-releases',
      currentVersion,
      checkedAt: now,
      message: tr("Релизов пока нет."),
    };
  }
  const remaining = response.headers?.get?.('x-ratelimit-remaining');
  if (response.status === 429 || (response.status === 403 && remaining === '0')) {
    return {
      status: 'rate-limit',
      currentVersion,
      checkedAt: now,
      message: tr("Превышен лимит запросов к GitHub API. Попробуйте позже."),
    };
  }
  if (!response.ok) {
    return {
      status: 'error',
      currentVersion,
      checkedAt: now,
      message: tr("GitHub ответил ошибкой {0}.", response.status),
    };
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return {
      status: 'error',
      currentVersion,
      checkedAt: now,
      message: tr("Некорректный ответ GitHub API."),
    };
  }

  let release: ReleaseInfo | null = null;
  if (channel === 'stable') {
    release = parseGithubRelease(json);
    if (release && (!channelAllows(channel, release.version, release.prerelease) || release.draft)) {
      release = null;
    }
  } else {
    const list = Array.isArray(json) ? json : [];
    const candidates = list
      .map(parseGithubRelease)
      .filter((r): r is ReleaseInfo => !!r && !r.draft && channelAllows(channel, r.version, r.prerelease))
      .sort((a, b) => compareVersions(b.version, a.version));
    release = candidates[0] ?? null;
  }

  if (!release) {
    return {
      status: 'no-releases',
      currentVersion,
      checkedAt: now,
      message: tr("Подходящих релизов пока нет."),
    };
  }

  if (opts.skippedVersion && compareVersions(release.version, opts.skippedVersion) === 0) {
    return {
      status: 'skipped',
      currentVersion,
      latest: release,
      checkedAt: now,
      message: tr("Версия {0} пропущена.", release.version),
    };
  }

  if (compareVersions(release.version, currentVersion) > 0) {
    return { status: 'available', currentVersion, latest: release, checkedAt: now };
  }
  return { status: 'up-to-date', currentVersion, latest: release, checkedAt: now };
}

/** В вебе проверка отключена; в Electron — доступна при наличии fetch. */
export function canCheckUpdates(env?: { desktop?: boolean; hasFetch?: boolean }): boolean {
  const desktop =
    env?.desktop ??
    (typeof window !== 'undefined' && !!(window as unknown as { itsnotes?: unknown }).itsnotes);
  const hasFetch = env?.hasFetch ?? typeof fetch === 'function';
  return desktop && hasFetch;
}

export interface AppVersionApi {
  getAppVersion?: () => Promise<string | null>;
}

/** Актуальная версия приложения: из Electron main через IPC, иначе — fallback. */
export async function loadAppVersion(api: AppVersionApi | null | undefined): Promise<string> {
  try {
    const v = await api?.getAppVersion?.();
    if (typeof v === 'string' && parseVersion(v)) return normalizeVersion(v);
  } catch {
    /* fallback */
  }
  return FALLBACK_APP_VERSION;
}