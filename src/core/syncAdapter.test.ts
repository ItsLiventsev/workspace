import { describe, expect, it, vi } from 'vitest';
import {
  DeltaQueue,
  FolderAdapter,
  SyncStatusTracker,
  WebDavAdapter,
  createMemoryFolder,
  createSyncStatus,
  failSyncStatus,
  finishSyncStatus,
  hashContent,
  planDelta,
  startSyncStatus,
  syncProgressPercent,
  updateSyncProgress,
  type LocalFileState,
  type RemoteFileMeta,
  type WebDavTransport,
  type WebDavTransportRequest,
} from './syncAdapter';

function local(path: string, content: string, etag?: string): LocalFileState {
  return { path, hash: hashContent(content), ...(etag !== undefined ? { etag } : {}) };
}

function remote(path: string, content: string, etag = `e-${hashContent(content)}`): RemoteFileMeta {
  return { path, etag, hash: hashContent(content) };
}

describe('syncAdapter: hashContent', () => {
  it('детерминирован и различает разное содержимое', () => {
    expect(hashContent('abc')).toBe(hashContent('abc'));
    expect(hashContent('abc')).not.toBe(hashContent('abd'));
    expect(hashContent('')).toMatch(/^[0-9a-f]+$/);
  });
});

describe('syncAdapter: FolderAdapter и память', () => {
  it('читает, пишет, обновляет ETag и выдаёт снимок', async () => {
    let clock = 1000;
    const folder = createMemoryFolder({ 'b.md': 'B', 'a.md': 'A' }, () => {
      clock += 1;
      return clock;
    });
    expect(await folder.list()).toEqual(['a.md', 'b.md']);
    expect(folder.snapshot()).toEqual({ 'a.md': 'A', 'b.md': 'B' });
    const before = await folder.stat('a.md');
    expect(before?.size).toBe(1);
    // Первый вызов now() — для b.md (1001), второй — для a.md (1002).
    expect(before?.modifiedAt).toBe(1002);
    await folder.write('a.md', 'A2');
    const after = await folder.stat('a.md');
    expect(after?.etag).not.toBe(before?.etag);
    expect((await folder.read('a.md')) ?? '').toBe('A2');
    await folder.remove?.('a.md');
    expect(await folder.read('a.md')).toBeNull();
  });

  it('pull возвращает null для отсутствующего файла и хэш/ETag для существующего', async () => {
    const adapter = new FolderAdapter(createMemoryFolder({ 'notes/a.md': 'Привет' }));
    expect(adapter.name).toBe('folder');
    expect(adapter.capabilities).toMatchObject({ read: true, write: true, etag: true });
    expect(await adapter.pull('notes/a.md')).toMatchObject({
      path: 'notes/a.md',
      content: 'Привет',
      hash: hashContent('Привет'),
    });
    expect(await adapter.pull('нет.md')).toBeNull();
  });

  it('push создаёт файл, проверяет baseEtag и сообщает конфликт', async () => {
    const backend = createMemoryFolder();
    const adapter = new FolderAdapter(backend);
    const created = await adapter.push('a.md', 'v1');
    expect(created.ok).toBe(true);
    expect(created.etag).toBeTruthy();

    const conflict = await adapter.push('a.md', 'v2', { baseEtag: 'чужой-etag' });
    expect(conflict).toMatchObject({ ok: false, conflict: true });
    expect((await backend.read('a.md')) ?? '').toBe('v1');

    const updated = await adapter.push('a.md', 'v2', { baseEtag: created.etag });
    expect(updated.ok).toBe(true);
    expect((await backend.read('a.md')) ?? '').toBe('v2');

    const missingWithBase = await adapter.push('новый.md', 'x', { baseEtag: 'e' });
    expect(missingWithBase.conflict).toBe(true);
  });

  it('list фильтрует по префиксу и сортирует, stat отдаёт ISO-время', async () => {
    const adapter = new FolderAdapter(
      createMemoryFolder({ 'notes/b.md': 'B', 'notes/a.md': 'A', 'sketches/s.json': '{}' }, () => 1700000000000),
      'my-folder',
    );
    expect(adapter.name).toBe('my-folder');
    const notes = await adapter.list('notes/');
    expect(notes.map((m) => m.path)).toEqual(['notes/a.md', 'notes/b.md']);
    expect(notes[0]?.modifiedAt).toBe('2023-11-14T22:13:20.000Z');
    expect(notes[0]?.size).toBe(1);
    expect(await adapter.list()).toHaveLength(3);
    expect(await adapter.stat('нет.md')).toBeNull();
    expect((await adapter.stat('sketches/s.json'))?.path).toBe('sketches/s.json');
  });
});

