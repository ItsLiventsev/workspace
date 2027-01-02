import { describe, expect, it } from 'vitest';
import {
  buildEpub,
  collectPageSection,
  exportHtmlDocument,
  exportMarkdownArchive,
  exportStats,
  exportVaultJson,
  filterPagesByTag,
  filterPagesByTags,
  renderPageFragment,
  selectPages,
  slicePageSection,
  vaultJsonObject,
} from './exporters';
import { pageToHtml } from './export';
import { renderPageHtml } from './render';
import type { Block, Page } from './types';

function blk(type: Block['type'], text: string, extra: Partial<Block> = {}): Block {
  return { id: `b-${type}-${text.slice(0, 6)}`, type, text, ...extra };
}

function page(extra: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    title: 'Заметка',
    tags: [],
    blocks: [blk('p', 'Текст')],
    ...extra,
  };
}

const pages: Page[] = [
  page({
    id: 'root',
    title: 'Корень',
    tags: ['работа'],
    blocks: [
      blk('h1', 'Введение'),
      blk('p', 'Вводный текст'),
      blk('h2', 'Детали'),
      blk('p', 'Подробности'),
      blk('h2', 'Итоги'),
      blk('p', 'Вывод'),
    ],
  }),
  page({ id: 'child', title: 'Ребёнок', parent: 'root', tags: ['работа', 'важное'] }),
  page({ id: 'grand', title: 'Внук', parent: 'child', tags: ['дом'] }),
  page({ id: 'other', title: 'Другая', tags: ['DOM'], blocks: [blk('p', 'Другой текст')] }),
];

describe('exporters: выборка и разделы', () => {
  it('slicePageSection вырезает раздел до следующего заголовка того же/высшего уровня', () => {
    const intro = slicePageSection(pages[0]!, 'Введение');
    expect(intro?.title).toBe('Введение');
    // h1 — верхний уровень: в раздел входят и вложенные h2-части.
    expect(intro?.blocks.map((b) => b.text)).toEqual([
      'Вводный текст',
      'Детали',
      'Подробности',
      'Итоги',
      'Вывод',
    ]);

    const details = slicePageSection(pages[0]!, '## детали ');
    expect(details?.title).toBe('Детали');
    expect(details?.blocks.map((b) => b.text)).toEqual(['Подробности']);

    expect(slicePageSection(pages[0]!, 'Нет такого')).toBeNull();
    expect(slicePageSection(pages[0]!, '   ')).toBeNull();
  });

  it('slicePageSection не мутирует исходную страницу', () => {
    const before = pages[0]!.blocks.length;
    slicePageSection(pages[0]!, 'Итоги');
    expect(pages[0]!.blocks.length).toBe(before);
  });

  it('фильтры по тегу регистронезависимы и понимают #', () => {
    expect(filterPagesByTag(pages, '#РАБОТА').map((p) => p.id)).toEqual(['root', 'child']);
    expect(filterPagesByTag(pages, 'dom').map((p) => p.id)).toEqual(['other']);
    expect(filterPagesByTag(pages, '')).toHaveLength(4);
    expect(filterPagesByTags(pages, ['важное', 'дом']).map((p) => p.id)).toEqual(['child', 'grand']);
    expect(filterPagesByTags(pages, [])).toHaveLength(4);
  });

  it('collectPageSection собирает страницу с потомками и без', () => {
    expect(collectPageSection(pages, 'root').map((p) => p.id)).toEqual(['root', 'child', 'grand']);
    expect(collectPageSection(pages, 'root', false).map((p) => p.id)).toEqual(['root']);
    expect(collectPageSection(pages, 'нет')).toEqual([]);
  });

  it('selectPages комбинирует раздел, теги и заголовок', () => {
    expect(selectPages(pages, { pageId: 'root' }).map((p) => p.id)).toEqual(['root', 'child', 'grand']);
    expect(selectPages(pages, { pageId: 'root', tags: ['важное'] }).map((p) => p.id)).toEqual(['child']);
    const section = selectPages(pages, { pageId: 'root', includeDescendants: false, sectionHeading: 'Итоги' });
    expect(section).toHaveLength(1);
    expect(section[0]?.title).toBe('Итоги');
    expect(selectPages(pages)).toHaveLength(4);
    expect(selectPages(pages, { pageId: 'missing' })).toEqual([]);
  });
});

