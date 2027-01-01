import { serializePage, slugifyTitle } from './md';
import type { Page } from './types';
import { makeZip } from './zip';
import { renderInline, renderTableHtml } from './render';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(text: string, filename: string, mime = 'text/markdown;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

/** Превращает страницу в HTML (для печати/PDF). */
export function pageToHtml(page: Page): string {
  const out: string[] = [`<h1>${esc(page.title || 'Без названия')}</h1>`];
  const blocks = page.blocks;
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === 'bullets' || b.type === 'ordered') {
      const ordered = b.type === 'ordered';
      out.push(ordered ? '<ol>' : '<ul>');
      while (i < blocks.length && blocks[i].type === b.type) {
        out.push(`<li>${renderInline(blocks[i].text ?? '')}</li>`);
        i += 1;
      }
      out.push(ordered ? '</ol>' : '</ul>');
      continue;
    }
    switch (b.type) {
      case 'h1':
        out.push(`<h2>${renderInline(b.text)}</h2>`);
        break;
      case 'h2':
        out.push(`<h3>${renderInline(b.text)}</h3>`);
        break;
      case 'h3':
        out.push(`<h4>${renderInline(b.text)}</h4>`);
        break;
      case 'p':
        out.push(`<p>${renderInline(b.text)}</p>`);
        break;
      case 'todo':
        out.push(`<p>${b.checked ? '☑' : '☐'} ${renderInline(b.text)}</p>`);
        break;
      case 'quote':
        out.push(`<blockquote>${renderInline(b.text)}</blockquote>`);
        break;
      case 'callout':
        out.push(`<div class="callout">💡 ${renderInline(b.text)}</div>`);
        break;
      case 'code':
        out.push(`<pre><code>${esc(b.text)}</code></pre>`);
        break;
      case 'table':
        out.push(renderTableHtml(b.text));
        break;
      case 'db':
        out.push('<p><em>[база данных]</em></p>');
        break;
      case 'mermaid':
        out.push('<p><em>[диаграмма Mermaid]</em></p>');
        break;
      case 'divider':
        out.push('<hr>');
        break;
      case 'image': {
        const src = b.src ?? '';
        if (/^(data:image\/|https?:\/\/)/i.test(src)) {
          out.push(`<p><img src="${esc(src)}" alt="${esc(b.caption ?? '')}"></p>`);
        } else {
          out.push(`<p><em>[изображение: ${esc(b.caption || src || '')}]</em></p>`);
        }
        break;
      }
      case 'canvas':
        out.push(`<p><em>[рисунок: ${esc(b.sketchFile || b.id)}]</em></p>`);
        break;
      case 'tags':
        out.push('<p><em>[блок тегов]</em></p>');
        break;
      case 'pdf': {
        const src = b.src ?? '';
        if (/^(data:application\/pdf|blob:|https?:\/\/)/i.test(src)) {
          out.push(
            `<p><embed src="${esc(src)}" type="application/pdf" style="width:100%;height:70vh"></p>`,
          );
        } else {
          out.push(`<p><em>[PDF: ${esc(src)}]</em></p>`);
        }
        break;
      }
      default:
        break;
    }
    i += 1;
  }
  return out.join('\n');
}

/** Открывает окно печати браузера для страницы (PDF через «Сохранить в PDF»). */
export function printPage(page: Page): void {
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return;
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(page.title)}</title>
<style>
body{font-family:Georgia,'Times New Roman',serif;max-width:760px;margin:32px auto;padding:0 20px;color:#111;line-height:1.5}
h1,h2,h3,h4{font-family:Arial,Helvetica,sans-serif;line-height:1.25}
code,pre{font-family:Consolas,'Courier New',monospace;background:#f3f3f3;border-radius:4px}
pre{padding:10px;overflow:auto}
blockquote{border-left:3px solid #999;margin:8px 0;padding-left:12px;color:#444}
.callout{background:#eef5f8;padding:8px 12px;border-radius:6px}
hr{border:0;border-top:1px solid #ccc}
</style></head><body>${pageToHtml(page)}</body></html>`;
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 150);
}

export function filesToZipBlob(files: Record<string, string>): Blob {
  const enc = new TextEncoder();
  const entries = Object.entries(files).map(([name, text]) => ({ name, data: enc.encode(text) }));
  const bytes = makeZip(entries);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: 'application/zip' });
}

export function downloadVaultZip(files: Record<string, string>, name = 'itsnotes-vault.zip'): void {
  downloadBlob(filesToZipBlob(files), name);
}

export function downloadPageMd(page: Page): void {
  downloadText(serializePage(page), `${slugifyTitle(page.title)}.md`);
}
