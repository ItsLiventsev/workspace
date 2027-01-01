import { describe, expect, it } from 'vitest';
import {
  buildPrintHtml,
  estimateLines,
  formatPageNumber,
  isPageBreakBlock,
  numberPages,
  paginateHtml,
  paginateSections,
  splitHtmlBlocks,
} from './pagination';

const BREAK = '<hr class="md-pagebreak" data-pagebreak="true">';

describe('pagination: разбиение HTML', () => {
  it('splitHtmlBlocks: пустой ввод и верхнеуровневые блоки', () => {
    expect(splitHtmlBlocks('')).toEqual([]);
    expect(splitHtmlBlocks('   \n  ')).toEqual([]);
    const blocks = splitHtmlBlocks(
      '<p>один</p>\n<div class="md-table"><table><tr><td>a</td></tr></table></div>\n<hr class="md-pagebreak">',
    );
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toBe('<p>один</p>');
    expect(blocks[1]).toContain('<table><tr><td>a</td></tr></table>');
    expect(blocks[1]).toContain('</div>');
    expect(isPageBreakBlock(blocks[2])).toBe(true);
  });

  it('splitHtmlBlocks: вложенные section/div остаются одним блоком', () => {
    const html =
      '<section class="md-embed"><div class="md-embed__head">↳</div><p>внутри</p></section><p>снаружи</p>';
    const blocks = splitHtmlBlocks(html);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toContain('<p>внутри</p>');
    expect(blocks[0]).toContain('</section>');
    expect(blocks[1]).toBe('<p>снаружи</p>');
  });

  it('isPageBreakBlock распознаёт маркеры страницы', () => {
    expect(isPageBreakBlock(BREAK)).toBe(true);
    expect(isPageBreakBlock('<hr class="md-pagebreak">')).toBe(true);
    expect(isPageBreakBlock('<p>page-break</p>')).toBe(true);
    expect(isPageBreakBlock('<p>обычный текст</p>')).toBe(false);
    expect(isPageBreakBlock(BREAK, /data-pagebreak/)).toBe(true);
    expect(isPageBreakBlock('<p>x</p>', /data-pagebreak/)).toBe(false);
  });

  it('estimateLines: оценки для абзаца, кода, таблицы и изображения', () => {
    expect(estimateLines('')).toBe(0);
    expect(estimateLines(BREAK)).toBe(0);
    const p = estimateLines(`<p>${'x'.repeat(160)}</p>`);
    expect(p).toBeGreaterThanOrEqual(2);
    const pre5 = estimateLines(`<pre><code>${'a\nb\nc\nd\ne'}</code></pre>`);
    expect(pre5).toBeGreaterThanOrEqual(7);
    const table = estimateLines(
      '<table><tr><th>a</th></tr><tr><td>1</td></tr><tr><td>2</td></tr></table>',
    );
    expect(table).toBeGreaterThanOrEqual(5);
    expect(estimateLines('<p><img src="data:image/png;base64,AA"></p>')).toBeGreaterThanOrEqual(12);
  });
});

