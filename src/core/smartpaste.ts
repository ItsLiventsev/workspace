import { newId } from './ids';
import { parseMarkdown } from './md';
import type { Block } from './types';

/** Распознанный формат буфера обмена. */
export type SmartPasteKind =
  | 'empty'
  | 'html'
  | 'table'
  | 'url'
  | 'json'
  | 'image'
  | 'markdown'
  | 'text';

export interface SmartPasteOptions {
  /** MIME-тип из буфера (text/html, text/csv, image/png, application/json, …). */
  mime?: string;
  /** JSON: 'code' (по умолчанию, блок кода с language: 'json') или 'db' (блок базы данных). */
  jsonAs?: 'code' | 'db';
}

/** Результат определения формата (без сгенерированных блоков). */
export interface ClipboardDetection {
  kind: SmartPasteKind;
  /** Нормализованный MIME, если был передан. */
  mime?: string;
  /** Markdown-представление содержимого ('' для empty/image). */
  markdown: string;
  /** Язык кода/данных (для JSON — 'json'). */
  language?: string;
  /** Для kind === 'table': матрица ячеек (первая строка — шапка). */
  table?: string[][];
  /** Для kind === 'url': адрес. */
  url?: string;
  /** Для kind === 'image': data URL или http(s)-ссылка. */
  imageSrc?: string;
  /** Для kind === 'json': разобранные данные. */
  data?: unknown;
}

/** Итог умной вставки: определение формата + готовые блоки. */
export interface SmartPasteResult extends ClipboardDetection {
  blocks: Block[];
}

function normalizeMime(mime?: string): string {
  return (mime ?? '').toLowerCase().split(';')[0].trim();
}

function cloneWithMime<T extends ClipboardDetection>(res: T, mime: string): T {
  if (mime) res.mime = mime;
  return res;
}

// ————————————————————————————————————————————————————————————————
// HTML → Markdown без DOM
// ————————————————————————————————————————————————————————————————

interface HtmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlChild[];
}

type HtmlChild = HtmlElement | string;

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/** Теги, содержимое которых не попадает в заметку. */
const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'head',
  'title',
  'svg',
  'iframe',
  'object',
  'canvas',
]);

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'center',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'ul',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  bull: '•',
  middot: '·',
  times: '×',
  divide: '÷',
  rarr: '→',
  larr: '←',
  uarr: '↑',
  darr: '↓',
  shy: '',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (m, ent: string) => {
    if (ent[0] === '#') {
      const code =
        ent[1] === 'x' || ent[1] === 'X'
          ? parseInt(ent.slice(2), 16)
          : parseInt(ent.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m;
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    const named = NAMED_ENTITIES[ent.toLowerCase()];
    return named ?? m;
  });
}

/** Убирает комментарии, doctype, script/style и прочее невидимое содержимое. */
function stripNonContent(html: string): string {
  return (html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    if (!name || name === '/') continue;
    attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Разбирает HTML в простое дерево (только для чтения, без исполнения). */
function parseHtml(html: string): HtmlElement {
  const root: HtmlElement = { tag: '#root', attrs: {}, children: [] };
  const stack: HtmlElement[] = [root];
  const src = stripNonContent(html);
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(src)) !== null) {
    const textPart = src.slice(last, m.index);
    if (textPart) {
      stack[stack.length - 1].children.push(decodeEntities(textPart));
    }
    last = tokenRe.lastIndex;
    const full = m[0];
    const tag = m[1].toLowerCase();
    const attrStr = m[2] ?? '';
    if (full.startsWith('</')) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el: HtmlElement = { tag, attrs: parseAttrs(attrStr), children: [] };
    stack[stack.length - 1].children.push(el);
    const selfClose = /\/\s*>$/.test(full) || VOID_TAGS.has(tag);
    if (!selfClose) stack.push(el);
  }
  const tail = src.slice(last);
  if (tail) stack[stack.length - 1].children.push(decodeEntities(tail));
  return root;
}

function rawText(node: HtmlChild): string {
  if (typeof node === 'string') return node;
  if (SKIP_TAGS.has(node.tag)) return '';
  return node.children.map(rawText).join('');
}

function normalizeInlineText(s: string): string {
  return s.replace(/[\t\r\n ]+/g, ' ');
}

