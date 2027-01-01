/**
 * Пагинация печатного HTML и сборка документа для печати/PDF.
 *
 * Чистые функции без DOM: разбивают HTML-контент на печатные страницы
 * (по разрывам `pagebreak`, заголовкам и оценке высоты в строках),
 * нумеруют страницы, добавляют колонтитулы и формируют готовый HTML
 * с `@page` CSS и `page-break-*`.
 */

const DEFAULT_LINES_PER_PAGE = 44;
const CHARS_PER_LINE = 80;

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

function esc(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeEntities(s: string): string {
  return (s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function stripTags(html: string): string {
  return decodeEntities((html ?? '').replace(/<[^>]*>/g, ' '));
}

/** Настройки разбиения на печатные страницы. */
export interface PaginationOptions {
  /** Максимальная высота страницы в строках (по умолчанию 44). */
  linesPerPage?: number;
  /** Начинать новую печатную страницу перед заголовком (по умолчанию true). */
  breakOnHeadings?: boolean;
  /** Уровни заголовков, перед которыми происходит разрыв (по умолчанию [1, 2]). */
  headingLevels?: number[];
  /** Свой шаблон разрыва страницы (проверяется на каждом блоке). */
  pageBreakPattern?: RegExp;
}

/** Печатная страница с номером. */
export interface PrintPage {
  /** Номер страницы, с 1. */
  number: number;
  /** Всего страниц. */
  total: number;
  /** HTML-содержимое страницы (без колонтитулов). */
  html: string;
  /** Оценка высоты в строках. */
  lines: number;
}

/** Исходная секция для многостраничной печати. */
export interface HtmlSection {
  html: string;
  title?: string;
}

export interface PaginateSectionsOptions extends PaginationOptions {
  /** Каждая секция начинается с новой печатной страницы (по умолчанию true). */
  breakBetweenSections?: boolean;
}

/** Настройки итогового print-HTML. */
export interface PrintDocumentOptions extends PaginationOptions {
  /** Заголовок документа (он же шапка страниц по умолчанию). */
  title?: string;
  lang?: string;
  /** Показывать шапку с заголовком (по умолчанию true). */
  showHeader?: boolean;
  /** Показывать нижний колонтитул с номером (по умолчанию true). */
  showFooter?: boolean;
  /** Показывать номера страниц (по умолчанию true). */
  showPageNumbers?: boolean;
  /** Текст слева в шапке (по умолчанию — title). */
  headerLeft?: string;
  /** Текст слева в подвале. */
  footerText?: string;
}

interface RawPage {
  html: string;
  lines: number;
}

interface NormalizedPagination {
  linesPerPage: number;
  breakOnHeadings: boolean;
  headingLevels: number[];
  pageBreakPattern?: RegExp;
}

function normalizeOptions(opts: PaginationOptions = {}): NormalizedPagination {
  const raw = opts.linesPerPage;
  const linesPerPage =
    typeof raw === 'number' && Number.isFinite(raw) && raw > 0
      ? Math.max(1, Math.floor(raw))
      : DEFAULT_LINES_PER_PAGE;
  const levels = Array.isArray(opts.headingLevels)
    ? opts.headingLevels
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 6)
        .map((n) => Math.floor(n))
    : [];
  return {
    linesPerPage,
    breakOnHeadings: opts.breakOnHeadings !== false,
    headingLevels: levels.length ? levels : [1, 2],
    pageBreakPattern: opts.pageBreakPattern,
  };
}

/** Является ли блок маркером разрыва страницы. */
export function isPageBreakBlock(html: string, pattern?: RegExp): boolean {
  const s = html ?? '';
  if (pattern) {
    pattern.lastIndex = 0;
    const hit = pattern.test(s);
    pattern.lastIndex = 0;
    return hit;
  }
  return /\b(?:data-pagebreak|md-pagebreak|page-break)\b/i.test(s);
}

/**
 * Разбивает HTML на последовательность верхнеуровневых блоков.
 * Вложенные элементы (таблицы, callout, встраивания) остаются целиком.
 */
export function splitHtmlBlocks(html: string): string[] {
  const s = html ?? '';
  if (!s.trim()) return [];
  const blocks: string[] = [];
  let current = '';
  let depth = 0;
  let last = 0;
  const re = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g;
  let m: RegExpExecArray | null;

  const flush = () => {
    const block = current.trim();
    if (block) blocks.push(block);
    current = '';
  };

  while ((m = re.exec(s))) {
    const tag = m[0];
    const start = m.index;
    const end = re.lastIndex;
    if (start > last) current += s.slice(last, start);

    if (tag.startsWith('<!--')) {
      current += tag;
    } else if (tag.startsWith('</')) {
      current += tag;
      depth = Math.max(0, depth - 1);
      if (depth === 0) flush();
    } else {
      const nameMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(tag);
      const name = nameMatch ? nameMatch[1].toLowerCase() : '';
      const selfClosing = /\/\s*>$/.test(tag) || VOID_TAGS.has(name);
      current += tag;
      if (selfClosing) {
        if (depth === 0) flush();
      } else {
        depth += 1;
      }
    }
    last = end;
  }

  if (last < s.length) {
    const tail = s.slice(last);
    if (depth > 0) {
      current += tail;
    } else if (tail.trim()) {
      current += tail;
    }
  }
  flush();
  return blocks;
}

/** Оценка высоты HTML-блока в строках (для пагинации без DOM). */
export function estimateLines(html: string): number {
  const s = html ?? '';
  if (!s.trim()) return 0;
  if (isPageBreakBlock(s)) return 0;
  let total = 0;
  let rest = s;

  // Код: число строк + рамка/отступы.
  rest = rest.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    const text = decodeEntities((inner ?? '').replace(/<[^>]*>/g, ''));
    const count = Math.max(1, text.split(/\r?\n/).length);
    total += count + 2;
    return ' ';
  });

  // Таблица: строки + шапка + рамка.
  rest = rest.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, inner: string) => {
    const rows = ((inner ?? '').match(/<tr\b/gi) || []).length;
    total += Math.max(2, rows + 2);
    return ' ';
  });

  // Медиа и встраивания.
  rest = rest.replace(/<img\b[^>]*>/gi, () => {
    total += 12;
    return ' ';
  });
  rest = rest.replace(/<(?:embed|iframe)\b[^>]*>/gi, () => {
    total += 20;
    return ' ';
  });

  // Заголовки.
  rest = rest.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, _lvl: string, inner: string) => {
    const text = stripTags(inner).replace(/\s+/g, ' ').trim();
    total += Math.max(2, Math.ceil(text.length / 60)) + 1;
    return ' ';
  });

  // Пункты списков.
  rest = rest.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const text = stripTags(inner).replace(/\s+/g, ' ').trim();
    total += Math.max(1, Math.ceil(text.length / 78));
    return ' ';
  });

  rest = rest.replace(/<hr\b[^>]*>/gi, () => {
    total += 1;
    return ' ';
  });
  rest = rest.replace(/<br\s*\/?>/gi, '\n');
  rest = rest.replace(/<\/(?:p|blockquote|div|section|figure|details|summary|ul|ol)>/gi, '\n');

  const text = stripTags(rest);
  for (const line of text.split('\n')) {
    const t = line.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    total += Math.max(1, Math.ceil(t.length / CHARS_PER_LINE));
  }
  return Math.max(1, Math.round(total));
}

