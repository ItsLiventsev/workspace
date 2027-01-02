import { tr } from './i18n';
import type { Block, Page } from './types';
import { parseDatabase } from './db';
import { parseBaseEmbed } from './db2';
import { renderBaseEmbedHtml } from './baseEmbed';
import { renderMermaidSvg } from './mermaid';
import { EMBED_FULL_RE, EMBED_MAX_DEPTH, findPageByTitle } from './wiki';
import { renderMath, renderMathBlock } from './math';
import {
  buildPageVars,
  parseLogLines,
  parseMetricSpec,
  renderLineChartSvg,
  renderSparklineSvg,
  substituteVars,
  type PageVars,
} from './live';
import { parseColumns } from './columns';
import { collectTagIndex } from './tagSync';
import { highlightCode, normalizeLang } from './highlight';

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

  // Формулы $…$ прячем так же и рендерим в конце (внутри кода не работают).
  const math: string[] = [];
  s = s.replace(/\$([^$\n]{1,300})\$/g, (m, inner: string) => {
    const html = renderMath(inner);
    if (!html) return m;
    math.push(html);
    return `\u0001${math.length - 1}\u0001`;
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
  s = s.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => math[Number(i)] ?? '');
  return s;
}

export type TableAlign = 'left' | 'center' | 'right' | '';

/** Тип данных колонки таблицы (влияет на редактор ячеек и итоги). */
export type TableColType = 'text' | 'number' | 'date' | 'checkbox';

/** Итоговая функция колонки (нижняя строка таблицы). */
export type TableSummary = '' | 'sum' | 'avg' | 'min' | 'max' | 'count';

/** Метаданные таблицы: ширины колонок (px, 0 — авто), типы и итоги. */
export interface TableMeta {
  widths?: number[];
  types?: TableColType[];
  summary?: TableSummary[];
}

export interface TableModel {
  header: string[];
  rows: string[][];
  align: TableAlign[];
  meta?: TableMeta;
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
    // Служебные комментарии (например, <!-- itsnotes-table … -->) не являются строками таблицы.
    .filter((l) => l !== '' && !/^<!--.*-->$/.test(l));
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

function renderBlockHtml(b: Block, vars?: PageVars): string {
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
    case 'callout': {
      const v = b.caption === 'warning' ? 'warning' : b.caption === 'tip' ? 'tip' : 'note';
      const icon = v === 'warning' ? '⚠️' : v === 'tip' ? '⭐' : '💡';
      const cls = v === 'note' ? 'md-callout' : `md-callout md-callout--${v}`;
      return `<div${id} class="${cls}">${icon} ${renderInline(b.text)}</div>`;
    }
    case 'code': {
      // Подсветка синтаксиса: классы `.md-code`, `.md-code--<lang>`, data-lang для UI/тем.
      const lang = normalizeLang(b.language);
      const cls = lang ? `md-code md-code--${escapeHtml(lang)}` : 'md-code';
      const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
      const body = highlightCode(b.text ?? '', lang);
      return `<pre${id} class="${cls}"${langAttr}><code>${body}</code></pre>`;
    }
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
      return `<p${id} class="md-placeholder">🖼 ${escapeHtml(b.caption || src || tr("Изображение"))}</p>`;
    }
    case 'canvas':
      return tr("<p{0} class=\"md-placeholder\">✏️ Рисунок на канвасе</p>", id);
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
      return tr("<p{0} class=\"md-placeholder\">🗂 База данных{1}</p>", id, name);
    }
    case 'mermaid': {
      const svg = renderMermaidSvg(b.text);
      if (svg) return `<div${id} class="preview__mermaid">${svg}</div>`;
      return tr("<p{0} class=\"md-placeholder\">📊 Диаграмма Mermaid (нет данных)</p>", id);
    }
    case 'pagebreak':
      return `<hr${id} class="md-pagebreak">`;
    case 'audio': {
      const src = b.src ?? '';
      if (/^https?:\/\//i.test(src)) {
        return `<audio${id} class="md-audio" controls src="${escapeHtml(src)}"></audio>`;
      }
      return tr("<p{0} class=\"md-placeholder\">🎵 Аудио: {1}</p>", id, escapeHtml(src));
    }
    case 'video': {
      const src = b.src ?? '';
      if (/^https?:\/\//i.test(src)) {
        return `<video${id} class="md-video" controls src="${escapeHtml(src)}"></video>`;
      }
      return tr("<p{0} class=\"md-placeholder\">🎬 Видео: {1}</p>", id, escapeHtml(src));
    }
    case 'link': {
      const src = b.src ?? '';
      const href = /^(https?:\/\/|mailto:)/i.test(src) ? src : src ? `https://${src}` : '';
      if (href) {
        return `<p${id}><a class="md-link-card" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">🔗 ${escapeHtml(src)}</a></p>`;
      }
      return tr("<p{0} class=\"md-placeholder\">🔗 Ссылка</p>", id);
    }
    case 'toggle': {
      const summary = escapeHtml(b.caption || tr("Подробнее"));
      const lines = (b.text ?? '').split(/\r?\n/).filter((l) => l.trim() !== '');
      const body = lines.length ? lines.map((l) => `<p>${renderInline(l)}</p>`).join('') : '';
      return `<details${id} class="md-toggle"><summary>${summary}</summary><div class="md-toggle__body">${body}</div></details>`;
    }
    case 'math': {
      const html = renderMathBlock(b.text ?? '');
      return html ? `<div${id} class="md-math">${html}</div>` : tr("<p{0} class=\"md-placeholder\">∑ Формула (пусто)</p>", id);
    }
    case 'metric': {
      const metricText = vars ? substituteVars(b.text ?? '', vars) : (b.text ?? '');
      const spec = parseMetricSpec(metricText);
      if (spec) {
        const chart =
          spec.series.length >= 2
            ? renderLineChartSvg(spec.series, { unit: spec.unit })
            : spec.history.length >= 2
              ? renderSparklineSvg(spec.history)
              : '';
        const val = `${spec.value}${spec.unit ? ' ' + spec.unit : ''}`;
        return (
          `<div${id} class="md-metric">` +
          `<div class="md-metric__head"><span class="md-metric__title">${escapeHtml(spec.title || tr("Показатель"))}</span>` +
          `<span class="md-metric__value">${escapeHtml(val)}</span></div>` +
          (chart ? `<div class="md-metric__chart">${chart}</div>` : '') +
          '</div>'
        );
      }
      const series = parseLogLines(metricText);
      if (series.length >= 2) {
        return `<div${id} class="md-metric"><div class="md-metric__chart">${renderLineChartSvg(series)}</div></div>`;
      }
      return tr("<p{0} class=\"md-placeholder\">📈 Живой показатель (нет данных)</p>", id);
    }
    case 'columns': {
      const model = parseColumns(b.text ?? '');
      const cells = model.cells
        .map((c) => {
          const lines = c.split(/\r?\n/).filter((l) => l.trim() !== '');
          const html = lines.length
            ? lines.map((l) => `<p>${renderInline(l)}</p>`).join('')
            : tr("<p class=\"md-placeholder\">Пусто</p>");
          return `<div class="md-columns__cell">${html}</div>`;
        })
        .join('');
      return `<div${id} class="md-columns md-columns--${model.cells.length}" style="--cols:${model.cells.length}">${cells}</div>`;
    }
    default:
      return `<p${id}>${renderInline(b.text ?? '')}</p>`;
  }
}