function cleanupInline(s: string): string {
  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Безопасный URL ссылки: http(s), mailto, tel, относительный путь или якорь. */
function safeLinkUrl(raw: string): string | null {
  const u = (raw ?? '').trim();
  if (!u) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return u;
  if (u.startsWith('#')) return u;
  if (/^\/(?!\/)/.test(u)) return u;
  return null;
}

/** Безопасный URL изображения: http(s), data:image или относительный путь. */
function safeImageUrl(raw: string): string | null {
  const u = (raw ?? '').trim();
  if (!u) return null;
  if (/^(https?:\/\/|data:image\/)/i.test(u)) return u;
  if (/^\/(?!\/)/.test(u)) return u;
  return null;
}

function escapeLinkLabel(s: string): string {
  return s.replace(/[[\]]/g, '\\$&');
}

function codeSpan(raw: string): string {
  const inline = raw.replace(/\r\n?/g, '\n').replace(/\n/g, ' ');
  if (!inline.trim()) return '';
  const runs = inline.match(/`+/g) ?? [];
  const fence = '`'.repeat(runs.length ? Math.max(...runs.map((r) => r.length)) + 1 : 1);
  const pad = inline.startsWith('`') || inline.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${inline}${pad}${fence}`;
}

function fencedCode(code: string, lang = ''): string {
  const normalized = code.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const runs = normalized.match(/`{3,}/g) ?? [];
  const fence = '`'.repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
  const info = lang.trim().toLowerCase().replace(/[^\w+-]/g, '');
  return `${fence}${info}\n${normalized}\n${fence}`;
}

function renderInlineNode(node: HtmlChild): string {
  if (typeof node === 'string') return normalizeInlineText(node);
  const tag = node.tag;
  if (SKIP_TAGS.has(tag)) return '';
  switch (tag) {
    case 'br':
      return '\n';
    case 'strong':
    case 'b': {
      const inner = renderInlineChildren(node.children);
      return inner.trim() ? `**${inner}**` : inner;
    }
    case 'em':
    case 'i': {
      const inner = renderInlineChildren(node.children);
      return inner.trim() ? `*${inner}*` : inner;
    }
    case 'del':
    case 's':
    case 'strike': {
      const inner = renderInlineChildren(node.children);
      return inner.trim() ? `~~${inner}~~` : inner;
    }
    case 'code':
      return codeSpan(rawText(node));
    case 'a': {
      const inner = renderInlineChildren(node.children).trim();
      const href = safeLinkUrl(node.attrs.href ?? '');
      if (!href) return inner;
      const label = escapeLinkLabel(inner || href);
      return `[${label}](${href})`;
    }
    case 'img': {
      const src = safeImageUrl(node.attrs.src ?? '');
      if (!src) return '';
      const alt = escapeLinkLabel((node.attrs.alt ?? '').trim());
      return `![${alt}](${src})`;
    }
    default:
      return renderInlineChildren(node.children);
  }
}

function renderInlineChildren(children: HtmlChild[]): string {
  return children.map(renderInlineNode).join('');
}

function isBlockTag(tag: string): boolean {
  return BLOCK_TAGS.has(tag);
}

function renderBlocks(children: HtmlChild[]): string[] {
  const out: string[] = [];
  let inlineBuf = '';
  const flushInline = () => {
    const text = cleanupInline(inlineBuf);
    if (text) out.push(text);
    inlineBuf = '';
  };
  for (const child of children) {
    if (typeof child === 'string') {
      inlineBuf += normalizeInlineText(child);
      continue;
    }
    if (SKIP_TAGS.has(child.tag)) {
      flushInline();
      continue;
    }
    if (isBlockTag(child.tag)) {
      flushInline();
      out.push(...renderBlockElement(child));
    } else {
      inlineBuf += renderInlineNode(child);
    }
  }
  flushInline();
  return out;
}

function renderList(el: HtmlElement, depth: number): string[] {
  const ordered = el.tag === 'ol';
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let n = 1;
  for (const child of el.children) {
    if (typeof child === 'string') continue;
    if (child.tag === 'ul' || child.tag === 'ol') {
      lines.push(...renderList(child, depth + 1));
      continue;
    }
    if (child.tag !== 'li') continue;
    const inlineParts: HtmlChild[] = [];
    const nestedLists: HtmlElement[] = [];
    let checkbox: boolean | null = null;
    for (const c of child.children) {
      if (typeof c === 'string') {
        inlineParts.push(c);
      } else if (c.tag === 'ul' || c.tag === 'ol') {
        nestedLists.push(c);
      } else if (c.tag === 'input' && (c.attrs.type ?? '').toLowerCase() === 'checkbox') {
        checkbox = Object.prototype.hasOwnProperty.call(c.attrs, 'checked');
      } else {
        inlineParts.push(c);
      }
    }
    const text = cleanupInline(renderInlineChildren(inlineParts)).replace(/\n+/g, ' ');
    if (checkbox !== null) {
      lines.push(`${indent}- [${checkbox ? 'x' : ' '}] ${text}`.trimEnd());
    } else if (ordered) {
      lines.push(`${indent}${n}. ${text}`.trimEnd());
      n += 1;
    } else {
      lines.push(`${indent}- ${text}`.trimEnd());
    }
    for (const nested of nestedLists) {
      lines.push(...renderList(nested, depth + 1));
    }
  }
  return lines;
}

function renderPre(el: HtmlElement): string {
  const codeChild = el.children.find(
    (c): c is HtmlElement => typeof c !== 'string' && c.tag === 'code',
  );
  const cls = `${codeChild?.attrs.class ?? ''} ${el.attrs.class ?? ''}`;
  const m = /(?:^|\s)(?:language|lang)-([\w+-]+)/i.exec(cls);
  const lang = m ? m[1] : '';
  return fencedCode(rawText(el), lang);
}

function collectRows(el: HtmlElement, out: HtmlElement[] = []): HtmlElement[] {
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (c.tag === 'tr') out.push(c);
    else if (c.tag !== 'table') collectRows(c, out);
  }
  return out;
}

