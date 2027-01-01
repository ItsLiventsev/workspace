import { describe, expect, it } from 'vitest';
import { renderMath, renderMathBlock } from './math';
import { renderInline } from './render';

describe('math: подмножество LaTeX', () => {
  it('степени, индексы и группы', () => {
    expect(renderMath('x^2')).toBe('<span class="math">x<sup>2</sup></span>');
    expect(renderMath('a_1 + b_2')).toBe('<span class="math">a<sub>1</sub>+b<sub>2</sub></span>');
    expect(renderMath('x^{n+1}')).toBe('<span class="math">x<sup>n+1</sup></span>');
  });

  it('дроби, корни и текст', () => {
    expect(renderMath('\\frac{a}{b}')).toContain('math-frac');
    expect(renderMath('\\frac{a}{b}')).toContain('<span class="math-frac__num">a</span>');
    expect(renderMath('\\sqrt{x}')).toContain('math-sqrt');
    expect(renderMath('\\text{привет}')).toContain('привет');
  });

  it('греческие буквы и операторы', () => {
    const html = renderMath('\\alpha \\le \\beta \\times \\infty');
    expect(html).toContain('α');
    expect(html).toContain('≤');
    expect(html).toContain('β');
    expect(html).toContain('×');
    expect(html).toContain('∞');
  });

  it('экранирует HTML (без XSS)', () => {
    const html = renderMath('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('пустая формула → пустая строка; блочная в div', () => {
    expect(renderMath('   ')).toBe('');
    expect(renderMathBlock('')).toBe('');
    expect(renderMathBlock('E = mc^2')).toContain('class="math math--block"');
  });

  it('перенос строки \\\\ → br', () => {
    expect(renderMath('a \\\\ b')).toContain('<br>');
  });
});

describe('math: инлайн в markdown-рендере', () => {
  it('$x^2$ превращается в span.math', () => {
    expect(renderInline('формула $x^2$ тут')).toContain('<span class="math">x<sup>2</sup></span>');
  });

  it('внутри кода формула не рендерится', () => {
    expect(renderInline('`$x^2$`')).toBe('<code>$x^2$</code>');
  });

  it('выделение и ссылки рядом с формулой работают', () => {
    const html = renderInline('==важно== и [ссылка](https://example.com) и $a+b$');
    expect(html).toContain('<mark>важно</mark>');
    expect(html).toContain('<a href="https://example.com"');
    expect(html).toContain('<span class="math">a+b</span>');
  });
});
