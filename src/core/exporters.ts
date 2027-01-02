import { tr } from './i18n';
/**
 * P2-17 (core): экспорт заметок — Markdown-архив, JSON-дамп vault,
 * автономный HTML-документ и структура EPUB (OPF/HTML-главы/nav как строки).
 *
 * Только чистые функции без внешних зависимостей и DOM. Можно экспортировать
 * выборку: по тегу, по разделу (странице с потомками) или по заголовку внутри
 * страницы (`slicePageSection`).
 */

import { serializePage, slugifyTitle, uniqueFileName } from './md';
import { escapeHtml, renderInline, renderPageHtml, renderTableHtml } from './render';
import { highlightCode, normalizeLang } from './highlight';
import type { Block, Page } from './types';

/** Файл результата экспорта (путь относительно корня архива). */
export interface ExportFile {
  path: string;
  content: string;
  mime?: string;
}

/** Что экспортировать. Пустой объект/undefined — весь vault. */
export interface ExportSelection {
  /** Теги (достаточно любого совпадения; регистр и `#` не важны). */
  tags?: string[];
  /** Страница-раздел и её потомки (по `parent`). */
  pageId?: string;
  /** Включать потомков выбранной страницы (по умолчанию true). */
  includeDescendants?: boolean;
  /** Заголовок раздела внутри страницы (h1–h3): экспортируется только его часть. */
  sectionHeading?: string;
}

export interface ArchiveStats {
  files: number;
  bytes: number;
}

function encoder(): TextEncoder {
  return new TextEncoder();
}

function stableHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function normalizeTag(tag: string): string {
  return (tag ?? '').trim().replace(/^#+/, '').trim().toLowerCase();
}

function normalizeHeading(text: string): string {
  return (text ?? '').trim().replace(/^#+\s*/, '').replace(/\s+/g, ' ').toLowerCase();
}

function cloneBlock(block: Block): Block {
  return { ...block };
}

function headingLevelOf(type: Block['type']): number {
  const m = /^h([1-3])$/.exec(type);
  return m ? Number(m[1]) : 0;
}

/**
 * Вырезает из страницы раздел под указанным заголовком (h1–h3): блоки после
 * заголовка до следующего заголовка того же или более высокого уровня.
 * Возвращает новую страницу с заголовком раздела или null, если раздел не найден.
 */
export function slicePageSection(page: Page, heading: string): Page | null {
  const wanted = normalizeHeading(heading);
  if (!wanted) return null;
  const blocks = page.blocks ?? [];
  let start = -1;
  let level = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b) continue;
    const lvl = headingLevelOf(b.type);
    if (lvl > 0 && normalizeHeading(b.text ?? '') === wanted) {
      start = i;
      level = lvl;
      break;
    }
  }
  if (start < 0) return null;
  const picked: Block[] = [];
  for (let i = start + 1; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b) continue;
    const lvl = headingLevelOf(b.type);
    if (lvl > 0 && lvl <= level) break;
    picked.push(cloneBlock(b));
  }
  return {
    ...page,
    title: (blocks[start]?.text ?? heading).trim() || heading,
    blocks: picked,
  };
}

/** Страницы с указанным тегом (без учёта регистра и ведущего `#`). */
export function filterPagesByTag(pages: Page[], tag: string): Page[] {
  const wanted = normalizeTag(tag);
  if (!wanted) return [...(pages ?? [])];
  return (pages ?? []).filter((p) => (p.tags ?? []).some((t) => normalizeTag(String(t)) === wanted));
}

/** Страницы с любым из указанных тегов. */
export function filterPagesByTags(pages: Page[], tags: string[]): Page[] {
  const wanted = new Set((tags ?? []).map(normalizeTag).filter(Boolean));
  if (wanted.size === 0) return [...(pages ?? [])];
  return (pages ?? []).filter((p) => (p.tags ?? []).some((t) => wanted.has(normalizeTag(String(t)))));
}

