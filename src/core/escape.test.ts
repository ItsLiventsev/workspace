import { describe, expect, it } from 'vitest';
import { escapeHtml, escapeRegExp } from './escape';
import { escapeDiffHtml } from './diff';
import { escapeRegExp as findEscapeRegExp } from './findreplace';

describe('escape (общий util)', () => {
  it('escapeHtml экранирует & < > " и терпит null/undefined', () => {
    expect(escapeHtml('<b>&"x"</b>')).toBe('&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;');
    expect(escapeHtml(null as unknown as string)).toBe('');
    expect(escapeHtml(undefined as unknown as string)).toBe('');
  });

  it('escapeDiffHtml делегирует escapeHtml', () => {
    expect(escapeDiffHtml('<script>alert("x") & co</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;) &amp; co&lt;/script&gt;',
    );
  });

  it('escapeRegExp одинаков в escape.ts и findreplace.ts', () => {
    const query = 'a.b+c?[x](y)${z}^|\\';
    expect(escapeRegExp(query)).toBe(findEscapeRegExp(query));
    expect(new RegExp(escapeRegExp(query)).test(query)).toBe(true);
  });
});