describe('pagination: разрывы и лимит строк', () => {
  it('пустой документ → нет страниц', () => {
    expect(paginateHtml('')).toEqual([]);
    expect(paginateHtml('   ')).toEqual([]);
    expect(paginateSections([])).toEqual([]);
  });

  it('разрыв pagebreak делит документ на страницы и не попадает в вывод', () => {
    const pages = paginateHtml(`<p>первая</p>${BREAK}<p>вторая</p>`);
    expect(pages).toHaveLength(2);
    expect(pages[0].html).toContain('первая');
    expect(pages[0].html).not.toContain('вторая');
    expect(pages[1].html).toContain('вторая');
    expect(pages[1].html).not.toContain('первая');
    expect(pages[0].number).toBe(1);
    expect(pages[1].number).toBe(2);
    expect(pages[0].total).toBe(2);
    expect(pages[1].total).toBe(2);
    expect(pages.map((p) => p.html).join('\n')).not.toContain('pagebreak');
  });

  it('краевые и повторные pagebreak не создают пустых страниц', () => {
    const pages = paginateHtml(`${BREAK}<p>a</p>${BREAK}${BREAK}<p>b</p>${BREAK}`);
    expect(pages).toHaveLength(2);
    expect(pages[0].html).toContain('a');
    expect(pages[1].html).toContain('b');
    expect(pages.every((p) => p.html.trim() !== '')).toBe(true);
  });

  it('разбивает по высоте в строках с настраиваемым лимитом', () => {
    const p = (s: string) => `<p>${s}</p>`;
    const html = p('а'.repeat(80)) + p('б'.repeat(80)) + p('в'.repeat(80));
    const pages = paginateHtml(html, { linesPerPage: 2, breakOnHeadings: false });
    expect(pages).toHaveLength(2);
    expect(pages[0].lines).toBeLessThanOrEqual(2);
    expect(pages[0].html).toContain('а'.repeat(80));
    expect(pages[0].html).toContain('б'.repeat(80));
    expect(pages[1].html).toContain('в'.repeat(80));
    expect(pages[1].html).not.toContain('а'.repeat(80));
  });

  it('заголовки: разрыв перед h1/h2 по умолчанию, h3 — только если указан', () => {
    const html =
      '<p>вступление</p><h2>Раздел</h2><p>текст</p><h3>Подраздел</h3><p>ещё</p><h2>Второй</h2><p>конец</p>';
    const def = paginateHtml(html);
    expect(def).toHaveLength(3);
    expect(def[0].html).toContain('вступление');
    expect(def[1].html).toContain('<h2>Раздел</h2>');
    expect(def[1].html).toContain('<h3>Подраздел</h3>');
    expect(def[2].html).toContain('Второй');

    const withH3 = paginateHtml(html, { headingLevels: [2, 3] });
    expect(withH3).toHaveLength(4);
    expect(withH3[2].html.startsWith('<h3>Подраздел</h3>')).toBe(true);

    const off = paginateHtml(html, { breakOnHeadings: false });
    expect(off).toHaveLength(1);
  });

  it('длинный блок занимает отдельную страницу и не теряется', () => {
    const code = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
    const html = `<p>до</p><pre><code>${code}</code></pre><p>после</p>`;
    const pages = paginateHtml(html, { linesPerPage: 10, breakOnHeadings: false });
    expect(pages).toHaveLength(3);
    expect(pages[0].html).toContain('до');
    expect(pages[1].html).toContain('line 0');
    expect(pages[1].html).toContain('line 29');
    expect(pages[2].html).toContain('после');
    expect(pages.every((p) => p.html.trim() !== '')).toBe(true);
  });

  it('paginateSections разделяет секции и пропускает пустые', () => {
    const pages = paginateSections([
      { title: 'A', html: '<p>a</p>' },
      { title: 'Пусто', html: '<hr class="md-pagebreak">' },
      { title: 'B', html: '<p>b</p>' },
    ]);
    expect(pages).toHaveLength(2);
    expect(pages[0].html).toContain('a');
    expect(pages[1].html).toContain('b');

    const merged = paginateSections(
      [
        { html: '<p>a</p>' },
        { html: '<p>b</p>' },
      ],
      { breakBetweenSections: false },
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].html).toContain('a');
    expect(merged[0].html).toContain('b');
  });

  it('numberPages выставляет номера и общее количество', () => {
    const pages = numberPages([{ html: '<p>1</p>' }, { html: '<p>2</p>', lines: 5 }]);
    expect(pages.map((p) => p.number)).toEqual([1, 2]);
    expect(pages.map((p) => p.total)).toEqual([2, 2]);
    expect(pages[1].lines).toBe(5);
  });
});

describe('pagination: печатный HTML и колонтитулы', () => {
  it('formatPageNumber', () => {
    expect(formatPageNumber(1, 3)).toBe('1 / 3');
    expect(formatPageNumber(2, 0)).toBe('2');
  });

  it('buildPrintHtml: @page, page-break, шапка и номера на каждой странице', () => {
    const pages = paginateHtml(`<p>a</p>${BREAK}<p>b</p>${BREAK}<p>c</p>`);
    const html = buildPrintHtml(pages, { title: 'Отчёт' });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('@page{size:A4');
    expect(html).toContain('page-break-after:always');
    expect(html).toContain('break-after:page');
    expect(html.match(/class="print-page"/g)).toHaveLength(3);
    expect(html.match(/class="print-page__header-title">Отчёт</g)).toHaveLength(3);
    expect(html).toContain('1 / 3');
    expect(html).toContain('2 / 3');
    expect(html).toContain('3 / 3');
    expect(html.match(/class="print-page__page-num"/g)).toHaveLength(3);
  });

  it('buildPrintHtml: опции колонтитулов и экранирование заголовка', () => {
    const pages = paginateHtml('<p>x</p>');
    const noHeader = buildPrintHtml(pages, { title: '<script>alert(1)</script>', showHeader: false });
    expect(noHeader).not.toContain('<header class="print-page__header">');
    expect(noHeader).toContain('<footer class="print-page__footer">');
    expect(noHeader).toContain('class="print-page__page-num"');
    expect(noHeader).not.toContain('<script>alert(1)</script>');
    expect(noHeader).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const noNums = buildPrintHtml(pages, { title: 'Т', showPageNumbers: false });
    expect(noNums).not.toContain('class="print-page__page-num"');
    expect(noNums).not.toContain('class="print-page__header-num"');

    const headerNums = buildPrintHtml(pages, { title: 'Т', showFooter: false });
    expect(headerNums).not.toContain('<footer class="print-page__footer">');
    expect(headerNums).toContain('class="print-page__header-num"');
    expect(headerNums).toContain('1 / 1');

    const footerText = buildPrintHtml(pages, { title: 'Т', footerText: 'itsnotes' });
    expect(footerText).toContain('print-page__footer-text">itsnotes');
  });

  it('buildPrintHtml: пустой документ остаётся валидным HTML', () => {
    const html = buildPrintHtml([], { title: 'Пусто' });
    expect(html).toContain('<!doctype html>');
    expect(html).not.toContain('class="print-page"');
    expect(html).toContain('@page');
  });
});
