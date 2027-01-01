import type { Page } from './types';
import { pageAllTags } from './wiki';

export interface SearchHit {
  page: Page;
  where: 'title' | 'text' | 'tag';
  snippet: string;
}

/** Тег есть на странице (в свойствах или инлайн-тег #тег в тексте). */
function hasTag(page: Page, tag: string): boolean {
  return pageAllTags(page).some((t) => t.toLowerCase() === tag.toLowerCase());
}

export function searchPages(pages: Page[], query: string, opts?: { tag?: string }): SearchHit[] {
  const q = query.trim().toLowerCase();
  const list = pages.filter((p) => !opts?.tag || hasTag(p, opts.tag));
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
    if (!found) {
      const tags = pageAllTags(page);
      if (tags.some((t) => t.toLowerCase().includes(q))) {
        hits.push({ page, where: 'tag', snippet: tags.filter((t) => t.toLowerCase().includes(q)).join(', ') });
      }
    }
  }
  return hits.sort((a, b) => Number(b.where === 'title') - Number(a.where === 'title'));
}

export function allTags(pages: Page[]): string[] {
  const byKey = new Map<string, string>();
  for (const p of pages) {
    for (const t of pageAllTags(p)) {
      const k = t.toLowerCase();
      if (!byKey.has(k)) byKey.set(k, t);
    }
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'ru'));
}

export interface SearchMatch {
  where: 'title' | 'text' | 'tag';
  snippet: string;
  blockId?: string;
}

export interface SearchGroup {
  page: Page;
  matches: SearchMatch[];
}

export interface SearchGroupsResult {
  groups: SearchGroup[];
  total: number;
}

export function makeSnippet(text: string, query: string, radius = 40): string {
  const limit = 2 * radius;
  if (!query) return text.slice(0, limit);
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text.slice(0, limit);
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + query.length + radius);
  const prefix = idx - radius > 0 ? '…' : '';
  const suffix = idx + query.length + radius < text.length ? '…' : '';
  return prefix + text.slice(start, end) + suffix;
}

export function searchGroups(
  pages: Page[],
  query: string,
  opts?: { tag?: string },
): SearchGroupsResult {
  const raw = query.trim();
  const q = raw.toLowerCase();
  const list = pages.filter((p) => !opts?.tag || hasTag(p, opts.tag));
  if (!q) {
    const groups = list.map((p) => ({
      page: p,
      matches: [{ where: 'title' as const, snippet: p.title }],
    }));
    return { groups, total: groups.length };
  }

  const groups: SearchGroup[] = [];
  let total = 0;
  for (const page of list) {
    const matches: SearchMatch[] = [];
    if ((page.title ?? '').toLowerCase().includes(q)) {
      matches.push({ where: 'title', snippet: page.title });
    }
    const seenBlocks = new Set<string>();
    for (const b of page.blocks) {
      const text = b.text ?? '';
      if (!text.toLowerCase().includes(q)) continue;
      if (seenBlocks.has(b.id)) continue;
      seenBlocks.add(b.id);
      matches.push({ where: 'text', snippet: makeSnippet(text, raw), blockId: b.id });
    }
    const matchedTags = pageAllTags(page).filter((t) => t.toLowerCase().includes(q));
    if (matchedTags.length > 0) {
      matches.push({ where: 'tag', snippet: matchedTags.join(', ') });
    }
    if (matches.length > 0) {
      groups.push({ page, matches });
      total += matches.length;
    }
  }
  groups.sort((a, b) => {
    const aTitle = a.matches.some((m) => m.where === 'title') ? 1 : 0;
    const bTitle = b.matches.some((m) => m.where === 'title') ? 1 : 0;
    return bTitle - aTitle;
  });
  return { groups, total };
}
