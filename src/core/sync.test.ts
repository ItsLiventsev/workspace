import { beforeEach, describe, expect, it } from 'vitest';
import {
  conflictPath,
  hashText,
  loadSyncState,
  parsePropfind,
  syncWithWebDav,
  type SyncConflictInfo,
} from './sync';
import {
  SYNC_BASE_KEY,
  loadSyncBases,
  mergeSyncContents,
  pruneSyncBases,
  saveSyncBases,
  setSyncBase,
} from './syncMerge';
import type { AppSettings } from './settings';
import type { Store } from './store';

interface FakeFile {
  content: string;
  etag: string;
}

class FakeDav {
  files = new Map<string, FakeFile>();
  private seq = 0;

  private xml(items: { href: string; etag: string }[]): string {
    return (
      '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">' +
      items
        .map(
          (i) =>
            `<d:response><d:href>${encodeURI(i.href)}</d:href><d:propstat><d:prop><d:getetag>"${i.etag}"</d:getetag></d:prop></d:propstat></d:response>`,
        )
        .join('') +
      '</d:multistatus>'
    );
  }

  fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const res = (status: number, body = '') =>
      ({ ok: status >= 200 && status < 300, status, text: async () => body }) as unknown as Response;

    if (method === 'MKCOL') return res(201);

    if (method === 'PROPFIND') {
      if (path.endsWith('/')) {
        const items = [...this.files.entries()]
          .filter(([k]) => k.startsWith(path))
          .map(([k, v]) => ({ href: '/' + k, etag: v.etag }));
        return res(207, this.xml(items));
      }
      const f = this.files.get(path);
      if (!f) return res(404);
      return res(207, this.xml([{ href: '/' + path, etag: f.etag }]));
    }

    if (method === 'GET') {
      const f = this.files.get(path);
      if (!f) return res(404);
      return res(200, f.content);
    }

    if (method === 'PUT') {
      const current = this.files.get(path);
      const ifMatch = headers['If-Match'];
      if (ifMatch && current && ifMatch !== current.etag) return res(412);
      this.seq += 1;
      this.files.set(path, { content: String(init?.body ?? ''), etag: `e${this.seq}` });
      return res(current ? 204 : 201);
    }

    return res(405);
  };
}

function makeStore(init: Record<string, string> = {}) {
  const files: Record<string, string> = { ...init };
  const store = {
    kind: 'test',
    files,
    listPages: async () => [],
    savePage: async (p: unknown) => p,
    deletePage: async () => {},
    dump: async () => ({ ...files }),
    writeFile: async (path: string, content: string) => {
      files[path] = content;
    },
  };
  return store as unknown as Store & { files: Record<string, string> };
}

const settings: AppSettings = {
  schemaVersion: 1,
  syncMode: 'webdav',
  webdavUrl: 'https://dav.example.com/',
  webdavUser: 'u',
  webdavPass: 'p',
  autoSync: false,
  ai: { enabled: false, provider: 'openai', baseUrl: '', apiKey: '', model: '' },
  appearance: { accent: 'steel', font: 'golos', fontSize: 15, density: 'normal', radius: 10 },
  general: {
    language: 'ru',
    showTabs: true,
    autoCheckUpdates: true,
    launchAtLogin: false,
    updateChannel: 'stable',
    lastVersion: '',
    lastUpdateCheckAt: 0,
    skippedVersion: '',
  },
  layout: { sidebarWidth: 280, dockWidth: 340, sidebarCollapsedWidth: 56, sidebarOpen: true, dockOpen: false },
};

const NOW = new Date('2027-01-01T12:00:00Z');

beforeEach(() => {
  const map = new Map<string, string>();
  // @ts-expect-error — тестовый localStorage в node-окружении
  globalThis.localStorage = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
});

describe('parsePropfind', () => {
  it('parses href and etag', () => {
    const xml =
      '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/itsnotes/pages/a.md</d:href><d:propstat><d:prop><d:getetag>"e1"</d:getetag></d:prop></d:propstat></d:response></d:multistatus>';
    expect(parsePropfind(xml)).toEqual([{ href: '/itsnotes/pages/a.md', etag: 'e1' }]);
  });
});

describe('conflictPath / hashText', () => {
  it('inserts timestamp before extension', () => {
    expect(conflictPath('pages/Заметка.md', NOW)).toBe('pages/Заметка.conflict-2027-01-01T12-00-00.md');
    expect(conflictPath('sketches/b.json', NOW)).toBe('sketches/b.conflict-2027-01-01T12-00-00.json');
  });

  it('hash is stable', () => {
    expect(hashText('abc')).toBe(hashText('abc'));
    expect(hashText('abc')).not.toBe(hashText('abd'));
  });
});

