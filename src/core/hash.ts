/**
 * Общий хэш содержимого (djb2, hex) для синхронизации: используется в
 * sync.ts (hashText) и syncAdapter.ts (hashContent), чтобы состояние и ETag
 * сравнивались одной и той же функцией.
 */
export function hashContent(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
