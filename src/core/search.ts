import type { Page } from './types';

export interface SearchHit {
  page: Page;
  where: 'title' | 'text' | 'tag';
  snippet: string;
}

export function searchPages(pages: Page[], query: string, opts?: { tag?: string }): SearchHit[] {
  const q = query.trim().toLowerCase();
  const list = pages.filter((p) => !opts?.tag || (p.tags ?? []).includes(opts.tag));
  if (!q) return list.map((p) => ({ page: p, where: 'title' as const, snippet: p.title }));

  const hits: SearchHit[] = [];
  for (const page of list) {
    const title = (page.title ?? '').toLowerCase();
    if (title.includes(q)) {
      hits.push({ page, where: 'title', snippet: page.title });
      continue;
    }
    let found = false;
    for (const b of page.blocks) {
      const text = b.text ?? '';
      if (text.toLowerCase().includes(q)) {
        hits.push({ page, where: 'text', snippet: text.slice(0, 120) });
        found = true;
        break;
      }
    }
    if (!found && (page.tags ?? []).some((t) => t.toLowerCase().includes(q))) {
      hits.push({ page, where: 'tag', snippet: (page.tags ?? []).join(', ') });
    }
  }
  return hits.sort((a, b) => Number(b.where === 'title') - Number(a.where === 'title'));
}

export function allTags(pages: Page[]): string[] {
  const set = new Set<string>();
  for (const p of pages) for (const t of p.tags ?? []) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
}