function headingLevel(html: string): number {
  const m = /^\s*<h([1-6])(?:\s|>)/i.exec(html ?? '');
  return m ? Number(m[1]) : 0;
}

/** Назначает номера страниц и общее число страниц. */
export function numberPages(pages: Array<{ html: string; lines?: number }>): PrintPage[] {
  const list = pages ?? [];
  const total = list.length;
  return list.map((p, idx) => ({
    number: idx + 1,
    total,
    html: p.html ?? '',
    lines: typeof p.lines === 'number' ? p.lines : estimateLines(p.html ?? ''),
  }));
}

function layoutGroups(groups: string[][], cfg: NormalizedPagination, breakBetween: boolean): RawPage[] {
  const pages: RawPage[] = [];
  let current: string[] = [];
  let used = 0;

  const flush = () => {
    if (current.length) {
      pages.push({ html: current.join('\n'), lines: used });
      current = [];
      used = 0;
    }
  };

  for (const blocks of groups) {
    for (const block of blocks) {
      if (isPageBreakBlock(block, cfg.pageBreakPattern)) {
        flush();
        continue;
      }
      const lines = estimateLines(block);
      if (lines <= 0) continue;
      const lvl = headingLevel(block);
      const breakHeading =
        cfg.breakOnHeadings && lvl > 0 && cfg.headingLevels.includes(lvl);

      if (current.length && (breakHeading || used + lines > cfg.linesPerPage)) flush();

      // Длинный блок не режем посреди HTML: кладём отдельной страницей,
      // а печать браузера сама разобьёт его (break-inside: auto у pre/table).
      if (lines > cfg.linesPerPage) {
        flush();
        pages.push({ html: block, lines });
        continue;
      }

      current.push(block);
      used += lines;
    }
    if (breakBetween) flush();
  }
  flush();
  return pages;
}

