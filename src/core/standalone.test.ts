import { describe, expect, it } from 'vitest';
import {
  addHeadingAnchors,
  exportStandaloneHtml,
  isPageEmpty,
  pagesToStandaloneHtml,
} from './standalone';
import type { Block, Page } from './types';

function mkPage(id: string, title: string, blocks: Block[], extra: Partial<Page> = {}): Page {
  return { id, title, tags: [], blocks, ...extra };
}

const p = (text: string, id = 'b1'): Block => ({ id, type: 'p', text });

describe('standalone: isPageEmpty', () => {
  it('пустые и служебные блоки не считаются содержимым', () => {
    expect(isPageEmpty(mkPage('p1', 'Пусто', []))).toBe(true);
    expect(isPageEmpty(mkPage('p2', 'Пусто', [p('   '), { id: 'd', type: 'divider', text: '' }]))).toBe(true);
    expect(isPageEmpty(mkPage('p3', 'Пусто', [{ id: 'pb', type: 'pagebreak', text: '' }]))).toBe(true);
  });

  it('текст, картинка, код и канвас делают страницу непустой', () => {
    expect(isPageEmpty(mkPage('p1', 'Т', [p('привет')]))).toBe(false);
    expect(
      isPageEmpty(mkPage('p2', 'Т', [{ id: 'i', type: 'image', text: '', src: 'data:image/png;base64,AA' }])),
    ).toBe(false);
    expect(isPageEmpty(mkPage('p3', 'Т', [{ id: 'c', type: 'code', text: 'x = 1' }]))).toBe(false);
    expect(
      isPageEmpty(mkPage('p4', 'Т', [{ id: 'cv', type: 'canvas', text: '', sketchFile: 'sketches/a.json' }])),
    ).toBe(false);
  });
});

describe('standalone: структура и отсутствие внешних зависимостей', () => {
  const pages = [
    mkPage('p1', 'Первая', [p('Текст первой страницы')]),
    mkPage('p2', 'Вторая', [{ id: 'h', type: 'h1', text: 'Заголовок' }, p('Текст второй')]),
  ];

  it('собирает самодостаточный HTML с навигацией, поиском, темой и печатью', () => {
    const html = exportStandaloneHtml(pages, { title: 'Мой сайт' });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain('<title>Мой сайт</title>');
    expect(html).toContain('class="sidebar"');
    expect(html).toContain('class="nav__link" href="#page-1" data-target="page-1"');
    expect(html).toContain('class="nav__link" href="#page-2" data-target="page-2"');
    expect(html).toContain('<article class="page" id="page-1"');
    expect(html).toContain('<article class="page" id="page-2"');
    expect(html).toContain('id="search"');
    expect(html).toContain('id="search-count"');
    expect(html).toContain("addEventListener('input'");
    expect(html).toContain('id="print-btn"');
    expect(html).toContain('window.print()');
    expect(html).toContain('id="theme-btn"');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('Текст первой страницы');
    expect(html).toContain('Текст второй');
    expect(html).toContain('<script>');
  });

  it('не содержит внешних URL, CDN, внешних скриптов и стилей', () => {
    const html = exportStandaloneHtml(pages);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=/i);
    expect(html).not.toContain('@import');
    expect(html).not.toContain('//cdn');
  });

  it('экранирует заголовки и содержимое страниц', () => {
    const evil = mkPage(
      'evil',
      '<script>alert(1)</script> & "x"',
      [p('<img src=x onerror=alert(1)> и <b>тег</b>')],
      { id: 'evil' },
    );
    const html = exportStandaloneHtml([evil]);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<b>тег</b>');
  });

  it('пропускает пустые страницы, а при отсутствии страниц выводит сообщение', () => {
    const withEmpty = [
      mkPage('e', 'Пустая страница', [p('   '), { id: 'pb', type: 'pagebreak', text: '' }]),
      mkPage('c', 'Содержательная', [p('есть текст')]),
    ];
    const html = exportStandaloneHtml(withEmpty);
    expect(html).not.toContain('Пустая страница');
    expect(html.match(/class="nav__link"/g)).toHaveLength(1);
    expect(html.match(/<article class="page"/g)).toHaveLength(1);
    expect(html).toContain('Содержательная');

    const empty = exportStandaloneHtml([mkPage('e', 'Пусто', [p('')])]);
    expect(empty).not.toContain('<article class="page"');
    expect(empty).toContain('Нет страниц с содержимым.');
    expect(empty).toContain('Страниц для экспорта нет');
  });

  it('псевдоним pagesToStandaloneHtml возвращает тот же результат', () => {
    expect(pagesToStandaloneHtml(pages)).toBe(exportStandaloneHtml(pages));
  });
});

