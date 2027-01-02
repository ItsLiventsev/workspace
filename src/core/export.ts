import { tr } from './i18n';
import { serializePage, slugifyTitle } from './md';
import type { Page } from './types';
import { makeZip } from './zip';
import { renderInline, renderTableHtml } from './render';
import { highlightCode, normalizeLang } from './highlight';
import { buildPrintHtml, paginateHtml, type PrintDocumentOptions } from './pagination';
import {
  currentView,
  effectiveCellValue,
  exportViewCsv,
  formatCellValue,
  rowsForView,
  visibleColumns,
  type Db2UiModel,
  type DbViewConfig,
} from './db2ui';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(text: string, filename: string, mime = 'text/markdown;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

/** Превращает страницу в HTML (для печати/PDF). */
export function pageToHtml(page: Page): string {
  const out: string[] = [`<h1>${esc(page.title || tr("Без названия"))}</h1>`];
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
        const cls = lang ? `md-code md-code--${esc(lang)}` : 'md-code';
        const langAttr = lang ? ` data-lang="${esc(lang)}"` : '';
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
          out.push(`<p><img src="${esc(src)}" alt="${esc(b.caption ?? '')}"></p>`);
        } else {
          out.push(tr("<p><em>[изображение: {0}]</em></p>", esc(b.caption || src || '')));
        }
        break;
      }
      case 'canvas':
        out.push(tr("<p><em>[рисунок: {0}]</em></p>", esc(b.sketchFile || b.id)));
        break;
      case 'tags':
        out.push(tr("<p><em>[блок тегов]</em></p>"));
        break;
      case 'pdf': {
        const src = b.src ?? '';
        if (/^(data:application\/pdf|blob:|https?:\/\/)/i.test(src)) {
          out.push(
            `<p><embed src="${esc(src)}" type="application/pdf" style="width:100%;height:70vh"></p>`,
          );
        } else {
          out.push(`<p><em>[PDF: ${esc(src)}]</em></p>`);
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

/** Полный печатный HTML страницы: пагинация, колонтитулы, @page CSS (без DOM). */
export function pageToPrintHtml(page: Page, opts: PrintDocumentOptions = {}): string {
  const title = page.title || tr("Без названия");
  const pages = paginateHtml(pageToHtml(page), opts);
  return buildPrintHtml(pages, { title, ...opts });
}

/** Открывает окно печати браузера для страницы (PDF через «Сохранить в PDF»). */
export function printPage(page: Page, opts: PrintDocumentOptions = {}): void {
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return;
  const html = pageToPrintHtml(page, opts);
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 150);
}

export function filesToZipBlob(files: Record<string, string>): Blob {
  const enc = new TextEncoder();
  const entries = Object.entries(files).map(([name, text]) => ({ name, data: enc.encode(text) }));
  const bytes = makeZip(entries);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: 'application/zip' });
}

export function downloadVaultZip(files: Record<string, string>, name = 'itsnotes-vault.zip'): void {
  downloadBlob(filesToZipBlob(files), name);
}

export function downloadPageMd(page: Page): void {
  downloadText(serializePage(page), `${slugifyTitle(page.title)}.md`);
}

/** Расширение файла для языка блока кода (кнопка «Скачать .ext»). */
const CODE_EXTENSIONS: Record<string, string> = {
  js: 'js',
  ts: 'ts',
  python: 'py',
  json: 'json',
  html: 'html',
  css: 'css',
  bash: 'sh',
  sql: 'sql',
  markdown: 'md',
  yaml: 'yml',
  diff: 'diff',
};

/** Расширение для скачивания блока кода: канонический язык → .ext, иначе .txt. */
export function codeFileExtension(lang?: string | null): string {
  const id = normalizeLang(lang);
  if (!id) return 'txt';
  const known = CODE_EXTENSIONS[id];
  if (known) return known;
  const clean = id.replace(/[^a-z0-9]/g, '');
  return clean || 'txt';
}

/** Скачивает чистый код блока файлом с расширением по языку. */
export function downloadCodeBlock(text: string, lang?: string | null, base = 'snippet'): void {
  const safe =
    (base || 'snippet')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'snippet';
  downloadText(text ?? '', `${safe}.${codeFileExtension(lang)}`, 'text/plain;charset=utf-8');
}

/* ------------------------------------------------------------------ */
/* Экспорт текущего представления БД (фильтр/сортировка/скрытые поля)  */
/* ------------------------------------------------------------------ */

function markdownCell(value: string): string {
  return (value ?? '')
    .replace(/\r?\n/g, '<br>')
    .replace(/\|/g, '\\|')
    .trim();
}

/**
 * Текущее представление БД → markdown-таблица (с учётом фильтра, сортировки
 * и скрытых колонок). CSV-выгрузка уже есть в core/db2ui.ts (`exportViewCsv`),
 * поэтому `dbViewToCsv` лишь делегирует ей без дублирования логики.
 */
export function dbViewToMarkdown(model: Db2UiModel, view?: DbViewConfig | null): string {
  const v = view === undefined ? currentView(model) : view;
  const cols = visibleColumns(model, v);
  if (cols.length === 0) return '';
  const rows = rowsForView(model, v);
  const lines: string[] = [];
  lines.push(`| ${cols.map((c) => markdownCell(c.name)).join(' | ')} |`);
  lines.push(`| ${cols.map(() => '---').join(' | ')} |`);
  for (const row of rows) {
    lines.push(
      `| ${cols
        .map((c) => markdownCell(formatCellValue(c, effectiveCellValue(row, c))))
        .join(' | ')} |`,
    );
  }
  return lines.join('\n');
}

/** Текущее представление БД → CSV (делегирует `exportViewCsv` из core/db2ui.ts). */
export function dbViewToCsv(model: Db2UiModel, view?: DbViewConfig | null): string {
  return exportViewCsv(model, view);
}
