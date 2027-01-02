import { tr } from './i18n';
/**
 * Wave 4 (core): веб-клипер — офлайн-разбор уже полученного HTML-кода статьи.
 *
 * Модуль чистый: не использует DOM, сеть и внешние библиотеки. Собственный
 * толерантный HTML-парсер строит лёгкое дерево, извлекает метаданные
 * (og:title, description, author, дата публикации, canonical, favicon, og:image),
 * выбирает основной контент (article → main → эвристика по контейнерам) и
 * конвертирует его в Block[] проекта. Опасные ссылки (javascript:, data: и т.п.)
 * отбрасываются, script/style/noscript/svg/формы в контент не попадают.
 */

import type { Block, Page } from './types';

export interface ClipOptions {
  /** URL страницы, с которой взят HTML (база для относительных ссылок). */
  url: string;
  /** Момент сохранения (ISO-строка или Date); если не задан — поля дат не пишутся. */
  now?: string | Date;
  /** Заголовок страницы (перекрывает извлечённый из HTML). */
  title?: string;
  /** Теги страницы. */
  tags?: string[];
  /** Максимум блоков в результате (по умолчанию 500). */
  maxBlocks?: number;
}

export interface ClipResult {
  page: Page;
  warnings: string[];
}

/** Метаданные статьи, извлечённые из HTML. */
export interface ClipMetadata {
  title: string;
  description: string;
  author: string;
  published: string;
  canonical: string;
  favicon: string;
  image: string;
  lang: string;
}

const MAX_HTML_CHARS = 1_000_000;
const MAX_DEPTH = 200;
const MAX_NODES = 120_000;
const DEFAULT_MAX_BLOCKS = 500;
const MAX_CODE_CHARS = 50_000;
const FALLBACK_BASE = 'https://example.invalid/';

interface HtmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlChild[];
  parent: HtmlElement | null;
}

type HtmlChild = HtmlElement | string;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr', 'frame', 'menuitem',
]);

const RAW_TEXT_TAGS = new Set([
  'script', 'style', 'textarea', 'title', 'xmp', 'noscript', 'plaintext',
]);

const AUTO_CLOSE_TAGS = new Set(['p', 'li', 'dt', 'dd', 'option', 'tr', 'td', 'th']);

/** Теги, которые полностью игнорируются при извлечении текста и контента. */
const SKIP_TAGS = new Set([
  'nav', 'header', 'footer', 'aside', 'script', 'style', 'noscript', 'svg',
  'form', 'button', 'select', 'textarea', 'input', 'option', 'optgroup',
  'iframe', 'object', 'embed', 'template', 'canvas', 'dialog', 'menu',
  'link', 'meta', 'base', 'title', 'head', 'video', 'audio', 'source',
  'track', 'map',
]);

const INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'dfn', 'em', 'i',
  'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup',
  'time', 'u', 'var', 'del', 'ins', 'font', 'big', 'tt', 'label',
]);

const BLOCKISH = new Set([
  'address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section',
  'table', 'ul', 'details', 'summary', 'dt', 'dd',
]);

