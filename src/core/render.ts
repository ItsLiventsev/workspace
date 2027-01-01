import type { Block, Page } from './types';
import { parseDatabase } from './db';
import { renderMermaidSvg } from './mermaid';
import { EMBED_FULL_RE, EMBED_MAX_DEPTH, findPageByTitle } from './wiki';

/** Экранирует HTML-спецсимволы. */
export function escapeHtml(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Пропускает только безопасные URL (http(s), mailto). */
function safeUrl(url: string): string | null {
  const u = (url ?? '').trim();
  return /^(https?:\/\/|mailto:)/i.test(u) ? u : null;
}

/**
 * Инлайн-рендер markdown-текста блока: `**жирный**`, `*курсив*`,
 * `` `код` ``, `~~зачёркнутый~~`, `==выделение==`, ссылки `[текст](url)`
 * и wiki-ссылки `[[Страница|подпись]]`.
 */
export function renderInline(text: string): string {
  let s = escapeHtml(text ?? '');

  // Код-спаны прячем, чтобы внутри них не срабатывала разметка.
  const code: string[] = [];
  s = s.replace(/`([^`\n]+)`/g, (_m, inner: string) => {
    code.push(inner);
    return `\u0000${code.length - 1}\u0000`;
  });

  // Wiki-ссылки [[Страница]] / [[Страница|подпись]].
  s = s.replace(/\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g, (_m, target: string, label?: string) => {
    const t = target.trim();
    const l = (label ?? target).trim();
    if (!t) return _m;
    return `<a class="wikilink" href="#" data-wiki="${t}">${l}</a>`;
  });

  // Обычные ссылки [текст](https://…).
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
    const ok = safeUrl(url);
    if (!ok) return m;
    return `<a href="${ok}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Инлайн-теги #тег (как в Obsidian): кликабельны в просмотре.
  s = s.replace(/(^|[\s(])#([\p{L}\d_][\p{L}\d_-]*)/gu, (_m, pre: string, tag: string) =>
    `${pre}<span class="inline-tag" data-tag="${tag}">#${tag}</span>`,
  );

  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');

  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `<code>${code[Number(i)] ?? ''}</code>`);
  return s;
}

export type TableAlign = 'left' | 'center' | 'right' | '';

export interface TableModel {
  header: string[];
  rows: string[][];
  align: TableAlign[];
}