describe('syncWithWebDav', () => {
  it('uploads local files', async () => {
    const dav = new FakeDav();
    const store = makeStore({
      'pages/Заметка.md': '---\ntitle: Заметка\n---\n\n# Заметка\n',
      'sketches/s1.json': '{"v":1}',
    });
    const r = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(r.uploaded).toBe(2);
    expect(r.errors).toEqual([]);
    expect(dav.files.has('itsnotes/pages/Заметка.md')).toBe(true);
    expect(dav.files.has('itsnotes/sketches/s1.json')).toBe(true);
    expect(Object.keys(loadSyncState())).toHaveLength(2);
  });

  it('downloads remote files', async () => {
    const dav = new FakeDav();
    dav.files.set('itsnotes/pages/Remote.md', { content: '# Remote\n', etag: 'r1' });
    const store = makeStore();
    const r = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(r.downloaded).toBe(1);
    expect(store.files['pages/Remote.md']).toBe('# Remote\n');
  });

  it('skips unchanged files on second sync', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'a' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    const r = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(r.skipped).toBe(1);
    expect(r.uploaded).toBe(0);
    expect(r.downloaded).toBe(0);
  });

  it('uploads local changes', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'v1' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    store.files['pages/A.md'] = 'v2';
    const r = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(r.uploaded).toBe(1);
    expect(dav.files.get('itsnotes/pages/A.md')?.content).toBe('v2');
  });

  it('downloads remote changes', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'v1' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    dav.files.set('itsnotes/pages/A.md', { content: 'v2-remote', etag: 'server-2' });
    const r = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(r.downloaded).toBe(1);
    expect(store.files['pages/A.md']).toBe('v2-remote');
  });

  it('conflict: local wins keeps conflict copy of remote', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'v1' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    store.files['pages/A.md'] = 'local-edit';
    dav.files.set('itsnotes/pages/A.md', { content: 'remote-edit', etag: 'server-2' });

    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      askConflict: () => 'local',
    });
    expect(r.conflicts).toBe(1);
    expect(dav.files.get('itsnotes/pages/A.md')?.content).toBe('local-edit');
    const cpKey = Object.keys(store.files).find((k) => k.includes('.conflict-'));
    expect(cpKey).toBe('pages/A.conflict-2027-01-01T12-00-00.md');
    expect(store.files[cpKey!]).toBe('remote-edit');
  });

  it('conflict: remote wins replaces local and saves local copy', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'v1' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    store.files['pages/A.md'] = 'local-edit';
    dav.files.set('itsnotes/pages/A.md', { content: 'remote-edit', etag: 'server-2' });

    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      askConflict: () => 'remote',
    });
    expect(r.conflicts).toBe(1);
    expect(store.files['pages/A.md']).toBe('remote-edit');
    const cpKey = Object.keys(store.files).find((k) => k.includes('.conflict-'));
    expect(cpKey).toBe('pages/A.conflict-2027-01-01T12-00-00.md');
    expect(store.files[cpKey!]).toBe('local-edit');
  });

  it('conflict with identical content resolves silently', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'same' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    // сервер поменял etag, но содержимое то же; локально тоже без изменений
    dav.files.set('itsnotes/pages/A.md', { content: 'same', etag: 'server-2' });
    const r = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(r.conflicts).toBe(0);
    expect(r.downloaded).toBe(0);
    expect(r.uploaded).toBe(0);
  });

  it('throws without url', async () => {
    const store = makeStore();
    await expect(
      syncWithWebDav(store, { ...settings, webdavUrl: '' }, { fetchImpl: new FakeDav().fetch }),
    ).rejects.toThrow();
  });

  it('auto-merges non-overlapping edits via 3-way merge', async () => {
    const dav = new FakeDav();
    const baseText = ['строка 1', 'строка 2', 'строка 3', 'строка 4', 'строка 5'].join('\n');
    const store = makeStore({ 'pages/A.md': baseText });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(loadSyncBases()['pages/A.md']).toBe(baseText);

    store.files['pages/A.md'] = ['LOCAL', 'строка 2', 'строка 3', 'строка 4', 'строка 5'].join('\n');
    dav.files.set('itsnotes/pages/A.md', {
      content: ['строка 1', 'строка 2', 'строка 3', 'строка 4', 'REMOTE'].join('\n'),
      etag: 'server-2',
    });

    const asks: string[] = [];
    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      askConflict: (path) => {
        asks.push(path);
        return 'local';
      },
    });

    const expected = ['LOCAL', 'строка 2', 'строка 3', 'строка 4', 'REMOTE'].join('\n');
    expect(r.merged).toBe(1);
    expect(r.conflicts).toBe(0);
    expect(r.errors).toEqual([]);
    expect(asks).toEqual([]);
    expect(store.files['pages/A.md']).toBe(expected);
    expect(dav.files.get('itsnotes/pages/A.md')?.content).toBe(expected);
    expect(Object.keys(store.files).some((k) => k.includes('.conflict-'))).toBe(false);
    expect(loadSyncBases()['pages/A.md']).toBe(expected);

    // повторная синхронизация после слияния — всё синхронно, повторного merge нет
    const second = await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });
    expect(second.merged).toBe(0);
    expect(second.conflicts).toBe(0);
    expect(second.uploaded).toBe(0);
    expect(second.downloaded).toBe(0);
  });

  it('conflict: passes threeWayMerge result to askConflict and applies merged markers + saves conflict copy', async () => {
    const dav = new FakeDav();
    const baseText = ['строка 1', 'строка 2', 'строка 3'].join('\n');
    const store = makeStore({ 'pages/A.md': baseText });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });

    store.files['pages/A.md'] = ['строка 1', 'L', 'строка 3'].join('\n');
    dav.files.set('itsnotes/pages/A.md', {
      content: ['строка 1', 'R', 'строка 3'].join('\n'),
      etag: 'server-2',
    });

    let received: SyncConflictInfo | undefined;
    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      askConflict: (_path, info) => {
        received = info;
        return 'merged';
      },
    });

    expect(r.conflicts).toBe(1);
    expect(r.merged).toBe(1);
    expect(r.errors).toEqual([]);
    expect(received?.hasBase).toBe(true);
    expect(received?.base).toBe(baseText);
    expect(received?.local).toBe(['строка 1', 'L', 'строка 3'].join('\n'));
    expect(received?.remote).toBe(['строка 1', 'R', 'строка 3'].join('\n'));
    expect(received?.merged).toContain('<<<<<<< local');
    expect(received?.merged).toContain('=======');
    expect(received?.merged).toContain('>>>>>>> remote');
    expect(received?.conflicts).toHaveLength(1);
    expect(received?.conflicts[0]).toMatchObject({ local: 'L', remote: 'R' });

    const expected = ['строка 1', '<<<<<<< local', 'L', '=======', 'R', '>>>>>>> remote', 'строка 3'].join('\n');
    expect(store.files['pages/A.md']).toBe(expected);
    expect(dav.files.get('itsnotes/pages/A.md')?.content).toBe(expected);
    expect(loadSyncBases()['pages/A.md']).toBe(expected);

    // конфликт-копия серверной версии сохранена
    const cpKey = Object.keys(store.files).find((k) => k.includes('.conflict-'));
    expect(cpKey).toBe('pages/A.conflict-2027-01-01T12-00-00.md');
    expect(store.files[cpKey!]).toBe(['строка 1', 'R', 'строка 3'].join('\n'));
  });

  it('conflict: accepts edited merged text from decision object', async () => {
    const dav = new FakeDav();
    const baseText = 'a\nb\nc';
    const store = makeStore({ 'pages/A.md': baseText });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });

    store.files['pages/A.md'] = 'a\nL\nc';
    dav.files.set('itsnotes/pages/A.md', { content: 'a\nR\nc', etag: 'server-2' });

    const custom = 'a\nL и R\nc';
    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      askConflict: () => ({ choice: 'merged', text: custom }),
    });
    expect(r.conflicts).toBe(1);
    expect(r.merged).toBe(1);
    expect(store.files['pages/A.md']).toBe(custom);
    expect(dav.files.get('itsnotes/pages/A.md')?.content).toBe(custom);
    expect(store.files['pages/A.conflict-2027-01-01T12-00-00.md']).toBe('a\nR\nc');
  });

  it('conflict without saved base falls back to askConflict (no merge, legacy behavior)', async () => {
    const dav = new FakeDav();
    const store = makeStore({ 'pages/A.md': 'v1' });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });

    // имитируем состояние синхронизации от старой версии: базовый снимок потерян
    globalThis.localStorage.removeItem(SYNC_BASE_KEY);
    expect(loadSyncBases()).toEqual({});

    store.files['pages/A.md'] = 'local-edit';
    dav.files.set('itsnotes/pages/A.md', { content: 'remote-edit', etag: 'server-2' });

    let received: SyncConflictInfo | undefined;
    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      askConflict: (_path, info) => {
        received = info;
        return 'local';
      },
    });

    expect(received?.hasBase).toBe(false);
    expect(received?.merged).toBeUndefined();
    expect(received?.conflicts).toEqual([]);
    expect(r.conflicts).toBe(1);
    expect(r.merged).toBe(0);
    expect(dav.files.get('itsnotes/pages/A.md')?.content).toBe('local-edit');
    expect(store.files['pages/A.conflict-2027-01-01T12-00-00.md']).toBe('remote-edit');
  });

  it('useMerge: false keeps legacy local/remote resolution even with base', async () => {
    const dav = new FakeDav();
    const baseText = ['строка 1', 'строка 2', 'строка 3'].join('\n');
    const store = makeStore({ 'pages/A.md': baseText });
    await syncWithWebDav(store, settings, { fetchImpl: dav.fetch, now: () => NOW });

    store.files['pages/A.md'] = ['LOCAL', 'строка 2', 'строка 3'].join('\n');
    dav.files.set('itsnotes/pages/A.md', {
      content: ['строка 1', 'строка 2', 'REMOTE'].join('\n'),
      etag: 'server-2',
    });

    let received: SyncConflictInfo | undefined;
    const r = await syncWithWebDav(store, settings, {
      fetchImpl: dav.fetch,
      now: () => NOW,
      useMerge: false,
      askConflict: (_path, info) => {
        received = info;
        return 'remote';
      },
    });
    expect(r.merged).toBe(0);
    expect(r.conflicts).toBe(1);
    expect(received?.hasBase).toBe(true);
    expect(received?.merged).toBeUndefined();
    expect(received?.conflicts).toEqual([]);
    expect(store.files['pages/A.md']).toBe(['строка 1', 'строка 2', 'REMOTE'].join('\n'));
  });
});

