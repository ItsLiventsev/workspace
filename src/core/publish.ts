import { tr } from './i18n';
/**
 * Wave 5 (core): публикация статического сайта из страниц заметок.
 *
 * Модуль чистый: принимает Page[], возвращает набор файлов { path, content }
 * (index.html, <slug>.html, manifest.json), манифест и предупреждения.
 * Никакой сети, DOM и внешних библиотек: только строки, детерминированные
 * slug-и, стабильные хэши и экранирование HTML. Контент не может внедрить
 * <script>: все тексты экранируются, опасные URL отбрасываются.
 */

import type { Block, Page } from './types';

export interface PublishFile {
  path: string;
  content: string;
}

export interface PublishedPageRef {
  id: string;
  slug: string;
  title: string;
}

export interface RenderPublishedPageOptions {
  /** Название сайта для <title> и шапки. */
  siteTitle?: string;
  /** Язык страницы (html lang). */
  lang?: string;
  /** Slug текущей страницы (если не задан — вычисляется из заголовка). */
  slug?: string;
  /** Опубликованные страницы для разрешения внутренних ссылок. */
  published?: PublishedPageRef[];
  /** Показывать оглавление по заголовкам (по умолчанию true). */
  includeToc?: boolean;
  /** Куда дописывать предупреждения (необязательно). */
  warnings?: string[];
}

export interface PublishOptions {
  /** Название сайта. */
  title?: string;
  /** Язык сайта (по умолчанию 'ru'). */
  lang?: string;
  /** Опубликовать только эти страницы (id, slug или заголовок). */
  includePages?: string[];
  /** Опубликовать только страницы с любым из этих тегов. */
  tags?: string[];
  /** Исключить страницы с любым из этих тегов. */
  excludeTags?: string[];
  /** Включать приватные страницы и черновики (по умолчанию false). */
  includePrivate?: boolean;
  /** Оглавление на страницах (по умолчанию true). */
  includeToc?: boolean;
  /** Максимум страниц (по умолчанию 1000). */
  maxPages?: number;
  /** Момент сборки (ISO или Date); если задан — попадает в manifest.generatedAt. */
  now?: string | Date;
}

export interface PublishManifestPage {
  slug: string;
  file: string;
  title: string;
  tags: string[];
  date?: string;
  /** Стабильный хэш итогового HTML страницы. */
  hash: string;
  /** Исходящие ссылки: внешние URL и <slug>.html опубликованных страниц. */
  links: string[];
  /** Slug-и опубликованных страниц, на которые ссылается эта страница. */
  internal: string[];
}

export interface PublishManifest {
  generator: string;
  version: number;
  title: string;
  pageCount: number;
  generatedAt?: string;
  pages: PublishManifestPage[];
}

export interface PublishResult {
  files: PublishFile[];
  manifest: PublishManifest;
  warnings: string[];
}

const GENERATOR = 'Multitool';
const MANIFEST_VERSION = 1;
const MAX_SLUG_LEN = 60;
const DEFAULT_MAX_PAGES = 1000;
const EXCERPT_LEN = 160;
const RESERVED_SLUGS = new Set(['index']);

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh',
  щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
};

const PRIVATE_TAGS = new Set([
  'private', 'no-publish', 'nopublish', 'draft', 'unpublished', 'hidden',
  'secret', 'private-note', tr("приватное"), tr("черновик"), tr("не-публиковать"),
  tr("непубликовать"), tr("скрытое"), tr("личное"),
]);

function slugCore(input: unknown): string {
  const src = typeof input === 'string' ? input.toLowerCase() : '';
  let out = '';
  for (const ch of src) {
    if (/[a-z0-9]/.test(ch)) out += ch;
    else if (ch in TRANSLIT) out += TRANSLIT[ch];
    else if (ch === "'" || ch === '’') continue;
    else out += '-';
  }
  out = out.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  if (out.length > MAX_SLUG_LEN) out = out.slice(0, MAX_SLUG_LEN).replace(/-+$/g, '');
  return out;
}

/** Транслитерация ru→lat и безопасный slug: [a-z0-9-], не длиннее 60 символов. */
export function slugify(input: string, fallback = 'page'): string {
  const out = slugCore(input);
  if (out) return out;
  return slugCore(fallback) || 'page';
}

