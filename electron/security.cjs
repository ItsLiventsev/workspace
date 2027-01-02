// Безопасные операции с путями и секретами для Electron main-процесса.
// Чистые функции, не зависящие от Electron: пригодны для модульных тестов.

'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');

const IS_WIN = process.platform === 'win32';

// Ключ секрета: латиница/цифры в начале, далее допускаются . _ : -
const SECRET_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const RESERVED_SECRET_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenChars(value) {
  // NUL и переводы строк недопустимы в путях (на Windows также управляющие символы).
  return /[\0\r\n]/.test(value);
}

function isUncPath(value) {
  // \\server\share или //server/share
  return /^[\\/]{2}/.test(value);
}

function isDriveRelative(value) {
  // C:foo — путь относительно текущего каталога диска C:
  return /^[A-Za-z]:(?![\\/])/.test(value);
}

function hasParentSegment(value) {
  return value.split(/[\\/]+/).some((segment) => segment === '..');
}

function normalizeDriveLetter(value) {
  if (!IS_WIN) return value;
  return value.replace(/^([a-z]):/, (_match, letter) => `${letter.toUpperCase()}:`);
}

/**
 * Нормализует корень vault: только абсолютный локальный путь без NUL,
 * UNC, дисковых относительных путей и сегментов «..».
 * Возвращает нормализованный абсолютный путь или null.
 */
function normalizeVaultRoot(root) {
  if (typeof root !== 'string') return null;
  const trimmed = root.trim();
  if (!trimmed) return null;
  if (hasForbiddenChars(trimmed)) return null;
  if (isUncPath(trimmed)) return null;
  if (isDriveRelative(trimmed)) return null;
  if (hasParentSegment(trimmed)) return null;
  if (!path.isAbsolute(trimmed)) return null;

  let resolved;
  try {
    resolved = path.resolve(trimmed);
  } catch {
    return null;
  }
  // Убираем завершающий разделитель, кроме корня диска (C:\) или '/'
  if (resolved.length > 3 && /[\\/]$/.test(resolved)) {
    resolved = resolved.replace(/[\\/]+$/, '');
  }
  return normalizeDriveLetter(resolved);
}

/**
 * Реальный путь через fs.realpath: для существующего пути — realpath цели,
 * для несуществующего (файл на запись) — realpath ближайшего существующего
 * родителя + остаток пути. Возвращает null, если путь существует, но не может
 * быть разрешён, либо если реальную часть получить не удалось.
 */
function tryRealpath(target) {
  if (typeof fsSync.realpathSync.native === 'function') {
    try {
      return { ok: true, value: fsSync.realpathSync.native(target) };
    } catch (err) {
      const code = err && err.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, missing: true };
      // прочие ошибки (EACCES, ELOOP и т.п.) пробуем несетевой вариант ниже
    }
  }
  try {
    return { ok: true, value: fsSync.realpathSync(target) };
  } catch (err) {
    const code = err && err.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, missing: true };
    return { ok: false, missing: false };
  }
}

function stripLongPathPrefix(value) {
  // Длинные пути Windows: \\?\C:\… и \\?\UNC\server\share\…
  if (!IS_WIN) return value;
  if (/^\\\\\?\\UNC\\/i.test(value)) return `\\\\${value.slice(8)}`;
  if (/^\\\\\?\\/.test(value)) return value.slice(4);
  return value;
}

function canonicalizePath(target) {
  let current = target;
  const tail = [];
  for (;;) {
    const res = tryRealpath(current);
    if (res.ok) {
      let out = stripLongPathPrefix(res.value);
      if (tail.length) out = path.join(out, ...tail.reverse());
      if (out.length > 3 && /[\\/]$/.test(out)) out = out.replace(/[\\/]+$/, '');
      return normalizeDriveLetter(out);
    }
    if (!res.missing) return null;
    const parent = path.dirname(current);
    if (parent === current) return null;
    tail.push(path.basename(current));
    current = parent;
  }
}

function isInsideCanonicalRoot(canonRoot, canonFull) {
  const a = IS_WIN ? canonRoot.toLowerCase() : canonRoot;
  const b = IS_WIN ? canonFull.toLowerCase() : canonFull;
  if (a === b) return true;
  let rel;
  try {
    rel = path.relative(a, b);
  } catch {
    return false;
  }
  if (!rel) return true;
  if (path.isAbsolute(rel)) return false;
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || rel.startsWith('..\\')) {
    return false;
  }
  return true;
}

