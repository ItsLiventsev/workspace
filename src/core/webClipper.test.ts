import { describe, expect, it } from 'vitest';
import type { Block } from './types';
import { clipHtmlToPage, extractClipMetadata, extractReadableText } from './webClipper';

const URL_BASE = 'https://example.com/page';

function types(blocks: Block[]): string[] {
  return blocks.map((b) => b.type);
}

describe('webClipper: метаданные статьи', () => {
  const html = `<!doctype html>
<html lang="ru">
<head>
  <title>Заголовок из title</title>
  <meta property="og:title" content="OG Заголовок">
  <meta name="description" content="Описание статьи">
  <meta name="author" content="Иван Петров">
  <meta property="article:published_time" content="2026-05-01T10:00:00Z">
  <link rel="canonical" href="/articles/1">
  <link rel="icon" href="/fav.png">
  <meta property="og:image" content="https://cdn.example.com/img.jpg">
</head>
<body>
  <article><h1>Заголовок H1</h1><p>Текст статьи.</p></article>
</body>
</html>`;

  it('извлекает og:title, описание, автора, дату, canonical, favicon и og:image', () => {
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    expect(page.title).toBe('OG Заголовок');
    expect(page.properties).toMatchObject({
      source: 'web-clip',
      sourceUrl: 'https://example.com/articles/1',
      author: 'Иван Петров',
      published: '2026-05-01T10:00:00Z',
      description: 'Описание статьи',
      favicon: 'https://example.com/fav.png',
      image: 'https://cdn.example.com/img.jpg',
    });
    expect(page.id).toMatch(/^web-[0-9a-f]{8}$/);
  });

  it('extractClipMetadata возвращает те же данные без сборки страницы', () => {
    const meta = extractClipMetadata(html, URL_BASE);
    expect(meta.title).toBe('OG Заголовок');
    expect(meta.lang).toBe('ru');
    expect(meta.canonical).toBe('https://example.com/articles/1');
    expect(meta.favicon).toBe('https://example.com/fav.png');
  });

  it('падает обратно на <title> и <h1>, если og:title нет', () => {
    const titleOnly = clipHtmlToPage(
      '<html><head><title>  Только title  </title></head><body><p>Текст</p></body></html>',
      { url: URL_BASE },
    );
    expect(titleOnly.page.title).toBe('Только title');

    const h1Only = clipHtmlToPage(
      '<html><head></head><body><article><h1>Заголовок H1</h1><p>Текст</p></article></body></html>',
      { url: URL_BASE },
    );
    expect(h1Only.page.title).toBe('Заголовок H1');
  });

  it('opts.title перекрывает заголовок, now задаёт даты, tags очищаются', () => {
    const now = new Date('2027-01-02T03:04:05.000Z');
    const { page } = clipHtmlToPage(html, {
      url: URL_BASE,
      title: 'Свой заголовок',
      now,
      tags: ['#Работа', 'важное', 'работа', '  '],
    });
    expect(page.title).toBe('Свой заголовок');
    expect(page.created).toBe('2027-01-02T03:04:05.000Z');
    expect(page.edited).toBe('2027-01-02T03:04:05.000Z');
    expect(page.tags).toEqual(['Работа', 'важное']);
  });

  it('детерминированный id и id блоков', () => {
    const a = clipHtmlToPage(html, { url: URL_BASE });
    const b = clipHtmlToPage(html, { url: URL_BASE });
    expect(a.page.id).toBe(b.page.id);
    expect(a.page.blocks.map((x) => x.id)).toEqual(b.page.blocks.map((x) => x.id));
    const c = clipHtmlToPage(html, { url: 'https://example.com/other' });
    expect(c.page.id).not.toBe(a.page.id);
  });
});