/** Разбивает HTML-контент на печатные страницы. */
export function paginateHtml(html: string, opts: PaginationOptions = {}): PrintPage[] {
  const cfg = normalizeOptions(opts);
  const blocks = splitHtmlBlocks(html);
  if (blocks.length === 0) return [];
  return numberPages(layoutGroups([blocks], cfg, false));
}

/** Разбивает несколько HTML-секций (например, страниц) на печатные страницы. */
export function paginateSections(
  sections: HtmlSection[],
  opts: PaginateSectionsOptions = {},
): PrintPage[] {
  const cfg = normalizeOptions(opts);
  const groups = (sections ?? [])
    .map((sec) => splitHtmlBlocks(sec?.html ?? ''))
    .filter((g) => g.length > 0);
  if (groups.length === 0) return [];
  return numberPages(layoutGroups(groups, cfg, opts.breakBetweenSections !== false));
}

/** Формат номера страницы: «1 / 3». */
export function formatPageNumber(page: number, total: number): string {
  return total > 0 ? `${page} / ${total}` : String(page);
}

/** CSS для печатного документа: @page, страницы, колонтитулы, таблицы и код. */
export function buildPrintCss(): string {
  return `@page{size:A4;margin:18mm 16mm 20mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:Georgia,'Times New Roman',serif;color:#111;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.print-doc{margin:0;padding:0}
.print-page{position:relative;max-width:760px;margin:24px auto;padding:0 20px 48px;break-after:page;page-break-after:always}
.print-page:last-child{break-after:auto;page-break-after:auto}
.print-page__header{display:flex;justify-content:space-between;align-items:baseline;gap:16px;font:11px/1.4 Arial,Helvetica,sans-serif;color:#666;border-bottom:1px solid #ddd;padding-bottom:4px;margin-bottom:16px}
.print-page__header-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.print-page__header-num{white-space:nowrap}
.print-page__content{min-height:0}
.print-page__footer{display:flex;justify-content:space-between;align-items:baseline;gap:16px;font:11px/1.4 Arial,Helvetica,sans-serif;color:#666;border-top:1px solid #ddd;padding-top:4px;margin-top:24px}
.print-page__footer-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.print-page__page-num{white-space:nowrap}
h1,h2,h3,h4{font-family:Arial,Helvetica,sans-serif;line-height:1.25;break-after:avoid;page-break-after:avoid}
h1{font-size:24px;margin:0 0 14px}
h2{font-size:19px;margin:20px 0 8px}
h3{font-size:16px;margin:16px 0 6px}
h4{font-size:14px;margin:14px 0 6px}
p{margin:0 0 8px;orphans:3;widows:3}
ul,ol{margin:6px 0 10px;padding-left:22px}
li{margin:2px 0;break-inside:avoid;page-break-inside:avoid}
blockquote{border-left:3px solid #999;margin:8px 0;padding-left:12px;color:#444;break-inside:avoid}
.callout,.md-callout{background:#eef5f8;padding:8px 12px;border-radius:6px;margin:8px 0;break-inside:avoid}
hr{border:0;border-top:1px solid #ccc;margin:12px 0}
hr.md-pagebreak{display:none}
a{color:#2f5b74;text-decoration:underline}
code,pre{font-family:Consolas,'Courier New',monospace;background:#f3f3f3;border-radius:4px}
pre{padding:10px;overflow:auto;break-inside:auto;page-break-inside:auto}
pre.md-code{background:#f6f5f1;border:1px solid #ddd;border-left:3px solid #999;border-radius:6px;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere}
pre.md-code code{background:transparent;padding:0;font-size:12.5px;line-height:1.5;white-space:pre-wrap}
table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0}
thead{display:table-header-group}
tr{break-inside:avoid;page-break-inside:avoid}
th,td{border:1px solid #ccc;padding:4px 8px;vertical-align:top;text-align:left}
th{background:#f3f3f1;font-family:Arial,Helvetica,sans-serif}
.md-table{overflow:visible}
img{max-width:100%;height:auto;break-inside:avoid;page-break-inside:avoid}
figure{margin:10px 0;break-inside:avoid}
figcaption{font-size:12px;color:#666;text-align:center}
.text-center{text-align:center}
.tok-kw{color:#a8421c}.tok-str{color:#2c7450}.tok-num{color:#8a5a00}.tok-com{color:#7a7a74;font-style:italic}
.tok-fn{color:#2f5b74}.tok-op{color:#3a3a3a}.tok-punct{color:#626262}.tok-type{color:#55447a}
.tok-bool{color:#8a5a00;font-weight:600}.tok-key{color:#2f5b74}.tok-tag{color:#a8421c}.tok-attr{color:#8a5a00}
.tok-var{color:#55447a}.tok-prop{color:#2f5b74}.tok-meta{color:#8b3a62}.tok-head{font-weight:700}
.tok-link{color:#2f5b74;text-decoration:underline}.tok-strong{font-weight:700}.tok-em{font-style:italic}
.tok-quote{color:#626262}.tok-ins{color:#2c7450;background:#e4efe7}.tok-del{color:#a8421c;background:#f7e3d7}
.tok-sel{color:#a8421c}.tok-builtin{color:#8b3a62}
@media screen{body{background:#f3f3f1}.print-page{background:#fff;padding:24px 28px 32px;box-shadow:0 1px 4px rgba(0,0,0,.12);border-radius:4px}}
@media print{body{background:#fff}.print-page{max-width:none;margin:0;padding:0;box-shadow:none;border-radius:0}}`;
}

