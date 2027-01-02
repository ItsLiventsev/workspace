import { bench, describe } from 'vitest';
import { createPage } from './blocks';
import { searchPages } from './search';
import { DEFAULT_SEARCH_UI_STATE, runSearchView } from './searchUi';
import { computeVirtualWindow } from './virtual';

const pages = Array.from({ length: 300 }, (_, i) => {
  const p = createPage(`Заметка ${i}`);
  p.blocks = [
    { id: `b${i}-1`, type: 'p', text: `Обычный текст заметки номер ${i} про производительность и поиск.` },
    { id: `b${i}-2`, type: 'p', text: `Ещё один блок с упоминанием itsnotes и виртуализации списков.` },
  ];
  return p;
});
const bigPages = Array.from({ length: 2000 }, (_, i) => pages[i % pages.length]);
const rows = Array.from({ length: 5000 }, (_, i) => ({ id: i, title: `Строка ${i}` }));

describe('performance benchmarks (itsnotes)', () => {
  bench('searchPages: 300 страниц, запрос «производительность»', () => {
    searchPages(pages, 'производительность');
  });

  bench('runSearchView: 300 страниц, простой запрос', () => {
    runSearchView(pages, 'поиск', DEFAULT_SEARCH_UI_STATE);
  });

  bench('computeVirtualWindow: 5000 строк, прокрутка', () => {
    computeVirtualWindow({ count: rows.length, rowHeight: 38, viewportHeight: 640, scrollTop: 50000 });
  });

  bench('virtual window slice: 2000 страниц', () => {
    const w = computeVirtualWindow({ count: bigPages.length, rowHeight: 44, viewportHeight: 800, scrollTop: 20000 });
    bigPages.slice(w.start, w.end);
  });
});
