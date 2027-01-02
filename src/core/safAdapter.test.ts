import { describe, expect, it } from 'vitest';
import {
  buildSafManifest,
  createSafAdapter,
  isBinaryMime,
  isContentUri,
  joinSafPath,
  mimeToExt,
  normalizeSafPath,
  SafError,
  toRelativeSafPath,
} from './safAdapter';
import type {
  SafBridge,
  SafBridgeEntry,
  SafErrorCode,
  SafManifestEntry,
} from './safAdapter';

const AUTHORITY = 'com.android.externalstorage.documents';
const TREE_ID = 'primary:Notes';
const TREE = `content://${AUTHORITY}/tree/${encodeURIComponent(TREE_ID)}`;

interface FakeNode {
  isDir: boolean;
  content: string;
  mtimeMs: number;
}

const utf8 = new TextEncoder();

/** In-memory реализация SafBridge: дерево `primary:Notes` с узлами по docId. */
function createFakeBridge(initial: Record<string, string | null> = {}) {
  const nodes = new Map<string, FakeNode>();
  nodes.set(TREE_ID, { isDir: true, content: '', mtimeMs: 1000 });

  function ensureDirPath(relDir: string): void {
    if (!relDir) return;
    let cur = TREE_ID;
    for (const part of relDir.split('/')) {
      if (!part) continue;
      cur = `${cur}/${part}`;
      const existing = nodes.get(cur);
      if (!existing) nodes.set(cur, { isDir: true, content: '', mtimeMs: 1000 });
      else if (!existing.isDir) throw new Error(`Конфликт seed: ${cur} уже файл`);
    }
  }

  for (const [assetPath, value] of Object.entries(initial)) {
    const clean = assetPath.replace(/\/+$/, '');
    if (value === null) {
      ensureDirPath(clean);
      continue;
    }
    const slash = clean.lastIndexOf('/');
    if (slash > 0) ensureDirPath(clean.slice(0, slash));
    nodes.set(`${TREE_ID}/${clean}`, { isDir: false, content: value, mtimeMs: 2000 });
  }

  function docIdFromUri(uri: string): string {
    const m = /\/document\/([^/?#]+)/.exec(uri);
    if (!m || !m[1]) {
      throw Object.assign(new Error(`Некорректный URI: ${uri}`), { code: 'EINVAL' });
    }
    return decodeURIComponent(m[1]);
  }

  function splitDoc(docId: string): { parent: string; name: string } {
    const idx = docId.lastIndexOf('/');
    if (idx < 0) return { parent: '', name: docId };
    return { parent: docId.slice(0, idx), name: docId.slice(idx + 1) };
  }

  const bridge: SafBridge = {
    async stat(uri) {
      const node = nodes.get(docIdFromUri(uri));
      if (!node) return null;
      return {
        isDir: node.isDir,
        size: node.isDir ? 0 : utf8.encode(node.content).length,
        mtimeMs: node.mtimeMs,
      };
    },
    async list(uri) {
      const id = docIdFromUri(uri);
      const node = nodes.get(id);
      if (!node) throw Object.assign(new Error(`Нет каталога: ${id}`), { code: 'ENOENT' });
      if (!node.isDir) throw Object.assign(new Error(`Не каталог: ${id}`), { code: 'ENOTDIR' });
      const prefix = `${id}/`;
      const result: SafBridgeEntry[] = [];
      for (const [key, child] of nodes) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        if (rest.includes('/')) continue;
        result.push({
          name: rest,
          isDir: child.isDir,
          size: child.isDir ? 0 : utf8.encode(child.content).length,
          mtimeMs: child.mtimeMs,
        });
      }
      return result;
    },
    async read(uri) {
      const id = docIdFromUri(uri);
      const node = nodes.get(id);
      if (!node) throw Object.assign(new Error(`Нет файла: ${id}`), { code: 'ENOENT' });
      if (node.isDir) throw Object.assign(new Error(`Это каталог: ${id}`), { code: 'EISDIR' });
      return node.content;
    },
    async write(uri, data) {
      const id = docIdFromUri(uri);
      const { parent } = splitDoc(id);
      const parentNode = nodes.get(parent);
      if (!parentNode || !parentNode.isDir) {
        throw Object.assign(new Error(`Нет родителя: ${parent}`), { code: 'ENOENT' });
      }
      const existing = nodes.get(id);
      if (existing?.isDir) {
        throw Object.assign(new Error(`Это каталог: ${id}`), { code: 'EISDIR' });
      }
      nodes.set(id, { isDir: false, content: data, mtimeMs: 3000 });
    },
    async mkdir(uri) {
      const id = docIdFromUri(uri);
      const existing = nodes.get(id);
      if (existing?.isDir) return;
      if (existing) throw Object.assign(new Error(`Уже файл: ${id}`), { code: 'EEXIST' });
      const { parent } = splitDoc(id);
      const parentNode = nodes.get(parent);
      if (!parentNode || !parentNode.isDir) {
        throw Object.assign(new Error(`Нет родителя: ${parent}`), { code: 'ENOENT' });
      }
      nodes.set(id, { isDir: true, content: '', mtimeMs: 3000 });
    },
    async delete(uri) {
      const id = docIdFromUri(uri);
      const node = nodes.get(id);
      if (!node) throw Object.assign(new Error(`Нет элемента: ${id}`), { code: 'ENOENT' });
      if (node.isDir) {
        const prefix = `${id}/`;
        for (const key of nodes.keys()) {
          if (key.startsWith(prefix)) {
            throw Object.assign(new Error(`Каталог не пуст: ${id}`), { code: 'ENOTEMPTY' });
          }
        }
      }
      nodes.delete(id);
    },
  };

  return { bridge, nodes, docIdFromUri, ensureDirPath };
}

function fileUri(rel: string): string {
  const docId = rel ? `${TREE_ID}/${rel}` : TREE_ID;
  return `content://${AUTHORITY}/tree/${encodeURIComponent(TREE_ID)}/document/${encodeURIComponent(docId)}`;
}

async function expectSafError(promise: Promise<unknown>, code: SafErrorCode): Promise<SafError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SafError);
    const err = error as SafError;
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Ожидалась ошибка SAF с кодом ${code}, но промис выполнился успешно`);
}

function expectSafThrow(fn: () => unknown, code: SafErrorCode): SafError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(SafError);
    const err = error as SafError;
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Ожидалась ошибка SAF с кодом ${code}, но исключения не было`);
}