describe('syncAdapter: WebDavAdapter (без сети)', () => {
  function fakeDav(initial: Record<string, string>) {
    const files = new Map<string, { content: string; etag: string }>();
    let n = 0;
    for (const [path, content] of Object.entries(initial)) {
      n += 1;
      files.set(path, { content, etag: `etag-${n}` });
    }
    const calls: WebDavTransportRequest[] = [];
    const base = 'https://dav.example/remote';
    const transport: WebDavTransport = async (req) => {
      calls.push(req);
      const rel = decodeURIComponent(req.url.slice(base.length)).replace(/^\/+/, '');
      if (req.method === 'GET') {
        const f = files.get(rel);
        if (!f) return { status: 404 };
        return { status: 200, body: f.content, headers: { ETag: `"${f.etag}"` } };
      }
      if (req.method === 'PUT') {
        const ifMatch = req.headers?.['If-Match'];
        const cur = files.get(rel);
        if (ifMatch && (!cur || cur.etag !== ifMatch)) {
          return { status: 412 };
        }
        n += 1;
        const etag = `etag-${n}`;
        files.set(rel, { content: req.body ?? '', etag });
        return { status: 201, headers: { ETag: `"${etag}"` } };
      }
      if (req.method === 'PROPFIND') {
        const depth = req.headers?.Depth ?? '0';
        const dir = rel.replace(/\/+$/, '');
        const entries: string[] = [];
        if (depth === '0') {
          if (!files.has(dir) && !dir.endsWith('/')) {
            if (!files.has(dir)) return { status: 404 };
          }
          const f = files.get(dir);
          if (!f) return { status: 404 };
          entries.push(
            `<d:response><d:href>/${req.url.replace('https://dav.example/', '')}</d:href><d:propstat><d:prop><d:getetag>"${f.etag}"</d:getetag></d:prop></d:propstat></d:response>`,
          );
        } else {
          entries.push(
            `<d:response><d:href>/${dir}/</d:href><d:propstat><d:prop><d:getetag>"dir"</d:getetag></d:prop></d:propstat></d:response>`,
          );
          for (const [path, f] of files) {
            if (path.startsWith(dir ? `${dir}/` : '')) {
              entries.push(
                `<d:response><d:href>/remote/${encodeURIComponent(path)}</d:href><d:propstat><d:prop><d:getetag>"${f.etag}"</d:getetag></d:prop></d:propstat></d:response>`,
              );
            }
          }
        }
        return {
          status: 207,
          body: `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${entries.join('')}</d:multistatus>`,
        };
      }
      return { status: 405 };
    };
    return { transport, files, calls };
  }

  it('без транспорта методы дают понятную ошибку', async () => {
    const adapter = new WebDavAdapter({ baseUrl: 'https://dav.example/remote' });
    await expect(adapter.pull('a.md')).rejects.toThrow(/транспорт не задан/i);
    await expect(adapter.list()).rejects.toThrow(/транспорт не задан/i);
    await expect(adapter.stat('a.md')).rejects.toThrow(/транспорт не задан/i);
    await expect(adapter.push('a.md', 'x')).rejects.toThrow(/транспорт не задан/i);
    expect(adapter.name).toBe('webdav');
    expect(adapter.capabilities.read).toBe(true);
  });

  it('pull/stat обрабатывают 404, кавычки ETag и заголовок авторизации', async () => {
    const { transport, calls } = fakeDav({ 'notes/a.md': 'Привет' });
    const adapter = new WebDavAdapter({
      baseUrl: 'https://dav.example/remote',
      transport,
      authorization: 'Basic abc',
    });
    expect(await adapter.pull('нет.md')).toBeNull();
    const pulled = await adapter.pull('notes/a.md');
    expect(pulled).toMatchObject({ path: 'notes/a.md', content: 'Привет', etag: 'etag-1' });
    expect(pulled?.hash).toBe(hashContent('Привет'));
    expect(await adapter.stat('notes/a.md')).toEqual({ path: 'notes/a.md', etag: 'etag-1' });
    expect(await adapter.stat('нет.md')).toBeNull();
    expect(calls[0]?.headers?.Authorization).toBe('Basic abc');
  });

  it('push: успех, конфликт 412 и прочие ошибки', async () => {
    const { transport } = fakeDav({ 'a.md': 'v1' });
    const adapter = new WebDavAdapter({ baseUrl: 'https://dav.example/remote', transport });
    const ok = await adapter.push('a.md', 'v2');
    expect(ok.ok).toBe(true);
    expect(ok.etag).toBeTruthy();

    const conflict = await adapter.push('a.md', 'v3', { baseEtag: 'старый' });
    expect(conflict).toMatchObject({ ok: false, conflict: true, status: 412 });
    expect(conflict.etag).toBeTruthy();

    const updated = await adapter.push('a.md', 'v3', { baseEtag: ok.etag });
    expect(updated.ok).toBe(true);
    expect((await adapter.pull('a.md'))?.content).toBe('v3');

    const brokenTransport: WebDavTransport = async () => ({ status: 500 });
    const broken = new WebDavAdapter({ baseUrl: 'https://dav.example/remote', transport: brokenTransport });
    expect(await broken.push('a.md', 'x')).toMatchObject({ ok: false, status: 500 });
  });

  it('list разбирает PROPFIND, отбрасывает папку и фильтрует префикс', async () => {
    const { transport } = fakeDav({
      'pages/a.md': 'A',
      'pages/b.md': 'B',
      'sketches/s.json': '{}',
    });
    const adapter = new WebDavAdapter({ baseUrl: 'https://dav.example/remote', transport });
    const listed = await adapter.list('pages/');
    expect(listed.map((m) => m.path)).toEqual(['pages/a.md', 'pages/b.md']);
    expect(listed[0]?.etag).toBe('etag-1');
    expect(await adapter.list()).toHaveLength(3);
  });
});