describe('exporters: Markdown-архив', () => {
  it('экспортирует файлы с уникальными именами и frontmatter', () => {
    const files = exportMarkdownArchive([page({ title: 'Одно' }), page({ title: 'Одно' })]);
    expect(files.map((f) => f.path)).toEqual(['Одно.md', 'Одно 2.md']);
    expect(files[0]?.mime).toBe('text/markdown;charset=utf-8');
    expect(files[0]?.content).toContain('title: "Одно"');
    expect(files[0]?.content).toContain('Текст');
  });

  it('поддерживает подпапку, index.md и выборку по тегу', () => {
    const files = exportMarkdownArchive(pages, {
      folder: 'notes',
      selection: { tags: ['работа'] },
      includeIndex: true,
    });
    expect(files.map((f) => f.path)).toEqual(['notes/index.md', 'notes/Корень.md', 'notes/Ребёнок.md']);
    expect(files[0]?.content).toContain('- [Корень](Корень.md)');
    expect(files[0]?.content).toContain('- [Ребёнок](Ребёнок.md)');
    expect(files.some((f) => f.path.includes('Внук'))).toBe(false);
  });
});

describe('exporters: JSON-дамп', () => {
  it('vaultJsonObject и exportVaultJson детерминированы', () => {
    const obj = vaultJsonObject(pages, { selection: { tags: ['дом'] } });
    expect(obj.format).toBe('itsnotes-vault');
    expect(obj.version).toBe(1);
    expect(obj.exportedAt).toBeUndefined();
    expect((obj.pages as Page[]).map((p) => p.id)).toEqual(['grand']);

    const json1 = exportVaultJson(pages);
    const json2 = exportVaultJson(pages);
    expect(json1).toBe(json2);
    const parsed = JSON.parse(json1) as { format: string; pages: Page[] };
    expect(parsed.pages).toHaveLength(4);
    expect(json1).toContain('\n  "pages": [');

    const withDate = exportVaultJson(pages, { exportedAt: '2024-05-01T00:00:00.000Z', pretty: false });
    expect(withDate.endsWith('\n')).toBe(true);
    expect(withDate.split('\n')).toHaveLength(2);
    expect(JSON.parse(withDate).exportedAt).toBe('2024-05-01T00:00:00.000Z');
  });
});

describe('exporters: канонический фрагмент страницы', () => {
  it('rich-режим совпадает с renderPageHtml и попадает в документ/EPUB', () => {
    const target = page({ id: 'frag', title: 'Фрагмент', blocks: [blk('p', 'Текст фрагмента')] });
    expect(renderPageFragment(target, { pages: [target] })).toBe(
      renderPageHtml(target, { pages: [target] }),
    );
    expect(exportHtmlDocument([target])).toContain('Текст фрагмента');
    expect(buildEpub([target]).chapters[0]?.xhtml).toContain('Текст фрагмента');
  });

  it('print-режим делегируется из pageToHtml без изменения результата', () => {
    const target = page({
      id: 'print',
      title: 'Печать',
      blocks: [blk('p', 'Абзац'), blk('code', 'const a = 1;', { language: 'js' })],
    });
    expect(pageToHtml(target)).toBe(renderPageFragment(target, { mode: 'print' }));
    expect(pageToHtml(target)).toContain('<h1>Печать</h1>');
  });
});