function seededAdapter(options: { maxFileSize?: number; maxDepth?: number; maxEntries?: number } = {}) {
  const fake = createFakeBridge({
    'readme.md': 'Привет',
    'notes/plan.md': 'План',
    'notes/sub/deep.txt': 'Глубокий',
    'empty.txt': '',
  });
  const adapter = createSafAdapter(fake.bridge, { treeUri: TREE, ...options });
  return { ...fake, adapter };
}

describe('safAdapter: URI и пути', () => {
  it('isContentUri принимает только корректные content URI', () => {
    expect(isContentUri(TREE)).toBe(true);
    expect(isContentUri('content://auth/document/primary%3ANotes%2Fa.md')).toBe(true);
    expect(isContentUri('content://auth')).toBe(true);
    expect(isContentUri('content://')).toBe(false);
    expect(isContentUri('https://example.com/a')).toBe(false);
    expect(isContentUri('file:///storage/a.md')).toBe(false);
    expect(isContentUri('content:// auth/a')).toBe(false);
    expect(isContentUri('content://auth/a b')).toBe(false);
    expect(isContentUri('content://auth/a\u0000b')).toBe(false);
    expect(isContentUri('notes/a.md')).toBe(false);
    expect(isContentUri('')).toBe(false);
    expect(isContentUri(null)).toBe(false);
    expect(isContentUri(42)).toBe(false);
  });

  it('normalizeSafPath нормализует безопасные пути и отклоняет traversal', () => {
    expect(normalizeSafPath('')).toBe('');
    expect(normalizeSafPath('   ')).toBe('');
    expect(normalizeSafPath('notes/plan.md')).toBe('notes/plan.md');
    expect(normalizeSafPath('  /notes//plan.md/  ')).toBe('notes/plan.md');
    expect(normalizeSafPath('./notes/./sub/plan.md')).toBe('notes/sub/plan.md');
    expect(normalizeSafPath('notes\\sub\\plan.md')).toBe('notes/sub/plan.md');
    expect(normalizeSafPath('Мой файл.md')).toBe('Мой файл.md');

    expect(normalizeSafPath('..')).toBeNull();
    expect(normalizeSafPath('../secret.md')).toBeNull();
    expect(normalizeSafPath('notes/../../secret.md')).toBeNull();
    expect(normalizeSafPath('notes/../plan.md')).toBeNull();
    expect(normalizeSafPath('..\\secret.md')).toBeNull();
    expect(normalizeSafPath('notes/\u0000bad')).toBeNull();
    expect(normalizeSafPath('notes/\u001f')).toBeNull();
    expect(normalizeSafPath('a'.repeat(256))).toBeNull();
    expect(normalizeSafPath(null)).toBeNull();
    expect(normalizeSafPath(123)).toBeNull();
  });

  it('joinSafPath безопасно соединяет сегменты', () => {
    expect(joinSafPath('', 'notes', 'plan.md')).toBe('notes/plan.md');
    expect(joinSafPath('notes', 'sub', 'file.md')).toBe('notes/sub/file.md');
    expect(joinSafPath('notes/', null, 'file.md', undefined)).toBe('notes/file.md');
    expect(joinSafPath('notes', '')).toBe('notes');
    expect(joinSafPath('', '')).toBe('');
    expect(joinSafPath('', 'Мой файл.md')).toBe('Мой файл.md');

    expectSafThrow(() => joinSafPath('notes', '..'), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('notes', '..', 'secret.md'), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('notes', '..\\secret.md'), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('notes', 'sub/file.md'), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('notes', 'a\\b'), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('notes', '   '), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('notes', 'x\u0000y'), 'INVALID_PATH');
    expectSafThrow(() => joinSafPath('../notes', 'file.md'), 'INVALID_PATH');
  });

  it('toRelativeSafPath переводит URI дерева в относительный путь и отсекает чужое', () => {
    expect(toRelativeSafPath(TREE, TREE)).toBe('');
    expect(toRelativeSafPath(`content://${AUTHORITY}/tree/${encodeURIComponent(TREE_ID)}/document/${encodeURIComponent(TREE_ID)}`, TREE)).toBe('');
    expect(toRelativeSafPath(fileUri('notes/plan.md'), TREE)).toBe('notes/plan.md');
    expect(toRelativeSafPath(fileUri('notes/sub/deep.txt'), TREE)).toBe('notes/sub/deep.txt');
    expect(toRelativeSafPath('notes/plan.md', TREE)).toBe('notes/plan.md');
    expect(toRelativeSafPath('./notes//plan.md', TREE)).toBe('notes/plan.md');
    expect(toRelativeSafPath('', TREE)).toBe('');

    expect(toRelativeSafPath('../secret.md', TREE)).toBeNull();
    expect(toRelativeSafPath('notes/../plan.md', TREE)).toBeNull();
    expect(
      toRelativeSafPath(
        `content://${AUTHORITY}/tree/${encodeURIComponent('primary:Other')}/document/${encodeURIComponent('primary:Other/a.txt')}`,
        TREE,
      ),
    ).toBeNull();
    expect(
      toRelativeSafPath(
        fileUri('notes/plan.md').replace(AUTHORITY, 'com.other.provider'),
        TREE,
      ),
    ).toBeNull();
    expect(toRelativeSafPath('content://', TREE)).toBeNull();
    expect(toRelativeSafPath(fileUri('notes/plan.md'), 'https://bad')).toBeNull();
    expect(toRelativeSafPath(fileUri('notes/plan.md'), 'content://')).toBeNull();
    expect(toRelativeSafPath(null, TREE)).toBeNull();
  });

  it('resolve строит document-URI и обратно читается через toRelativeSafPath', () => {
    const { adapter } = seededAdapter();
    expect(adapter.resolve('')).toBe(adapter.rootUri);
    expect(adapter.resolve('notes/plan.md')).toBe(fileUri('notes/plan.md'));
    expect(adapter.resolve('/notes//plan.md')).toBe(fileUri('notes/plan.md'));
    expect(toRelativeSafPath(adapter.resolve('notes/sub/deep.txt'), TREE)).toBe('notes/sub/deep.txt');
    expectSafThrow(() => adapter.resolve('../secret.md'), 'INVALID_PATH');
  });
});

