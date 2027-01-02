import { tr } from './i18n';
import { serializePage, slugifyTitle } from './md';
import type { Page } from './types';
import { makeZip } from './zip';
import { normalizeLang } from './highlight';
import { buildPrintHtml, paginateHtml, type PrintDocumentOptions } from './pagination';
import { renderPageFragment } from './exporters';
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

/** Превращает страницу в HTML (для печати/PDF). Делегирует каноническому рендеру. */
export function pageToHtml(page: Page): string {
  return renderPageFragment(page, { mode: 'print' });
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