describe('syncMerge', () => {
  it('mergeSyncContents: no-base, clean merge и конфликт с маркерами', () => {
    const noBase = mergeSyncContents({ local: 'L', remote: 'R' });
    expect(noBase.status).toBe('no-base');
    expect(noBase.text).toBe('L');
    expect(noBase.conflicts).toEqual([]);

    const base = ['1', '2', '3'].join('\n');
    const clean = mergeSyncContents({
      base,
      local: ['LOCAL', '2', '3'].join('\n'),
      remote: ['1', '2', 'REMOTE'].join('\n'),
    });
    expect(clean.status).toBe('merged');
    expect(clean.clean).toBe(true);
    expect(clean.text).toBe(['LOCAL', '2', 'REMOTE'].join('\n'));

    const conflict = mergeSyncContents({
      base,
      local: ['1', 'L', '3'].join('\n'),
      remote: ['1', 'R', '3'].join('\n'),
    });
    expect(conflict.status).toBe('conflict');
    expect(conflict.clean).toBe(false);
    expect(conflict.conflicts).toHaveLength(1);
    expect(conflict.text).toContain('<<<<<<< local');
    expect(conflict.text).toContain('>>>>>>> remote');
  });

  it('load/saveSyncBases переживают битый JSON и нестроковые значения', () => {
    localStorage.setItem(SYNC_BASE_KEY, 'не json');
    expect(loadSyncBases()).toEqual({});
    localStorage.setItem(SYNC_BASE_KEY, JSON.stringify({ 'pages/A.md': 'a', bad: 42 }));
    expect(loadSyncBases()).toEqual({ 'pages/A.md': 'a' });
  });

  it('setSyncBase обновляет свежесть, pruneSyncBases удаляет лишние пути', () => {
    const bases: Record<string, string> = {};
    setSyncBase(bases, 'pages/A.md', 'a1');
    setSyncBase(bases, 'pages/B.md', 'b1');
    setSyncBase(bases, 'pages/A.md', 'a2');
    expect(Object.keys(bases)).toEqual(['pages/B.md', 'pages/A.md']);
    expect(bases['pages/A.md']).toBe('a2');

    pruneSyncBases(bases, new Set(['pages/A.md']));
    expect(Object.keys(bases)).toEqual(['pages/A.md']);
    saveSyncBases(bases);
    expect(loadSyncBases()).toEqual({ 'pages/A.md': 'a2' });
  });
});