describe('safAdapter: MIME', () => {
  it('mimeToExt определяет расширение и нормализует параметры', () => {
    expect(mimeToExt('text/plain')).toBe('txt');
    expect(mimeToExt('TEXT/PLAIN; charset=utf-8')).toBe('txt');
    expect(mimeToExt('text/markdown')).toBe('md');
    expect(mimeToExt('image/jpeg')).toBe('jpg');
    expect(mimeToExt('image/svg+xml')).toBe('svg');
    expect(mimeToExt('application/json')).toBe('json');
    expect(mimeToExt('application/pdf')).toBe('pdf');
    expect(mimeToExt('application/vnd.api+json')).toBe('json');
    expect(mimeToExt('application/atom+xml')).toBe('xml');
    expect(mimeToExt('application/octet-stream')).toBe('');
    expect(mimeToExt('application/x-unknown')).toBe('');
    expect(mimeToExt('')).toBe('');
    expect(mimeToExt(undefined)).toBe('');
  });

  it('isBinaryMime отличает текст от бинарных и неизвестных типов', () => {
    expect(isBinaryMime('text/plain')).toBe(false);
    expect(isBinaryMime('text/markdown; charset=utf-8')).toBe(false);
    expect(isBinaryMime('application/json')).toBe(false);
    expect(isBinaryMime('application/vnd.api+json')).toBe(false);
    expect(isBinaryMime('image/svg+xml')).toBe(false);
    expect(isBinaryMime('application/javascript')).toBe(false);
    expect(isBinaryMime('image/png')).toBe(true);
    expect(isBinaryMime('application/pdf')).toBe(true);
    expect(isBinaryMime('application/octet-stream')).toBe(true);
    expect(isBinaryMime('video/mp4')).toBe(true);
    expect(isBinaryMime('')).toBe(true);
    expect(isBinaryMime(undefined)).toBe(true);
  });
});

