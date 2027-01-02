import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const security = require('./security.cjs');

const {
  normalizeVaultRoot,
  resolveInsideRoot,
  isPathInsideRoot,
  isSameRoot,
  normalizeSecretKey,
  writeFileAtomic,
} = security;

const IS_WIN = process.platform === 'win32';

describe('normalizeVaultRoot', () => {
  it('нормализует абсолютный путь и убирает завершающие разделители', () => {
    const root = path.resolve(tmpdir(), 'itsnotes-vault');
    expect(normalizeVaultRoot(`${root}${path.sep}`)).toBe(root);
    expect(normalizeVaultRoot(`  ${root}  `)).toBe(root);
  });

  it('отклоняет недопустимые значения', () => {
    expect(normalizeVaultRoot('')).toBeNull();
    expect(normalizeVaultRoot('   ')).toBeNull();
    expect(normalizeVaultRoot(null)).toBeNull();
    expect(normalizeVaultRoot(42)).toBeNull();
    expect(normalizeVaultRoot('relative/vault')).toBeNull();
    expect(normalizeVaultRoot(`${path.resolve(tmpdir(), 'vault')}\0evil`)).toBeNull();
    expect(normalizeVaultRoot(`${tmpdir()}${path.sep}a${path.sep}..${path.sep}b`)).toBeNull();
    expect(normalizeVaultRoot('\\\\server\\share')).toBeNull();
    expect(normalizeVaultRoot('//server/share')).toBeNull();
    if (IS_WIN) expect(normalizeVaultRoot('C:relative')).toBeNull();
  });
});

describe('resolveInsideRoot', () => {
  const root = path.resolve(tmpdir(), 'itsnotes-root-test');

  it('разрешает относительные пути внутри root', () => {
    expect(resolveInsideRoot(root, 'notes/a.md')).toBe(path.join(root, 'notes', 'a.md'));
    expect(resolveInsideRoot(root, 'notes\\a.md')).toBe(path.join(root, 'notes', 'a.md'));
    expect(resolveInsideRoot(root, '.')).toBe(root);
  });

  it('разрешает абсолютные пути внутри root (включая сам root)', () => {
    expect(resolveInsideRoot(root, root)).toBe(root);
    expect(resolveInsideRoot(root, path.join(root, 'sub', 'file.txt'))).toBe(
      path.join(root, 'sub', 'file.txt'),
    );
  });

  it('поддерживает пробелы и кириллицу в именах', () => {
    const target = resolveInsideRoot(root, 'Моя папка/Моя заметка.md');
    expect(target).toBe(path.join(root, 'Моя папка', 'Моя заметка.md'));
    expect(isPathInsideRoot(root, target)).toBe(true);
  });

  it('отклоняет выход за пределы root и «..»', () => {
    expect(resolveInsideRoot(root, '../outside.md')).toBeNull();
    expect(resolveInsideRoot(root, '..\\outside.md')).toBeNull();
    expect(resolveInsideRoot(root, 'sub/../../outside.md')).toBeNull();
    expect(resolveInsideRoot(root, 'sub/../inside.md')).toBeNull();
    expect(resolveInsideRoot(root, path.resolve(root, '..', 'evil.txt'))).toBeNull();
    expect(resolveInsideRoot(root, path.resolve(root, '..'))).toBeNull();
  });

  it('отклоняет NUL, UNC, дисковые относительные и пустые пути', () => {
    expect(resolveInsideRoot(root, 'notes/a\0.md')).toBeNull();
    expect(resolveInsideRoot(root, '')).toBeNull();
    expect(resolveInsideRoot(root, '   ')).toBeNull();
    expect(resolveInsideRoot(root, null)).toBeNull();
    expect(resolveInsideRoot(root, 123)).toBeNull();
    expect(resolveInsideRoot(root, '\\\\server\\share\\file.md')).toBeNull();
    expect(resolveInsideRoot(root, '//server/share/file.md')).toBeNull();
    if (IS_WIN) {
      expect(resolveInsideRoot(root, 'C:relative.md')).toBeNull();
      expect(resolveInsideRoot(root, 'D:\\evil.md')).toBeNull();
      expect(resolveInsideRoot(root, '\\Windows\\System32\\drivers\\etc\\hosts')).toBeNull();
    }
    expect(resolveInsideRoot(null, 'a.md')).toBeNull();
  });

  it('учитывает регистронезависимость Windows', () => {
    if (!IS_WIN) return;
    const lowerRoot = root.toLowerCase();
    const inside = resolveInsideRoot(lowerRoot, path.join(root.toUpperCase(), 'Note.MD'));
    expect(inside).not.toBeNull();
    expect(inside.toLowerCase()).toBe(path.join(root, 'note.md').toLowerCase());
    expect(isPathInsideRoot(root, path.join(root.toLowerCase(), 'x.md'))).toBe(true);
    expect(isSameRoot(root, lowerRoot)).toBe(true);
  });
});

