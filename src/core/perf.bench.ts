import { bench, describe } from 'vitest';
import { createPage } from './blocks';
import { parseMarkdown } from './md';
import { renderPageHtml } from './render';
import { searchPages } from './search';
import { DEFAULT_SEARCH_UI_STATE, runSearchView } from './searchUi';
import { computeVirtualWindow } from './virtual';

function makePage(i: number) {
  const p = createPage(`Заметка ${i}`);
  p.blocks = [
    { id: `b${i}-1`, type: 'p', text: `Обычный текст заметки номер ${i} про производительность и поиск.` },
    { id: `b${i}-2`, type: 'p', text: `Ещё один блок с упоминанием itsnotes и виртуализации списков.` },
  ];
  return p;
}
const pages = Array.from({ length: 300 }, (_, i) => makePage(i));
const bigPages = Array.from({ length: 2000 }, (_, i) => pages[i % pages.length]);
const hugePages = Array.from({ length: 12000 }, (_, i) => makePage(i));
const rows = Array.from({ length: 5000 }, (_, i) => ({ id: i, title: `Строка ${i}` }));

const markdown = Array.from({ length: 120 }, (_, i) =>
  `## Раздел ${i}\n\nАбзац с **жирным**, *курсивом* и [ссылкой](https://example.com/${i}).\n\n- пункт 1\n- пункт 2\n- пункт 3\n\n\`\`\`js\nconst x${i} = ${i};\n\`\`\``,
).join('\n\n');
const renderPage = createPage('Большая страница');
renderPage.blocks = parseMarkdown(markdown);

describe('performance benchmarks (itsnotes)', () => {
  bench('searchPages: 300 страниц, запрос «производительность»', () => {
    searchPages(pages, 'производительность');
  });
  bench('runSearchView: 300 страниц, простой запрос', () => {
    runSearchView(pages, 'поиск', DEFAULT_SEARCH_UI_STATE);
  });
  bench('searchPages: 12000 страниц (10k+)', () => {
    searchPages(hugePages, 'виртуализация');
  });
  bench('runSearchView: 12000 страниц (10k+)', () => {
    runSearchView(hugePages, 'производительность', DEFAULT_SEARCH_UI_STATE);
  });
  bench('parseMarkdown: 120 разделов', () => {
    parseMarkdown(markdown);
  });
  bench('renderPageHtml: 120 разделов markdown', () => {
    renderPageHtml(renderPage, { pages: [renderPage] });
  });
  bench('computeVirtualWindow: 5000 строк, прокрутка', () => {
    computeVirtualWindow({ count: rows.length, rowHeight: 38, viewportHeight: 640, scrollTop: 50000 });
  });
  bench('virtual window slice: 2000 страниц', () => {
    const w = computeVirtualWindow({ count: bigPages.length, rowHeight: 44, viewportHeight: 800, scrollTop: 20000 });
    bigPages.slice(w.start, w.end);
  });
});
