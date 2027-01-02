import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  buildPublishSite,
  isPrivatePage,
  renderPublishedPage,
  slugify,
  type PublishFile,
  type PublishOptions,
} from './publish';

function makePage(over: Partial<Page> & { id: string; title: string }): Page {
  return {
    tags: [],
    blocks: [{ id: `${over.id}-b1`, type: 'p', text: 'Текст заметки.' }],
    ...over,
  };
}

function fileByPath(files: PublishFile[], path: string): string {
  const f = files.find((x) => x.path === path);
  if (!f) throw new Error(`Файл ${path} не найден среди: ${files.map((x) => x.path).join(', ')}`);
  return f.content;
}

describe('slugify', () => {
  it('транслитерирует кириллицу и чистит лишние символы', () => {
    expect(slugify('Привет, мир!')).toBe('privet-mir');
    expect(slugify('Ёжик в тумане')).toBe('ezhik-v-tumane');
    expect(slugify('Чек-лист №1')).toBe('chek-list-1');
    expect(slugify('  Hello, World!  ')).toBe('hello-world');
    expect(slugify('Целевая страница')).toBe('celevaya-stranica');
  });

  it('возвращает безопасный fallback для пустых и нелатинских имён', () => {
    expect(slugify('')).toBe('page');
    expect(slugify('!!!')).toBe('page');
    expect(slugify('', 'Заметка')).toBe('zametka');
    expect(slugify('日本語')).toBe('page');
    expect(slugify('', '!!!')).toBe('page');
  });

  it('обрезает длинный заголовок до 60 символов без дефиса на конце', () => {
    const s = slugify('Очень длинный заголовок '.repeat(10));
    expect(s.length).toBeLessThanOrEqual(60);
    expect(s.endsWith('-')).toBe(false);
    expect(/^[a-z0-9-]+$/.test(s)).toBe(true);
  });

  it('не оставляет двойных и краевых дефисов', () => {
    expect(slugify('a---b')).toBe('a-b');
    expect(slugify('--start--')).toBe('start');
  });
});

describe('buildPublishSite: пустой ввод и структура файлов', () => {
  it('пустой список страниц даёт index.html и manifest.json с предупреждением', () => {
    const res = buildPublishSite([]);
    expect(res.files.map((f) => f.path)).toEqual(['index.html', 'manifest.json']);
    expect(res.manifest.pageCount).toBe(0);
    expect(res.manifest.pages).toEqual([]);
    expect(res.warnings.some((w) => w.includes('Нет страниц'))).toBe(true);
    const index = fileByPath(res.files, 'index.html');
    expect(index).toContain('Опубликованных страниц пока нет');
    expect(index).toContain('<meta name="generator" content="Multitool">');
    expect(JSON.parse(fileByPath(res.files, 'manifest.json'))).toEqual(res.manifest);
  });

  it('некорректный ввод (undefined) не бросает исключение', () => {
    const res = buildPublishSite(undefined as unknown as Page[]);
    expect(res.manifest.pageCount).toBe(0);
    expect(res.files.map((f) => f.path)).toEqual(['index.html', 'manifest.json']);
  });

  it('порядок файлов детерминирован: index.html, страницы, manifest.json', () => {
    const res = buildPublishSite([
      makePage({ id: '2', title: 'Бета' }),
      makePage({ id: '1', title: 'Альфа' }),
    ]);
    expect(res.files.map((f) => f.path)).toEqual([
      'index.html',
      'alfa.html',
      'beta.html',
      'manifest.json',
    ]);
  });
});

