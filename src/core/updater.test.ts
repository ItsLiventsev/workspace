import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UPDATE_CHANNEL,
  FALLBACK_APP_VERSION,
  UPDATE_CHANNELS,
  canCheckUpdates,
  channelAllows,
  checkForUpdate,
  compareVersions,
  isNewerVersion,
  isPrereleaseVersion,
  isUpdateChannel,
  loadAppVersion,
  normalizeVersion,
  parseGithubRelease,
  parseVersion,
  type FetchLike,
  type FetchResponseLike,
} from './updater';

const NOW = 1700000000000;

function release(overrides: Record<string, unknown> = {}) {
  return {
    tag_name: 'v0.2.0',
    name: 'itsnotes 0.2.0',
    html_url: 'https://github.com/ItsLiventsev/workspace/releases/tag/v0.2.0',
    body: 'Заметки к релизу',
    published_at: '2027-01-02T10:00:00Z',
    prerelease: false,
    draft: false,
    assets: [
      {
        name: 'itsnotes-setup.exe',
        browser_download_url:
          'https://github.com/ItsLiventsev/workspace/releases/download/v0.2.0/itsnotes-setup.exe',
        size: 1024,
        content_type: 'application/octet-stream',
      },
    ],
    ...overrides,
  };
}

function response(status: number, json: unknown, headers: Record<string, string> = {}): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => json,
  };
}

function fakeFetch(reply: FetchResponseLike | (() => Promise<FetchResponseLike>)): FetchLike {
  return async () => (typeof reply === 'function' ? reply() : reply);
}

describe('updater: semver и каналы', () => {
  it('parseVersion/normalizeVersion', () => {
    expect(parseVersion('v0.2.0')).toMatchObject({ major: 0, minor: 2, patch: 0, prerelease: [] });
    expect(parseVersion('1.2.3-beta.1')).toMatchObject({ major: 1, minor: 2, patch: 3, prerelease: ['beta', '1'] });
    expect(parseVersion('1.2.3+build.7')).toMatchObject({ prerelease: [] });
    expect(parseVersion('not-a-version')).toBeNull();
    expect(parseVersion('')).toBeNull();
    expect(normalizeVersion('v0.2.0')).toBe('0.2.0');
    expect(isPrereleaseVersion('0.2.0-beta.1')).toBe(true);
    expect(isPrereleaseVersion('0.2.0')).toBe(false);
  });

  it('compareVersions: major/minor/patch и prerelease', () => {
    expect(compareVersions('0.2.0', '0.1.0')).toBeGreaterThan(0);
    expect(compareVersions('0.1.0', '0.2.0')).toBeLessThan(0);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-beta.10', '1.0.0-beta.2')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBeLessThan(0);
    expect(compareVersions('1.0.0-1', '1.0.0-alpha')).toBeLessThan(0);
    expect(compareVersions('1.0.0-beta', '1.0.0-beta.1')).toBeLessThan(0);
    expect(compareVersions('bad', '1.0.0')).toBe(0);
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
  });

  it('channelAllows и isUpdateChannel', () => {
    expect(isUpdateChannel('stable')).toBe(true);
    expect(isUpdateChannel('beta')).toBe(true);
    expect(isUpdateChannel('nightly')).toBe(true);
    expect(isUpdateChannel('canary')).toBe(false);
    expect(DEFAULT_UPDATE_CHANNEL).toBe('stable');
    expect(UPDATE_CHANNELS).toEqual(['stable', 'beta', 'nightly']);

    expect(channelAllows('stable', '0.2.0')).toBe(true);
    expect(channelAllows('stable', '0.2.0-beta.1', true)).toBe(false);
    expect(channelAllows('beta', '0.2.0-beta.1', true)).toBe(true);
    expect(channelAllows('beta', '0.2.0-rc.1', true)).toBe(true);
    expect(channelAllows('beta', '0.2.0-nightly.1', true)).toBe(false);
    expect(channelAllows('beta', '0.2.0-alpha.1', true)).toBe(false);
    expect(channelAllows('nightly', '0.2.0-nightly.1', true)).toBe(true);
    expect(channelAllows('nightly', '0.2.0-alpha.1', true)).toBe(true);
  });

  it('loadAppVersion: версия из API или fallback', async () => {
    expect(await loadAppVersion({ getAppVersion: async () => 'v1.2.3' })).toBe('1.2.3');
    expect(await loadAppVersion({ getAppVersion: async () => null })).toBe(FALLBACK_APP_VERSION);
    expect(await loadAppVersion({ getAppVersion: async () => 'garbage' })).toBe(FALLBACK_APP_VERSION);
    expect(await loadAppVersion(null)).toBe(FALLBACK_APP_VERSION);
  });
});

describe('updater: парсинг релиза GitHub', () => {
  it('parseGithubRelease разбирает корректный релиз', () => {
    const r = parseGithubRelease(release());
    expect(r).not.toBeNull();
    expect(r).toMatchObject({
      tagName: 'v0.2.0',
      version: '0.2.0',
      title: 'itsnotes 0.2.0',
      notes: 'Заметки к релизу',
      prerelease: false,
      draft: false,
    });
    expect(r?.assets).toEqual([
      {
        name: 'itsnotes-setup.exe',
        url: 'https://github.com/ItsLiventsev/workspace/releases/download/v0.2.0/itsnotes-setup.exe',
        size: 1024,
        contentType: 'application/octet-stream',
      },
    ]);
  });

  it('parseGithubRelease отклоняет мусор, чужой репозиторий и невалидный тег', () => {
    expect(parseGithubRelease(null)).toBeNull();
    expect(parseGithubRelease({})).toBeNull();
    expect(parseGithubRelease(release({ tag_name: 'nightly' }))).toBeNull();
    expect(
      parseGithubRelease(release({ html_url: 'https://evil.example/releases/tag/v0.2.0' })),
    ).toBeNull();
    expect(
      parseGithubRelease(
        release({
          assets: [
            {
              name: 'x.bin',
              browser_download_url: 'https://evil.example/x.bin',
              size: 1,
            },
          ],
        }),
      )?.assets,
    ).toEqual([]);
  });
});