export interface RenderPageOptions {
  /** Все страницы — нужны для встраиваний ![[Страница]] (наследование содержимого). */
  pages?: Page[];
  /** Sidecar-файлы `.base` (путь/имя → JSON) для встраиваний `![[Имя.base#View]]`. */
  baseFiles?: Record<string, string>;
  /** Дополнительные переменные `$key` (перекрывают контекст страницы). */
  vars?: PageVars;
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
  const vars: PageVars = { ...buildPageVars(page), ...(opts.vars ?? {}) };
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];

    // Встраивание .base: ![[Имя.base#View]] — таблица базы из db-блока и её представлений.
    if (b.type !== 'code' && b.type !== 'canvas') {
      const baseRef = parseBaseEmbed((b.text ?? '').trim());
      if (baseRef) {
        out.push(
          renderBaseEmbedHtml(baseRef, {
            pages: opts.pages ?? [page],
            baseFiles: opts.baseFiles,
            blockId: b.id,
          }),
        );
        i += 1;
        continue;
      }
    }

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
                baseFiles: opts.baseFiles,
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

    // Вложенные документы: список дочерних страниц (parent === ключ текущей страницы).
    if (b.type === 'children') {
      const key = page.fileName ?? page.id;
      const kids = opts.pages ? opts.pages.filter((p) => p.parent === key) : [];
      const items = kids
        .map((k) => {
          const t = escapeHtml(k.title || tr("Без названия"));
          return `<li><a class="wikilink" href="#" data-wiki="${t}">${t}</a></li>`;
        })
        .join('');
      out.push(
        tr("<div data-block-id=\"{0}\" class=\"md-children\"><div class=\"md-children__head\">Вложенные документы</div>", b.id) +
          (kids.length
            ? `<ul>${items}</ul>`
            : `<p class="md-placeholder">${opts.pages ? tr("Вложенных документов нет") : tr("Вложенные документы")}</p>`) +
          '</div>',
      );
      i += 1;
      continue;
    }

    // Блок тегов: кликабельные чипы всех тегов страниц со счётчиком (клик — поиск страниц с тегом).
    if (b.type === 'tags') {
      const src = opts.pages && opts.pages.length ? opts.pages : [page];
      const tags = collectTagIndex(src);
      const chips = tags
        .map(
          (t) =>
            tr("<button type=\"button\" class=\"md-tag\" data-tag=\"{0}\" title=\"Показать страницы с тегом #{1}\">", escapeHtml(t.tag), escapeHtml(t.tag)) +
            `<span>#${escapeHtml(t.tag)}</span><span class="md-tag__count">${t.count}</span></button>`,
        )
        .join('');
      out.push(
        tr("<div data-block-id=\"{0}\" class=\"md-tags\"><div class=\"md-tags__head\">Теги</div>", b.id) +
          (tags.length
            ? `<div class="md-tags__list">${chips}</div>`
            : tr("<p class=\"md-placeholder\">Тегов пока нет</p>")) +
          '</div>',
      );
      i += 1;
      continue;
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
    out.push(renderBlockHtml(b, vars));
    i += 1;
  }
  return out.join('\n');
}