describe('buildPublishSite: рендер страницы', () => {
  const page = makePage({
    id: 'p1',
    title: 'Моя заметка',
    tags: ['работа', 'заметки'],
    created: '2026-03-01T12:00:00Z',
    edited: '2026-03-02T09:30:00Z',
    blocks: [
      { id: '1', type: 'h1', text: 'Введение' },
      { id: '2', type: 'p', text: 'Первый абзац с **жирным** и `кодом`.' },
      { id: '3', type: 'h2', text: 'Детали' },
      { id: '4', type: 'bullets', text: 'Пункт раз' },
      { id: '5', type: 'bullets', text: 'Вложенный', indent: 1 },
      { id: '6', type: 'ordered', text: 'Шаг один' },
      { id: '7', type: 'todo', text: 'Сделать', checked: true },
      { id: '8', type: 'quote', text: 'Цитата' },
      { id: '9', type: 'code', text: 'const a = 1 < 2;\nconsole.log(a);', language: 'js' },
      { id: '10', type: 'callout', text: 'Важно знать', caption: 'warning' },
      { id: '11', type: 'table', text: '| Имя | Баллы |\n| --- | ---: |\n| Аня | 10 |' },
      { id: '12', type: 'divider', text: '' },
      { id: '13', type: 'image', text: '', src: 'https://cdn.example/pic.png', caption: 'Схема' },
    ],
  });
  const res = buildPublishSite([page], { title: 'Мой сайт' });
  const html = fileByPath(res.files, 'moya-zametka.html');

  it('содержит заголовок, дату, теги, генератор и оглавление', () => {
    expect(html).toContain('<h1 class="page-title">Моя заметка</h1>');
    expect(html).toContain('<time datetime="2026-03-01T12:00:00Z">2026-03-01</time>');
    expect(html).toContain('#работа');
    expect(html).toContain('#заметки');
    expect(html).toContain('<meta name="generator" content="Multitool">');
    expect(html).toContain('class="toc"');
    expect(html).toContain('href="#sec-1"');
    expect(html).toContain('href="#sec-2"');
    expect(html).toContain('<h2 id="sec-1">Введение</h2>');
    expect(html).toContain('<h3 id="sec-2">Детали</h3>');
    expect(html).toContain('<title>Моя заметка — Мой сайт</title>');
  });

  it('рендерит блоки: списки, todo, цитату, код, callout, таблицу, разделитель, изображение', () => {
    expect(html).toContain('<strong>жирным</strong>');
    expect(html).toContain('<code>кодом</code>');
    expect(html).toContain('<ul class="list">');
    expect(html).toContain('<li class="todo-item"><input type="checkbox" disabled checked>');
    expect(html).toContain('<blockquote><p>Цитата</p></blockquote>');
    expect(html).toContain('data-lang="js"');
    expect(html).toContain('const a = 1 &lt; 2;');
    expect(html).toContain('class="callout callout--warning"');
    expect(html).toContain('<table>');
    expect(html).toContain('<th style="text-align:right">Баллы</th>');
    expect(html).toContain('<hr>');
    expect(html).toContain('src="https://cdn.example/pic.png"');
    expect(html).toContain('<figcaption>Схема</figcaption>');
    // вложенный список действительно вложен
    expect(html).toMatch(/Пункт раз<ul>[\s\S]*?Вложенный[\s\S]*?<\/ul><\/li>/);
  });

  it('не содержит внешних ресурсов и скриптов', () => {
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<link');
    expect(html).not.toContain('cdn.jsdelivr');
    expect(html).not.toContain('https://fonts.');
  });

  it('includeToc: false убирает оглавление', () => {
    const noToc = buildPublishSite([page], { title: 'Мой сайт', includeToc: false });
    expect(fileByPath(noToc.files, 'moya-zametka.html')).not.toContain('class="toc"');
  });
});

describe('buildPublishSite: XSS и экранирование', () => {
  it('экранирует HTML и script из контента', () => {
    const page = makePage({
      id: 'x1',
      title: 'Заголовок <script>alert("t")</script>',
      tags: ['<b>tag</b>'],
      blocks: [
        {
          id: '1',
          type: 'p',
          text: '<script>alert("xss")</script> <img src=x onerror=alert(1)> & "кавычки"',
        },
        { id: '2', type: 'h1', text: 'Заголовок <svg onload=alert(1)>' },
        { id: '3', type: 'link', text: 'Опасная', src: 'javascript:alert(1)' },
        { id: '4', type: 'image', text: '', src: 'data:text/html;base64,PHNjcmlwdD4=', caption: '<i>alt</i>' },
        { id: '5', type: 'code', text: '</code></pre><script>alert(2)</script>' },
      ],
    });
    const res = buildPublishSite([page], { title: 'Сайт <script>' });
    const pagePath = res.files.find((f) => f.path !== 'index.html' && f.path !== 'manifest.json')?.path;
    expect(pagePath).toBeTruthy();
    const html = fileByPath(res.files, pagePath as string);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img src=x onerror');
    expect(html).not.toContain('<svg onload');
    expect(html).not.toContain('javascript:alert');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;/code&gt;&lt;/pre&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).toContain('&lt;i&gt;alt&lt;/i&gt;');
    // предупреждения об опасных ссылках и изображении
    expect(res.warnings.some((w) => w.includes('Небезопасная ссылка'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('Изображение пропущено'))).toBe(true);
    // index экранирует заголовок сайта и страницы
    const index = fileByPath(res.files, 'index.html');
    expect(index).not.toContain('Сайт <script>');
    expect(index).toContain('Сайт &lt;script&gt;');
    expect(index).toContain('&lt;b&gt;tag&lt;/b&gt;');
  });

  it('не пропускает script-атрибуты и сырые теги в тексте ссылок и таблиц', () => {
    const page = makePage({
      id: 'x2',
      title: 'Безопасность',
      blocks: [
        { id: '1', type: 'p', text: '[клик](javascript:alert(1)) и [ещё](data:text/html,x)' },
        { id: '2', type: 'table', text: '| A | B |\n| --- | --- |\n| <script>1</script> | ok |' },
      ],
    });
    const res = buildPublishSite([page]);
    const html = fileByPath(res.files, 'bezopasnost.html');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('&lt;script&gt;1&lt;/script&gt;');
    expect(html).toContain('клик');
  });
});