describe('exporters: HTML-документ', () => {
  it('собирает автономный документ с оглавлением и экранированием', () => {
    const html = exportHtmlDocument(
      [page({ title: 'Заголовок <script>', blocks: [blk('p', 'Текст & <b>')] }), pages[0]!],
      { title: 'Экспорт <тест>' },
    );
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain('<title>Экспорт &lt;тест&gt;</title>');
    expect(html).toContain('class="export-toc"');
    expect(html).toContain('Заголовок &lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('Текст &amp; &lt;b&gt;');
    expect(html.match(/class="export-page"/g)).toHaveLength(2);
    expect(html).toContain('@media print');
    expect(html).toContain('page-break-after: always');
  });

  it('одна страница без оглавления по умолчанию; includeToc=true включает', () => {
    const one = exportHtmlDocument([page({ title: 'Одиночная' })]);
    expect(one).toContain('<title>Одиночная</title>');
    expect(one).not.toContain('class="export-toc"');
    const forced = exportHtmlDocument([page({ title: 'Одиночная' })], { includeToc: true });
    expect(forced).toContain('class="export-toc"');
  });

  it('уважает выборку и языковой параметр', () => {
    const html = exportHtmlDocument(pages, { selection: { tags: ['дом'] }, lang: 'en' });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Внук');
    expect(html).not.toContain('Корень');
  });
});

describe('exporters: EPUB-структура', () => {
  const epub = buildEpub(pages, {
    title: 'Книга <тест>',
    author: 'Автор & Ко',
    language: 'ru',
    modified: '2024-05-01T00:00:00Z',
  });

  it('формирует главы и файлы книги, mimetype идёт первым', () => {
    expect(epub.files[0]).toEqual({
      path: 'mimetype',
      content: 'application/epub+zip',
      mime: 'application/epub+zip',
    });
    expect(epub.files.map((f) => f.path)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'OEBPS/content.opf',
      'OEBPS/nav.xhtml',
      'OEBPS/toc.ncx',
      'OEBPS/style.css',
      'OEBPS/text/chapter-1.xhtml',
      'OEBPS/text/chapter-2.xhtml',
      'OEBPS/text/chapter-3.xhtml',
      'OEBPS/text/chapter-4.xhtml',
    ]);
    expect(epub.chapters).toHaveLength(4);
    expect(epub.chapters[0]?.href).toBe('text/chapter-1.xhtml');
  });

  it('container.xml, OPF, nav и NCX ссылаются на главы и экранируют метаданные', () => {
    expect(epub.containerXml).toContain('full-path="OEBPS/content.opf"');
    expect(epub.opf).toContain('<dc:title>Книга &lt;тест&gt;</dc:title>');
    expect(epub.opf).toContain('<dc:creator>Автор &amp; Ко</dc:creator>');
    expect(epub.opf).toContain('<dc:language>ru</dc:language>');
    expect(epub.opf).toContain('<meta property="dcterms:modified">2024-05-01T00:00:00Z</meta>');
    expect(epub.opf).toContain('<item id="chapter-1" href="text/chapter-1.xhtml" media-type="application/xhtml+xml"/>');
    expect(epub.opf).toContain('<itemref idref="chapter-4"/>');
    expect(epub.opf).toContain('properties="nav"');
    expect(epub.navXhtml).toContain('<a href="text/chapter-2.xhtml">Ребёнок</a>');
    expect(epub.ncx).toContain('<content src="text/chapter-1.xhtml"/>');
    expect(epub.identifier).toContain('urn:uuid:itsnotes-');
  });

  it('XHTML-главы корректны и void-теги самозакрыты', () => {
    const withMedia = buildEpub([
      page({
        title: 'Медиа',
        blocks: [
          blk('p', 'Текст'),
          blk('image', '', { src: 'https://example.com/a.png', caption: 'Рис' }),
          blk('divider', ''),
        ],
      }),
    ]);
    const chapter = withMedia.chapters[0]!.xhtml;
    expect(chapter.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
    expect(chapter).toContain('xmlns="http://www.w3.org/1999/xhtml"');
    expect(chapter).toContain('<title>Медиа</title>');
    expect(chapter).toContain('href="../style.css"');
    expect(chapter).not.toMatch(/<img[^>]*[^/]>/);
    expect(chapter).toContain('<img');
    expect(chapter).toContain('/>');
  });

  it('идентификатор и modified детерминированы по умолчанию', () => {
    const a = buildEpub(pages.slice(0, 2));
    const b = buildEpub(pages.slice(0, 2));
    expect(a.identifier).toBe(b.identifier);
    expect(a.modified).toBe('1970-01-01T00:00:00Z');
    expect(a.opf).toBe(b.opf);
  });

  it('выборка по тегу ограничивает главы', () => {
    const onlyHome = buildEpub(pages, { selection: { tags: ['дом'] } });
    expect(onlyHome.chapters).toHaveLength(1);
    expect(onlyHome.chapters[0]?.title).toBe('Внук');
  });
});

describe('exporters: статистика', () => {
  it('exportStats считает файлы и байты UTF-8', () => {
    const stats = exportStats([
      { path: 'a.txt', content: 'abc' },
      { path: 'b.txt', content: 'я' },
    ]);
    expect(stats.files).toBe(2);
    expect(stats.bytes).toBe(3 + 2); // «я» в UTF-8 — 2 байта
    expect(exportStats([])).toEqual({ files: 0, bytes: 0 });
  });
});