describe('syncAdapter: planDelta', () => {
  it('без базового состояния: upload/download/skip/conflict', () => {
    const plan = planDelta(
      [local('only-local.md', 'L'), local('same.md', 'S'), local('diff.md', 'A')],
      [remote('only-remote.md', 'R'), remote('same.md', 'S'), remote('diff.md', 'B')],
    );
    expect(plan.counts).toEqual({
      upload: 1,
      download: 1,
      skip: 1,
      conflict: 1,
      'delete-local': 0,
      'delete-remote': 0,
    });
    expect(plan.uploads[0]?.path).toBe('only-local.md');
    expect(plan.downloads[0]?.path).toBe('only-remote.md');
    expect(plan.skips[0]?.path).toBe('same.md');
    expect(plan.conflicts[0]?.path).toBe('diff.md');
    expect(plan.conflicts[0]?.reason).toMatch(/без базового состояния/);
  });

  it('сравнивает по ETag, если хэшей нет', () => {
    const plan = planDelta(
      [{ path: 'a.md', hash: '', etag: 'e1' }],
      [{ path: 'a.md', etag: 'e1' }],
    );
    expect(plan.counts.skip).toBe(1);
    const plan2 = planDelta(
      [{ path: 'a.md', hash: '', etag: 'e1' }],
      [{ path: 'a.md', etag: 'e2' }],
    );
    expect(plan2.counts.conflict).toBe(1);
  });

  it('с базой: правки только с одной стороны', () => {
    const base = { 'a.md': { hash: hashContent('base'), etag: 'e0' } };
    const unchanged = planDelta(
      [local('a.md', 'base')],
      [{ ...remote('a.md', 'base'), etag: 'e0' }],
      base,
    );
    expect(unchanged.counts.skip).toBe(1);

    const localEdit = planDelta(
      [local('a.md', 'local')],
      [{ ...remote('a.md', 'base'), etag: 'e0' }],
      base,
    );
    expect(localEdit.counts.upload).toBe(1);
    expect(localEdit.uploads[0]?.reason).toMatch(/локально/);

    const remoteEdit = planDelta(
      [local('a.md', 'base')],
      [{ ...remote('a.md', 'remote'), etag: 'e1' }],
      base,
    );
    expect(remoteEdit.counts.download).toBe(1);
    expect(remoteEdit.downloads[0]?.reason).toMatch(/сервере/);
  });

  it('с базой: обе стороны изменились — конфликт или одинаковый результат', () => {
    const base = { 'a.md': { hash: hashContent('base') } };
    const conflict = planDelta([local('a.md', 'л')], [remote('a.md', 'с')], base);
    expect(conflict.counts.conflict).toBe(1);
    expect(conflict.conflicts[0]?.reason).toMatch(/и локально, и на сервере/);

    const same = planDelta([local('a.md', 'итог')], [remote('a.md', 'итог')], base);
    expect(same.counts.skip).toBe(1);
    expect(same.skips[0]?.reason).toMatch(/одинаковые правки/);
  });

  it('с базой: удаления распространяются, удаление против правки — конфликт', () => {
    const base = {
      'a.md': { hash: hashContent('A') },
      'b.md': { hash: hashContent('B') },
      'c.md': { hash: hashContent('C') },
      'd.md': { hash: hashContent('D') },
      'e.md': { hash: hashContent('E') },
    };
    const plan = planDelta(
      // a — локально изменён, сервер удалил; b — не изменён, сервер удалил;
      // c — local отсутствует, сервер не изменён; d — local отсутствует, сервер изменён
      [local('a.md', 'A2'), local('b.md', 'B')],
      [remote('c.md', 'C'), remote('d.md', 'D2')],
      base,
    );
    const byPath = Object.fromEntries(plan.items.map((i) => [i.path, i.kind]));
    expect(byPath['a.md']).toBe('conflict');
    expect(byPath['b.md']).toBe('delete-local');
    expect(byPath['c.md']).toBe('delete-remote');
    expect(byPath['d.md']).toBe('conflict');
    // e удалён с обеих сторон
    expect(byPath['e.md']).toBe('skip');
    expect(byPath['e.md'] && plan.skips.find((s) => s.path === 'e.md')?.reason).toMatch(
      /с обеих сторон/,
    );
  });

  it('принимает массивы и объекты, сортирует пути детерминированно', () => {
    const plan = planDelta(
      { b: local('b.md', 'B') },
      [{ path: 'a.md', etag: 'e' }],
    );
    expect(plan.items.map((i) => i.path)).toEqual(['a.md', 'b.md']);
  });
});