/**
 * Разрешает target (относительный или абсолютный) внутри root.
 * Возвращает абсолютный нормализованный путь или null, если путь недопустим
 * или выходит за пределы root.
 */
function resolveInsideRoot(root, target) {
  const normRoot = normalizeVaultRoot(root);
  if (!normRoot) return null;
  if (typeof target !== 'string') return null;
  const trimmed = target.trim();
  if (!trimmed) return null;
  if (hasForbiddenChars(trimmed)) return null;
  if (isUncPath(trimmed)) return null;
  // Абсолютный путь Windows-диска вне Windows недопустим (D:\evil.md на POSIX).
  if (!IS_WIN && /^[A-Za-z]:[\\/]/.test(trimmed)) return null;
  if (isDriveRelative(trimmed)) return null;
  if (hasParentSegment(trimmed)) return null;

  // Разделители '\\' и '/' взаимозаменяемы: на POSIX path.resolve не понимает '\\'
  // и считает его обычным символом имени, поэтому приводим оба вида к '/'.
  const normalizedTarget = trimmed.replace(/\\/g, '/');

  let full;
  try {
    full = path.resolve(normRoot, normalizedTarget);
  } catch {
    return null;
  }
  full = normalizeDriveLetter(full);

  let rel;
  try {
    rel = path.relative(normRoot, full);
  } catch {
    return null;
  }
  // Другой диск / абсолютный relative — вне root
  if (path.isAbsolute(rel)) return null;
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || rel.startsWith('..\\')) {
    return null;
  }

  // Лексическая проверка пройдена, но симлинк/junction внутри vault может
  // указывать наружу: сверяем канонические пути через fs.realpath.
  // Для несуществующего файла при записи берётся realpath ближайшего
  // существующего родителя, поэтому выход через симлинк-родителя закрыт.
  const canonRoot = canonicalizePath(normRoot);
  if (!canonRoot) return null;
  const canonFull = canonicalizePath(full);
  if (!canonFull) return null;
  if (!isInsideCanonicalRoot(canonRoot, canonFull)) return null;

  if (rel === '') return normRoot;
  return full;
}

/** Проверяет, что target находится внутри root (включая сам root). */
function isPathInsideRoot(root, target) {
  return resolveInsideRoot(root, target) !== null;
}

/** Совпадение двух корней/путей с учётом регистронезависимости Windows. */
function isSameRoot(a, b) {
  const na = normalizeVaultRoot(a);
  const nb = normalizeVaultRoot(b);
  if (!na || !nb) return false;
  return IS_WIN ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

/** Допустимый ключ секрета ('' — неверный). Значения секретов никогда не логируются. */
function normalizeSecretKey(key) {
  if (typeof key !== 'string') return '';
  const k = key.trim();
  if (!SECRET_KEY_RE.test(k) || RESERVED_SECRET_KEYS.has(k)) return '';
  return k;
}

/**
 * Атомарная запись файла: временный файл в той же директории
 * (`.${basename}.${pid}.${random}.tmp`), затем rename с заменой.
 * При ошибке временный файл удаляется.
 */
async function writeFileAtomic(filePath, content, options = {}) {
  if (typeof filePath !== 'string') throw new TypeError('invalid file path');
  const trimmed = filePath.trim();
  if (!trimmed || hasForbiddenChars(trimmed)) throw new TypeError('invalid file path');

  const dir = path.dirname(trimmed);
  const base = path.basename(trimmed);
  const encoding = typeof options.encoding === 'string' ? options.encoding : 'utf8';

  await fs.mkdir(dir, { recursive: true });

  // Уникальные имена: pid + случайный суффикс, чтобы параллельные записи не пересекались.
  const suffix = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${suffix}.tmp`);

  try {
    const writeOptions = { encoding };
    if (typeof options.mode === 'number') writeOptions.mode = options.mode;
    await fs.writeFile(tmpPath, content, writeOptions);
    await fs.rename(tmpPath, trimmed);
    return true;
  } catch (err) {
    try {
      await fs.rm(tmpPath, { force: true });
    } catch {
      /* временный файл мог не создаться */
    }
    throw err;
  }
}

module.exports = {
  normalizeVaultRoot,
  resolveInsideRoot,
  isPathInsideRoot,
  isSameRoot,
  normalizeSecretKey,
  writeFileAtomic,
};