describe('updater: checkForUpdate', () => {
  it('stable: доступно обновление', async () => {
    const r = await checkForUpdate({
      currentVersion: '0.1.0',
      channel: 'stable',
      now: NOW,
      fetchImpl: fakeFetch(response(200, release())),
    });
    expect(r.status).toBe('available');
    expect(r.currentVersion).toBe('0.1.0');
    expect(r.latest?.version).toBe('0.2.0');
    expect(r.checkedAt).toBe(NOW);
  });

  it('stable: актуальная версия и пропущенная версия', async () => {
    const same = await checkForUpdate({
      currentVersion: '0.2.0',
      now: NOW,
      fetchImpl: fakeFetch(response(200, release())),
    });
    expect(same.status).toBe('up-to-date');

    const skipped = await checkForUpdate({
      currentVersion: '0.1.0',
      skippedVersion: '0.2.0',
      now: NOW,
      fetchImpl: fakeFetch(response(200, release())),
    });
    expect(skipped.status).toBe('skipped');
    expect(skipped.latest?.version).toBe('0.2.0');
  });

  it('stable: 404 → no-releases, 429 → rate-limit, прочие ошибки', async () => {
    expect(
      (await checkForUpdate({ currentVersion: '0.1.0', fetchImpl: fakeFetch(response(404, {})) })).status,
    ).toBe('no-releases');
    expect(
      (await checkForUpdate({ currentVersion: '0.1.0', fetchImpl: fakeFetch(response(429, {})) })).status,
    ).toBe('rate-limit');
    expect(
      (
        await checkForUpdate({
          currentVersion: '0.1.0',
          fetchImpl: fakeFetch(response(403, {}, { 'x-ratelimit-remaining': '0' })),
        })
      ).status,
    ).toBe('rate-limit');
    expect(
      (await checkForUpdate({ currentVersion: '0.1.0', fetchImpl: fakeFetch(response(500, {})) })).status,
    ).toBe('error');
    expect(
      (
        await checkForUpdate({
          currentVersion: '0.1.0',
          fetchImpl: async () => {
            throw new Error('network');
          },
        })
      ).status,
    ).toBe('error');
    expect(
      (
        await checkForUpdate({
          currentVersion: '0.1.0',
          fetchImpl: fakeFetch(() => Promise.resolve({ ...response(200, null), json: async () => { throw new Error('bad'); } })),
        })
      ).status,
    ).toBe('error');
    expect((await checkForUpdate({ currentVersion: '0.1.0', fetchImpl: null })).status).toBe('unsupported');
  });

  it('beta: выбирает максимальную подходящую предрелизную версию', async () => {
    const list = [
      release({ tag_name: 'v0.2.0', html_url: 'https://github.com/ItsLiventsev/workspace/releases/tag/v0.2.0' }),
      release({
        tag_name: 'v0.3.0-beta.1',
        html_url: 'https://github.com/ItsLiventsev/workspace/releases/tag/v0.3.0-beta.1',
        prerelease: true,
      }),
      release({
        tag_name: 'v0.4.0-nightly.1',
        html_url: 'https://github.com/ItsLiventsev/workspace/releases/tag/v0.4.0-nightly.1',
        prerelease: true,
      }),
    ];
    const r = await checkForUpdate({
      currentVersion: '0.1.0',
      channel: 'beta',
      now: NOW,
      fetchImpl: fakeFetch(response(200, list)),
    });
    expect(r.status).toBe('available');
    expect(r.latest?.version).toBe('0.3.0-beta.1');

    const nightly = await checkForUpdate({
      currentVersion: '0.1.0',
      channel: 'nightly',
      now: NOW,
      fetchImpl: fakeFetch(response(200, list)),
    });
    expect(nightly.latest?.version).toBe('0.4.0-nightly.1');
  });

  it('beta: пустой список или только draft → no-releases; стабильный релиз тоже допустим', async () => {
    const empty = await checkForUpdate({
      currentVersion: '0.1.0',
      channel: 'beta',
      fetchImpl: fakeFetch(response(200, [])),
    });
    expect(empty.status).toBe('no-releases');
    const onlyDraft = await checkForUpdate({
      currentVersion: '0.1.0',
      channel: 'beta',
      fetchImpl: fakeFetch(
        response(200, [
          release({ tag_name: 'v0.2.0-beta.1', draft: true, html_url: 'https://github.com/ItsLiventsev/workspace/releases/tag/v0.2.0-beta.1' }),
        ]),
      ),
    });
    expect(onlyDraft.status).toBe('no-releases');
    const stable = await checkForUpdate({
      currentVersion: '0.1.0',
      channel: 'beta',
      fetchImpl: fakeFetch(response(200, [release()])),
    });
    expect(stable.status).toBe('available');
    expect(stable.latest?.version).toBe('0.2.0');
  });

  it('canCheckUpdates: в вебе false, в desktop зависит от fetch', () => {
    expect(canCheckUpdates({ desktop: false, hasFetch: true })).toBe(false);
    expect(canCheckUpdates({ desktop: true, hasFetch: false })).toBe(false);
    expect(canCheckUpdates({ desktop: true, hasFetch: true })).toBe(true);
    expect(canCheckUpdates()).toBe(false);
  });
});