const BLOCK_CONTAINERS = new Set([
  'div', 'section', 'article', 'main', 'body', '#document', 'td', 'th',
  'details', 'center', 'article',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…', copy: '©',
  reg: '®', trade: '™', times: '×', middot: '·', bull: '•', lsquo: '‘',
  rsquo: '’', ldquo: '“', rdquo: '”', euro: '€', pound: '£', yen: '¥',
  deg: '°', plusmn: '±', sect: '§', shy: '\u00ad', frac12: '½',
  frac14: '¼', frac34: '¾', minus: '−', infin: '∞', ne: '≠', le: '≤',
  ge: '≥', larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔',
};

function decodeEntities(text: string): string {
  return (text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (m, body: string) => {
    if (body.charCodeAt(0) === 35) {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code < 1 || code > 0x10ffff) return '';
      if (code >= 0xd800 && code <= 0xdfff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named === undefined ? m : named;
  });
}

function cleanText(text: string): string {
  return (text ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAttr(text: string): string {
  return decodeEntities(text ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function hashString(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function attr(el: HtmlElement, name: string): string {
  return el.attrs[name.toLowerCase()] ?? '';
}

function isHidden(el: HtmlElement): boolean {
  if ('hidden' in el.attrs) return true;
  if (attr(el, 'aria-hidden').toLowerCase() === 'true') return true;
  if (attr(el, 'type').toLowerCase() === 'hidden') return true;
  const style = attr(el, 'style').toLowerCase();
  return /display\s*:\s*none|visibility\s*:\s*hidden/.test(style);
}

function skipEl(el: HtmlElement): boolean {
  if (SKIP_TAGS.has(el.tag)) return true;
  return isHidden(el);
}

function parseAttrs(input: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    const name = m[1].toLowerCase();
    if (!name || name in attrs) continue;
    attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function parseHtml(input: string): HtmlElement {
  const root: HtmlElement = { tag: '#document', attrs: {}, children: [], parent: null };
  const stack: HtmlElement[] = [root];
  const len = input.length;
  let i = 0;
  let nodes = 0;

  const appendText = (parent: HtmlElement, text: string): void => {
    if (!text) return;
    const decoded = decodeEntities(text);
    if (!decoded) return;
    const last = parent.children[parent.children.length - 1];
    if (typeof last === 'string') {
      parent.children[parent.children.length - 1] = last + decoded;
      return;
    }
    if (nodes >= MAX_NODES) return;
    parent.children.push(decoded);
    nodes += 1;
  };

  const autoClose = (tag: string): void => {
    if (stack.length <= 1) return;
    const top = stack[stack.length - 1];
    if (top.tag === tag && AUTO_CLOSE_TAGS.has(tag)) {
      stack.pop();
      return;
    }
    if ((tag === 'td' || tag === 'th') && (top.tag === 'td' || top.tag === 'th')) {
      stack.pop();
      return;
    }
    if (tag === 'tr') {
      while (stack.length > 1) {
        const t = stack[stack.length - 1].tag;
        if (t === 'td' || t === 'th' || t === 'tr') stack.pop();
        else break;
      }
    }
  };

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt < 0) {
      appendText(stack[stack.length - 1], input.slice(i));
      break;
    }
    if (lt > i) appendText(stack[stack.length - 1], input.slice(i, lt));

    // Комментарии.
    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      i = end < 0 ? len : end + 3;
      continue;
    }
    // CDATA и декларации.
    if (input.startsWith('<![CDATA[', lt)) {
      const end = input.indexOf(']]>', lt + 9);
      const inner = input.slice(lt + 9, end < 0 ? len : end);
      appendText(stack[stack.length - 1], inner);
      i = end < 0 ? len : end + 3;
      continue;
    }
    if (input[lt + 1] === '!' || input[lt + 1] === '?') {
      const end = input.indexOf('>', lt + 2);
      i = end < 0 ? len : end + 1;
      continue;
    }
    // Закрывающий тег.
    if (input[lt + 1] === '/') {
      const close = input.indexOf('>', lt + 2);
      const rawName = input.slice(lt + 2, close < 0 ? len : close).trim().split(/\s+/)[0] ?? '';
      const name = rawName.toLowerCase();
      if (name) {
        for (let k = stack.length - 1; k >= 1; k--) {
          if (stack[k].tag === name) {
            stack.length = k;
            break;
          }
        }
      }
      i = close < 0 ? len : close + 1;
      continue;
    }
    // Не тег — просто символ '<'.
    if (!/[a-zA-Z]/.test(input[lt + 1] ?? '')) {
      appendText(stack[stack.length - 1], '<');
      i = lt + 1;
      continue;
    }
    // Открывающий тег: ищем '>' вне кавычек.
    let j = lt + 1;
    let quote = '';
    while (j < len) {
      const c = input[j];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '>') {
        break;
      }
      j += 1;
    }
    if (j >= len) {
      appendText(stack[stack.length - 1], input.slice(lt));
      break;
    }
    const raw = input.slice(lt + 1, j);
    const selfClosing = /\/\s*$/.test(raw);
    const body = selfClosing ? raw.replace(/\/\s*$/, '') : raw;
    const m = /^([a-zA-Z][\w:-]*)([\s\S]*)$/.exec(body);
    if (!m) {
      appendText(stack[stack.length - 1], input.slice(lt, j + 1));
      i = j + 1;
      continue;
    }
    const tag = m[1].toLowerCase();
    const attrs = parseAttrs(m[2] ?? '');
    i = j + 1;

    if (nodes >= MAX_NODES) continue;
    autoClose(tag);
    const parent = stack[stack.length - 1];
    const el: HtmlElement = { tag, attrs, children: [], parent };
    parent.children.push(el);
    nodes += 1;

    if (VOID_TAGS.has(tag) || selfClosing) continue;

    if (RAW_TEXT_TAGS.has(tag)) {
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const rest = input.slice(i);
      const cm = closeRe.exec(rest);
      const content = cm ? rest.slice(0, cm.index) : rest;
      if (content) {
        if (tag === 'title' || tag === 'textarea') el.children.push(decodeEntities(content));
        else el.children.push(content);
        nodes += 1;
      }
      i = cm ? i + cm.index + cm[0].length : len;
      continue;
    }

    if (stack.length <= MAX_DEPTH) stack.push(el);
    else parent.children.pop();
  }

  return root;
}

function rawTextPreserve(el: HtmlElement): string {
  let out = '';
  for (const c of el.children) {
    if (typeof c === 'string') out += c;
    else if (c.tag === 'br') out += '\n';
    else out += rawTextPreserve(c);
  }
  return out;
}

function collectPlainText(node: HtmlChild, out: string[]): void {
  if (typeof node === 'string') {
    out.push(node);
    return;
  }
  if (skipEl(node)) return;
  if (node.tag === 'br') {
    out.push(' ');
    return;
  }
  if (node.tag === 'img') {
    const alt = cleanAttr(attr(node, 'alt'));
    if (alt) out.push(` ${alt} `);
    return;
  }
  for (const c of node.children) collectPlainText(c, out);
  if (BLOCKISH.has(node.tag)) out.push(' ');
}

function textOf(node: HtmlChild): string {
  const parts: string[] = [];
  collectPlainText(node, parts);
  return cleanText(parts.join(''));
}

function normalizeBaseUrl(url: string): string {
  const raw = cleanAttr(url ?? '');
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {
    /* некорректный URL — базы нет */
  }
  return '';
}

type UrlKind = 'link' | 'image';

function resolveUrl(raw: string, baseUrl: string, kind: UrlKind): string {
  let s = cleanAttr(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return '';
  if (s.startsWith('#')) return '';
  if (s.startsWith('//')) s = `https:${s}`;
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  let scheme: string | null = null;
  if (schemeMatch) {
    scheme = schemeMatch[1].toLowerCase();
    const allowed = kind === 'image' ? ['http', 'https'] : ['http', 'https', 'mailto', 'tel'];
    if (!allowed.includes(scheme)) return '';
  } else if (!baseUrl) {
    return '';
  }
  try {
    const u = scheme ? new URL(s) : new URL(s, baseUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
    if (kind === 'link' && (u.protocol === 'mailto:' || u.protocol === 'tel:')) return u.toString();
  } catch {
    return '';
  }
  return '';
}

interface ClipContext {
  baseUrl: string;
  key: string;
  maxBlocks: number;
  seq: number;
  truncated: boolean;
  skippedUnsafe: number;
}

function safeLink(raw: string, ctx: ClipContext): string {
  const cleaned = cleanAttr(raw ?? '');
  if (!cleaned) return '';
  if (cleaned.startsWith('#')) return '';
  const url = resolveUrl(cleaned, ctx.baseUrl, 'link');
  if (!url) {
    ctx.skippedUnsafe += 1;
    return '';
  }
  return url;
}

function safeImage(raw: string, ctx: ClipContext): string {
  const cleaned = cleanAttr(raw ?? '');
  if (!cleaned) return '';
  const url = resolveUrl(cleaned, ctx.baseUrl, 'image');
  if (!url) {
    ctx.skippedUnsafe += 1;
    return '';
  }
  return url;
}

interface ImageRef {
  src: string;
  caption: string;
}

function imageOf(el: HtmlElement, ctx: ClipContext): ImageRef | null {
  let raw = attr(el, 'src');
  if (!raw) raw = attr(el, 'data-src');
  if (!raw) raw = attr(el, 'data-original');
  if (!raw) raw = attr(el, 'data-lazy-src');
  if (!raw) {
    const srcset = attr(el, 'srcset');
    if (srcset) raw = srcset.split(',')[0]?.trim().split(/\s+/)[0] ?? '';
  }
  const src = safeImage(raw, ctx);
  if (!src) return null;
  const caption = cleanText(cleanAttr(attr(el, 'alt')) || cleanAttr(attr(el, 'title')));
  return { src, caption };
}

function findCheckbox(el: HtmlElement, depth = 0): { checked: boolean } | null {
  if (depth > 3) return null;
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (c.tag === 'input' && attr(c, 'type').toLowerCase() === 'checkbox') {
      return { checked: 'checked' in c.attrs };
    }
    const found = findCheckbox(c, depth + 1);
    if (found) return found;
  }
  return null;
}

function hasBlockDescendant(el: HtmlElement, depth = 0): boolean {
  if (depth > 4) return false;
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (skipEl(c)) continue;
    if (BLOCKISH.has(c.tag)) return true;
    if (INLINE_TAGS.has(c.tag) && hasBlockDescendant(c, depth + 1)) return true;
  }
  return false;
}

function findFirstImage(el: HtmlElement, depth = 0): HtmlElement | null {
  if (depth > 6) return null;
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (skipEl(c)) continue;
    if (c.tag === 'img') return c;
    const found = findFirstImage(c, depth + 1);
    if (found) return found;
  }
  return null;
}

function findFirstTag(el: HtmlElement, tag: string, depth = 0): HtmlElement | null {
  if (depth > 4) return null;
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (c.tag === tag) return c;
    const found = findFirstTag(c, tag, depth + 1);
    if (found) return found;
  }
  return null;
}

function escapeMdLabel(text: string): string {
  return text.replace(/[[\]]/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeMdUrl(url: string): string {
  return url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
}

function inlineText(node: HtmlChild, ctx: ClipContext, images: ImageRef[], depth = 0): string {
  if (typeof node === 'string') return node;
  if (depth > 60) return '';
  if (skipEl(node)) return '';
  const tag = node.tag;
  if (tag === 'br') return ' ';
  if (tag === 'img') {
    const img = imageOf(node, ctx);
    if (img) images.push(img);
    return '';
  }
  if (tag === 'a') {
    const inner = node.children.map((c) => inlineText(c, ctx, images, depth + 1)).join('');
    const label = cleanText(inner);
    const href = safeLink(attr(node, 'href'), ctx);
    if (href && label) return `[${escapeMdLabel(label)}](${escapeMdUrl(href)})`;
    return inner;
  }
  const inner = node.children.map((c) => inlineText(c, ctx, images, depth + 1)).join('');
  return BLOCKISH.has(tag) ? `${inner} ` : inner;
}

function isStandaloneAnchor(el: HtmlElement): boolean {
  const parent = el.parent;
  if (!parent) return true;
  for (const sib of parent.children) {
    if (sib === el) continue;
    if (typeof sib === 'string') {
      if (cleanText(sib)) return false;
      continue;
    }
    if (skipEl(sib)) continue;
    return false;
  }
  return true;
}

function emit(ctx: ClipContext, out: Block[], block: Omit<Block, 'id'>): void {
  if (out.length >= ctx.maxBlocks) {
    ctx.truncated = true;
    return;
  }
  const id = `b-${hashString(`${ctx.key}#${ctx.seq}#${block.type}`)}`;
  ctx.seq += 1;
  out.push({ id, ...block });
}

function pushImage(ctx: ClipContext, out: Block[], img: ImageRef): void {
  emit(ctx, out, { type: 'image', text: '', src: img.src, caption: img.caption });
}

function detectLang(el: HtmlElement): string {
  const raw = `${attr(el, 'class')} ${attr(el, 'data-lang')} ${attr(el, 'lang')}`;
  const m = /(?:language|lang|brush)\s*[-:]\s*([a-z0-9+#._-]+)/i.exec(raw);
  if (!m) return '';
  const lang = (m[1] ?? '').toLowerCase().replace(/^language-/, '').trim();
  return /^[a-z0-9+#]{1,24}$/.test(lang) ? lang : '';
}

function convertPre(el: HtmlElement, ctx: ClipContext, out: Block[]): void {
  const codeEl = findFirstTag(el, 'code');
  const source = codeEl ?? el;
  let text = rawTextPreserve(source)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/^\n+/, '')
    .replace(/\s+$/, '');
  if (!text.trim()) return;
  if (text.length > MAX_CODE_CHARS) text = `${text.slice(0, MAX_CODE_CHARS)}\n…`;
  const lang = detectLang(source) || detectLang(el);
  const block: Omit<Block, 'id'> = { type: 'code', text };
  if (lang) block.language = lang;
  emit(ctx, out, block);
}

function convertList(
  list: HtmlElement,
  ctx: ClipContext,
  out: Block[],
  ordered: boolean,
  indent: number,
): void {
  for (const child of list.children) {
    if (typeof child === 'string') {
      const t = cleanText(child);
      if (t) emit(ctx, out, { type: 'p', text: t });
      continue;
    }
    if (skipEl(child)) {
      // Вложенный список не скрыт, но skipEl его не касается; сюда попадают только
      // действительно игнорируемые элементы (например, script внутри li).
      continue;
    }
    if (child.tag === 'ul' || child.tag === 'ol') {
      convertList(child, ctx, out, child.tag === 'ol', indent + 1);
      continue;
    }
    if (child.tag === 'li') convertListItem(child, ctx, out, ordered, indent);
  }
}

function convertListItem(
  li: HtmlElement,
  ctx: ClipContext,
  out: Block[],
  ordered: boolean,
  indent: number,
): void {
  const images: ImageRef[] = [];
  const nested: HtmlElement[] = [];
  const extra: HtmlElement[] = [];
  const checkbox = findCheckbox(li);
  let buf = '';
  for (const c of li.children) {
    if (typeof c === 'string') {
      buf += c;
      continue;
    }
    if (c.tag === 'ul' || c.tag === 'ol') {
      nested.push(c);
      continue;
    }
    if (c.tag === 'input') continue;
    if (skipEl(c)) continue;
    if (c.tag === 'br') {
      buf += ' ';
      continue;
    }
    if (c.tag === 'p' || c.tag === 'div' || c.tag === 'span') {
      if (hasBlockDescendant(c)) extra.push(c);
      else buf += ` ${inlineText(c, ctx, images)} `;
      continue;
    }
    if (INLINE_TAGS.has(c.tag) && !hasBlockDescendant(c)) {
      buf += inlineText(c, ctx, images);
      continue;
    }
    if (BLOCKISH.has(c.tag)) {
      extra.push(c);
      continue;
    }
    buf += inlineText(c, ctx, images);
  }
  const text = cleanText(buf);
  if (text) {
    const block: Omit<Block, 'id'> = {
      type: checkbox ? 'todo' : ordered ? 'ordered' : 'bullets',
      text,
    };
    if (indent > 0) block.indent = indent;
    if (checkbox) block.checked = checkbox.checked;
    emit(ctx, out, block);
  }
  for (const img of images) pushImage(ctx, out, img);
  for (const ext of extra) convertFlow([ext], ctx, out, indent + 1);
  for (const n of nested) convertList(n, ctx, out, n.tag === 'ol', indent + 1);
}

function convertBlockquote(
  el: HtmlElement,
  ctx: ClipContext,
  out: Block[],
  indent: number,
): void {
  const tmp: Block[] = [];
  convertFlow(el.children, ctx, tmp, 0);
  for (const b of tmp) {
    switch (b.type) {
      case 'p':
      case 'quote':
      case 'h1':
      case 'h2':
      case 'h3':
      case 'bullets':
      case 'ordered':
      case 'todo':
        if (b.text) emit(ctx, out, { type: 'quote', text: b.text });
        break;
      case 'image':
        pushImage(ctx, out, { src: b.src ?? '', caption: b.caption ?? '' });
        break;
      case 'divider':
        emit(ctx, out, { type: 'divider', text: '' });
        break;
      case 'link':
        if (b.src) emit(ctx, out, { type: 'link', text: b.text, src: b.src });
        else if (b.text) emit(ctx, out, { type: 'quote', text: b.text });
        break;
      case 'code':
        emit(ctx, out, { type: 'quote', text: b.text });
        break;
      default:
        if (b.text) emit(ctx, out, { type: 'quote', text: b.text });
        break;
    }
  }
  void indent;
}

function tableRows(table: HtmlElement): HtmlElement[] {
  const rows: HtmlElement[] = [];
  const visit = (el: HtmlElement): void => {
    for (const c of el.children) {
      if (typeof c === 'string') continue;
      if (c.tag === 'table') continue;
      if (c.tag === 'tr') rows.push(c);
      else visit(c);
    }
  };
  visit(table);
  return rows;
}

function cellAlign(cell: HtmlElement): string {
  const a = attr(cell, 'align').toLowerCase();
  if (a === 'left' || a === 'center' || a === 'right') return a;
  const style = attr(cell, 'style').toLowerCase();
  const m = /text-align\s*:\s*(left|center|right)/.exec(style);
  return m ? (m[1] ?? '') : '';
}

function convertTable(el: HtmlElement, ctx: ClipContext, out: Block[]): void {
  const rows = tableRows(el);
  if (!rows.length) return;
  const cellsOf = (tr: HtmlElement): HtmlElement[] =>
    tr.children.filter((c): c is HtmlElement => typeof c !== 'string' && (c.tag === 'td' || c.tag === 'th'));
  const textOfCell = (cell: HtmlElement): string => {
    const imgs: ImageRef[] = [];
    return cleanText(inlineText(cell, ctx, imgs)).replace(/\|/g, '¦');
  };
  const thead = findFirstTag(el, 'thead');
  const headTr = thead ? rows.find((r) => thead.children.includes(r)) ?? rows[0] : rows[0];
  const headerCells = cellsOf(headTr);
  if (!headerCells.length) return;
  const rowsData = rows.filter((r) => r !== headTr);
  const width = Math.max(headerCells.length, ...rowsData.map((r) => cellsOf(r).length), 1);
  const pad = (arr: string[]): string[] => {
    const copy = arr.slice(0, width);
    while (copy.length < width) copy.push('');
    return copy;
  };
  const align = pad(headerCells.map(cellAlign));
  const sep = align.map((a) => (a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---'));
  const lines: string[] = [];
  lines.push(`| ${pad(headerCells.map(textOfCell)).join(' | ')} |`);
  lines.push(`| ${sep.join(' | ')} |`);
  for (const r of rowsData) {
    const cells = pad(cellsOf(r).map(textOfCell));
    if (cells.every((c) => c === '')) continue;
    lines.push(`| ${cells.join(' | ')} |`);
  }
  emit(ctx, out, { type: 'table', text: lines.join('\n') });
}

function convertFigure(el: HtmlElement, ctx: ClipContext, out: Block[]): void {
  const imgEl = findFirstImage(el);
  const capEl = findFirstTag(el, 'figcaption');
  const capText = capEl ? cleanText(textOf(capEl)) : '';
  if (imgEl) {
    const img = imageOf(imgEl, ctx);
    if (img) {
      pushImage(ctx, out, { src: img.src, caption: capText || img.caption });
      return;
    }
  }
  if (capText) {
    emit(ctx, out, { type: 'p', text: capText });
    return;
  }
  convertFlow(el.children, ctx, out, 0);
}

function convertDl(el: HtmlElement, ctx: ClipContext, out: Block[]): void {
  for (const c of el.children) {
    if (typeof c === 'string') {
      const t = cleanText(c);
      if (t) emit(ctx, out, { type: 'p', text: t });
      continue;
    }
    if (skipEl(c)) continue;
    if (c.tag === 'dt' || c.tag === 'dd') {
      const imgs: ImageRef[] = [];
      const t = cleanText(inlineText(c, ctx, imgs));
      if (t) emit(ctx, out, { type: 'p', text: t });
      for (const img of imgs) pushImage(ctx, out, img);
      continue;
    }
    if (BLOCKISH.has(c.tag)) {
      convertFlow(c.children, ctx, out, 0);
    }
  }
}

function convertDetails(el: HtmlElement, ctx: ClipContext, out: Block[], indent: number): void {
  const summaryEl = findFirstTag(el, 'summary');
  const caption = summaryEl ? cleanText(textOf(summaryEl)) : '';
  const tmp: Block[] = [];
  convertFlow(el.children.filter((c) => c !== summaryEl), ctx, tmp, indent);
  const textLines = tmp
    .filter((b) => b.text && b.type !== 'image' && b.type !== 'divider')
    .map((b) => b.text);
  if (!caption && !textLines.length) return;
  emit(ctx, out, {
    type: 'toggle',
    text: textLines.join('\n'),
    caption: caption || tr("Подробнее"),
  });
}

function convertFlow(
  children: HtmlChild[],
  ctx: ClipContext,
  out: Block[],
  indent: number,
): void {
  let buf = '';
  let images: ImageRef[] = [];
  const flush = (): void => {
    const text = cleanText(buf);
    buf = '';
    if (text) emit(ctx, out, { type: 'p', text });
    for (const img of images) pushImage(ctx, out, img);
    images = [];
  };

  for (const child of children) {
    if (typeof child === 'string') {
      buf += child;
      continue;
    }
    if (skipEl(child)) continue;
    const tag = child.tag;
    if (tag === 'br') {
      buf += ' ';
      continue;
    }
    if (tag === 'img') {
      const img = imageOf(child, ctx);
      if (img) images.push(img);
      continue;
    }
    if (INLINE_TAGS.has(tag) && !hasBlockDescendant(child)) {
      if (tag === 'a' && isStandaloneAnchor(child)) {
        const href = safeLink(attr(child, 'href'), ctx);
        const childrenText = child.children
          .map((c) => inlineText(c, ctx, images))
          .join('');
        const label = cleanText(childrenText);
        if (href && label) {
          flush();
          emit(ctx, out, { type: 'link', text: label, src: href });
          continue;
        }
      }
      buf += inlineText(child, ctx, images);
      continue;
    }

    switch (tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        flush();
        const tmpImages: ImageRef[] = [];
        const text = cleanText(inlineText(child, ctx, tmpImages));
        if (text) {
          const lvl = Math.min(3, Number(tag.slice(1)));
          emit(ctx, out, { type: `h${lvl}` as Block['type'], text });
        }
        for (const img of tmpImages) pushImage(ctx, out, img);
        break;
      }
      case 'p': {
        flush();
        if (hasBlockDescendant(child)) {
          convertFlow(child.children, ctx, out, indent);
        } else {
          const tmpImages: ImageRef[] = [];
          const text = cleanText(
            child.children.map((c) => inlineText(c, ctx, tmpImages)).join(''),
          );
          if (text) emit(ctx, out, { type: 'p', text });
          for (const img of tmpImages) pushImage(ctx, out, img);
        }
        break;
      }
      case 'ul':
      case 'ol':
        flush();
        convertList(child, ctx, out, tag === 'ol', indent);
        break;
      case 'blockquote':
        flush();
        convertBlockquote(child, ctx, out, indent);
        break;
      case 'pre':
        flush();
        convertPre(child, ctx, out);
        break;
      case 'table':
        flush();
        convertTable(child, ctx, out);
        break;
      case 'hr':
        flush();
        emit(ctx, out, { type: 'divider', text: '' });
        break;
      case 'figure':
        flush();
        convertFigure(child, ctx, out);
        break;
      case 'figcaption': {
        flush();
        const tmpImages: ImageRef[] = [];
        const t = cleanText(inlineText(child, ctx, tmpImages));
        if (t) emit(ctx, out, { type: 'p', text: t });
        for (const img of tmpImages) pushImage(ctx, out, img);
        break;
      }
      case 'dl':
        flush();
        convertDl(child, ctx, out);
        break;
      case 'details':
        flush();
        convertDetails(child, ctx, out, indent);
        break;
      default:
        if (hasBlockDescendant(child) || BLOCKISH.has(tag) || BLOCK_CONTAINERS.has(tag) || !INLINE_TAGS.has(tag)) {
          flush();
          convertFlow(child.children, ctx, out, indent);
        } else {
          buf += inlineText(child, ctx, images);
        }
        break;
    }
  }
  flush();
}

function extractMetadataFromRoot(root: HtmlElement, baseUrl: string): ClipMetadata {
  const meta: Record<string, string> = {};
  let titleTag = '';
  let firstH1 = '';
  let canonicalRaw = '';
  let faviconRaw = '';
  let faviconRank = 99;
  let authorLink = '';
  let timeDatetime = '';
  let lang = '';

  const visit = (el: HtmlElement): void => {
    for (const c of el.children) {
      if (typeof c === 'string') continue;
      if (c.tag === 'svg' || c.tag === 'template') continue;
      const tag = c.tag;
      if (tag === 'html' && !lang) {
        lang = cleanAttr(attr(c, 'lang')).toLowerCase().slice(0, 16);
      } else if (tag === 'meta') {
        const key = cleanAttr(attr(c, 'property') || attr(c, 'name') || attr(c, 'itemprop')).toLowerCase();
        const content = cleanAttr(attr(c, 'content'));
        if (key && content && !(key in meta)) meta[key] = content;
      } else if (tag === 'title' && !titleTag) {
        titleTag = cleanText(rawTextPreserve(c));
      } else if (tag === 'link') {
        const rel = cleanAttr(attr(c, 'rel')).toLowerCase().split(/\s+/).filter(Boolean);
        const href = attr(c, 'href');
        if (rel.includes('canonical') && !canonicalRaw) canonicalRaw = href;
        let rank = 99;
        if (rel.includes('icon') && !rel.includes('apple-touch-icon')) rank = 0;
        else if (rel.includes('apple-touch-icon')) rank = 1;
        else if (rel.includes('mask-icon')) rank = 2;
        if (rank < faviconRank && href) {
          faviconRank = rank;
          faviconRaw = href;
        }
        if (rel.includes('author') && !authorLink) authorLink = href;
      } else if (tag === 'time' && !timeDatetime) {
        const dt = cleanAttr(attr(c, 'datetime'));
        if (dt) timeDatetime = dt;
      } else if (tag === 'h1' && !firstH1) {
        const t = textOf(c);
        if (t) firstH1 = t;
      }
      visit(c);
    }
  };
  visit(root);

  const title = cleanText(meta['og:title'] || meta['twitter:title'] || titleTag || firstH1);
  const description = cleanText(
    meta['description'] || meta['og:description'] || meta['twitter:description'] || '',
  );
  const rawAuthor =
    meta['author'] ||
    meta['article:author'] ||
    meta['byl'] ||
    (!/^https?:/i.test(authorLink) ? cleanAttr(authorLink) : '');
  const author = cleanText(rawAuthor);
  const published = cleanText(
    meta['article:published_time'] ||
      meta['og:article:published_time'] ||
      meta['datepublished'] ||
      meta['pubdate'] ||
      meta['publishdate'] ||
      meta['date'] ||
      meta['dc.date.issued'] ||
      meta['dcterms.created'] ||
      timeDatetime ||
      '',
  );
  const canonical = resolveUrl(canonicalRaw, baseUrl, 'link');
  const favicon = resolveUrl(faviconRaw, baseUrl, 'image');
  const image = resolveUrl(
    meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'] || '',
    baseUrl,
    'image',
  );
  return { title, description, author, published, canonical, favicon, image, lang };
}

interface LengthInfo {
  text: number;
  linkText: number;
  pCount: number;
}

function measureTree(root: HtmlElement): Map<HtmlElement, LengthInfo> {
  const map = new Map<HtmlElement, LengthInfo>();
  const compute = (el: HtmlElement): LengthInfo => {
    if (el.tag !== '#document' && skipEl(el)) {
      const empty: LengthInfo = { text: 0, linkText: 0, pCount: 0 };
      map.set(el, empty);
      return empty;
    }
    let text = 0;
    let linkText = 0;
    let pCount = 0;
    for (const c of el.children) {
      if (typeof c === 'string') {
        text += c.replace(/\s+/g, ' ').length;
        continue;
      }
      if (c.tag === 'br') {
        text += 1;
        continue;
      }
      const info = compute(c);
      text += info.text;
      linkText += info.linkText;
      pCount += info.pCount;
      if (BLOCKISH.has(c.tag)) text += 1;
    }
    if (el.tag === 'a') linkText = text;
    if (el.tag === 'img') {
      const alt = cleanAttr(attr(el, 'alt'));
      if (alt) text += alt.length;
    }
    if (['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote'].includes(el.tag)) pCount += 1;
    const info: LengthInfo = { text, linkText, pCount };
    map.set(el, info);
    return info;
  };
  compute(root);
  return map;
}

function selectContent(root: HtmlElement, measured: Map<HtmlElement, LengthInfo>): HtmlElement | null {
  const all: Array<{ el: HtmlElement; depth: number }> = [];
  const stack: Array<{ el: HtmlElement; depth: number }> = [{ el: root, depth: 0 }];
  while (stack.length) {
    const cur = stack.pop() as { el: HtmlElement; depth: number };
    all.push(cur);
    if (cur.el.tag === 'svg' || cur.el.tag === 'template' || cur.el.tag === 'head') continue;
    for (let i = cur.el.children.length - 1; i >= 0; i--) {
      const c = cur.el.children[i];
      if (typeof c !== 'string') stack.push({ el: c, depth: cur.depth + 1 });
    }
  }
  const info = (el: HtmlElement): LengthInfo =>
    measured.get(el) ?? { text: 0, linkText: 0, pCount: 0 };

  // 1. <article> с наибольшим текстом.
  let best: { el: HtmlElement; score: number } | null = null;
  for (const { el } of all) {
    if (el.tag !== 'article') continue;
    const len = info(el).text;
    if (len > 0 && (!best || len > best.score)) best = { el, score: len };
  }
  if (best) return best.el;

  // 2. <main> / role="main".
  for (const { el } of all) {
    const isMain = el.tag === 'main' || attr(el, 'role').toLowerCase() === 'main';
    if (!isMain) continue;
    const len = info(el).text;
    if (len > 0 && (!best || len > best.score)) best = { el, score: len };
  }
  if (best) return best.el;

  // 3. Эвристика: контейнеры с наибольшим текстом (глубже при близком счёте).
  const candidates: Array<{ el: HtmlElement; depth: number; score: number }> = [];
  for (const { el, depth } of all) {
    if (!['#document', 'body', 'div', 'section', 'td'].includes(el.tag)) continue;
    if (el.tag !== '#document' && skipEl(el)) continue;
    const inf = info(el);
    if (inf.text <= 0) continue;
    const score = inf.text - inf.linkText * 0.5 + inf.pCount * 20;
    candidates.push({ el, depth, score });
  }
  if (!candidates.length) return null;
  let maxScore = 0;
  for (const c of candidates) if (c.score > maxScore) maxScore = c.score;
  let picked: { el: HtmlElement; depth: number; score: number } | null = null;
  for (const c of candidates) {
    if (c.score < maxScore * 0.75) continue;
    if (!picked || c.depth > picked.depth || (c.depth === picked.depth && c.score > picked.score)) {
      picked = c;
    }
  }
  return picked ? picked.el : null;
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const t = cleanText(raw).replace(/^#+/, '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function toIsoString(value: string | Date | undefined): string | undefined {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  }
  if (typeof value === 'string') {
    const t = value.trim();
    return t || undefined;
  }
  return undefined;
}

/**
 * Достаёт метаданные статьи из HTML (офлайн, без DOM).
 * `baseUrl` используется для разрешения относительных canonical/favicon/og:image.
 */
export function extractClipMetadata(html: string, baseUrl = ''): ClipMetadata {
  const raw = typeof html === 'string' ? html.replace(/^\ufeff/, '') : '';
  if (!raw.trim()) {
    return { title: '', description: '', author: '', published: '', canonical: '', favicon: '', image: '', lang: '' };
  }
  try {
    return extractMetadataFromRoot(parseHtml(raw.slice(0, MAX_HTML_CHARS)), normalizeBaseUrl(baseUrl));
  } catch {
    return { title: '', description: '', author: '', published: '', canonical: '', favicon: '', image: '', lang: '' };
  }
}

/**
 * Конвертирует HTML статьи в страницу проекта (Page) и список предупреждений.
 * Чистая детерминированная функция: одинаковый HTML и opts дают одинаковый результат.
 */
export function clipHtmlToPage(html: string, opts: ClipOptions): ClipResult {
  const warnings: string[] = [];
  const rawInput = typeof html === 'string' ? html.replace(/^\ufeff/, '') : '';
  const rawSourceUrl = cleanAttr(opts?.url ?? '');
  const baseUrl = normalizeBaseUrl(rawSourceUrl);
  let input = rawInput;
  if (input.length > MAX_HTML_CHARS) {
    input = input.slice(0, MAX_HTML_CHARS);
    warnings.push(tr("HTML слишком большой — обработана только начальная часть"));
  }
  const isEmpty = input.trim() === '';
  if (isEmpty) warnings.push(tr("HTML пуст — нечего сохранять"));

  let root: HtmlElement = { tag: '#document', attrs: {}, children: [], parent: null };
  if (!isEmpty) {
    try {
      root = parseHtml(input);
    } catch {
      warnings.push(tr("Не удалось разобрать HTML"));
    }
  }

  const meta: ClipMetadata = isEmpty
    ? { title: '', description: '', author: '', published: '', canonical: '', favicon: '', image: '', lang: '' }
    : extractMetadataFromRoot(root, baseUrl);

  const maxBlocksRaw = opts?.maxBlocks;
  const maxBlocks =
    typeof maxBlocksRaw === 'number' && Number.isFinite(maxBlocksRaw) && maxBlocksRaw > 0
      ? Math.floor(maxBlocksRaw)
      : DEFAULT_MAX_BLOCKS;

  const title = cleanText(opts?.title ?? '') || meta.title || tr("Без названия");
  const key = hashString(`${rawSourceUrl}|${meta.title}`);
  const ctx: ClipContext = {
    baseUrl,
    key,
    maxBlocks,
    seq: 0,
    truncated: false,
    skippedUnsafe: 0,
  };
  const blocks: Block[] = [];

  if (!isEmpty) {
    const measured = measureTree(root);
    const content = selectContent(root, measured);
    if (content) convertFlow(content.children, ctx, blocks, 0);
    if (!blocks.length) warnings.push(tr("Не удалось выделить основной текст статьи"));
  }

  if (ctx.truncated) warnings.push(tr("Список блоков ограничен: не более {0}", maxBlocks));
  if (ctx.skippedUnsafe > 0) warnings.push(tr("Пропущено небезопасных ссылок/изображений: {0}", ctx.skippedUnsafe));

  const sourceUrl = meta.canonical || rawSourceUrl;
  const nowIso = toIsoString(opts?.now);
  const properties: Record<string, string> = { source: 'web-clip', sourceUrl };
  if (meta.author) properties.author = meta.author;
  if (meta.published) properties.published = meta.published;
  if (meta.description) properties.description = meta.description;
  if (meta.favicon) properties.favicon = meta.favicon;
  if (meta.image) properties.image = meta.image;

  const page: Page = {
    id: `web-${hashString(`${rawSourceUrl}|${title}`)}`,
    title,
    tags: normalizeTags(opts?.tags),
    blocks,
    ...(nowIso ? { created: nowIso, edited: nowIso } : {}),
    properties,
  };
  return { page, warnings };
}

/**
 * Извлекает читаемый текст основного содержимого для превью.
 * Текст без разметки, скриптов и стилей; обрезается до `maxChars`.
 */
export function extractReadableText(html: string, maxChars = 500): string {
  const raw = typeof html === 'string' ? html.replace(/^\ufeff/, '') : '';
  if (!raw.trim()) return '';
  let root: HtmlElement;
  try {
    root = parseHtml(raw.slice(0, MAX_HTML_CHARS));
  } catch {
    return '';
  }
  const measured = measureTree(root);
  const content = selectContent(root, measured);
  if (!content) return '';
  const ctx: ClipContext = {
    baseUrl: '',
    key: 'readable',
    maxBlocks: 300,
    seq: 0,
    truncated: false,
    skippedUnsafe: 0,
  };
  const blocks: Block[] = [];
  convertFlow(content.children, ctx, blocks, 0);
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === 'image') {
      if (b.caption) parts.push(b.caption);
      continue;
    }
    if (b.type === 'divider') continue;
    const t = cleanText(b.text);
    if (t) parts.push(t);
  }
  const text = parts.join('\n');
  const limit =
    typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 500;
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(1, limit - 1)).trimEnd()}…`;
}

// Заглушка, чтобы не потерять константу при рефакторинге (используется в тестах косвенно).
void FALLBACK_BASE;
