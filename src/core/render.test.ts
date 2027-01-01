import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  parseTable,
  renderInline,
  renderPageHtml,
  renderTableHtml,
  splitTableRow,
} from './render';
import type { Page } from './types';

describe('escapeHtml', () => {
  it('escapes special characters', () => {
    expect(escapeHtml('<b>&"x"</b>')).toBe('&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;');
  });
});

describe('renderInline', () => {
  it('renders bold, italic, strike and highlight', () => {
    expect(renderInline('**жирный**')).toBe('<strong>жирный</strong>');
    expect(renderInline('*курсив*')).toBe('<em>курсив</em>');
    expect(renderInline('~~старое~~')).toBe('<del>старое</del>');
    expect(renderInline('==важное==')).toBe('<mark>важное</mark>');
  });

  it('renders code spans and protects formatting inside them', () => {
    expect(renderInline('вот `код **не жирный**` тут')).toBe(
      'вот <code>код **не жирный**</code> тут',
    );
  });

  it('renders safe links and rejects javascript urls', () => {
    expect(renderInline('[сайт](https://example.com/a)')).toBe(
      '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">сайт</a>',
    );
    expect(renderInline('[x](javascript:alert(1))')).toBe('[x](javascript:alert(1))');
  });

  it('renders wiki links with and without alias', () => {
    expect(renderInline('см. [[План проекта]]')).toBe(
      'см. <a class="wikilink" href="#" data-wiki="План проекта">План проекта</a>',
    );
    expect(renderInline('[[План|план работ]]')).toBe(
      '<a class="wikilink" href="#" data-wiki="План">план работ</a>',
    );
  });

  it('escapes raw html', () => {
    expect(renderInline('<script>alert(1)</script>')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    );
  });

  it('keeps empty text empty', () => {
    expect(renderInline('')).toBe('');
  });
});

describe('tables', () => {
  const md = ['| Имя | Возраст | Заметка |', '| :--- | ---: | :---: |', '| Аня | 30 | a | b |'].join('\n');

  it('splits markdown rows into cells', () => {
    expect(splitTableRow('| a | b |')).toEqual(['a', 'b']);
    expect(splitTableRow('a | b')).toEqual(['a', 'b']);
  });

  it('parses header, alignment and body rows', () => {
    const t = parseTable(['| Имя | Возраст |', '| --- | ---: |', '| Аня | 30 |'].join('\n'));
    expect(t).not.toBeNull();
    expect(t!.header).toEqual(['Имя', 'Возраст']);
    expect(t!.align).toEqual(['', 'right']);
    expect(t!.rows).toEqual([['Аня', '30']]);
  });

  it('parses single row without separator as header', () => {
    const t = parseTable('| a | b |');
    expect(t!.header).toEqual(['a', 'b']);
    expect(t!.rows).toEqual([]);
  });

  it('returns null for empty text', () => {
    expect(parseTable('   ')).toBeNull();
  });

  it('renders html table with alignment and inline formatting', () => {
    const html = renderTableHtml(['| a | b |', '| --- | ---: |', '| **x** | 2 |'].join('\n'));
    expect(html).toContain('<div class="md-table"><table>');
    expect(html).toContain('<th>a</th>');
    expect(html).toContain('<td><strong>x</strong></td>');
    expect(html).toContain('<td style="text-align:right">2</td>');
  });
});

describe('renderPageHtml', () => {
  it('renders block types with data-block-id', () => {
    const page: Page = {
      id: 'p',
      title: 'Т',
      tags: [],
      blocks: [
        { id: 'b1', type: 'h1', text: 'Заголовок' },
        { id: 'b2', type: 'p', text: '**текст**' },
        { id: 'b3', type: 'bullets', text: 'раз' },
        { id: 'b4', type: 'bullets', text: 'два' },
        { id: 'b5', type: 'todo', text: 'дело', checked: true },
        { id: 'b6', type: 'code', text: '<b>x</b>' },
        { id: 'b7', type: 'table', text: '| a | b |\n| --- | --- |\n| 1 | 2 |' },
        { id: 'b8', type: 'canvas', text: '' },
        { id: 'b9', type: 'callout', text: 'важно' },
        { id: 'b10', type: 'quote', text: 'цитата' },
        { id: 'b11', type: 'divider', text: '' },
      ],
    };
    const html = renderPageHtml(page);
    expect(html).toContain('<h2 data-block-id="b1">Заголовок</h2>');
    expect(html).toContain('<p data-block-id="b2"><strong>текст</strong></p>');
    expect(html).toContain(
      '<ul class="md-list">\n<li data-block-id="b3">раз</li>\n<li data-block-id="b4">два</li>\n</ul>',
    );
    expect(html).toContain('<input type="checkbox" disabled checked>');
    expect(html).toContain('<pre data-block-id="b6"><code>&lt;b&gt;x&lt;/b&gt;</code></pre>');
    expect(html).toContain('<div data-block-id="b7"><div class="md-table">');
    expect(html).toContain('Рисунок на канвасе');
    expect(html).toContain('class="md-callout"');
    expect(html).toContain('<blockquote data-block-id="b10">цитата</blockquote>');
    expect(html).toContain('<hr data-block-id="b11">');
  });
});