describe('webClipper: выбор основного контента', () => {
  it('отдаёт приоритет <article> над <main> и навигацией', () => {
    const html = `<body>
      <nav><a href="/">Меню сайта</a></nav>
      <main><p>Текст из main, который не должен победить.</p></main>
      <article><p>Главный текст статьи про всё на свете.</p></article>
      <footer>Подвал сайта</footer>
    </body>`;
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    const text = page.blocks.map((b) => b.text).join(' ');
    expect(text).toContain('Главный текст статьи');
    expect(text).not.toContain('Текст из main');
    expect(text).not.toContain('Меню сайта');
    expect(text).not.toContain('Подвал сайта');
  });

  it('использует <main>, если <article> нет', () => {
    const html = `<body><div>Шум</div><main><h1>Заголовок</h1><p>Текст в main.</p></main></body>`;
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    expect(types(page.blocks)).toEqual(['h1', 'p']);
    expect(page.blocks[1]?.text).toBe('Текст в main.');
  });

  it('эвристика выбирает контейнер с наибольшим текстом без article/main', () => {
    const long = 'Длинный содержательный абзац статьи. '.repeat(6);
    const html = `<body>
      <div class="menu"><a href="/a">Ссылка раз</a><a href="/b">Ссылка два</a></div>
      <div class="wrapper">
        <div class="sidebar"><p>Короткая сноска.</p></div>
        <div class="content"><p>${long}</p><p>Второй абзац контента.</p></div>
      </div>
    </body>`;
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    const text = page.blocks.map((b) => b.text).join(' ');
    expect(text).toContain('Длинный содержательный абзац');
    expect(text).toContain('Второй абзац контента');
  });

  it('игнорирует nav/header/footer/aside/script/style/noscript/svg/формы и скрытые элементы', () => {
    const html = `<article>
      <nav>Меню</nav>
      <header>Шапка</header>
      <p>Полезный текст.</p>
      <footer>Подвал</footer>
      <aside>Сбоку</aside>
      <script>alert("xss")</script>
      <style>.a { color: red; }</style>
      <noscript>Нужен JavaScript</noscript>
      <svg><text>SVG-текст</text></svg>
      <form><input value="секрет"><button>Кнопка</button></form>
      <div hidden>Скрытое</div>
      <div style="display: none">Тоже скрытое</div>
    </article>`;
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    const json = JSON.stringify(page);
    expect(types(page.blocks)).toEqual(['p']);
    expect(page.blocks[0]?.text).toBe('Полезный текст.');
    for (const banned of ['Меню', 'Шапка', 'Подвал', 'Сбоку', 'xss', 'Нужен JavaScript', 'SVG-текст', 'Кнопка', 'Скрытое', 'Тоже скрытое']) {
      expect(json).not.toContain(banned);
    }
    expect(json).not.toContain('script');
    expect(json).not.toContain('color: red');
  });
});

describe('webClipper: конвертация блоков', () => {
  const html = `<article>
    <h1>Раздел</h1>
    <h2>Подраздел</h2>
    <h4>Мелкий заголовок</h4>
    <p>Первый абзац с <a href="/docs?q=1">ссылкой</a> и <b>жирным</b>.</p>
    <ul>
      <li>Пункт 1<ul><li>Вложенный</li></ul></li>
      <li>Пункт 2</li>
    </ul>
    <ol><li>Первый</li><li>Второй</li></ol>
    <ul>
      <li><input type="checkbox" checked> Сделано</li>
      <li><input type="checkbox"> Не сделано</li>
    </ul>
    <blockquote>Цитата дня.</blockquote>
    <pre><code class="language-js">const x = 1;
console.log(x);</code></pre>
    <hr>
    <figure><img src="/img/pic.png" alt="Схема"><figcaption>Подпись к схеме</figcaption></figure>
  </article>`;

  it('строит заголовки, абзацы, списки, цитату, код, разделитель и изображение', () => {
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    expect(types(page.blocks)).toEqual([
      'h1',
      'h2',
      'h3',
      'p',
      'bullets',
      'bullets',
      'bullets',
      'ordered',
      'ordered',
      'todo',
      'todo',
      'quote',
      'code',
      'divider',
      'image',
    ]);
    const b = page.blocks;
    expect(b[0]?.text).toBe('Раздел');
    expect(b[2]?.text).toBe('Мелкий заголовок');
    expect(b[3]?.text).toBe(
      'Первый абзац с [ссылкой](https://example.com/docs?q=1) и жирным.',
    );
    // вложенный список получает indent
    expect(b[4]).toMatchObject({ text: 'Пункт 1' });
    expect(b[5]).toMatchObject({ text: 'Вложенный', indent: 1 });
    expect(b[6]).toMatchObject({ text: 'Пункт 2' });
    // todo из чекбоксов
    expect(b[9]).toMatchObject({ type: 'todo', text: 'Сделано', checked: true });
    expect(b[10]).toMatchObject({ type: 'todo', text: 'Не сделано', checked: false });
    // цитата
    expect(b[11]?.text).toBe('Цитата дня.');
    // код с языком и переносами
    expect(b[12]).toMatchObject({ type: 'code', language: 'js' });
    expect(b[12]?.text).toBe('const x = 1;\nconsole.log(x);');
    // изображение: относительный src разрешён, подпись из figcaption
    expect(b[14]).toMatchObject({
      type: 'image',
      src: 'https://example.com/img/pic.png',
      caption: 'Подпись к схеме',
    });
  });

  it('таблица превращается в markdown-таблицу с выравниванием', () => {
    const tableHtml = `<article><table>
      <thead><tr><th>Имя</th><th align="right">Баллы</th></tr></thead>
      <tbody><tr><td>Аня</td><td>10</td></tr><tr><td>Борис</td><td>20</td></tr></tbody>
    </table></article>`;
    const { page } = clipHtmlToPage(tableHtml, { url: URL_BASE });
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0]?.type).toBe('table');
    expect(page.blocks[0]?.text).toBe(
      '| Имя | Баллы |\n| --- | ---: |\n| Аня | 10 |\n| Борис | 20 |',
    );
  });

  it('самостоятельная ссылка становится блоком link, инлайн-ссылки остаются в тексте', () => {
    const linkHtml = `<article>
      <div><a href="https://a.example/x">Внешняя ссылка</a></div>
      <p>Текст со <a href="/local">внутренней</a> ссылкой.</p>
    </article>`;
    const { page } = clipHtmlToPage(linkHtml, { url: URL_BASE });
    expect(page.blocks[0]).toMatchObject({
      type: 'link',
      text: 'Внешняя ссылка',
      src: 'https://a.example/x',
    });
    expect(page.blocks[1]).toMatchObject({
      type: 'p',
      text: 'Текст со [внутренней](https://example.com/local) ссылкой.',
    });
  });

  it('декодирует HTML-сущности и &nbsp;', () => {
    const { page } = clipHtmlToPage(
      '<article><p>&laquo;Привет&raquo; &amp; мир&nbsp;— &#171;тест&#187;</p></article>',
      { url: URL_BASE },
    );
    expect(page.blocks[0]?.text).toBe('«Привет» & мир — «тест»');
  });

  it('переводит <details> в toggle', () => {
    const { page } = clipHtmlToPage(
      '<article><details><summary>Подробнее</summary><p>Скрытый текст.</p></details></article>',
      { url: URL_BASE },
    );
    expect(page.blocks[0]).toMatchObject({
      type: 'toggle',
      caption: 'Подробнее',
      text: 'Скрытый текст.',
    });
  });
});

