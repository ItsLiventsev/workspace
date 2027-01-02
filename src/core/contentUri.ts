/**
 * Каноническая проверка content URI (`content://authority[/path]`) —
 * общая для platform.ts (с trim) и safAdapter.ts (строгий type guard).
 */

const CONTENT_URI_RE = /^content:\/\/[A-Za-z0-9._-]+(?:\/[^\s\u0000-\u001f\u007f]*)?$/i;

/** Максимальная допустимая длина пути/URI в core (байты/символы строки). */
export const MAX_PATH_LENGTH = 4096;

/**
 * Проверяет синтаксис content URI: authority из `[A-Za-z0-9._-]` и
 * необязательный путь без пробелов и управляющих символов.
 */
export function isContentUri(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!value || value.length > MAX_PATH_LENGTH) return false;
  return CONTENT_URI_RE.test(value);
}