describe('safAdapter: манифест снимка', () => {
  it('buildSafManifest сортирует, считает статистику и не зависит от порядка входа', () => {
    const entries: SafManifestEntry[] = [
      { path: 'notes/plan.md', isDir: false, size: 30 },
      { path: 'notes', isDir: true, size: 0 },
      { path: 'readme.md', isDir: false, size: 10, mtimeMs: 500, mime: 'text/markdown' },
    ];
    const a = buildSafManifest(entries);
    const b = buildSafManifest([...entries].reverse());
    expect(a).toEqual(b);
    expect(a.version).toBe(1);
    expect(a.entries.map((e) => e.path)).toEqual(['notes', 'notes/plan.md', 'readme.md']);
    expect(a.stats).toEqual({ entries: 3, files: 2, dirs: 1, totalSize: 40 });
    expect(a.hash).toMatch(/^[0-9a-f]{16}$/);

    const withMeta = buildSafManifest(entries, { treeUri: TREE, takenAt: 12345 });
    expect(withMeta.treeUri).toBe(TREE);
    expect(withMeta.takenAt).toBe(12345);
    expect(withMeta.hash).toBe(a.hash);
  });

  it('buildSafManifest отбрасывает недопустимые записи и дубли, замечает изменения', () => {
    const m = buildSafManifest([
      { path: '../evil', isDir: false, size: 1 },
      { path: '', isDir: false, size: 1 },
      { path: 'a.txt', isDir: false, size: 2 },
      { path: 'A.TXT', isDir: false, size: 5 },
      { path: 'a.txt', isDir: false, size: 'x' as unknown as number },
    ]);
    expect(m.entries).toEqual([{ path: 'A.TXT', isDir: false, size: 5 }, { path: 'a.txt', isDir: false, size: 0 }]);
    expect(m.stats.entries).toBe(2);

    const base = buildSafManifest([{ path: 'a.txt', isDir: false, size: 2 }]);
    const bySize = buildSafManifest([{ path: 'a.txt', isDir: false, size: 3 }]);
    const byMtime = buildSafManifest([{ path: 'a.txt', isDir: false, size: 2, mtimeMs: 1 }]);
    const byDir = buildSafManifest([{ path: 'a.txt', isDir: true, size: 2 }]);
    expect(base.hash).not.toBe(bySize.hash);
    expect(base.hash).not.toBe(byMtime.hash);
    expect(base.hash).not.toBe(byDir.hash);
    expect(buildSafManifest([]).hash).toBe(buildSafManifest([]).hash);
    expect(buildSafManifest([]).stats).toEqual({ entries: 0, files: 0, dirs: 0, totalSize: 0 });
  });
});

