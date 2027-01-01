import type { Page } from './types';

export type SortMode = 'title' | 'edited' | 'created';

export const keyOf = (p: Page): string => p.fileName ?? p.id;

export function sortPages(pages: Page[], mode: SortMode): Page[] {
  const copy = [...pages];
  if (mode === 'title') {
    copy.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ru'));
  } else if (mode === 'edited') {
    copy.sort((a, b) => (b.edited || '').localeCompare(a.edited || ''));
  } else {
    copy.sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  }
  return copy;
}

/** Все потомки страницы (ключи), чтобы нельзя было переместить страницу в собственное поддерево. */
export function descendantsOf(pages: Page[], key: string): Set<string> {
  const out = new Set<string>();
  let frontier = [key];
  while (frontier.length) {
    const next: string[] = [];
    for (const p of pages) {
      if (!p.parent || !frontier.includes(p.parent)) continue;
      const k = keyOf(p);
      if (out.has(k)) continue;
      out.add(k);
      next.push(k);
    }
    frontier = next;
  }
  return out;
}

export function canMoveTo(pages: Page[], source: Page, targetKey: string | null): boolean {
  if (!targetKey) return true;
  const srcKey = keyOf(source);
  if (targetKey === srcKey) return false;
  return !descendantsOf(pages, srcKey).has(targetKey);
}

/** Дата ISO → короткая подпись вида 01.01.2027. */
export function shortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}