/** Разбивает строку markdown-таблицы `| a | b |` на ячейки. */
export function splitTableRow(line: string): string[] {
  let s = (line ?? '').trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

/** Разбирает markdown-таблицу (заголовок, разделитель, строки) в модель. */
export function parseTable(text: string): TableModel | null {
  const lines = (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const rows = lines.map(splitTableRow);
  const isSep = (cells: string[]) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  const align: TableAlign[] = [];
  let header = rows[0];
  let body = rows.slice(1);
  if (rows.length > 1 && isSep(rows[1])) {
    for (const c of rows[1]) {
      align.push(
        c.startsWith(':') && c.endsWith(':')
          ? 'center'
          : c.endsWith(':')
            ? 'right'
            : c.startsWith(':')
              ? 'left'
              : '',
      );
    }
    body = rows.slice(2);
  }
  return { header, rows: body, align };
}

/** Markdown-таблица → HTML (<table>). */
export function renderTableHtml(text: string): string {
  const model = parseTable(text);
  if (!model) return '';
  const cell = (tag: 'th' | 'td', v: string, i: number) => {
    const a = model.align[i];
    return `<${tag}${a ? ` style="text-align:${a}"` : ''}>${renderInline(v)}</${tag}>`;
  };
  const head = `<thead><tr>${model.header.map((v, i) => cell('th', v, i)).join('')}</tr></thead>`;
  const body = model.rows.length
    ? `<tbody>${model.rows
        .map(
          (r) =>
            `<tr>${model.header.map((_, i) => cell('td', r[i] ?? '', i)).join('')}</tr>`,
        )
        .join('')}</tbody>`
    : '';
  return `<div class="md-table"><table>${head}${body}</table></div>`;
}

function renderBlockHtml(b: Block): string {
  const id = ` data-block-id="${b.id}"`;
  switch (b.type) {
    case 'h1':
      return `<h2${id}>${renderInline(b.text)}</h2>`;
    case 'h2':
      return `<h3${id}>${renderInline(b.text)}</h3>`;
    case 'h3':
      return `<h4${id}>${renderInline(b.text)}</h4>`;
    case 'p':
      return `<p${id}>${renderInline(b.text)}</p>`;
    case 'todo':
      return `<p${id} class="md-todo"><input type="checkbox" disabled${
        b.checked ? ' checked' : ''
      }><span>${renderInline(b.text)}</span></p>`;
    case 'quote':
      return `<blockquote${id}>${renderInline(b.text)}</blockquote>`;
    case 'callout':
      return `<div${id} class="md-callout">💡 ${renderInline(b.text)}</div>`;
    case 'code':
      return `<pre${id}><code>${escapeHtml(b.text)}</code></pre>`;
    case 'table':
      return `<div${id}>${renderTableHtml(b.text)}</div>`;
    case 'divider':
      return `<hr${id}>`;
    case 'image': {
      const src = b.src ?? '';
      if (/^(https?:\/\/|data:image\/|blob:)/i.test(src)) {
        const cap = b.caption ? `<figcaption>${escapeHtml(b.caption)}</figcaption>` : '';
        return `<figure${id}><img src="${escapeHtml(src)}" alt="${escapeHtml(
          b.caption ?? '',
        )}">${cap}</figure>`;
      }
      return `<p${id} class="md-placeholder">🖼 ${escapeHtml(b.caption || src || 'Изображение')}</p>`;
    }
    case 'canvas':
      return `<p${id} class="md-placeholder">✏️ Рисунок на канвасе</p>`;
    case 'pdf': {
      const src = b.src ?? '';
      if (/^(data:application\/pdf|blob:|https?:\/\/)/i.test(src)) {
        return `<iframe${id} class="preview__pdf" src="${escapeHtml(src)}" title="${escapeHtml(
          b.caption || 'PDF',
        )}"></iframe>`;
      }
      return `<p${id} class="md-placeholder">📄 PDF: ${escapeHtml(src)}</p>`;
    }
    case 'db': {
      const db = parseDatabase(b.text);
      const name = db && db.name ? `: ${escapeHtml(db.name)}` : '';
      return `<p${id} class="md-placeholder">🗂 База данных${name}</p>`;
    }
    case 'mermaid': {
      const svg = renderMermaidSvg(b.text);
      if (svg) return `<div${id} class="preview__mermaid">${svg}</div>`;
      return `<p${id} class="md-placeholder">📊 Диаграмма Mermaid (нет данных)</p>`;
    }
    default:
      return `<p${id}>${renderInline(b.text ?? '')}</p>`;
  }
}

export interface RenderPageOptions {
  /** Все страницы — нужны для встраиваний ![[Страница]] (наследование содержимого). */
  pages?: Page[];
  /** Глубина вложенности встраиваний (0 — верхний уровень). */
  depth?: number;
  /** Заголовки в цепочке встраивания (в нижнем регистре) — защита от циклов. */
  stack?: string[];
}

/** Страница целиком → HTML для режима «Просмотр» (с data-block-id для оглавления). */
export function renderPageHtml(page: Page, opts: RenderPageOptions = {}): string {
  const out: string[] = [];
  const blocks = page.blocks ?? [];
  const depth = opts.depth ?? 0;
  const stack = opts.stack ?? [(page.title ?? '').trim().toLowerCase()];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];

    // Встраивание страницы целиком: ![[Страница]] — содержимое «наследуется» на месте блока.
    if (opts.pages && depth < EMBED_MAX_DEPTH && b.type !== 'code' && b.type !== 'canvas') {
      const em = EMBED_FULL_RE.exec((b.text ?? '').trim());
      if (em) {
        const title = (em[1] ?? '').trim();
        const key = title.toLowerCase();
        const target = findPageByTitle(opts.pages, title);
        if (target && !stack.includes(key)) {
          out.push(
            `<section data-block-id="${b.id}" class="md-embed" data-embed="${escapeHtml(title)}">` +
              `<div class="md-embed__head">↳ ${escapeHtml(target.title || title)}</div>` +
              renderPageHtml(target, {
                pages: opts.pages,
                depth: depth + 1,
                stack: [...stack, key],
              }) +
              '</section>',
          );
          i += 1;
          continue;
        }
      }
    }

    if (b.type === 'bullets' || b.type === 'ordered') {
      const ordered = b.type === 'ordered';
      out.push(ordered ? '<ol class="md-list">' : '<ul class="md-list">');
      while (i < blocks.length && blocks[i].type === b.type) {
        out.push(`<li data-block-id="${blocks[i].id}">${renderInline(blocks[i].text ?? '')}</li>`);
        i += 1;
      }
      out.push(ordered ? '</ol>' : '</ul>');
      continue;
    }
    out.push(renderBlockHtml(b));
    i += 1;
  }
  return out.join('\n');
}