describe('safAdapter: каталоги и файлы', () => {
  it('listDir возвращает отсортированные записи и различает ошибки', async () => {
    const { adapter } = seededAdapter();
    const root = await adapter.listDir('');
    expect(root.map((e) => e.name)).toEqual(['empty.txt', 'notes', 'readme.md']);
    expect(root.map((e) => e.path)).toEqual(['empty.txt', 'notes', 'readme.md']);
    const notesEntry = root.find((e) => e.name === 'notes');
    expect(notesEntry).toMatchObject({ path: 'notes', isDir: true, size: 0 });

    const notes = await adapter.listDir('notes');
    expect(notes.map((e) => e.path)).toEqual(['notes/plan.md', 'notes/sub']);
    expect(notes[0]).toMatchObject({ name: 'plan.md', isDir: false, size: utf8.encode('План').length });
    expect(notes[1]).toMatchObject({ name: 'sub', isDir: true });

    await expectSafError(adapter.listDir('missing'), 'NOT_FOUND');
    await expectSafError(adapter.listDir('readme.md'), 'NOT_DIRECTORY');
  });

  it('readText читает файл, вложенные пути и отвергает каталог/отсутствие', async () => {
    const { adapter } = seededAdapter();
    expect(await adapter.readText('readme.md')).toBe('Привет');
    expect(await adapter.readText('notes/plan.md')).toBe('План');
    expect(await adapter.readText('notes/sub/deep.txt')).toBe('Глубокий');
    expect(await adapter.readText('empty.txt')).toBe('');
    // Путь через URI этого же дерева допустим.
    expect(await adapter.readText(fileUri('notes/plan.md'))).toBe('План');

    const missing = await expectSafError(adapter.readText('nope.md'), 'NOT_FOUND');
    expect(missing.path).toBe('nope.md');
    await expectSafError(adapter.readText('notes'), 'IS_DIRECTORY');
    await expectSafError(adapter.readText(''), 'IS_DIRECTORY');
  });

  it('writeText создаёт файл, вложенные папки и перезаписывает содержимое', async () => {
    const { adapter, nodes, docIdFromUri } = seededAdapter();
    await adapter.writeText('notes/new.md', 'Новый текст');
    expect(await adapter.readText('notes/new.md')).toBe('Новый текст');
    expect(nodes.has(`${TREE_ID}/notes/new.md`)).toBe(true);

    await adapter.writeText('fresh/deep/file.txt', 'внутри');
    expect(await adapter.readText('fresh/deep/file.txt')).toBe('внутри');
    const rootEntries = await adapter.listDir('');
    expect(rootEntries.some((e) => e.name === 'fresh' && e.isDir)).toBe(true);
    expect(nodes.get(`${TREE_ID}/fresh`)?.isDir).toBe(true);
    expect(nodes.get(`${TREE_ID}/fresh/deep`)?.isDir).toBe(true);

    await adapter.writeText('notes/new.md', 'Обновлено');
    expect(await adapter.readText('notes/new.md')).toBe('Обновлено');

    const uri = adapter.resolve('notes/new.md');
    expect(docIdFromUri(uri)).toBe(`${TREE_ID}/notes/new.md`);

    await expectSafError(adapter.writeText('notes', 'нельзя'), 'IS_DIRECTORY');
    await expectSafError(adapter.writeText('', 'корень'), 'INVALID_PATH');
    await expectSafError(adapter.writeText('../escape.md', 'x'), 'INVALID_PATH');
    expect(nodes.has('primary:Escape')).toBe(false);
    expect(nodes.has(`${TREE_ID}/../escape.md`)).toBe(false);

    // Без автосоздания родителя мост сообщает ENOENT — адаптер переводит в NOT_FOUND.
    await expectSafError(
      adapter.writeText('ghost/dir/file.md', 'x', { ensureParents: false }),
      'NOT_FOUND',
    );
  });

  it('ensureDir создаёт вложенные папки и не даёт заменить файл папкой', async () => {
    const { adapter, nodes } = seededAdapter();
    await adapter.ensureDir('a/b/c');
    expect(nodes.get(`${TREE_ID}/a`)?.isDir).toBe(true);
    expect(nodes.get(`${TREE_ID}/a/b`)?.isDir).toBe(true);
    expect(nodes.get(`${TREE_ID}/a/b/c`)?.isDir).toBe(true);
    // Повторный вызов идемпотентен.
    await adapter.ensureDir('a/b/c');
    await adapter.ensureDir('');
    await expectSafError(adapter.ensureDir('readme.md/sub'), 'NOT_DIRECTORY');
    await expectSafError(adapter.ensureDir('readme.md'), 'NOT_DIRECTORY');
  });

  it('delete удаляет файлы и рекурсивно папки, отсутствие — false', async () => {
    const { adapter, nodes } = seededAdapter();
    expect(await adapter.delete('empty.txt')).toBe(true);
    await expectSafError(adapter.readText('empty.txt'), 'NOT_FOUND');
    expect(await adapter.delete('empty.txt')).toBe(false);

    expect(await adapter.delete('nope.md')).toBe(false);
    await expectSafError(adapter.delete('notes'), 'IS_DIRECTORY');
    expect(nodes.has(`${TREE_ID}/notes`)).toBe(true);

    expect(await adapter.delete('notes', { recursive: true })).toBe(true);
    expect(nodes.has(`${TREE_ID}/notes`)).toBe(false);
    expect(nodes.has(`${TREE_ID}/notes/plan.md`)).toBe(false);
    expect(nodes.has(`${TREE_ID}/notes/sub`)).toBe(false);
    expect(nodes.has(`${TREE_ID}/notes/sub/deep.txt`)).toBe(false);

    await expectSafError(adapter.delete(''), 'INVALID_PATH');
    await expectSafError(adapter.delete('../x'), 'INVALID_PATH');
  });

  it('отклоняет content URI чужого дерева с OUTSIDE_ROOT', async () => {
    const { adapter } = seededAdapter();
    const foreign = `content://${AUTHORITY}/tree/${encodeURIComponent('primary:Other')}/document/${encodeURIComponent('primary:Other/secret.txt')}`;
    await expectSafError(adapter.readText(foreign), 'OUTSIDE_ROOT');
    await expectSafError(adapter.listDir(foreign), 'OUTSIDE_ROOT');
    await expectSafError(adapter.delete(foreign), 'OUTSIDE_ROOT');
    await expectSafError(adapter.writeText(foreign, 'x'), 'OUTSIDE_ROOT');
    // Чужой authority при том же docId.
    const foreignAuthority = fileUri('readme.md').replace(AUTHORITY, 'com.other');
    await expectSafError(adapter.readText(foreignAuthority), 'OUTSIDE_ROOT');
  });
});