/** Выбранная страница и (опционально) все её потомки по `parent`. */
export function collectPageSection(
  pages: Page[],
  pageId: string,
  includeDescendants = true,
): Page[] {
  const list = pages ?? [];
  const byId = new Map(list.map((p) => [p.id, p]));
  if (!byId.has(pageId)) return [];
  const keep = new Set<string>([pageId]);
  if (includeDescendants) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of list) {
        const parent = p.parent;
        if (parent && keep.has(parent) && !keep.has(p.id)) {
          keep.add(p.id);
          changed = true;
        }
      }
    }
  }
  return list.filter((p) => keep.has(p.id));
}

/** Применяет выборку (теги/раздел/заголовок) к списку страниц, сохраняя порядок. */
export function selectPages(pages: Page[], selection?: ExportSelection): Page[] {
  const list = pages ?? [];
  if (!selection) return [...list];
  let result = [...list];
  if (selection.pageId) {
    result = collectPageSection(
      result,
      selection.pageId,
      selection.includeDescendants !== false,
    );
  }
  if (selection.tags && selection.tags.length) {
    result = filterPagesByTags(result, selection.tags);
  }
  if (selection.sectionHeading && selection.sectionHeading.trim()) {
    const sliced: Page[] = [];
    for (const p of result) {
      const s = slicePageSection(p, selection.sectionHeading);
      if (s) sliced.push(s);
    }
    result = sliced;
  }
  return result;
}

// ——— Markdown-архив ———

export interface MarkdownArchiveOptions {
  /** Подпапка внутри архива (например, `notes`). */
  folder?: string;
  selection?: ExportSelection;
  /** Добавить `index.md` со ссылками на страницы (по умолчанию false). */
  includeIndex?: boolean;
}

