/**
 * Общие escape-хелперы (без DOM): HTML-экранирование для render/diff и
 * экранирование спецсимволов регулярного выражения для поиска/замены.
 */

/** Экранирует HTML-спецсимволы: `&`, `<`, `>`, `"`. */
export function escapeHtml(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Экранирует спецсимволы регулярного выражения в строке запроса. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