describe('syncAdapter: DeltaQueue', () => {
  it('debounce: изменение не готово до истечения задержки, повтор сбрасывает таймер', () => {
    let now = 0;
    const q = new DeltaQueue({ debounceMs: 300, now: () => now });
    q.enqueue('a.md', 'v1');
    expect(q.size).toBe(1);
    expect(q.due(100)).toEqual([]);
    expect(q.nextDueAt()).toBe(300);
    now = 200;
    const updated = q.enqueue('a.md', 'v2');
    expect(updated.updatedAt).toBe(200);
    expect(updated.nextAttemptAt).toBe(500);
    expect(q.due(300)).toEqual([]);
    expect(q.due(500).map((i) => i.content)).toEqual(['v2']);
    expect(q.get('a.md')?.hash).toBe(hashContent('v2'));
  });

  it('выдаёт готовые элементы по пути и удаляет по ack', () => {
    let now = 0;
    const q = new DeltaQueue({ debounceMs: 10, now: () => now });
    q.enqueue('b.md', 'B');
    q.enqueue('a.md', 'A');
    expect(q.pending().map((i) => i.path)).toEqual(['a.md', 'b.md']);
    now = 20;
    expect(q.due(20).map((i) => i.path)).toEqual(['a.md', 'b.md']);
    expect(q.ack('a.md')).toBe(true);
    expect(q.ack('a.md')).toBe(false);
    expect(q.size).toBe(1);
    expect(q.get('a.md')).toBeNull();
  });

  it('retry с экспоненциальной задержкой и сдачей после maxRetries', () => {
    let now = 0;
    const onGiveUp = vi.fn();
    const q = new DeltaQueue({ debounceMs: 0, maxRetries: 3, retryDelayMs: 1000, now: () => now, onGiveUp });
    q.enqueue('a.md', 'x');
    expect(q.due(0)).toHaveLength(1);

    const first = q.fail('a.md', { now: 0 });
    expect(first?.attempts).toBe(1);
    expect(first?.nextAttemptAt).toBe(1000);
    expect(q.due(999)).toEqual([]);
    expect(q.nextDueAt()).toBe(1000);

    const second = q.fail('a.md', { now: 1000 });
    expect(second?.attempts).toBe(2);
    expect(second?.nextAttemptAt).toBe(3000);
    expect(second?.failed).toBeUndefined();

    now = 3000;
    const third = q.fail('a.md', { now: 3000 });
    expect(third?.attempts).toBe(3);
    expect(third?.failed).toBe(true);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
    expect(q.due(10000)).toEqual([]);
    expect(q.nextDueAt()).toBeNull();
    expect(q.stats()).toEqual({ pending: 1, conflicts: 0, failed: 1 });
    expect(q.fail('нет.md')).toBeNull();
  });

  it('конфликт поднимает событие с remoteEtag и блокирует элемент до разрешения', () => {
    let now = 0;
    const onConflict = vi.fn();
    const q = new DeltaQueue({ debounceMs: 0, maxRetries: 5, now: () => now, onConflict });
    q.enqueue('a.md', 'local', { baseEtag: 'e1' });
    const res = q.fail('a.md', { conflict: true, remoteEtag: 'e2', now: 0 });
    expect(res?.conflict).toBe(true);
    expect(res?.attempts).toBe(1);
    expect(onConflict).toHaveBeenCalledWith({
      path: 'a.md',
      localHash: hashContent('local'),
      attempts: 1,
      remoteEtag: 'e2',
    });
    expect(q.due(10_000)).toEqual([]);
    expect(q.nextDueAt()).toBeNull();
    expect(q.stats()).toEqual({ pending: 1, conflicts: 1, failed: 0 });

    const resolved = q.resolveConflict('a.md', 'local', { now: 50 });
    expect(resolved?.conflict).toBeUndefined();
    expect(resolved?.attempts).toBe(0);
    expect(resolved?.nextAttemptAt).toBe(50);
    expect(q.due(50).map((i) => i.content)).toEqual(['local']);

    q.fail('a.md', { conflict: true, now: 60 });
    const dropped = q.resolveConflict('a.md', 'drop');
    expect(dropped?.path).toBe('a.md');
    expect(q.size).toBe(0);
    expect(q.resolveConflict('нет.md', 'drop')).toBeNull();
  });

  it('новая правка сбрасывает конфликт/попытки и сохраняет baseEtag, clear очищает очередь', () => {
    let now = 0;
    const q = new DeltaQueue({ debounceMs: 5, maxRetries: 2, now: () => now });
    q.enqueue('a.md', 'v1', { baseEtag: 'e1' });
    q.fail('a.md', { conflict: true, now: 0 });
    const fresh = q.enqueue('a.md', 'v2');
    expect(fresh.conflict).toBeUndefined();
    expect(fresh.failed).toBeUndefined();
    expect(fresh.attempts).toBe(0);
    expect(fresh.baseEtag).toBe('e1');
    expect(fresh.nextAttemptAt).toBe(5);
    q.fail('a.md', { conflict: true, now: 5 });
    expect(() => q.enqueue('   ', 'x')).toThrow(/Пустой путь/);
    q.clear();
    expect(q.size).toBe(0);
    expect(q.pending()).toEqual([]);
  });
});