describe('webClipper: безопасность и очистка URL', () => {
  it('удаляет javascript: и data: ссылки, предупреждая об этом', () => {
    const html = `<article>
      <p>Текст <a href="javascript:alert(1)">плохая</a> и <a href="data:text/html,<script>1</script>">data</a>.</p>
      <figure><img src="data:image/png;base64,AAAA" alt="картинка"></figure>
      <div><a href="javascript:void(0)">пустышка</a></div>
    </article>`;
    const { page, warnings } = clipHtmlToPage(html, { url: URL_BASE });
    const json = JSON.stringify(page);
    expect(json).not.toContain('javascript:');
    expect(json).not.toContain('data:image');
    expect(json).not.toContain('data:text');
    expect(page.blocks.some((b) => b.type === 'image')).toBe(false);
    // метки ссылок сохраняются как обычный текст
    expect(page.blocks[0]?.text).toContain('плохая');
    expect(page.blocks[0]?.text).toContain('data');
    expect(page.blocks[0]?.text).not.toContain('](');
    expect(warnings.some((w) => w.includes('небезопасных'))).toBe(true);
  });

  it('не пропускает script/style/noscript в блоки и не исполняет HTML из текста', () => {
    const html = `<article>
      <p>Обычный текст</p>
      <script>document.write("<p>Внедрённый абзац</p>")</script>
      <style>p::after { content: "стиль"; }</style>
      <noscript><p>Без JS</p></noscript>
    </article>`;
    const { page } = clipHtmlToPage(html, { url: URL_BASE });
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0]?.text).toBe('Обычный текст');
    expect(JSON.stringify(page)).not.toContain('Внедрённый');
    expect(JSON.stringify(page)).not.toContain('document.write');
  });

  it('относительные URL разрешаются по baseUrl, абсолютные сохраняются', () => {
    const html = `<article>
      <p><a href="../other/page">Относительная</a> и <a href="//cdn.example/x">Протокол-относительная</a></p>
      <img src="/pics/a.png" alt="А">
    </article>`;
    const { page } = clipHtmlToPage(html, { url: 'https://example.com/dir/article' });
    const text = page.blocks[0]?.text ?? '';
    expect(text).toContain('https://example.com/other/page');
    expect(text).toContain('https://cdn.example/x');
    expect(page.blocks.find((b) => b.type === 'image')?.src).toBe('https://example.com/pics/a.png');
  });

  it('не подставляет фиктивные URL, если opts.url пустой', () => {
    const { page } = clipHtmlToPage('<article><p><a href="/rel">Ссылка</a></p><img src="/a.png" alt="x"></article>', {
      url: '',
    });
    const json = JSON.stringify(page);
    expect(json).not.toContain('example.invalid');
    expect(page.blocks[0]?.text).toBe('Ссылка');
    expect(page.blocks.some((b) => b.type === 'image')).toBe(false);
  });
});