describe('resolveInsideRoot: проверка реальных путей (symlink/junction)', () => {
  let base: string | null = null;

  afterEach(async () => {
    if (base) {
      await rm(base, { recursive: true, force: true });
      base = null;
    }
  });

  async function makeVault() {
    base = await mkdtemp(path.join(tmpdir(), 'itsnotes-realpath-'));
    const vault = path.join(base, 'vault');
    const outside = path.join(base, 'outside');
    await mkdir(vault);
    await mkdir(outside);
    await writeFile(path.join(outside, 'secret.txt'), 'secret');
    return { vault, outside };
  }

  it('пропускает существующий и несуществующий путь внутри vault', async () => {
    const { vault } = await makeVault();
    await mkdir(path.join(vault, 'notes'));
    const existing = path.join(vault, 'notes', 'a.md');
    await writeFile(existing, 'x');

    expect(resolveInsideRoot(vault, 'notes/a.md')).toBe(existing);
    // Запись нового файла (в т.ч. в ещё не созданную подпапку) — ok.
    expect(resolveInsideRoot(vault, 'notes/new.md')).toBe(path.join(vault, 'notes', 'new.md'));
    expect(resolveInsideRoot(vault, 'new/missing/deep.md')).toBe(
      path.join(vault, 'new', 'missing', 'deep.md'),
    );
    expect(resolveInsideRoot(vault, '.')).toBe(vault);
    expect(resolveInsideRoot(vault, '..')).toBeNull();
    expect(resolveInsideRoot(vault, '../outside/secret.txt')).toBeNull();
  });

  it('отклоняет symlink/junction внутри vault, ведущий наружу', async (ctx) => {
    const { vault, outside } = await makeVault();
    const link = path.join(vault, 'escape');
    try {
      // На Windows junction не требует прав администратора; symlink на каталог может потребовать.
      await symlink(outside, link, IS_WIN ? 'junction' : 'dir');
    } catch {
      // Создать ссылку в этой среде нельзя (нет прав) — корректно пропускаем тест.
      ctx.skip();
      return;
    }
    expect(resolveInsideRoot(vault, 'escape/secret.txt')).toBeNull();
    expect(resolveInsideRoot(vault, 'escape/new-file.md')).toBeNull();
    expect(resolveInsideRoot(vault, path.join(link, 'secret.txt'))).toBeNull();
    expect(resolveInsideRoot(vault, path.join(link, 'sub', 'new.md'))).toBeNull();
    expect(isPathInsideRoot(vault, 'escape/secret.txt')).toBe(false);
  });

  it('отклоняет symlink на файл вне vault', async (ctx) => {
    const { vault, outside } = await makeVault();
    const link = path.join(vault, 'leak.txt');
    try {
      // Симлинк на файл на Windows обычно требует прав; при отказе пропускаем.
      await symlink(path.join(outside, 'secret.txt'), link, 'file');
    } catch {
      ctx.skip();
      return;
    }
    expect(resolveInsideRoot(vault, 'leak.txt')).toBeNull();
  });
});

describe('normalizeSecretKey', () => {
  it('принимает корректные ключи и обрезает пробелы', () => {
    expect(normalizeSecretKey('openai.key-1:abc')).toBe('openai.key-1:abc');
    expect(normalizeSecretKey('  webdav_password  ')).toBe('webdav_password');
  });

  it('отклоняет неверные и зарезервированные ключи', () => {
    expect(normalizeSecretKey('')).toBe('');
    expect(normalizeSecretKey('   ')).toBe('');
    expect(normalizeSecretKey(null)).toBe('');
    expect(normalizeSecretKey('__proto__')).toBe('');
    expect(normalizeSecretKey('constructor')).toBe('');
    expect(normalizeSecretKey('prototype')).toBe('');
    expect(normalizeSecretKey('ключ')).toBe('');
    expect(normalizeSecretKey('a b')).toBe('');
    expect(normalizeSecretKey('-leading')).toBe('');
    expect(normalizeSecretKey('a'.repeat(129))).toBe('');
  });
});

describe('writeFileAtomic', () => {
  let dir: string | null = null;

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
      dir = null;
    }
  });

  it('атомарно пишет файл в вложенную папку и не оставляет .tmp', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itsnotes-atomic-'));
    const target = path.join(dir, 'notes', 'Моя заметка.md');
    await expect(writeFileAtomic(target, 'привет')).resolves.toBe(true);
    expect(await readFile(target, 'utf8')).toBe('привет');

    const entries = await readdir(path.dirname(target));
    expect(entries).toEqual(['Моя заметка.md']);
    expect(entries.some((name) => name.endsWith('.tmp') || name.startsWith('.'))).toBe(false);
  });

  it('перезаписывает существующий файл без временных остатков', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itsnotes-atomic-'));
    const target = path.join(dir, 'file.txt');
    await writeFileAtomic(target, 'first');
    await writeFileAtomic(target, 'second');
    expect(await readFile(target, 'utf8')).toBe('second');
    expect(await readdir(dir)).toEqual(['file.txt']);
  });

  it('отклоняет недопустимый путь', async () => {
    await expect(writeFileAtomic('', 'x')).rejects.toThrow(TypeError);
    await expect(writeFileAtomic(path.join(tmpdir(), 'bad\0name.txt'), 'x')).rejects.toThrow(
      TypeError,
    );
  });
});
