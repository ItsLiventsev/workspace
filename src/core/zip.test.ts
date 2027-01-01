import { describe, expect, it } from 'vitest';
import { crc32, makeZip } from './zip';
import { pageToHtml } from './export';
import type { Page } from './types';

describe('crc32', () => {
  it('matches well-known value for "hello"', () => {
    const data = new TextEncoder().encode('hello');
    expect(crc32(data)).toBe(0x3610a686);
  });
});

describe('makeZip', () => {
  it('produces a valid local header, central directory and EOCD', () => {
    const enc = new TextEncoder();
    const zip = makeZip([
      { name: 'pages/a.md', data: enc.encode('привет') },
      { name: 'sketches/b.json', data: enc.encode('{"v":1}') },
    ]);
    // сигнатура локального заголовка PK\x03\x04
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    // конец — сигнатура EOCD PK\x05\x06
    const eocdStart = zip.length - 22;
    expect(zip[eocdStart]).toBe(0x50);
    expect(zip[eocdStart + 1]).toBe(0x4b);
    expect(zip[eocdStart + 2]).toBe(0x05);
    expect(zip[eocdStart + 3]).toBe(0x06);
    const dv = new DataView(zip.buffer);
    expect(dv.getUint16(eocdStart + 10, true)).toBe(2); // всего записей
  });
});

describe('pageToHtml', () => {
  const page: Page = {
    id: 'p1',
    title: 'Тест <b>',
    tags: [],
    blocks: [
      { id: '1', type: 'h1', text: 'Заголовок' },
      { id: '2', type: 'p', text: 'Текст & <script>' },
      { id: '3', type: 'bullets', text: 'раз' },
      { id: '4', type: 'bullets', text: 'два' },
      { id: '5', type: 'todo', text: 'сделать', checked: true },
      { id: '6', type: 'code', text: 'a < b' },
    ],
  };

  it('escapes html and groups lists', () => {
    const html = pageToHtml(page);
    expect(html).toContain('<h1>Тест &lt;b&gt;</h1>');
    expect(html).toContain('Текст &amp; &lt;script&gt;');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>раз</li>');
    expect(html).toContain('☑ сделать');
    expect(html).toContain('<pre class="md-code"><code>a &lt; b</code></pre>');
  });
});