function renderHtmlTable(el: HtmlElement): string {
  const matrix: string[][] = [];
  for (const tr of collectRows(el)) {
    const cells = tr.children.filter(
      (c): c is HtmlElement =>
        typeof c !== 'string' && (c.tag === 'td' || c.tag === 'th'),
    );
    if (!cells.length) continue;
    matrix.push(
      cells.map((cell) => cleanupInline(renderInlineChildren(cell.children)).replace(/\n+/g, ' ')),
    );
  }
  return tableToMarkdown(matrix);
}

function renderBlockElement(el: HtmlElement): string[] {
  const tag = el.tag;
  if (SKIP_TAGS.has(tag)) return [];
  const heading = /^h([1-6])$/.exec(tag);
  if (heading) {
    const level = Math.min(3, Number(heading[1]));
    const text = cleanupInline(renderInlineChildren(el.children)).replace(/\n+/g, ' ');
    return text ? [`${'#'.repeat(level)} ${text}`] : [];
  }
  switch (tag) {
    case 'p': {
      const text = cleanupInline(renderInlineChildren(el.children));
      if (!text) return [];
      // Внутри p встретился блочный тег — разбираем как блоки.
      const hasBlockChild = el.children.some(
        (c) => typeof c !== 'string' && isBlockTag(c.tag),
      );
      if (hasBlockChild) {
        const blocks = renderBlocks(el.children);
        return blocks.length ? blocks : [text];
      }
      return [text];
    }
    case 'ul':
    case 'ol': {
      const lines = renderList(el, 0);
      return lines.length ? [lines.join('\n')] : [];
    }
    case 'li': {
      const fake: HtmlElement = { tag: 'ul', attrs: {}, children: [el] };
      const lines = renderList(fake, 0);
      return lines.length ? [lines.join('\n')] : [];
    }
    case 'blockquote': {
      const inner = renderBlocks(el.children);
      if (!inner.length) return [];
      const quoted = inner
        .join('\n\n')
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      return [quoted];
    }
    case 'pre':
      return [renderPre(el)];
    case 'table': {
      const md = renderHtmlTable(el);
      return md ? [md] : [];
    }
    case 'hr':
      return ['---'];
    default:
      return renderBlocks(el.children);
  }
}

/**
 * Базовый конвертер HTML → Markdown без DOM и внешних зависимостей.
 * Поддерживает заголовки, p, br, strong/b, em/i, del/s, code/pre, ul/ol/li, a, img,
 * blockquote, table, hr. Скрипты/стили и небезопасные URL отбрасываются.
 */