function joinFolder(folder: string | undefined, name: string): string {
  const f = (folder ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return f ? `${f}/${name}` : name;
}

/** Экспорт в Markdown-архив: список файлов `{ path, content }`. */
export function exportMarkdownArchive(
  pages: Page[],
  opts: MarkdownArchiveOptions = {},
): ExportFile[] {
  const selected = selectPages(pages, opts.selection);
  const used = new Set<string>();
  const files: ExportFile[] = [];
  const indexLines: string[] = [];

  for (const page of selected) {
    const base = uniqueFileName(slugifyTitle(page.title), used);
    const name = `${base}.md`;
    files.push({
      path: joinFolder(opts.folder, name),
      content: serializePage(page),
      mime: 'text/markdown;charset=utf-8',
    });
    indexLines.push(`- [${(page.title || tr("Без названия")).replace(/[\[\]]/g, ' ')}](${name})`);
  }

  if (opts.includeIndex) {
    const index = `# ${opts.folder ?? tr("Архив заметок")}\n\n${indexLines.join('\n')}\n`;
    files.unshift({
      path: joinFolder(opts.folder, 'index.md'),
      content: index,
      mime: 'text/markdown;charset=utf-8',
    });
  }
  return files;
}

// ——— JSON-дамп vault ———

export interface JsonDumpOptions {
  selection?: ExportSelection;
  /** Момент выгрузки (ISO); если не задан — поле не пишется (детерминизм). */
  exportedAt?: string;
  /** Форматировать с отступами (по умолчанию true). */
  pretty?: boolean;
}

/** Объект JSON-дампа vault (без сериализации). */
export function vaultJsonObject(pages: Page[], opts: JsonDumpOptions = {}): Record<string, unknown> {
  const selected = selectPages(pages, opts.selection);
  return {
    format: 'itsnotes-vault',
    version: 1,
    ...(opts.exportedAt ? { exportedAt: opts.exportedAt } : {}),
    pages: selected,
  };
}

/** JSON-дамп vault строкой. */
export function exportVaultJson(pages: Page[], opts: JsonDumpOptions = {}): string {
  const obj = vaultJsonObject(pages, opts);
  return `${JSON.stringify(obj, null, opts.pretty === false ? undefined : 2)}\n`;
}

// ——— HTML-документ ———

export interface HtmlExportOptions {
  title?: string;
  lang?: string;
  selection?: ExportSelection;
  /** Показывать оглавление (по умолчанию true при >1 странице). */
  includeToc?: boolean;
}

const EXPORT_CSS = `
* { box-sizing: border-box; }
body { margin: 0; background: #f8fafc; color: #0f172a; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; line-height: 1.55; }
.export-nav { max-width: 900px; margin: 0 auto; padding: 24px 32px 0; }
.export-nav h1 { font-size: 28px; margin: 0 0 12px; }
.export-toc { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 20px; }
.export-toc ol { margin: 8px 0; padding-left: 20px; }
.export-page { max-width: 900px; margin: 24px auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 28px 32px; }
.export-page__title { font-size: 26px; margin: 0 0 16px; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; }
.export-page blockquote { border-left: 4px solid #93c5fd; margin: 12px 0; padding: 4px 14px; color: #334155; }
.md-code, pre { background: #f1f5f9; padding: 10px 14px; border-radius: 8px; overflow: auto; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1px solid #cbd5e1; padding: 6px 8px; }
@media print {
  body { background: #fff; }
  .export-nav { padding: 0; }
  .export-toc { border: none; padding: 0; }
  .export-page { border: none; border-radius: 0; margin: 0; padding: 0 0 24px; max-width: none; break-after: page; page-break-after: always; }
}
`.trim();

export interface PageFragmentOptions {
  /** Все страницы — для встраиваний, вложенных документов и тегов. */
  pages?: Page[];
  /** `rich` — общий рендер содержимого, `print` — компактный печатный фрагмент. */
  mode?: 'rich' | 'print';
}

/** Компактный печатный фрагмент страницы: заголовок и блоки (формат pageToHtml). */
function renderPrintPageFragment(page: Page): string {
  const out: string[] = [`<h1>${escapeHtml(page.title || tr("Без названия"))}</h1>`];
  const blocks = page.blocks;
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === 'bullets' || b.type === 'ordered') {
      const ordered = b.type === 'ordered';
      out.push(ordered ? '<ol>' : '<ul>');
      while (i < blocks.length && blocks[i].type === b.type) {
        out.push(`<li>${renderInline(blocks[i].text ?? '')}</li>`);
        i += 1;
      }
      out.push(ordered ? '</ol>' : '</ul>');
      continue;
    }
    switch (b.type) {
      case 'h1':
        out.push(`<h2>${renderInline(b.text)}</h2>`);
        break;
      case 'h2':
        out.push(`<h3>${renderInline(b.text)}</h3>`);
        break;
      case 'h3':
        out.push(`<h4>${renderInline(b.text)}</h4>`);
        break;
      case 'p':
        out.push(`<p>${renderInline(b.text)}</p>`);
        break;
      case 'todo':
        out.push(`<p>${b.checked ? '☑' : '☐'} ${renderInline(b.text)}</p>`);
        break;
      case 'quote':
        out.push(`<blockquote>${renderInline(b.text)}</blockquote>`);
        break;
      case 'callout':
        out.push(`<div class="callout">💡 ${renderInline(b.text)}</div>`);
        break;
      case 'code': {
        // Подсветка синтаксиса тем же токенизатором, что и в «Просмотре» (core/highlight.ts).
        // Текст экранируется внутри highlightCode; разметка — только <span class="tok-…">.
        const lang = normalizeLang(b.language);
        const cls = lang ? `md-code md-code--${escapeHtml(lang)}` : 'md-code';
        const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
        const body = highlightCode(b.text ?? '', lang);
        out.push(`<pre class="${cls}"${langAttr}><code>${body}</code></pre>`);
        break;
      }
      case 'table':
        out.push(renderTableHtml(b.text));
        break;
      case 'db':
        out.push(tr("<p><em>[база данных]</em></p>"));
        break;
      case 'mermaid':
        out.push(tr("<p><em>[диаграмма Mermaid]</em></p>"));
        break;
      case 'divider':
        out.push('<hr>');
        break;
      case 'pagebreak':
        // Разрыв печатной страницы (core/pagination.ts).
        out.push('<hr class="md-pagebreak" data-pagebreak="true">');
        break;
      case 'image': {
        const src = b.src ?? '';
        if (/^(data:image\/|https?:\/\/)/i.test(src)) {
          out.push(`<p><img src="${escapeHtml(src)}" alt="${escapeHtml(b.caption ?? '')}"></p>`);
        } else {
          out.push(tr("<p><em>[изображение: {0}]</em></p>", escapeHtml(b.caption || src || '')));
        }
        break;
      }
      case 'canvas':
        out.push(tr("<p><em>[рисунок: {0}]</em></p>", escapeHtml(b.sketchFile || b.id)));
        break;
      case 'tags':
        out.push(tr("<p><em>[блок тегов]</em></p>"));
        break;
      case 'pdf': {
        const src = b.src ?? '';
        if (/^(data:application\/pdf|blob:|https?:\/\/)/i.test(src)) {
          out.push(
            `<p><embed src="${escapeHtml(src)}" type="application/pdf" style="width:100%;height:70vh"></p>`,
          );
        } else {
          out.push(`<p><em>[PDF: ${escapeHtml(src)}]</em></p>`);
        }
        break;
      }
      default:
        break;
    }
    i += 1;
  }
  return out.join('\n');
}