function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeBasic(s: string): string {
  return String(s ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function hashString(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function cleanInline(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeTag(tag: string): string {
  return cleanInline(String(tag ?? '')).replace(/^#+/, '').replace(/[\s_]+/g, '-').toLowerCase();
}

function normalizeTitleKey(title: string): string {
  return cleanInline(title).toLowerCase().replace(/^#+\s*/, '');
}

function toIsoString(value: string | Date | undefined): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  if (typeof value === 'string') {
    const t = value.trim();
    return t || undefined;
  }
  return undefined;
}

function dateOf(page: Page): string {
  return cleanInline(page?.created ?? '') || cleanInline(page?.edited ?? '');
}

function displayDate(raw: string): string {
  const v = cleanInline(raw);
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return v.slice(0, 32);
}

/** Приватная ли страница (теги private/no-publish/draft и т.п. или свойства). */
export function isPrivatePage(page: Page): boolean {
  if (!page) return false;
  for (const t of page.tags ?? []) {
    if (PRIVATE_TAGS.has(normalizeTag(String(t)))) return true;
  }
  const props = page.properties ?? {};
  for (const [k, v] of Object.entries(props)) {
    const key = k.trim().toLowerCase();
    const val = String(v ?? '').trim().toLowerCase();
    if (!val) continue;
    const truthy = val === 'true' || val === 'yes' || val === '1' || val === "да" /* i18n-keep */;
    if ((key === 'private' || key === 'no-publish' || key === 'nopublish' || key === 'draft') && truthy) {
      return true;
    }
    if (key === 'publish' && ['false', 'no', '0', "нет" /* i18n-keep */, 'private', 'draft'].includes(val)) return true;
    if (key === 'status' && (val === 'draft' || val === 'private')) return true;
  }
  return false;
}

function plainBlockText(text: string): string {
  return String(text ?? '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g, (_m, target: string, label?: string) =>
      (label ?? target).trim(),
    )
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~=#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function excerptOf(page: Page, limit = EXCERPT_LEN): string {
  const blocks = Array.isArray(page?.blocks) ? page.blocks : [];
  for (const b of blocks) {
    if (!b) continue;
    if (b.type !== 'p' && b.type !== 'quote' && b.type !== 'callout') continue;
    const t = plainBlockText(b.text ?? '');
    if (!t) continue;
    if (t.length <= limit) return t;
    return `${t.slice(0, Math.max(1, limit - 1)).trimEnd()}…`;
  }
  return '';
}

// ——— Разрешение ссылок ———

interface LinkIndex {
  byId: Map<string, string>;
  bySlug: Map<string, string>;
  byTitle: Map<string, string>;
}

function buildLinkIndex(refs: PublishedPageRef[]): LinkIndex {
  const byId = new Map<string, string>();
  const bySlug = new Map<string, string>();
  const byTitle = new Map<string, string>();
  for (const r of refs ?? []) {
    const id = cleanInline(r.id).toLowerCase();
    if (id && !byId.has(id)) byId.set(id, r.slug);
    const slug = cleanInline(r.slug).toLowerCase();
    if (slug && !bySlug.has(slug)) bySlug.set(slug, r.slug);
    const title = normalizeTitleKey(r.title);
    if (title && !byTitle.has(title)) byTitle.set(title, r.slug);
  }
  return { byId, bySlug, byTitle };
}

function sanitizeAnchor(anchor: string): string {
  if (!anchor) return '';
  const a = anchor.trim();
  return /^#[^\s"'<>]+$/u.test(a) ? a : '';
}

function lookupTarget(raw: string, index: LinkIndex): { slug: string; anchor: string } | null {
  let t = String(raw ?? '').trim();
  if (!t) return null;
  let anchor = '';
  const hashIdx = t.indexOf('#');
  if (hashIdx >= 0) {
    anchor = t.slice(hashIdx);
    t = t.slice(0, hashIdx);
  }
  const qIdx = t.indexOf('?');
  if (qIdx >= 0) t = t.slice(0, qIdx);
  t = t.trim().replace(/^\.\//, '').replace(/^\/+/, '');
  if (!t) return null;
  const variants = new Set<string>();
  const add = (v: string): void => {
    if (v) variants.add(v);
  };
  add(t.toLowerCase());
  try {
    add(decodeURIComponent(t).toLowerCase());
  } catch {
    /* некорректный percent-encoding — используем исходный вариант */
  }
  for (const v of [...variants]) {
    add(v.replace(/\.html?$/, ''));
    add(v.replace(/\.md$/, ''));
  }
  for (const v of variants) {
    const byId = index.byId.get(v);
    if (byId) return { slug: byId, anchor: sanitizeAnchor(anchor) };
    const bySlug = index.bySlug.get(v);
    if (bySlug) return { slug: bySlug, anchor: sanitizeAnchor(anchor) };
    const key = normalizeTitleKey(v);
    const byTitle = index.byTitle.get(key);
    if (byTitle) return { slug: byTitle, anchor: sanitizeAnchor(anchor) };
  }
  return null;
}

interface ResolvedLink {
  href: string;
  external: boolean;
}

interface RenderCtx {
  siteTitle: string;
  lang: string;
  currentSlug: string;
  index: LinkIndex;
  warnings: string[];
  links: Set<string>;
  internal: Set<string>;
  headingSeq: number;
  headings: Array<{ id: string; level: number; text: string }>;
}

function resolveLink(raw: string, ctx: RenderCtx): ResolvedLink | null {
  let s = unescapeBasic(String(raw ?? '').trim());
  s = s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return null;
  if (s.startsWith('#')) {
    const id = s.slice(1).replace(/[^\p{L}\p{N}_-]/gu, '');
    if (!id) return null;
    return { href: `#${id}`, external: false };
  }
  const scheme = /^([a-z][a-z0-9+.-]*)\s*:/i.exec(s);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    const rest = s.slice(scheme[0].length);
    if (['javascript', 'data', 'vbscript', 'file', 'blob', 'about'].includes(name)) {
      ctx.warnings.push(tr("Небезопасная ссылка удалена: {0}", s.slice(0, 80)));
      return null;
    }
    if (name === 'http' || name === 'https') {
      const compact = `${name}:${rest}`.replace(/\s+/g, '');
      ctx.links.add(compact);
      return { href: compact, external: true };
    }
    if (name === 'mailto' || name === 'tel') {
      const compact = `${name}:${rest.trim()}`;
      ctx.links.add(compact);
      return { href: compact, external: false };
    }
    ctx.warnings.push(tr("Ссылка с неподдерживаемой схемой удалена: {0}", s.slice(0, 80)));
    return null;
  }
  if (s.startsWith('//')) {
    const full = `https:${s}`;
    ctx.links.add(full);
    return { href: full, external: true };
  }
  const target = lookupTarget(s, ctx.index);
  if (target) {
    const href = `${target.slug}.html${target.anchor}`;
    if (target.slug !== ctx.currentSlug) {
      ctx.internal.add(target.slug);
      ctx.links.add(href);
    }
    return { href, external: false };
  }
  ctx.warnings.push(tr("Не найдена страница для ссылки «{0}»", s.slice(0, 80)));
  return null;
}

function safeAssetUrl(raw: string): string {
  const s = cleanInline(String(raw ?? ''));
  if (!s) return '';
  const candidate = s.startsWith('//') ? `https:${s}` : s;
  return /^https?:\/\/[^\s"'<>]+$/i.test(candidate) ? candidate : '';
}

function headingPlain(text: string): string {
  const t = String(text ?? '')
    .replace(/\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g, (_m, target: string, label?: string) =>
      (label ?? target).trim(),
    )
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~=]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t || tr("Заголовок");
}

// ——— Инлайн-разметка ———

function renderInline(raw: string, ctx: RenderCtx): string {
  const codes: string[] = [];
  let s = String(raw ?? '').replace(/`([^`\n]+)`/g, (_m, c: string) => {
    codes.push(`<code>${escapeHtml(c)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = escapeHtml(s);

  // Wiki-ссылки [[Страница]] / [[Страница|подпись]].
  s = s.replace(/\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g, (_m, target: string, label?: string) => {
    const t = unescapeBasic((target ?? '').trim());
    const shown = (label ?? target ?? '').trim();
    if (!t) return shown;
    const found = lookupTarget(t, ctx.index);
    if (found) {
      const href = `${found.slug}.html${found.anchor}`;
      if (found.slug !== ctx.currentSlug) {
        ctx.internal.add(found.slug);
        ctx.links.add(href);
      }
      return `<a href="${escapeHtml(href)}">${shown}</a>`;
    }
    ctx.warnings.push(tr("Не найдена страница для ссылки «{0}»", t.slice(0, 80)));
    return `<span class="unresolved-link">${shown}</span>`;
  });

  // Markdown-ссылки [текст](url); в URL допускаются пробелы (например, имя страницы).
  s = s.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (_m, label: string, url: string) => {
    const resolved = resolveLink(unescapeBasic(url.trim()), ctx);
    if (!resolved) return label;
    const attrs = resolved.external ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${escapeHtml(resolved.href)}"${attrs}>${label}</a>`;
  });

  // Простое форматирование (не пересекает теги).
  s = s.replace(/\*\*([^*\n<>]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n<>]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n<>]+)~~/g, '<del>$1</del>');
  s = s.replace(/==([^=\n<>]+)==/g, '<mark>$1</mark>');
  s = s.replace(/(^|[^*])\*([^*\n<>]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])_([^_\n<>]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[Number(i)] ?? '');
  return s;
}

// ——— Блоки ———

function isListBlock(b: Block): boolean {
  return b.type === 'bullets' || b.type === 'ordered' || b.type === 'todo';
}

function renderListRun(
  blocks: Block[],
  start: number,
  ctx: RenderCtx,
): { html: string; next: number } {
  let html = '';
  const stack: Array<{ type: 'ul' | 'ol'; level: number; liOpen: boolean }> = [];
  const closeTop = (): void => {
    const top = stack.pop();
    if (!top) return;
    if (top.liOpen) html += '</li>';
    html += `</${top.type}>`;
  };
  let i = start;
  while (i < blocks.length) {
    const b = blocks[i];
    if (!b || !isListBlock(b)) break;
    const level = Math.max(0, Math.min(8, Math.floor(b.indent ?? 0)));
    const want: 'ul' | 'ol' = b.type === 'ordered' ? 'ol' : 'ul';
    while (stack.length && (stack[stack.length - 1] as { level: number }).level > level) closeTop();
    if (
      stack.length &&
      (stack[stack.length - 1] as { level: number; type: string }).level === level &&
      (stack[stack.length - 1] as { type: string }).type !== want
    ) {
      closeTop();
    }
    while (stack.length <= level) {
      const newLevel = stack.length;
      html += `<${want}${newLevel === 0 ? ' class="list"' : ''}>`;
      stack.push({ type: want, level: newLevel, liOpen: false });
    }
    const top = stack[stack.length - 1] as { type: 'ul' | 'ol'; level: number; liOpen: boolean };
    if (top.liOpen) {
      html += '</li>';
      top.liOpen = false;
    }
    const inner = renderInline(b.text ?? '', ctx);
    if (b.type === 'todo') {
      html += `<li class="todo-item"><input type="checkbox" disabled${b.checked ? ' checked' : ''}> <span>${inner}</span>`;
    } else {
      html += `<li>${inner}`;
    }
    top.liOpen = true;
    i += 1;
  }
  while (stack.length) closeTop();
  return { html, next: i };
}

function renderTableBlock(text: string, ctx: RenderCtx): string {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^<!--.*-->$/.test(l));
  if (!lines.length) return '';
  const split = (line: string): string[] => {
    let s = line;
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => c.trim());
  };
  const rows = lines.map(split);
  const isSep = (cells: string[]): boolean =>
    cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  const header = rows[0] ?? [];
  let body = rows.slice(1);
  let align: string[] = [];
  const second = rows[1];
  if (second && isSep(second)) {
    align = second.map((c) =>
      c.startsWith(':') && c.endsWith(':')
        ? 'center'
        : c.endsWith(':')
          ? 'right'
          : c.startsWith(':')
            ? 'left'
            : '',
    );
    body = rows.slice(2);
  }
  const cellHtml = (tag: 'th' | 'td', value: string, idx: number): string => {
    const a = align[idx] ?? '';
    return `<${tag}${a ? ` style="text-align:${a}"` : ''}>${renderInline(value, ctx)}</${tag}>`;
  };
  const head = `<thead><tr>${header.map((v, idx) => cellHtml('th', v, idx)).join('')}</tr></thead>`;
  const bodyHtml = body.length
    ? `<tbody>${body
        .map((r) => `<tr>${header.map((_, idx) => cellHtml('td', r[idx] ?? '', idx)).join('')}</tr>`)
        .join('')}</tbody>`
    : '';
  return `<div class="table-wrap"><table>${head}${bodyHtml}</table></div>`;
}