export function htmlToMarkdown(html: string): string {
  const src = stripNonContent(html);
  if (!src.trim()) return '';
  const root = parseHtml(src);
  const blocks = renderBlocks(root.children);
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ————————————————————————————————————————————————————————————————
// Таблицы: TSV/CSV → матрица → Markdown
// ————————————————————————————————————————————————————————————————

function sanitizeCell(v: string): string {
  return (v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

/** Матрица ячеек → markdown-таблица (первая строка — шапка). */
export function tableToMarkdown(matrix: string[][]): string {
  if (!matrix.length) return '';
  const cols = matrix.reduce((m, r) => Math.max(m, r.length), 0);
  if (cols === 0) return '';
  const norm = matrix.map((r) => Array.from({ length: cols }, (_, i) => sanitizeCell(r[i] ?? '')));
  const line = (cells: string[]) => '| ' + cells.join(' | ') + ' |';
  const out = [line(norm[0]), '| ' + Array.from({ length: cols }, () => '---').join(' | ') + ' |'];
  for (let i = 1; i < norm.length; i++) out.push(line(norm[i]));
  return out.join('\n');
}

/** Разбирает CSV/TSV с кавычками ("…", "" → ", переводы строк внутри кавычек). */
export function parseDelimited(text: string, delimiter = ','): string[][] {
  const src = (text ?? '').replace(/\r\n?/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  return rows.map((r) => r.map((c) => c.trim()));
}

function tryParseDelimited(text: string, mime: string): string[][] | null {
  const t = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!t.trim()) return null;

  if (t.includes('\t')) {
    const rows = parseDelimited(t, '\t').filter((r) => r.some((c) => c !== ''));
    if (rows.length && rows[0].length >= 2 && rows.every((r) => r.length === rows[0].length)) {
      return rows;
    }
    return null;
  }

  const forcedCsv = mime === 'text/csv' || mime === 'application/csv' || mime.includes('csv');
  for (const delim of [',', ';']) {
    if (!t.includes(delim)) continue;
    const rows = parseDelimited(t, delim);
    if (!rows.length) continue;
    const cols = rows[0].length;
    if (cols < 2) continue;
    if (!rows.every((r) => r.length === cols)) continue;
    if (!forcedCsv) {
      // Защита от обычной прозы с запятыми: нужны минимум 2 строки и признаки таблицы.
      if (rows.length < 2) continue;
      const tableSignals =
        rows.length >= 3 ||
        cols >= 3 ||
        /["\d]/.test(t) ||
        t.includes(';') ||
        rows.some((r) => r.some((c) => c === ''));
      if (!tableSignals) continue;
      const sentenceLike = rows.filter((r) =>
        r.every((c) => /[.!?…]$/.test(c.trim())),
      ).length;
      if (sentenceLike === rows.length) continue;
    }
    return rows;
  }
  return null;
}

// ————————————————————————————————————————————————————————————————
// Определение формата и умная вставка
// ————————————————————————————————————————————————————————————————

function looksLikeHtml(text: string): boolean {
  const t = stripNonContent(text).trim();
  if (!t.startsWith('<') || !t.includes('>')) return false;
  return /<\/?(?:html|body|div|p|br|span|b|i|strong|em|u|s|h[1-6]|ul|ol|li|a|img|table|thead|tbody|tr|td|th|blockquote|pre|code|figure|figcaption|section|article|header|footer|hr|dl|dt|dd|sup|sub|mark|del|ins)\b/i.test(
    t,
  );
}

function isHttpUrl(s: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(s);
}

function tryParseJson(text: string): { ok: true; data: unknown } | { ok: false } {
  const t = text.trim();
  const looksContainer =
    (t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'));
  if (!looksContainer) return { ok: false };
  try {
    return { ok: true, data: JSON.parse(t) as unknown };
  } catch {
    return { ok: false };
  }
}

function looksLikeMarkdown(text: string): boolean {
  const t = text.replace(/\r\n?/g, '\n');
  const patterns: RegExp[] = [
    /^#{1,6}\s+\S/m,
    /^\s*```/m,
    /^\s*[-*+]\s+\S/m,
    /^\s*\d+[.)]\s+\S/m,
    /^\s*>\s?/m,
    /^\s*---+\s*$/m,
    /\*\*[^*\n]+\*\*/,
    /__[^_\n]+__/,
    /`[^`\n]+`/,
    /!\[[^\]]*\]\([^)]+\)/,
    /\[[^\]]+\]\([^)]+\)/,
    /\[\[[^\]]+\]\]/,
    /^\s*\|.*\|\s*\n\s*\|?\s*:?-{2,}:?\s*\|/m,
  ];
  return patterns.some((re) => re.test(t));
}

/**
 * Определяет формат буфера обмена по тексту и (опционально) MIME.
 * Ничего не мутирует и не обращается к DOM.
 */
export function detectClipboardContent(text: string, mime?: string): ClipboardDetection {
  const raw = text ?? '';
  const m = normalizeMime(mime);
  const trimmed = raw.trim();

  if (!trimmed) {
    if (m.startsWith('image/')) {
      return cloneWithMime({ kind: 'image', markdown: '', imageSrc: '' }, m);
    }
    return cloneWithMime({ kind: 'empty', markdown: '' }, m);
  }

  // Изображение: MIME image/* или data URL.
  if (m.startsWith('image/') || /^data:image\//i.test(trimmed)) {
    const src =
      /^data:image\//i.test(trimmed) || /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')
        ? trimmed
        : '';
    if (src) return cloneWithMime({ kind: 'image', markdown: '', imageSrc: src }, m);
  }

  // HTML.
  if (m === 'text/html' || m === 'application/xhtml+xml' || looksLikeHtml(raw)) {
    const md = htmlToMarkdown(raw);
    if (!md) return cloneWithMime({ kind: 'empty', markdown: '' }, m);
    return cloneWithMime({ kind: 'html', markdown: md }, m);
  }

  // URL.
  if (m === 'text/uri-list' || (isHttpUrl(trimmed) && !trimmed.includes('\n'))) {
    const line = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'));
    const url = line ?? trimmed;
    return cloneWithMime({ kind: 'url', markdown: url, url }, m);
  }

  // JSON.
  if (m === 'application/json' || m.endsWith('+json') || /^[\[{]/.test(trimmed)) {
    let parsed: { ok: true; data: unknown } | { ok: false };
    if (m === 'application/json' || m.endsWith('+json')) {
      try {
        parsed = { ok: true, data: JSON.parse(trimmed) as unknown };
      } catch {
        parsed = { ok: false };
      }
    } else {
      parsed = tryParseJson(raw);
    }
    if (parsed.ok) {
      const pretty = JSON.stringify(parsed.data, null, 2) ?? '';
      return cloneWithMime(
        {
          kind: 'json',
          markdown: '```json\n' + pretty + '\n```',
          language: 'json',
          data: parsed.data,
        },
        m,
      );
    }
  }

  // Markdown (в т.ч. markdown-таблицы).
  if (looksLikeMarkdown(raw)) {
    return cloneWithMime(
      { kind: 'markdown', markdown: raw.replace(/\r\n?/g, '\n').trim() },
      m,
    );
  }

  // TSV/CSV.
  const matrix = tryParseDelimited(raw, m);
  if (matrix) {
    return cloneWithMime(
      { kind: 'table', markdown: tableToMarkdown(matrix), table: matrix },
      m,
    );
  }

  // Обычный текст.
  return cloneWithMime(
    { kind: 'text', markdown: raw.replace(/\r\n?/g, '\n').trim() },
    m,
  );
}

function textToBlocks(text: string): Block[] {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
  return lines.map((line) => ({ id: newId(), type: 'p' as const, text: line }));
}

/**
 * Умная вставка: определяет формат буфера и возвращает готовые блоки.
 * JSON по умолчанию — блок кода с language: 'json'; opts.jsonAs = 'db' — блок БД.
 */
export function smartPasteToBlocks(text: string, opts?: SmartPasteOptions): SmartPasteResult {
  const det = detectClipboardContent(text, opts?.mime);
  switch (det.kind) {
    case 'empty':
      return { ...det, blocks: [] };
    case 'image': {
      const blocks: Block[] = det.imageSrc
        ? [{ id: newId(), type: 'image', text: '', src: det.imageSrc }]
        : [];
      return { ...det, blocks };
    }
    case 'html':
    case 'markdown': {
      const blocks = parseMarkdown(det.markdown);
      return { ...det, blocks };
    }
    case 'table': {
      const md = det.markdown || tableToMarkdown(det.table ?? []);
      const blocks: Block[] = md ? [{ id: newId(), type: 'table', text: md }] : [];
      return { ...det, blocks };
    }
    case 'json': {
      const pretty = JSON.stringify(det.data, null, 2) ?? '';
      const block: Block =
        opts?.jsonAs === 'db'
          ? { id: newId(), type: 'db', text: pretty }
          : { id: newId(), type: 'code', text: pretty, language: 'json' };
      return { ...det, blocks: [block] };
    }
    case 'url': {
      const url = det.url ?? '';
      const blocks: Block[] = url ? [{ id: newId(), type: 'link', text: '', src: url }] : [];
      return { ...det, blocks };
    }
    case 'text':
    default: {
      return { ...det, blocks: textToBlocks(det.markdown) };
    }
  }
}