/** Собирает полный HTML-документ для печати из уже разбитых страниц. */
export function buildPrintHtml(pages: PrintPage[], opts: PrintDocumentOptions = {}): string {
  const list = pages ?? [];
  const total = list.length;
  const title = opts.title || 'itsnotes';
  const lang = opts.lang || 'ru';
  const showHeader = opts.showHeader !== false;
  const showFooter = opts.showFooter !== false;
  const showPageNumbers = opts.showPageNumbers !== false;
  const headerLeft = opts.headerLeft ?? title;
  const footerText = opts.footerText ?? '';
  const numbersInHeader = showPageNumbers && !showFooter;

  const sections = list.map((p, idx) => {
    const num = p.number || idx + 1;
    const pageTotal = p.total || total || 1;
    const parts: string[] = [];
    if (showHeader) {
      const numHtml = numbersInHeader
        ? `<span class="print-page__header-num">${esc(formatPageNumber(num, pageTotal))}</span>`
        : '';
      parts.push(
        `<header class="print-page__header"><span class="print-page__header-title">${esc(headerLeft)}</span>${numHtml}</header>`,
      );
    }
    parts.push(`<div class="print-page__content">\n${p.html}\n</div>`);
    if (showFooter) {
      const left = footerText
        ? `<span class="print-page__footer-text">${esc(footerText)}</span>`
        : '<span class="print-page__footer-text"></span>';
      const right = showPageNumbers
        ? `<span class="print-page__page-num">${esc(formatPageNumber(num, pageTotal))}</span>`
        : '';
      parts.push(`<footer class="print-page__footer">${left}${right}</footer>`);
    }
    return `<section class="print-page" data-page-number="${num}" data-page-total="${pageTotal}">\n${parts.join('\n')}\n</section>`;
  });

  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${buildPrintCss()}
</style>
</head>
<body>
<main class="print-doc">
${sections.join('\n')}
</main>
</body>
</html>`;
}