describe('webClipper: устойчивость и лимиты', () => {
  it('пустой и пробельный HTML не бросает исключение', () => {
    const empty = clipHtmlToPage('', { url: URL_BASE });
    expect(empty.page.blocks).toEqual([]);
    expect(empty.page.title).toBe('Без названия');
    expect(empty.warnings.some((w) => w.includes('HTML пуст'))).toBe(true);
    expect(empty.page.properties).toMatchObject({ source: 'web-clip', sourceUrl: URL_BASE });

    const spaces = clipHtmlToPage('   \n\t  ', { url: URL_BASE, title: 'Пусто' });
    expect(spaces.page.blocks).toEqual([]);
    expect(spaces.page.title).toBe('Пусто');
    expect(() => extractReadableText('')).not.toThrow();
    expect(extractReadableText('   ')).toBe('');
  });

  it('битый HTML (незакрытые теги, мусор) разбирается без исключений', () => {
    const broken = '<div><p>Текст без закрытия <b>жирный <span>вложенный<div><<<><p>Второй абзац';
    const { page } = clipHtmlToPage(broken, { url: URL_BASE });
    const text = page.blocks.map((b) => b.text).join(' ');
    expect(text).toContain('Текст без закрытия');
    expect(text).toContain('Второй абзац');
    expect(() => extractReadableText(broken)).not.toThrow();
  });

  it('HTML без основного текста возвращает пустые блоки и предупреждение', () => {
    const { page, warnings } = clipHtmlToPage('<html><head><title>Только шапка</title></head><body><script>1</script></body></html>', {
      url: URL_BASE,
    });
    expect(page.blocks).toEqual([]);
    expect(warnings.some((w) => w.includes('основной текст'))).toBe(true);
    expect(page.title).toBe('Только шапка');
  });

  it('maxBlocks ограничивает число блоков и пишет предупреждение', () => {
    const many = Array.from({ length: 20 }, (_, i) => `<p>Абзац номер ${i + 1}.</p>`).join('');
    const { page, warnings } = clipHtmlToPage(`<article>${many}</article>`, {
      url: URL_BASE,
      maxBlocks: 3,
    });
    expect(page.blocks).toHaveLength(3);
    expect(page.blocks.map((b) => b.text)).toEqual([
      'Абзац номер 1.',
      'Абзац номер 2.',
      'Абзац номер 3.',
    ]);
    expect(warnings.some((w) => w.includes('ограничен'))).toBe(true);
  });

  it('некорректный maxBlocks игнорируется (берётся значение по умолчанию)', () => {
    const many = Array.from({ length: 5 }, (_, i) => `<p>Строка ${i + 1}</p>`).join('');
    const { page } = clipHtmlToPage(`<article>${many}</article>`, {
      url: URL_BASE,
      maxBlocks: -10,
    });
    expect(page.blocks).toHaveLength(5);
  });
});

describe('extractReadableText', () => {
  it('возвращает читаемый текст без скриптов и разметки', () => {
    const html = `<body>
      <nav>Меню сайта</nav>
      <article>
        <h1>Заголовок статьи</h1>
        <p>Первый абзац с <b>выделением</b> и <a href="/x">ссылкой</a>.</p>
        <script>alert('nope')</script>
        <p>Второй абзац.</p>
      </article>
      <footer>Подвал</footer>
    </body>`;
    const text = extractReadableText(html);
    expect(text).toContain('Заголовок статьи');
    expect(text).toContain('Первый абзац с выделением и ссылкой.');
    expect(text).toContain('Второй абзац.');
    expect(text).not.toContain('Меню сайта');
    expect(text).not.toContain('Подвал');
    expect(text).not.toContain('alert');
  });

  it('обрезает длинный текст до maxChars с многоточием', () => {
    const html = `<article><p>${'Очень длинный текст. '.repeat(20)}</p></article>`;
    const text = extractReadableText(html, 30);
    expect(text.length).toBeLessThanOrEqual(30);
    expect(text.endsWith('…')).toBe(true);
  });

  it('декодирует сущности', () => {
    expect(extractReadableText('<article><p>&laquo;Привет&raquo; &amp; мир</p></article>')).toBe(
      '«Привет» & мир',
    );
  });
});
