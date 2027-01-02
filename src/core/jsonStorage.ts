/**
 * Общие хелперы чтения/записи JSON в localStorage для синхронизации:
 * sync.ts (состояние `itsnotes.webdav.state`) и syncMerge.ts (базовые снимки
 * `itsnotes.webdav.base`). Ключи и формат хранения задают вызывающие модули.
 */

/** Читает и парсит JSON из localStorage; `null` при отсутствии/ошибке/битом JSON. */
export function readJsonStorage(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** Сериализует значение в JSON и пишет в localStorage; `false` при ошибке. */
export function writeJsonStorage(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