describe('syncAdapter: SyncStatus', () => {
  it('чистые переходы idle → syncing → ok / error', () => {
    const idle = createSyncStatus();
    expect(idle).toEqual({ phase: 'idle', lastSyncAt: null, progress: { done: 0, total: 0 } });
    expect(syncProgressPercent(idle)).toBe(0);

    const syncing = startSyncStatus(idle, 4);
    expect(syncing).toEqual({ phase: 'syncing', lastSyncAt: null, progress: { done: 0, total: 4 } });

    const half = updateSyncProgress(syncing, 2);
    expect(half.progress).toEqual({ done: 2, total: 4 });
    expect(syncProgressPercent(half)).toBe(50);
    expect(updateSyncProgress(syncing, 99).progress.done).toBe(4);
    expect(updateSyncProgress(syncing, -3).progress.done).toBe(0);

    const ok = finishSyncStatus(half, new Date('2024-05-01T10:00:00Z'));
    expect(ok).toEqual({
      phase: 'ok',
      lastSyncAt: '2024-05-01T10:00:00.000Z',
      progress: { done: 4, total: 4 },
    });

    const failed = failSyncStatus(ok, 'Сеть недоступна');
    expect(failed.phase).toBe('error');
    expect(failed.error).toBe('Сеть недоступна');
    expect(failed.lastSyncAt).toBe('2024-05-01T10:00:00.000Z');
    expect(failSyncStatus(ok, '').error).toBe('Ошибка синхронизации');
  });

  it('SyncStatusTracker с инъекцией часов', () => {
    const tracker = new SyncStatusTracker(() => new Date('2024-05-01T12:00:00Z'));
    expect(tracker.status.phase).toBe('idle');
    tracker.start(2);
    tracker.progress(1);
    expect(tracker.status.progress).toEqual({ done: 1, total: 2 });
    const ok = tracker.succeed();
    expect(ok.phase).toBe('ok');
    expect(ok.lastSyncAt).toBe('2024-05-01T12:00:00.000Z');
    const err = tracker.fail('Ошибка');
    expect(err.phase).toBe('error');
    expect(err.error).toBe('Ошибка');
    // снимок не мутируется извне (после успеха progress.done === total === 2)
    const snap = tracker.status;
    snap.progress.done = 999;
    expect(tracker.status.progress.done).toBe(2);
  });
});