describe('buildPublishSite: внутренние и внешние ссылки', () => {
  const target = makePage({
    id: 'a',
    title: 'Целевая страница',
    blocks: [{ id: 't1', type: 'p', text: 'Цель.' }],
  });
  const source = makePage({
    id: 'b',
    title: 'Источник',
    blocks: [
      {
        id: 's1',
        type: 'p',
        text: 'См. [целевую](Целевая страница) и [[Целевая страница|вот эту]].',
      },
      { id: 's2', type: 'link', text: 'Карточка', src: 'a' },
      {
        id: 's3',
        type: 'p',
        text: 'Внешняя [ссылка](https://example.org/x?a=1&b=2) и [почта](mailto:me@example.org).',
      },
      { id: 's4', type: 'p', text: 'Битая [ссылка](Несуществующая страница).' },
    ],
  });
  const res = buildPublishSite([target, source]);
  const html = fileByPath(res.files, 'istochnik.html');

  it('разрешает ссылки по заголовку, id, slug и wiki-разметке в <slug>.html', () => {
    expect(slugify(target.title)).toBe('celevaya-stranica');
    const matches = html.match(/href="celevaya-stranica\.html"/g) ?? [];
    // markdown-ссылка + wiki-ссылка + link-блок
    expect(matches.length).toBe(3);
    expect(html).toContain('>целевую</a>');
    expect(html).toContain('>вот эту</a>');
    expect(html).toContain('>Карточка</a>');
  });

  it('оформляет внешние ссылки с target="_blank" и rel="noopener noreferrer"', () => {
    expect(html).toContain(
      '<a href="https://example.org/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">ссылка</a>',
    );
    expect(html).toContain('<a href="mailto:me@example.org">почта</a>');
  });

  it('несуществующая страница превращается в текст с предупреждением', () => {
    expect(html).toContain('<p>Битая ссылка.</p>');
    expect(html).not.toContain('Несуществующая страница.html');
    expect(res.warnings.some((w) => w.includes('Не найдена страница для ссылки'))).toBe(true);
  });

  it('manifest содержит slug, title, tags, hash, links и internal', () => {
    // порядок детерминирован по заголовку: «Источник» (и) раньше «Целевая страница» (ц)
    expect(res.manifest.pages.map((p) => p.slug)).toEqual(['istochnik', 'celevaya-stranica']);
    const entry = res.manifest.pages.find((p) => p.slug === 'istochnik');
    expect(entry).toBeTruthy();
    expect(entry?.title).toBe('Источник');
    expect(entry?.file).toBe('istochnik.html');
    expect(entry?.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(entry?.internal).toContain('celevaya-stranica');
    expect(entry?.links).toContain('celevaya-stranica.html');
    expect(entry?.links).toContain('https://example.org/x?a=1&b=2');
    expect(entry?.links).toContain('mailto:me@example.org');
  });

  it('renderPublishedPage напрямую разрешает ссылки по published и умеет отключать оглавление', () => {
    const html2 = renderPublishedPage(source, {
      slug: 'istochnik',
      siteTitle: 'Сайт',
      published: [{ id: target.id, slug: 'celevaya-stranica', title: target.title }],
      includeToc: false,
    });
    expect(html2).toContain('href="celevaya-stranica.html"');
    expect(html2).not.toContain('class="toc"');
    expect(html2).toContain('<meta name="generator" content="Multitool">');
  });
});

describe('buildPublishSite: отбор страниц и приватность', () => {
  const pages: Page[] = [
    makePage({ id: '1', title: 'Публичная', tags: ['работа'] }),
    makePage({ id: '2', title: 'Секретная', tags: ['private'] }),
    makePage({ id: '3', title: 'Без публикации', tags: ['no-publish'] }),
    makePage({ id: '4', title: 'Черновик', tags: ['draft'] }),
    makePage({ id: '5', title: 'Русский черновик', tags: ['черновик'] }),
    makePage({ id: '6', title: 'Скрытая свойством', properties: { publish: 'false' } }),
    makePage({ id: '7', title: 'Приватная свойством', properties: { private: 'true' } }),
    makePage({ id: '8', title: 'Личная', tags: ['работа', 'личное'] }),
  ];

  it('исключает приватные и черновые страницы с предупреждениями', () => {
    const res = buildPublishSite(pages);
    expect(res.manifest.pages.map((p) => p.title)).toEqual(['Публичная']);
    expect(res.files.map((f) => f.path)).toEqual(['index.html', 'publichnaya.html', 'manifest.json']);
    const privateWarnings = res.warnings.filter((w) => w.includes('исключена'));
    expect(privateWarnings.length).toBe(7);
    expect(isPrivatePage(pages[1] as Page)).toBe(true);
    expect(isPrivatePage(pages[0] as Page)).toBe(false);
  });

  it('includePrivate: true публикует приватные страницы', () => {
    const res = buildPublishSite([pages[1] as Page], { includePrivate: true });
    expect(res.manifest.pageCount).toBe(1);
    expect(res.manifest.pages[0]?.title).toBe('Секретная');
  });

  it('includePages выбирает только указанные страницы и ругается на ненайденные', () => {
    const res = buildPublishSite(pages, { includePages: ['1', 'Публичная', 'missing-id'] });
    expect(res.manifest.pages.map((p) => p.title)).toEqual(['Публичная']);
    expect(res.warnings.some((w) => w.includes('missing-id'))).toBe(true);
  });

  it('приватная страница не публикуется даже при явном includePages без includePrivate', () => {
    const res = buildPublishSite(pages, { includePages: ['2'] });
    expect(res.manifest.pageCount).toBe(0);
    expect(res.warnings.some((w) => w.includes('исключена'))).toBe(true);
    const forced = buildPublishSite(pages, { includePages: ['2'], includePrivate: true });
    expect(forced.manifest.pages[0]?.title).toBe('Секретная');
  });

  it('фильтры по тегам: tags включает, excludeTags исключает', () => {
    const onlyWork = buildPublishSite(pages, { tags: ['#Работа'] });
    expect(onlyWork.manifest.pages.map((p) => p.title)).toEqual(['Публичная']);
    const withoutWork = buildPublishSite([pages[0] as Page, makePage({ id: '9', title: 'Другая', tags: ['дом'] })], {
      excludeTags: ['работа'],
    });
    expect(withoutWork.manifest.pages.map((p) => p.title)).toEqual(['Другая']);
  });

  it('дубли id пропускаются с предупреждением', () => {
    const res = buildPublishSite([
      makePage({ id: 'dup', title: 'Первая' }),
      makePage({ id: 'dup', title: 'Вторая' }),
    ]);
    expect(res.manifest.pageCount).toBe(1);
    expect(res.warnings.some((w) => w.includes('повторяющимся id'))).toBe(true);
  });

  it('maxPages ограничивает число страниц', () => {
    const many = Array.from({ length: 5 }, (_, i) => makePage({ id: `p${i}`, title: `Страница ${i + 1}` }));
    const res = buildPublishSite(many, { maxPages: 2 });
    expect(res.manifest.pageCount).toBe(2);
    expect(res.warnings.some((w) => w.includes('ограничено'))).toBe(true);
  });
});

describe('buildPublishSite: уникальность slug и коллизии', () => {
  it('дубли заголовков получают суффиксы -2, -3 и предупреждение', () => {
    const res = buildPublishSite([
      makePage({ id: 'a', title: 'Заметка' }),
      makePage({ id: 'b', title: 'Заметка' }),
      makePage({ id: 'c', title: 'Заметка' }),
    ]);
    expect(res.manifest.pages.map((p) => p.slug)).toEqual(['zametka', 'zametka-2', 'zametka-3']);
    expect(res.files.map((f) => f.path)).toEqual([
      'index.html',
      'zametka.html',
      'zametka-2.html',
      'zametka-3.html',
      'manifest.json',
    ]);
    expect(res.warnings.filter((w) => w.includes('уже занят')).length).toBe(2);
  });

  it('страница с заголовком index не перезаписывает index.html', () => {
    const res = buildPublishSite([makePage({ id: 'i', title: 'index' })]);
    expect(res.files.map((f) => f.path)).toEqual(['index.html', 'index-2.html', 'manifest.json']);
    expect(res.warnings.some((w) => w.includes('уже занят'))).toBe(true);
  });

  it('пустые и нелатинские заголовки получают безопасные slug и не конфликтуют', () => {
    const res = buildPublishSite([
      makePage({ id: 'e1', title: '!!!' }),
      makePage({ id: 'e2', title: '???' }),
      makePage({ id: 'e3', title: '日本語' }),
    ]);
    expect(res.manifest.pages.map((p) => p.slug)).toEqual(['page', 'page-2', 'page-3']);
  });
});

describe('buildPublishSite: детерминизм, манифест, index.html', () => {
  const pages: Page[] = [
    makePage({
      id: '2',
      title: 'Вторая заметка',
      tags: ['дом'],
      created: '2026-02-01T00:00:00Z',
      blocks: [
        { id: 'b2', type: 'p', text: 'Про дела домашние и [первую](Первая заметка).' },
        { id: 'h2', type: 'h2', text: 'Итоги' },
      ],
    }),
    makePage({
      id: '1',
      title: 'Первая заметка',
      tags: ['работа'],
      blocks: [
        { id: 'b1', type: 'p', text: 'Начало истории.' },
        { id: 'h1', type: 'h3', text: 'Подробности' },
      ],
    }),
  ];

  it('одинаковый результат при разном порядке входа', () => {
    const a = buildPublishSite(pages, { title: 'Заметки', now: '2027-05-05T10:00:00Z' });
    const b = buildPublishSite([...pages].reverse(), { title: 'Заметки', now: '2027-05-05T10:00:00Z' });
    expect(a.files).toEqual(b.files);
    expect(a.manifest).toEqual(b.manifest);
    expect(a.warnings).toEqual(b.warnings);
    expect(a.manifest.generatedAt).toBe('2027-05-05T10:00:00Z');
    expect(a.manifest.title).toBe('Заметки');
    expect(a.manifest.generator).toBe('Multitool');
    expect(a.manifest.version).toBe(1);
  });

  it('без now в манифесте нет generatedAt, хэши стабильны', () => {
    const a = buildPublishSite(pages);
    const b = buildPublishSite(pages);
    expect(a.manifest.generatedAt).toBeUndefined();
    expect(a.manifest).toEqual(b.manifest);
    for (const p of a.manifest.pages) {
      expect(p.hash).toMatch(/^[0-9a-f]{8}$/);
      expect(p.file).toBe(`${p.slug}.html`);
    }
  });

  it('index.html содержит список страниц, поиск и не использует внешние CDN', () => {
    const res = buildPublishSite(pages, { title: 'Мои заметки' });
    const index = fileByPath(res.files, 'index.html');
    expect(index).toContain('<title>Мои заметки</title>');
    expect(index).toContain('href="pervaya-zametka.html"');
    expect(index).toContain('href="vtoraya-zametka.html"');
    expect(index).toContain('data-search=');
    expect(index).toContain('первая заметка');
    expect(index).toContain('работа');
    expect(index).toContain('id="search"');
    expect(index).toContain('addEventListener');
    // никаких внешних ресурсов
    expect(index).not.toMatch(/<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
    expect(index).not.toContain('cdn.');
    expect(index).not.toContain('googleapis');
    expect(index).not.toContain('unpkg');
    // список страниц в детерминированном порядке (по заголовку):
    // «Вторая заметка» (в) идёт раньше «Первой заметки» (п)
    const vtoraya = index.indexOf('vtoraya-zametka.html');
    const pervaya = index.indexOf('pervaya-zametka.html');
    expect(vtoraya).toBeGreaterThan(-1);
    expect(pervaya).toBeGreaterThan(vtoraya);
  });

  it('index.html сортирует по заголовку и показывает дату и теги', () => {
    const res = buildPublishSite([pages[0] as Page], {});
    const index = fileByPath(res.files, 'index.html');
    expect(index).toContain('#дом');
    expect(index).toContain('2026-02-01');
    expect(index).toContain('Заметок: 1');
  });

  it('внутренние ссылки между страницами работают в обе стороны, outgoing links попадают в манифест', () => {
    const res = buildPublishSite(pages, { now: undefined });
    const second = fileByPath(res.files, 'vtoraya-zametka.html');
    expect(second).toContain('href="pervaya-zametka.html"');
    const entry = res.manifest.pages.find((p) => p.slug === 'vtoraya-zametka');
    expect(entry?.internal).toEqual(['pervaya-zametka']);
    expect(entry?.links).toContain('pervaya-zametka.html');
    // у первой страницы нет исходящих ссылок
    const firstEntry = res.manifest.pages.find((p) => p.slug === 'pervaya-zametka');
    expect(firstEntry?.links).toEqual([]);
    expect(firstEntry?.internal).toEqual([]);
  });
});
