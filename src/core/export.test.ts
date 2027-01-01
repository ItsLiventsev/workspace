import { describe, expect, it } from 'vitest';
import {
  codeFileExtension,
  dbViewToCsv,
  dbViewToMarkdown,
  pageToHtml,
  pageToPrintHtml,
} from './export';
import { exportViewCsv, type Db2UiModel } from './db2ui';
import type { Block, Page } from './types';

function pageWith(blocks: Block[]): Page {
  return { id: 'p', title: 'Страница', tags: [], blocks };
}

describe('export: блоки кода', () => {
  it('подсвечивает код и выставляет классы языка', () => {
    const html = pageToHtml(
      pageWith([{ id: 'c1', type: 'code', text: 'const x = 1; // ok', language: 'js' }]),
    );
    expect(html).toContain('<pre class="md-code md-code--js" data-lang="js"><code>');
    expect(html).toContain('<span class="tok-kw">const</span>');
    expect(html).toContain('<span class="tok-num">1</span>');
    expect(html).toContain('<span class="tok-com">// ok</span>');
    expect(html).toContain('</code></pre>');
  });

  it('нормализует алиасы языка (py → python, TSX → ts)', () => {
    const py = pageToHtml(
      pageWith([{ id: 'c1', type: 'code', text: 'def f():\n    return 1', language: 'py' }]),
    );
    expect(py).toContain('<pre class="md-code md-code--python" data-lang="python"><code>');
    expect(py).toContain('<span class="tok-kw">def</span>');
    expect(py).toContain('<span class="tok-kw">return</span>');
    expect(py).toContain('<span class="tok-fn">f</span>');

    const ts = pageToHtml(
      pageWith([{ id: 'c2', type: 'code', text: 'const n: number = 1', language: 'TSX' }]),
    );
    expect(ts).toContain('class="md-code md-code--ts" data-lang="ts"');
  });

  it('экранирует HTML-спецсимволы в коде и в языке', () => {
    const html = pageToHtml(
      pageWith([{ id: 'c1', type: 'code', text: "const s = '<img src=x onerror=alert(1)>';", language: 'js' }]),
    );
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&gt;');
    expect(html).not.toContain('<script');

    // Неизвестный язык: только безопасное экранирование, без разметки токенов.
    const weird = pageToHtml(
      pageWith([{ id: 'c2', type: 'code', text: '<b>raw</b> & "x"', language: 'weirdlang' }]),
    );
    expect(weird).toContain(
      '<pre class="md-code md-code--weirdlang" data-lang="weirdlang"><code>&lt;b&gt;raw&lt;/b&gt; &amp; &quot;x&quot;</code></pre>',
    );
    expect(weird).not.toContain('<b>raw</b>');
  });

  it('без языка — монo-текст без токенов и без data-lang', () => {
    const html = pageToHtml(
      pageWith([{ id: 'c1', type: 'code', text: 'plain <tag> & "q"' }, { id: 'c2', type: 'code', text: 'x = 1', language: '' }]),
    );
    expect(html).toContain(
      '<pre class="md-code"><code>plain &lt;tag&gt; &amp; &quot;q&quot;</code></pre>',
    );
    expect(html).toContain('<pre class="md-code"><code>x = 1</code></pre>');
    expect(html).not.toContain('data-lang');
    expect(html).not.toContain('tok-');
  });

  it('пустой блок кода не ломает экспорт', () => {
    const html = pageToHtml(pageWith([{ id: 'c1', type: 'code', text: '', language: 'json' }]));
    expect(html).toContain('<pre class="md-code md-code--json" data-lang="json"><code></code></pre>');
  });

  it('codeFileExtension: канонические языки, алиасы и запасной вариант', () => {
    expect(codeFileExtension('js')).toBe('js');
    expect(codeFileExtension('TS')).toBe('ts');
    expect(codeFileExtension('py')).toBe('py');
    expect(codeFileExtension('python')).toBe('py');
    expect(codeFileExtension('sh')).toBe('sh');
    expect(codeFileExtension('markdown')).toBe('md');
    expect(codeFileExtension('yaml')).toBe('yml');
    expect(codeFileExtension('')).toBe('txt');
    expect(codeFileExtension(undefined)).toBe('txt');
    // Неизвестный язык: берём первый токен info-строки и чистим до [a-z0-9].
    expect(codeFileExtension('weird lang!')).toBe('weird');
    expect(codeFileExtension('c++')).toBe('c');
  });
});