/**
 * Канонический рендер страницы в HTML-фрагмент (без обёртки документа).
 * `rich` — общий рендер содержимого (просмотр/экспорт/standalone/EPUB),
 * `print` — компактная разметка для печати и PDF.
 */
export function renderPageFragment(page: Page, opts: PageFragmentOptions = {}): string {
  if (opts.mode === 'print') return renderPrintPageFragment(page);
  return renderPageHtml(page, { pages: opts.pages });
}

/** Автономный HTML-документ со страницами (оглавление, стили, разрыв страниц при печати). */
export function exportHtmlDocument(pages: Page[], opts: HtmlExportOptions = {}): string {
  const selected = selectPages(pages, opts.selection);
  const lang = opts.lang ?? 'ru';
  const title =
    opts.title ??
    (selected.length === 1 ? selected[0]?.title ?? tr("Без названия") : tr("Заметки itsnotes"));
  const includeToc = opts.includeToc ?? selected.length > 1;

  const anchors = selected.map((p, i) => `page-${i + 1}-${stableHash(p.id || p.title || String(i))}`);
  const tocHtml = includeToc
    ? tr("<nav class=\"export-toc\" aria-label=\"Оглавление\"><strong>Оглавление</strong><ol>") +
      selected
        .map(
          (p, i) =>
            `<li><a href="#${anchors[i]}">${escapeHtml((p.title ?? '').trim() || tr("Без названия"))}</a></li>`,
        )
        .join('') +
      `</ol></nav>`
    : '';
  const articles = selected
    .map((p, i) => {
      const body = renderPageFragment(p, { pages: selected });
      return (
        `<article class="export-page" id="${anchors[i]}">` +
        `<h1 class="export-page__title">${escapeHtml((p.title ?? '').trim() || tr("Без названия"))}</h1>` +
        `<div class="export-body">${body}</div>` +
        `</article>`
      );
    })
    .join('\n');

  return (
    `<!DOCTYPE html>\n<html lang="${escapeHtml(lang)}">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escapeHtml(title)}</title>\n<style>${EXPORT_CSS}</style>\n</head>\n<body>\n` +
    `<header class="export-nav"><h1>${escapeHtml(title)}</h1>${tocHtml}</header>\n` +
    `<main class="export-pages">\n${articles}\n</main>\n</body>\n</html>\n`
  );
}