describe('safAdapter: ошибки моста', () => {
  it('оборачивает неизвестные ошибки в BRIDGE_ERROR и сохраняет причину', async () => {
    const { bridge } = createFakeBridge({ 'a.txt': 'текст' });
    const failing: SafBridge = {
      ...bridge,
      read: async () => {
        throw new Error('boom');
      },
    };
    const adapter = createSafAdapter(failing, { treeUri: TREE });
    const err = await expectSafError(adapter.readText('a.txt'), 'BRIDGE_ERROR');
    expect(err.message).toContain('boom');
    expect(err.cause).toBeInstanceOf(Error);
    expect(err.path).toBe('a.txt');
  });

  it('переводит EACCES/EPERM в PERMISSION_DENIED, ENOENT — в NOT_FOUND', async () => {
    const { bridge } = createFakeBridge({ 'a.txt': 'текст' });
    const denied: SafBridge = {
      ...bridge,
      write: async () => {
        throw Object.assign(new Error('нет доступа'), { code: 'EACCES' });
      },
    };
    const adapterDenied = createSafAdapter(denied, { treeUri: TREE });
    await expectSafError(adapterDenied.writeText('a.txt', 'новое'), 'PERMISSION_DENIED');

    const gone: SafBridge = {
      ...bridge,
      list: async () => {
        throw Object.assign(new Error('исчез'), { code: 'ENOENT' });
      },
    };
    const adapterGone = createSafAdapter(gone, { treeUri: TREE });
    await expectSafError(adapterGone.listDir(''), 'NOT_FOUND');

    const isDir: SafBridge = {
      ...bridge,
      read: async () => {
        throw Object.assign(new Error('каталог'), { code: 'EISDIR' });
      },
    };
    const adapterIsDir = createSafAdapter(isDir, { treeUri: TREE });
    await expectSafError(adapterIsDir.readText('a.txt'), 'IS_DIRECTORY');

    const notDir: SafBridge = {
      ...bridge,
      mkdir: async () => {
        throw Object.assign(new Error('файл'), { code: 'EEXIST' });
      },
    };
    const adapterNotDir = createSafAdapter(notDir, { treeUri: TREE });
    await expectSafError(adapterNotDir.ensureDir('b'), 'BRIDGE_ERROR');
  });

  it('проверяет аргументы createSafAdapter', () => {
    const { bridge } = createFakeBridge();
    expectSafThrow(() => createSafAdapter(bridge, { treeUri: 'https://x' }), 'INVALID_TREE_URI');
    expectSafThrow(() => createSafAdapter(bridge, { treeUri: '' }), 'INVALID_TREE_URI');
    expectSafThrow(
      () => createSafAdapter(bridge, { treeUri: `content://${AUTHORITY}/document/${encodeURIComponent(TREE_ID)}` }),
      'INVALID_TREE_URI',
    );
    expectSafThrow(
      () => createSafAdapter(bridge, { treeUri: TREE, maxFileSize: -1 }),
      'INVALID_ARGUMENT',
    );
    expectSafThrow(
      () => createSafAdapter(bridge, { treeUri: TREE, maxDepth: Number.NaN }),
      'INVALID_ARGUMENT',
    );
    expectSafThrow(
      () => createSafAdapter({ ...bridge, list: undefined } as unknown as SafBridge, { treeUri: TREE }),
      'INVALID_ARGUMENT',
    );
  });
});