function renderBlock(b: Block, ctx: RenderCtx): string {
  switch (b.type) {
    case 'p':
      return `<p>${renderInline(b.text ?? '', ctx)}</p>`;
    case 'h1':
    case 'h2':
    case 'h3': {
      const level = b.type === 'h1' ? 1 : b.type === 'h2' ? 2 : 3;
      ctx.headingSeq += 1;
      const id = `sec-${ctx.headingSeq}`;
      ctx.headings.push({ id, level, text: headingPlain(b.text ?? '') });
      const tag = `h${level + 1}`;
      return `<${tag} id="${id}">${renderInline(b.text ?? '', ctx)}</${tag}>`;
    }
    case 'quote':
      return `<blockquote><p>${renderInline(b.text ?? '', ctx)}</p></blockquote>`;
    case 'callout': {
      const variant = b.caption === 'warning' ? 'warning' : b.caption === 'tip' ? 'tip' : 'note';
      return `<aside class="callout callout--${variant}">${renderInline(b.text ?? '', ctx)}</aside>`;
    }
    case 'code': {
      const lang = cleanInline(b.language ?? '').toLowerCase();
      const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
      return `<pre class="code"${langAttr}><code>${escapeHtml(b.text ?? '')}</code></pre>`;
    }
    case 'divider':
      return '<hr>';
    case 'image': {
      const src = safeAssetUrl(b.src ?? '');
      const caption = cleanInline(b.caption ?? '');
      if (!src) {
        if (cleanInline(b.src ?? '')) {
          ctx.warnings.push(tr("Изображение пропущено (недопустимый URL): {0}", String(b.src).slice(0, 80)));
        }
        return caption ? `<p class="image-placeholder">${escapeHtml(caption)}</p>` : '';
      }
      const figcap = caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : '';
      return `<figure class="image"><img src="${escapeHtml(src)}" alt="${escapeHtml(caption)}" loading="lazy">${figcap}</figure>`;
    }
    case 'table':
      return renderTableBlock(b.text ?? '', ctx);
    case 'link': {
      const raw = cleanInline(b.src ?? '');
      const label = b.text ? renderInline(b.text, ctx) : escapeHtml(raw);
      if (!raw) return b.text ? `<p class="link-card">${label}</p>` : '';
      const resolved = resolveLink(raw, ctx);
      if (!resolved) return `<p class="link-card"><span class="unresolved-link">${label}</span></p>`;
      const attrs = resolved.external ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<p class="link-card"><a href="${escapeHtml(resolved.href)}"${attrs}>${label}</a></p>`;
    }
    case 'toggle': {
      const summary = escapeHtml(cleanInline(b.caption ?? '') || tr("Подробнее"));
      const lines = String(b.text ?? '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const inner = lines.length ? lines.map((l) => `<p>${renderInline(l, ctx)}</p>`).join('') : '';
      return `<details class="toggle"><summary>${summary}</summary><div class="toggle-body">${inner}</div></details>`;
    }
    case 'math':
      return `<pre class="math">${escapeHtml(b.text ?? '')}</pre>`;
    case 'metric':
    case 'mermaid':
    case 'db':
    case 'columns':
      return `<pre class="raw-block">${escapeHtml(b.text ?? '')}</pre>`;
    case 'audio':
    case 'video':
    case 'pdf':
    case 'canvas':
      return b.text ? `<p class="media-placeholder">${escapeHtml(b.text)}</p>` : '';
    case 'children':
    case 'tags':
    case 'pagebreak':
      return '';
    default:
      return b.text ? `<p>${renderInline(b.text, ctx)}</p>` : '';
  }
}

function renderBlocks(blocks: Block[], ctx: RenderCtx): string {
  const out: string[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (!b) {
      i += 1;
      continue;
    }
    if (isListBlock(b)) {
      const run = renderListRun(blocks, i, ctx);
      if (run.html) out.push(run.html);
      i = run.next;
      continue;
    }
    const html = renderBlock(b, ctx);
    if (html) out.push(html);
    i += 1;
  }
  return out.join('\n');
}

// ——— Документ страницы ———

const PUBLISH_CSS = `
* { box-sizing: border-box; }
body { margin: 0; background: #f6f7f9; color: #1f2430; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; line-height: 1.6; }
a { color: #1d4ed8; }
.site { max-width: 860px; margin: 0 auto; padding: 24px 16px 48px; }
.site-header { margin-bottom: 20px; }
.site-header h1 { font-size: 28px; margin: 0 0 6px; }
.site-meta { color: #667085; margin: 0; font-size: 14px; }
.back-nav { margin-bottom: 16px; font-size: 14px; }
.page { background: #fff; border: 1px solid #e4e7ec; border-radius: 12px; padding: 28px 30px; }
.page-header { border-bottom: 1px solid #e4e7ec; padding-bottom: 12px; margin-bottom: 18px; }
.page-title { margin: 0 0 8px; font-size: 30px; line-height: 1.25; }
.page-meta { margin: 6px 0 0; color: #667085; font-size: 14px; }
.page-tags { margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 6px; }
.tag { display: inline-block; background: #eef2ff; color: #3730a3; border-radius: 999px; padding: 1px 9px; font-size: 13px; }
.toc { background: #f8fafc; border: 1px solid #e4e7ec; border-radius: 10px; padding: 12px 18px; margin: 0 0 20px; }
.toc-title { font-weight: 600; margin-bottom: 6px; }
.toc ol, .page-list { list-style: none; padding: 0; margin: 0; }
.toc li { margin: 3px 0; }
.toc-level-2 { padding-left: 16px; }
.toc-level-3 { padding-left: 32px; }
.page-body h2, .page-body h3, .page-body h4 { line-height: 1.3; margin: 1.2em 0 0.5em; }
.page-body p { margin: 0 0 0.9em; }
blockquote { border-left: 4px solid #93c5fd; margin: 12px 0; padding: 4px 14px; color: #334155; background: #f8fafc; }
blockquote p { margin: 4px 0; }
pre.code, pre.math, pre.raw-block { background: #f1f5f9; padding: 12px 14px; border-radius: 8px; overflow-x: auto; font-size: 14px; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.callout { border-left: 4px solid #60a5fa; background: #eff6ff; padding: 10px 14px; border-radius: 8px; margin: 12px 0; }
.callout--warning { border-left-color: #f59e0b; background: #fffbeb; }
.callout--tip { border-left-color: #10b981; background: #ecfdf5; }
.table-wrap { overflow-x: auto; margin: 14px 0; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #cbd5e1; padding: 6px 9px; text-align: left; vertical-align: top; }
th { background: #f1f5f9; }
figure.image { margin: 16px 0; }
figure.image img { max-width: 100%; height: auto; border-radius: 8px; }
figcaption { color: #667085; font-size: 13px; margin-top: 4px; }
.list { padding-left: 22px; list-style: disc; }
ol.list { list-style: decimal; }
.list .list { margin: 4px 0; }
.todo-item { list-style: none; margin-left: -20px; }
.link-card a { word-break: break-word; }
.unresolved-link { color: #667085; text-decoration: underline dotted; }
.toggle { border: 1px solid #e4e7ec; border-radius: 8px; padding: 8px 12px; margin: 12px 0; }
.toggle summary { cursor: pointer; font-weight: 600; }
.image-placeholder, .media-placeholder { color: #667085; font-style: italic; }
.site-footer { color: #98a2b3; font-size: 13px; text-align: center; margin-top: 24px; }
.search-box { margin: 0 0 16px; }
.search-box input { width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 15px; }
.page-item { background: #fff; border: 1px solid #e4e7ec; border-radius: 10px; padding: 14px 18px; margin: 0 0 12px; }
.page-link { text-decoration: none; color: inherit; }
.page-item h2 { margin: 0 0 4px; font-size: 20px; color: #1d4ed8; }
.page-excerpt { margin: 4px 0; color: #475467; }
.page-date { margin: 4px 0 0; color: #98a2b3; font-size: 13px; }
.empty { color: #667085; text-align: center; padding: 16px 0; }
[hidden] { display: none !important; }
@media (max-width: 640px) { .page { padding: 18px 16px; } .page-title { font-size: 24px; } }
`.trim();

function renderPageDocument(
  page: Page,
  ref: PublishedPageRef,
  ctx: RenderCtx,
  includeToc: boolean,
  meta: { siteTitle: string; lang: string },
): string {
  const title = ref.title;
  const blocks = Array.isArray(page?.blocks) ? page.blocks : [];
  const body = renderBlocks(blocks, ctx);

  const tags = (page.tags ?? [])
    .map((t) => cleanInline(String(t ?? '')).replace(/^#+/, '').trim())
    .filter(Boolean);
  const date = dateOf(page);
  const sourceUrl = safeAssetUrl(page?.properties?.sourceUrl ?? '');
  if (sourceUrl) ctx.links.add(sourceUrl);

  const tagsHtml = tags.length
    ? `<p class="page-tags">${tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join(' ')}</p>`
    : '';
  const timeHtml = date ? `<time datetime="${escapeHtml(date)}">${escapeHtml(displayDate(date))}</time>` : '';
  const sourceHtml = sourceUrl
    ? tr("<a class=\"source-link\" href=\"{0}\" target=\"_blank\" rel=\"noopener noreferrer\">Источник</a>", escapeHtml(sourceUrl))
    : '';
  const metaParts = [timeHtml, sourceHtml].filter(Boolean);
  const metaHtml = metaParts.length ? `<p class="page-meta">${metaParts.join(' · ')}</p>` : '';

  const tocHtml =
    includeToc && ctx.headings.length
      ? tr("<nav class=\"toc\" aria-label=\"Оглавление\"><div class=\"toc-title\">Оглавление</div><ol>{0}</ol></nav>", ctx.headings
          .map((h) => `<li class="toc-level-${h.level}"><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
          .join(''))
      : '';

  const excerpt = excerptOf(page);
  const description = excerpt ? `<meta name="description" content="${escapeHtml(excerpt)}">\n` : '';
  const docTitle = meta.siteTitle ? `${title} — ${meta.siteTitle}` : title;

  return (
    `<!DOCTYPE html>\n<html lang="${escapeHtml(meta.lang)}">\n<head>\n` +
    `<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<meta name="generator" content="${GENERATOR}">\n` +
    `<title>${escapeHtml(docTitle)}</title>\n` +
    description +
    `<meta property="og:title" content="${escapeHtml(title)}">\n` +
    `<meta property="og:type" content="article">\n` +
    `<style>${PUBLISH_CSS}</style>\n` +
    `</head>\n<body>\n<div class="site">\n` +
    tr("<nav class=\"back-nav\"><a href=\"index.html\">← Все заметки</a></nav>\n") +
    `<article class="page">\n` +
    `<header class="page-header"><h1 class="page-title">${escapeHtml(title)}</h1>${metaHtml}${tagsHtml}</header>\n` +
    tocHtml +
    `<main class="page-body">\n${body}\n</main>\n` +
    `</article>\n` +
    tr("<footer class=\"site-footer\"><p><a href=\"index.html\">Все заметки</a></p></footer>\n") +
    `</div>\n</body>\n</html>\n`
  );
}

/**
 * Рендерит одну страницу в автономный HTML-документ (без внешних ресурсов и скриптов).
 */
export function renderPublishedPage(page: Page, opts: RenderPublishedPageOptions = {}): string {
  const options = opts ?? {};
  const safePage: Page = page ?? { id: '', title: '', tags: [], blocks: [] };
  const title = cleanInline(safePage.title) || tr("Без названия");
  const siteTitle = cleanInline(options.siteTitle) || tr("Опубликованные заметки");
  const lang = cleanInline(options.lang) || 'ru';
  const refs: PublishedPageRef[] = (options.published ?? []).map((r) => ({
    id: String(r?.id ?? ''),
    slug: String(r?.slug ?? ''),
    title: String(r?.title ?? ''),
  }));
  const slug = cleanInline(options.slug) || slugify(title);
  const ctx: RenderCtx = {
    siteTitle,
    lang,
    currentSlug: slug,
    index: buildLinkIndex(refs),
    warnings: options.warnings ?? [],
    links: new Set<string>(),
    internal: new Set<string>(),
    headingSeq: 0,
    headings: [],
  };
  const ref: PublishedPageRef = { id: String(safePage.id ?? ''), slug, title };
  return renderPageDocument(safePage, ref, ctx, options.includeToc !== false, { siteTitle, lang });
}

// ——— index.html ———

const INDEX_SCRIPT = tr("(function(){var input=document.getElementById('search');var items=Array.prototype.slice.call(document.querySelectorAll('.page-item'));var empty=document.getElementById('empty');if(!input||!items.length)return;input.addEventListener('input',function(){var q=input.value.trim().toLowerCase();var shown=0;items.forEach(function(li){var hay=(li.getAttribute('data-search')||'').toLowerCase();var match=!q||hay.indexOf(q)!==-1;li.hidden=!match;if(match)shown++;});if(empty){if(shown===0){empty.hidden=false;empty.textContent='Ничего не найдено';}else{empty.hidden=true;}}});})();");

interface IndexEntry {
  slug: string;
  title: string;
  tags: string[];
  excerpt: string;
  date: string;
}

function renderIndexHtml(
  siteTitle: string,
  lang: string,
  entries: IndexEntry[],
  generatedAt?: string,
): string {
  const items = entries
    .map((e) => {
      const search = `${e.title} ${e.tags.join(' ')} ${e.excerpt}`.replace(/\s+/g, ' ').trim().toLowerCase();
      const excerpt = e.excerpt ? `<p class="page-excerpt">${escapeHtml(e.excerpt)}</p>` : '';
      const tags = e.tags.length
        ? `<p class="page-tags">${e.tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join(' ')}</p>`
        : '';
      const date = e.date
        ? `<p class="page-date"><time datetime="${escapeHtml(e.date)}">${escapeHtml(displayDate(e.date))}</time></p>`
        : '';
      return (
        `<li class="page-item" data-search="${escapeHtml(search)}">` +
        `<a class="page-link" href="${escapeHtml(e.slug)}.html"><h2>${escapeHtml(e.title)}</h2></a>` +
        excerpt +
        tags +
        date +
        `</li>`
      );
    })
    .join('\n');
  const dateSuffix = generatedAt ? ` · ${escapeHtml(displayDate(generatedAt))}` : '';
  const emptyText = entries.length ? tr("Ничего не найдено") : tr("Опубликованных страниц пока нет.");
  const emptyHidden = entries.length ? ' hidden' : '';

  return (
    `<!DOCTYPE html>\n<html lang="${escapeHtml(lang)}">\n<head>\n` +
    `<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<meta name="generator" content="${GENERATOR}">\n` +
    `<title>${escapeHtml(siteTitle)}</title>\n` +
    `<style>${PUBLISH_CSS}</style>\n` +
    `</head>\n<body>\n<div class="site">\n` +
    `<header class="site-header"><h1>${escapeHtml(siteTitle)}</h1>` +
    tr("<p class=\"site-meta\">Заметок: {0}{1}</p></header>\n", entries.length, dateSuffix) +
    `<main>\n` +
    tr("<div class=\"search-box\"><label for=\"search\" class=\"sr-only\" hidden>Поиск по заметкам</label>") +
    tr("<input id=\"search\" type=\"search\" placeholder=\"Поиск по заметкам\" autocomplete=\"off\"></div>\n") +
    `<ul class="page-list" id="page-list">\n${items}\n</ul>\n` +
    `<p class="empty" id="empty"${emptyHidden}>${emptyText}</p>\n` +
    `</main>\n` +
    tr("<footer class=\"site-footer\"><p>Статическая публикация · {0}</p></footer>\n", GENERATOR) +
    `</div>\n<script>${INDEX_SCRIPT}</script>\n</body>\n</html>\n`
  );
}

// ——— Отбор и сборка ———

function selectPages(pages: Page[], opts: PublishOptions, warnings: string[]): Page[] {
  const list = Array.isArray(pages) ? pages : [];
  const seenIds = new Set<string>();
  const unique: Page[] = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const id = typeof p.id === 'string' ? p.id : '';
    if (id) {
      if (seenIds.has(id)) {
        warnings.push(tr("Пропущена страница с повторяющимся id «{0}»", id));
        continue;
      }
      seenIds.add(id);
    }
    unique.push(p);
  }
  let result = unique;

  const include = (opts.includePages ?? [])
    .map((x) => cleanInline(String(x ?? '')).toLowerCase())
    .filter(Boolean);
  if (include.length) {
    const wanted = new Set(include);
    result = result.filter((p) => {
      const keys = [
        cleanInline(p.id ?? '').toLowerCase(),
        slugify(p.title ?? ''),
        normalizeTitleKey(p.title ?? ''),
      ];
      return keys.some((k) => wanted.has(k));
    });
    const matched = new Set<string>();
    for (const p of result) {
      matched.add(cleanInline(p.id ?? '').toLowerCase());
      matched.add(slugify(p.title ?? ''));
      matched.add(normalizeTitleKey(p.title ?? ''));
    }
    for (const inc of include) {
      if (!matched.has(inc)) warnings.push(tr("Страница «{0}» из includePages не найдена", inc));
    }
  }

  const tags = (opts.tags ?? []).map(normalizeTag).filter(Boolean);
  if (tags.length) {
    const wanted = new Set(tags);
    result = result.filter((p) => (p.tags ?? []).some((t) => wanted.has(normalizeTag(String(t)))));
  }

  const excludeTags = (opts.excludeTags ?? []).map(normalizeTag).filter(Boolean);
  if (excludeTags.length) {
    const banned = new Set(excludeTags);
    result = result.filter((p) => !(p.tags ?? []).some((t) => banned.has(normalizeTag(String(t)))));
  }

  if (!opts.includePrivate) {
    const kept: Page[] = [];
    for (const p of result) {
      if (isPrivatePage(p)) {
        warnings.push(
          tr("Страница «{0}» исключена: приватная или черновик", cleanInline(p.title) || tr("Без названия")),
        );
        continue;
      }
      kept.push(p);
    }
    result = kept;
  }

  // Детерминированная сортировка: заголовок (без регистра), затем id.
  result = [...result].sort((a, b) => {
    const ta = normalizeTitleKey(a.title ?? '');
    const tb = normalizeTitleKey(b.title ?? '');
    if (ta < tb) return -1;
    if (ta > tb) return 1;
    const ia = String(a.id ?? '');
    const ib = String(b.id ?? '');
    if (ia < ib) return -1;
    if (ia > ib) return 1;
    return 0;
  });

  const maxPages =
    typeof opts.maxPages === 'number' && Number.isFinite(opts.maxPages) && opts.maxPages > 0
      ? Math.floor(opts.maxPages)
      : DEFAULT_MAX_PAGES;
  if (result.length > maxPages) {
    warnings.push(tr("Количество страниц ограничено: не более {0}", maxPages));
    result = result.slice(0, maxPages);
  }
  return result;
}

/**
 * Собирает статический сайт: index.html, страницы <slug>.html и manifest.json.
 * Чистая детерминированная функция (при отсутствии opts.now).
 */
export function buildPublishSite(pages: Page[], opts: PublishOptions = {}): PublishResult {
  const options = opts ?? {};
  const warnings: string[] = [];
  const siteTitle = cleanInline(options.title) || tr("Опубликованные заметки");
  const lang = cleanInline(options.lang) || 'ru';
  const selected = selectPages(Array.isArray(pages) ? pages : [], options, warnings);

  const used = new Set<string>(RESERVED_SLUGS);
  const refs: PublishedPageRef[] = [];
  for (const p of selected) {
    const title = cleanInline(p.title) || tr("Без названия");
    const base = slugify(title);
    let slug = base;
    if (used.has(slug)) {
      let n = 2;
      while (used.has(`${base}-${n}`)) n += 1;
      slug = `${base}-${n}`;
      warnings.push(tr("Слаг «{0}» уже занят — страница «{1}» опубликована как «{2}»", base, title, slug));
    }
    used.add(slug);
    refs.push({ id: String(p.id ?? ''), slug, title });
  }

  const index = buildLinkIndex(refs);
  const pageFiles: PublishFile[] = [];
  const manifestPages: PublishManifestPage[] = [];
  const indexEntries: IndexEntry[] = [];
  const includeToc = options.includeToc !== false;

  for (let i = 0; i < selected.length; i++) {
    const page = selected[i] as Page;
    const ref = refs[i] as PublishedPageRef;
    const ctx: RenderCtx = {
      siteTitle,
      lang,
      currentSlug: ref.slug,
      index,
      warnings,
      links: new Set<string>(),
      internal: new Set<string>(),
      headingSeq: 0,
      headings: [],
    };
    const html = renderPageDocument(page, ref, ctx, includeToc, { siteTitle, lang });
    const tags = (page.tags ?? [])
      .map((t) => cleanInline(String(t ?? '')).replace(/^#+/, '').trim())
      .filter(Boolean);
    const date = dateOf(page);
    pageFiles.push({ path: `${ref.slug}.html`, content: html });
    manifestPages.push({
      slug: ref.slug,
      file: `${ref.slug}.html`,
      title: ref.title,
      tags,
      ...(date ? { date } : {}),
      hash: hashString(html),
      links: [...ctx.links],
      internal: [...ctx.internal],
    });
    indexEntries.push({
      slug: ref.slug,
      title: ref.title,
      tags,
      excerpt: excerptOf(page),
      date,
    });
  }

  if (!selected.length) warnings.push(tr("Нет страниц для публикации"));

  const nowIso = toIsoString(options.now);
  const manifest: PublishManifest = {
    generator: GENERATOR,
    version: MANIFEST_VERSION,
    title: siteTitle,
    pageCount: manifestPages.length,
    ...(nowIso ? { generatedAt: nowIso } : {}),
    pages: manifestPages,
  };

  const files: PublishFile[] = [
    { path: 'index.html', content: renderIndexHtml(siteTitle, lang, indexEntries, nowIso) },
    ...pageFiles,
    { path: 'manifest.json', content: `${JSON.stringify(manifest, null, 2)}\n` },
  ];
  return { files, manifest, warnings };
}