// ——— EPUB-структура ———

export interface EpubOptions {
  title?: string;
  author?: string;
  language?: string;
  identifier?: string;
  /** Дата изменения для OPF (ISO). По умолчанию фиксированная — для детерминизма. */
  modified?: string;
  selection?: ExportSelection;
}

export interface EpubChapter {
  id: string;
  href: string;
  title: string;
  /** XHTML-документ главы целиком. */
  xhtml: string;
}

export interface EpubStructure {
  title: string;
  author: string;
  language: string;
  identifier: string;
  modified: string;
  chapters: EpubChapter[];
  /** `META-INF/container.xml`. */
  containerXml: string;
  /** `OEBPS/content.opf`. */
  opf: string;
  /** `OEBPS/nav.xhtml` (EPUB 3). */
  navXhtml: string;
  /** `OEBPS/toc.ncx` (совместимость с EPUB 2). */
  ncx: string;
  /** Все файлы книги (mimetype идёт первым). */
  files: ExportFile[];
}

const EPUB_CSS = `
body { font-family: serif; line-height: 1.5; margin: 1em; }
h1 { font-size: 1.6em; margin: 0 0 0.8em; }
pre { white-space: pre-wrap; font-family: monospace; font-size: 0.85em; }
blockquote { margin: 0.8em 0; padding-left: 0.8em; border-left: 3px solid #999; }
table { border-collapse: collapse; }
td, th { border: 1px solid #999; padding: 2px 4px; }
`.trim();

function xmlEscape(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Приводит HTML-фрагмент к XHTML-совместимому виду (закрывает void-теги). */
function xhtmlize(html: string): string {
  return (html ?? '')
    .replace(/<(br|hr|img|embed|meta|link|input|col|source|track|wbr)(\b[^>]*?)\s*\/?>/gi, '<$1$2/>')
    .replace(/&nbsp;/gi, '&#160;');
}

function chapterXhtml(title: string, bodyHtml: string, lang: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${xmlEscape(lang)}" xml:lang="${xmlEscape(lang)}">\n` +
    `<head>\n<meta charset="utf-8"/>\n<title>${xmlEscape(title)}</title>\n` +
    `<link rel="stylesheet" type="text/css" href="../style.css"/>\n</head>\n` +
    `<body>\n<section epub:type="chapter">\n<h1>${xmlEscape(title)}</h1>\n${xhtmlize(bodyHtml)}\n</section>\n</body>\n</html>\n`
  );
}

/**
 * Собирает структуру EPUB в памяти: главы (XHTML), OPF, nav, NCX и список
 * файлов книги. Архивация (ZIP с `mimetype` без сжатия) остаётся вызывающему.
 */