describe('standalone: вложенность, порядок и оглавление', () => {
  it('упорядочивает дерево: родитель → потомки, сохраняя порядок соседей', () => {
    const pages = [
      mkPage('child', 'Ребёнок', [p('c')], { fileName: 'child.md', parent: 'root.md' }),
      mkPage('grand', 'Внук', [p('g')], { fileName: 'grand.md', parent: 'child.md' }),
      mkPage('root', 'Корень', [p('r')], { fileName: 'root.md' }),
      mkPage('sib', 'Сосед', [p('s')], { fileName: 'sib.md' }),
    ];
    const html = exportStandaloneHtml(pages);
    const idx = (s: string) => html.indexOf(s);
    expect(idx('data-target="page-1">Корень')).toBeGreaterThan(-1);
    expect(idx('Корень')).toBeLessThan(idx('Ребёнок'));
    expect(idx('Ребёнок')).toBeLessThan(idx('Внук'));
    expect(idx('Внук')).toBeLessThan(idx('Сосед'));
    expect(html).toContain('data-page-depth="0"');
    expect(html).toContain('data-page-depth="1"');
    expect(html).toContain('data-page-depth="2"');
    expect(html).toContain('style="--nav-depth:2"');
  });

  it('цикл в parent не приводит к зацикливанию', () => {
    const a = mkPage('a', 'A', [p('a')], { parent: 'b' });
    const b = mkPage('b', 'B', [p('b')], { parent: 'a' });
    const html = exportStandaloneHtml([a, b]);
    expect(html.match(/<article class="page"/g)).toHaveLength(2);
    expect(html).toContain('A');
    expect(html).toContain('B');
  });

  it('строит оглавление из заголовков и добавляет якоря', () => {
    const page = mkPage('p', 'Статья', [
      { id: 'h1', type: 'h1', text: 'Введение' },
      p('Абзац'),
      { id: 'h2', type: 'h2', text: 'Детали & факты' },
      { id: 'h3', type: 'h3', text: 'Глубже' },
    ]);
    const html = exportStandaloneHtml([page]);
    expect(html).toContain('class="page-toc"');
    expect(html).toContain('Содержание');
    expect(html).toContain('id="page-1-h1"');
    expect(html).toContain('id="page-1-h2"');
    expect(html).toContain('id="page-1-h3"');
    expect(html).toContain('href="#page-1-h1"');
    expect(html).toContain('>Введение</a>');
    expect(html).toContain('>Детали &amp; факты</a>');
    expect(html).toContain('>Глубже</a>');
    expect(html).toContain('page-toc__item--lvl3');
  });

  it('addHeadingAnchors сохраняет существующие id и собирает level/text', () => {
    const res = addHeadingAnchors('<h2 id="own">Раз</h2><h3>Два</h3><h5>Пять</h5>', 'p');
    expect(res.html).toContain('<h2 id="own">Раз</h2>');
    expect(res.html).toContain('<h3 id="p-h1">Два</h3>');
    expect(res.toc).toEqual([
      { level: 2, id: 'own', text: 'Раз' },
      { level: 3, id: 'p-h1', text: 'Два' },
    ]);
  });

  it('переписывает wiki-ссылки на внутренние якоря, неизвестные — в текст', () => {
    const pages = [
      mkPage('a', 'Главная', [p('См. [[Ребёнок]] и [[Нет такой]]')]),
      mkPage('b', 'Ребёнок', [p('Дочерняя')]),
    ];
    const html = exportStandaloneHtml(pages);
    expect(html).toContain('href="#page-2" data-target="page-2"');
    expect(html).toContain('<span class="wikilink wikilink--missing">Нет такой</span>');
  });
});

describe('standalone: опции', () => {
  const pages = [mkPage('p', 'Страница', [p('текст')])];

  it('отключает поиск, оглавление, печать и переключатель темы', () => {
    const html = exportStandaloneHtml(pages, {
      includeSearch: false,
      includeToc: false,
      includePrint: false,
      includeThemeToggle: false,
    });
    expect(html).not.toContain('id="search"');
    expect(html).not.toContain('id="search-empty"');
    expect(html).not.toContain('id="print-btn"');
    expect(html).not.toContain('id="theme-btn"');
    // Оглавления нет, потому что includeToc=false (и заголовков нет).
    expect(html).not.toContain('class="page-toc"');
  });

  it('тема: auto без атрибута, light/dark — с data-theme', () => {
    expect(exportStandaloneHtml(pages)).toContain('<html lang="ru">');
    expect(exportStandaloneHtml(pages, { theme: 'dark' })).toContain(
      '<html lang="ru" data-theme="dark">',
    );
    expect(exportStandaloneHtml(pages, { theme: 'light' })).toContain(
      '<html lang="ru" data-theme="light">',
    );
  });

  it('для единственной страницы заголовок документа по умолчанию — её название', () => {
    const html = exportStandaloneHtml(pages);
    expect(html).toContain('<title>Страница</title>');
  });
});