describe('export: печать и пагинация', () => {
  it('pageToHtml выводит маркер разрыва страницы', () => {
    const html = pageToHtml(pageWith([{ id: 'pb', type: 'pagebreak', text: '' }]));
    expect(html).toContain('<hr class="md-pagebreak" data-pagebreak="true">');
  });

  it('pageToPrintHtml разбивает страницу по pagebreak и добавляет колонтитулы', () => {
    const page: Page = {
      id: 'p1',
      title: 'Отчёт',
      tags: [],
      blocks: [
        { id: 'a', type: 'p', text: 'Первая часть' },
        { id: 'pb', type: 'pagebreak', text: '' },
        { id: 'b', type: 'p', text: 'Вторая часть' },
      ],
    };
    const html = pageToPrintHtml(page);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('@page{size:A4');
    expect(html).toContain('page-break-after:always');
    expect(html.match(/class="print-page"/g)).toHaveLength(2);
    expect(html.match(/class="print-page__header-title">Отчёт</g)).toHaveLength(2);
    expect(html).toContain('1 / 2');
    expect(html).toContain('2 / 2');
    expect(html).toContain('Первая часть');
    expect(html).toContain('Вторая часть');
    expect(html).not.toContain('data-pagebreak');
    // Таблицы и код получают печатные стили.
    expect(html).toContain('thead{display:table-header-group}');
    expect(html).toContain('pre.md-code{');
    expect(html).toContain('white-space:pre-wrap');
  });

  it('pageToPrintHtml учитывает опции колонтитулов и экранирует заголовок', () => {
    const page: Page = {
      id: 'p1',
      title: '<b>Тест</b>',
      tags: [],
      blocks: [{ id: 'a', type: 'p', text: 'Текст' }],
    };
    const html = pageToPrintHtml(page, { showPageNumbers: false, footerText: 'черновик' });
    expect(html).toContain('&lt;b&gt;Тест&lt;/b&gt;');
    expect(html).not.toContain('<b>Тест</b>');
    expect(html).not.toContain('class="print-page__page-num"');
    expect(html).toContain('print-page__footer-text">черновик');
  });
});

describe('export: текущее представление БД', () => {
  const model: Db2UiModel = {
    id: 'd1',
    name: 'Задачи',
    activeView: 'v1',
    templates: [],
    columns: [
      { id: 'c1', name: 'Название', type: 'text' },
      { id: 'c2', name: 'Статус', type: 'select', options: ['Готово', 'В работе'] },
      { id: 'c3', name: 'Оценка', type: 'number' },
      { id: 'c4', name: 'Скрытое', type: 'text' },
    ],
    rows: [
      { id: 'r1', cells: { c1: 'Альфа | пайп', c2: 'Готово', c3: 2, c4: 'x' } },
      { id: 'r2', cells: { c1: 'Бета', c2: 'В работе', c3: 5, c4: 'y' } },
      { id: 'r3', cells: { c1: 'Гамма', c2: 'Готово', c3: 1, c4: 'z' } },
    ],
    views: [
      {
        id: 'v1',
        name: 'Таблица',
        type: 'table',
        filter: { conds: [{ col: 'c2', op: 'equals', value: 'Готово' }] },
        sorts: [{ col: 'c3', dir: 'desc' }],
        hidden: ['c4'],
      },
    ],
  };

  it('dbViewToMarkdown учитывает фильтр, сортировку, скрытые колонки и экранирует |', () => {
    const md = dbViewToMarkdown(model);
    const lines = md.split('\n');
    expect(lines[0]).toBe('| Название | Статус | Оценка |');
    expect(lines[1]).toBe('| --- | --- | --- |');
    expect(md).not.toContain('Скрытое');
    expect(md).not.toContain('Бета');
    expect(md).toContain('Альфа \\| пайп');
    expect(md).toContain('Гамма');
    expect(md.indexOf('Альфа')).toBeLessThan(md.indexOf('Гамма'));

    // Явный null — без фильтра/сортировки/скрытых колонок.
    const all = dbViewToMarkdown(model, null);
    expect(all).toContain('Скрытое');
    expect(all).toContain('Бета');
    expect(all).toContain('| 5 |');

    const hiddenAll = dbViewToMarkdown(model, {
      id: 'v2',
      name: 'Пусто',
      type: 'table',
      hidden: ['c1', 'c2', 'c3', 'c4'],
    });
    expect(hiddenAll).toBe('');
  });

  it('dbViewToCsv делегирует exportViewCsv без дублирования', () => {
    expect(dbViewToCsv(model)).toBe(exportViewCsv(model, undefined));
    const csv = dbViewToCsv(model);
    expect(csv).not.toContain('Скрытое');
    expect(csv).not.toContain('Бета');
    expect(csv.indexOf('Альфа')).toBeLessThan(csv.indexOf('Гамма'));
  });
});