export function buildEpub(pages: Page[], opts: EpubOptions = {}): EpubStructure {
  const selected = selectPages(pages, opts.selection);
  const title = (opts.title ?? (selected.length === 1 ? selected[0]?.title : '') ?? '').trim() || tr("Заметки itsnotes");
  const author = (opts.author ?? '').trim() || 'itsnotes';
  const language = (opts.language ?? 'ru').trim() || 'ru';
  const modified = opts.modified ?? '1970-01-01T00:00:00Z';

  const chapters: EpubChapter[] = selected.map((p, i) => {
    const id = `chapter-${i + 1}`;
    const chapterTitle = (p.title ?? '').trim() || tr("Глава {0}", i + 1);
    return {
      id,
      href: `text/${id}.xhtml`,
      title: chapterTitle,
      xhtml: chapterXhtml(chapterTitle, renderPageFragment(p, { pages: selected }), language),
    };
  });

  const identifier = opts.identifier ?? `urn:uuid:itsnotes-${stableHash(`${title}|${chapters.map((c) => c.title).join('|')}`)}`;
  const chapterTitles = chapters.map((c) => c.title).join('/') || title;
  const modifiedIso = modified;

  const manifestItems = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="style.css" media-type="text/css"/>`,
    ...chapters.map(
      (c) => `<item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml"/>`,
    ),
  ].join('\n    ');
  const spineItems = chapters.map((c) => `<itemref idref="${c.id}"/>`).join('\n    ');

  const opf =
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${xmlEscape(language)}">\n` +
    `  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
    `    <dc:identifier id="bookid">${xmlEscape(identifier)}</dc:identifier>\n` +
    `    <dc:title>${xmlEscape(title)}</dc:title>\n` +
    `    <dc:creator>${xmlEscape(author)}</dc:creator>\n` +
    `    <dc:language>${xmlEscape(language)}</dc:language>\n` +
    `    <meta property="dcterms:modified">${xmlEscape(modifiedIso)}</meta>\n` +
    `  </metadata>\n` +
    `  <manifest>\n    ${manifestItems}\n  </manifest>\n` +
    `  <spine toc="ncx">\n    ${spineItems}\n  </spine>\n` +
    `</package>\n`;

  const containerXml =
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n` +
    `  <rootfiles>\n    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n  </rootfiles>\n` +
    `</container>\n`;

  const navList = chapters
    .map((c) => `<li><a href="${c.href}">${xmlEscape(c.title)}</a></li>`)
    .join('\n        ');
  const navXhtml =
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${xmlEscape(language)}" xml:lang="${xmlEscape(language)}">\n` +
    `<head>\n<meta charset="utf-8"/>\n<title>${xmlEscape(title)}</title>\n</head>\n<body>\n` +
    tr("<nav epub:type=\"toc\" id=\"toc\">\n<h1>Оглавление</h1>\n<ol>\n        {0}\n</ol>\n</nav>\n</body>\n</html>\n", navList);

  const navPoints = chapters
    .map(
      (c, i) =>
        `<navPoint id="navPoint-${i + 1}" playOrder="${i + 1}"><navLabel><text>${xmlEscape(c.title)}</text></navLabel><content src="${c.href}"/></navPoint>`,
    )
    .join('\n    ');
  const ncx =
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n` +
    `  <head>\n    <meta name="dtb:uid" content="${xmlEscape(identifier)}"/>\n  </head>\n` +
    `  <docTitle><text>${xmlEscape(title)}</text></docTitle>\n` +
    `  <navMap>\n    ${navPoints}\n  </navMap>\n</ncx>\n`;

  const files: ExportFile[] = [
    { path: 'mimetype', content: 'application/epub+zip', mime: 'application/epub+zip' },
    { path: 'META-INF/container.xml', content: containerXml, mime: 'application/xml' },
    { path: 'OEBPS/content.opf', content: opf, mime: 'application/oebps-package+xml' },
    { path: 'OEBPS/nav.xhtml', content: navXhtml, mime: 'application/xhtml+xml' },
    { path: 'OEBPS/toc.ncx', content: ncx, mime: 'application/x-dtbncx+xml' },
    { path: 'OEBPS/style.css', content: `${EPUB_CSS}\n`, mime: 'text/css' },
    ...chapters.map((c) => ({
      path: `OEBPS/${c.href}`,
      content: c.xhtml,
      mime: 'application/xhtml+xml',
    })),
  ];

  // control: chapterTitles используется для идентификатора
  void chapterTitles;

  return {
    title,
    author,
    language,
    identifier,
    modified: modifiedIso,
    chapters,
    containerXml,
    opf,
    navXhtml,
    ncx,
    files,
  };
}

/** Суммарная статистика набора файлов экспорта (число файлов и байт UTF-8). */
export function exportStats(files: ExportFile[]): ArchiveStats {
  let bytes = 0;
  for (const f of files ?? []) bytes += encoder().encode(f.content ?? '').length;
  return { files: (files ?? []).length, bytes };
}