describe('safAdapter: лимиты', () => {
  it('ограничивает размер записи и чтения в байтах UTF-8', async () => {
    const { adapter, nodes } = seededAdapter({ maxFileSize: 10 });
    // «привет» — 12 байт UTF-8 при 6 символах.
    await expectSafError(adapter.writeText('a.txt', 'привет'), 'TOO_LARGE');
    expect(nodes.has(`${TREE_ID}/a.txt`)).toBe(false);
    await expectSafError(adapter.writeText('b.txt', '12345678901'), 'TOO_LARGE');
    await adapter.writeText('c.txt', '1234567890');
    expect(await adapter.readText('c.txt')).toBe('1234567890');
    expect(await adapter.readText('c.txt', { maxSize: 10 })).toBe('1234567890');

    nodes.set(`${TREE_ID}/big.txt`, { isDir: false, content: '12345678901', mtimeMs: 1 });
    await expectSafError(adapter.readText('big.txt'), 'TOO_LARGE');
    nodes.set(`${TREE_ID}/cyr.txt`, { isDir: false, content: 'привет', mtimeMs: 1 });
    await expectSafError(adapter.readText('cyr.txt'), 'TOO_LARGE');
    await expectSafError(adapter.readText('cyr.txt', { maxSize: 5 }), 'TOO_LARGE');
    // stat не сообщает размер (0), но фактическое содержимое превышает лимит.
    const lying: SafBridge = {
      ...createFakeBridge({ 'x.txt': '12345678901' }).bridge,
      stat: async () => ({ isDir: false, size: 0 }),
    };
    const adapterLying = createSafAdapter(lying, { treeUri: TREE, maxFileSize: 5 });
    await expectSafError(adapterLying.readText('x.txt'), 'TOO_LARGE');
  });

  it('walk обходит дерево детерминированно и уважает includeDirs/filter', async () => {
    const { adapter } = seededAdapter();
    const all = await adapter.walk('');
    expect(all.map((e) => e.path)).toEqual([
      'empty.txt',
      'notes',
      'notes/plan.md',
      'notes/sub',
      'notes/sub/deep.txt',
      'readme.md',
    ]);
    expect(all.find((e) => e.path === 'notes/sub/deep.txt')).toMatchObject({
      isDir: false,
      size: utf8.encode('Глубокий').length,
    });

    const filesOnly = await adapter.walk('', { includeDirs: false });
    expect(filesOnly.map((e) => e.path)).toEqual([
      'empty.txt',
      'notes/plan.md',
      'notes/sub/deep.txt',
      'readme.md',
    ]);

    const mdOnly = await adapter.walk('', { filter: (e) => e.path.endsWith('.md') });
    expect(mdOnly.map((e) => e.path)).toEqual(['notes/plan.md', 'readme.md']);

    const fromNotes = await adapter.walk('notes');
    expect(fromNotes.map((e) => e.path)).toEqual([
      'notes/plan.md',
      'notes/sub',
      'notes/sub/deep.txt',
    ]);

    await expectSafError(adapter.walk('readme.md'), 'NOT_DIRECTORY');
    await expectSafError(adapter.walk('missing'), 'NOT_FOUND');
  });

  it('walk соблюдает maxDepth и maxEntries', async () => {
    const { adapter } = seededAdapter();
    // Глубина: notes/sub — 2, notes/sub/deep.txt — 3.
    await expectSafError(adapter.walk('', { maxDepth: 1 }), 'LIMIT_EXCEEDED');
    await expectSafError(adapter.walk('', { maxDepth: 2 }), 'LIMIT_EXCEEDED');
    const full = await adapter.walk('', { maxDepth: 3 });
    expect(full.length).toBe(6);
    await expectSafError(adapter.walk('', { maxEntries: 2 }), 'LIMIT_EXCEEDED');
    const two = await adapter.walk('', { maxEntries: 6 });
    expect(two.length).toBe(6);
  });

  it('snapshot собирает манифест из walk и совпадает с buildSafManifest', async () => {
    const { adapter } = seededAdapter();
    const snap = await adapter.snapshot('', { takenAt: 777 });
    const entries = await adapter.walk('');
    expect(snap.treeUri).toBe(TREE);
    expect(snap.takenAt).toBe(777);
    expect(snap.entries).toEqual(entries);
    expect(snap.stats).toEqual({
      entries: 6,
      files: 4,
      dirs: 2,
      totalSize:
        utf8.encode('Привет').length +
        utf8.encode('План').length +
        utf8.encode('Глубокий').length,
    });
    expect(snap).toEqual(buildSafManifest(entries, { treeUri: TREE, takenAt: 777 }));
    const again = await adapter.snapshot('', { takenAt: 777 });
    expect(again.hash).toBe(snap.hash);

    await adapter.writeText('notes/plan.md', 'Новый план');
    const changed = await adapter.snapshot('', { takenAt: 777 });
    expect(changed.hash).not.toBe(snap.hash);
  });
});
