import { describe, expect, it } from 'vitest';
import { highlightCode } from './highlight';
import { highlightCodeInWorker } from './highlightWorker';

describe('highlightWorker', () => {
  it('в Node/без Worker возвращает синхронную подсветку без потерь', async () => {
    const code = 'const x = 42; // комментарий';
    const html = await highlightCodeInWorker(code, 'ts');
    expect(html).toBe(highlightCode(code, 'ts'));
    expect(html).toContain('tok-kw');
  });

  it('безопасно обрабатывает пустой ввод и неизвестный язык', async () => {
    expect(await highlightCodeInWorker('', 'js')).toBe('');
    const html = await highlightCodeInWorker('<b>x</b>', 'unknown');
    expect(html).toContain('&lt;b&gt;');
  });
});
