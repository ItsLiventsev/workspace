import { tr } from './i18n';
import { newId } from './ids';
import { normalizeComments } from './comments';
import { normalizeBlockColor } from './blockColors';
import { normalizeLang } from './highlight';
import type { Block, Page } from './types';

/** Безопасное имя файла страницы: заголовок = имя файла. */
export function slugifyTitle(title: string): string {
  const cleaned = (title || tr("Без названия"))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  const base = cleaned || tr("Без названия");
  return base.slice(0, 80);
}

export function uniqueFileName(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let i = 2;
  while (used.has(`${base} ${i}`)) i += 1;
  const name = `${base} ${i}`;
  used.add(name);
  return name;
}

function yamlValue(v: unknown): string {
  if (v === undefined || v === null) return '""';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return `[${v.map((x) => yamlValue(x)).join(', ')}]`;
  return JSON.stringify(String(v));
}

/** Служебная строка стиля блока: `<!-- itsnotes-style {"bg":"#…"} -->`. */
function serializeBlockStyle(b: Block): string {
  const payload: Record<string, string> = {};
  const bg = normalizeBlockColor(b.bg);
  const color = normalizeBlockColor(b.color);
  if (bg) payload.bg = bg;
  if (color) payload.color = color;
  if (!bg && !color) return '';
  return `<!-- itsnotes-style ${JSON.stringify(payload)} -->`;
}

export function serializeBlock(b: Block): string {
  const body = serializeBlockBody(b);
  const style = serializeBlockStyle(b);
  return style ? `${body}\n${style}` : body;
}

function serializeBlockBody(b: Block): string {
  const text = b.text ?? '';
  const indent = '  '.repeat(b.indent ?? 0);
  switch (b.type) {
    case 'h1':
      return `# ${text}`;
    case 'h2':
      return `## ${text}`;
    case 'h3':
      return `### ${text}`;
    case 'bullets':
      return `${indent}- ${text}`;
    case 'ordered':
      return `${indent}1. ${text}`;
    case 'todo':
      return `${indent}- [${b.checked ? 'x' : ' '}] ${text}`;
    case 'quote':
      return `> ${text}`;
    case 'callout': {
      const variant =
        b.caption === 'warning' || b.caption === 'tip' ? b.caption : 'note';
      return `> [!${variant}] ${text}`;
    }
    case 'code': {
      // Язык блока кода хранится в info-строке fence: ```js.
      const lang = normalizeLang(b.language);
      return '```' + lang + '\n' + text + '\n```';
    }
    case 'divider':
      return '---';
    case 'image':
      return `![${b.caption ?? ''}](${b.srcAsset ?? b.src ?? ''})`;
    case 'canvas':
      return `<!-- itsnotes:canvas ${b.sketchFile ?? `sketches/${b.id}.json`} -->`;
    case 'pdf':
      return `<!-- itsnotes:pdf ${b.srcAsset ?? b.src ?? ''} -->`;
    case 'table':
      return (b.text ?? '').trim();
    case 'db':
      return '```itsnotes-db\n' + (b.text ?? '') + '\n```';
    case 'mermaid':
      return '```mermaid\n' + (b.text ?? '') + '\n```';
    case 'children':
      return '<!-- itsnotes:children -->';
    case 'tags':
      return '<!-- itsnotes:tags -->';
    case 'pagebreak':
      return '<!-- itsnotes:pagebreak -->';
    case 'audio':
      return `<!-- itsnotes:audio ${b.srcAsset ?? b.src ?? ''} -->`;
    case 'video':
      return `<!-- itsnotes:video ${b.srcAsset ?? b.src ?? ''} -->`;
    case 'link':
      return `<!-- itsnotes:link ${b.srcAsset ?? b.src ?? ''} -->`;
    case 'toggle':
      return `:::toggle ${b.caption ?? ''}\n${text}\n:::`;
    case 'math':
      return '```math\n' + text + '\n```';
    case 'metric':
      return '```metric\n' + text + '\n```';
    case 'columns':
      return '```itsnotes-columns\n' + text + '\n```';
    default:
      return text;
  }
}

/** Известные ключи frontmatter, которые разбираются в поля Page; остальные — в properties. */
const KNOWN_FRONTMATTER_KEYS = new Set([
  'title',
  'icon',
  'iconColor',
  'tags',
  'created',
  'edited',
  'parent',
  'pinned',
  'comments',
  'kind',
]);

const PROPERTY_KEY_RE = /^[\p{L}\p{N}_-]+$/u;

export function serializePage(page: Page): string {
  const propertyLines = Object.entries(page.properties ?? {})
    .filter(([k]) => PROPERTY_KEY_RE.test(k) && !KNOWN_FRONTMATTER_KEYS.has(k))
    .map(([k, v]) => `${k}: ${yamlValue(v)}`);
  const fm = [
    '---',
    `title: ${yamlValue(page.title)}`,
    `icon: ${yamlValue(page.icon ?? '')}`,
    `iconColor: ${yamlValue(page.iconColor ?? '')}`,
    `tags: ${yamlValue(page.tags ?? [])}`,
    `created: ${yamlValue(page.created ?? '')}`,
    `edited: ${yamlValue(page.edited ?? '')}`,
    `parent: ${yamlValue(page.parent ?? '')}`,
    `pinned: ${yamlValue(page.pinned ?? false)}`,
    // Доска: страница только с канвасом на всю страницу.
    ...(page.kind === 'board' ? ['kind: board'] : []),
    ...propertyLines,
    // Комментарии храним одной JSON-строкой во frontmatter; пустой список не пишем.
    ...(page.comments && page.comments.length ? [`comments: ${JSON.stringify(page.comments)}`] : []),
    '---',
  ].join('\n');

  const blocks = page.blocks.map(serializeBlock).filter((s) => s !== '');
  return `${fm}\n\n${blocks.join('\n\n')}\n`;
}

function parseFrontmatter(md: string): { meta: Record<string, unknown>; body: string } {
  if (!md.startsWith('---')) return { meta: {}, body: md };
  const end = md.indexOf('\n---', 3);
  if (end < 0) return { meta: {}, body: md };
  const head = md.slice(3, end).trim();
  const body = md.slice(end + 4).replace(/^\r?\n/, '');
  const meta: Record<string, unknown> = {};
  for (const line of head.split(/\r?\n/)) {
    const m = /^([\p{L}\p{N}_-]+):\s*(.*)$/u.exec(line.trim());
    if (!m) continue;
    const key = m[1];
    const raw = m[2].trim();
    if (raw === 'true') meta[key] = true;
    else if (raw === 'false') meta[key] = false;
    else if (/^-?\d+(\.\d+)?$/.test(raw)) meta[key] = Number(raw);
    else if (raw.startsWith('[') || raw.startsWith('"')) {
      try {
        meta[key] = JSON.parse(raw);
      } catch {
        meta[key] = raw;
      }
    } else meta[key] = raw;
  }
  return { meta, body };
}

/** Строка markdown-таблицы: начинается и заканчивается `|`. */
function isTableRow(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

/** Строка-разделитель markdown-таблицы: `| --- | :---: | ---: |`. */
function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

/** Тело markdown → массив блоков (используется в parsePage и при вставке markdown). */
export function parseMarkdown(body: string): Block[] {
  const blocks: Block[] = [];
  const lines = body.split(/\r?\n/);
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    if (line.startsWith('```')) {
      // Info-строка fence: первое слово — язык/тип блока (```js, ```python, ```mermaid).
      const info = line.slice(3).trim().toLowerCase().split(/\s+/)[0] ?? '';
      const lang = info;
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      // Ограждённые блоки хранят особые типы: ```itsnotes-db — JSON базы (core/db.ts),
      // ```mermaid — исходник диаграммы (core/mermaid.ts), остальное — обычный код.
      const fenceType: Block['type'] =
        lang === 'itsnotes-db'
          ? 'db'
          : lang === 'itsnotes-columns'
            ? 'columns'
            : lang === 'mermaid'
              ? 'mermaid'
              : lang === 'math'
                ? 'math'
                : lang === 'metric'
                  ? 'metric'
                  : 'code';
      const block: Block = { id: newId(), type: fenceType, text: buf.join('\n') };
      if (fenceType === 'code') {
        const language = normalizeLang(lang);
        if (language) block.language = language;
      }
      blocks.push(block);
      continue;
    }

    const trimmed = line.trim();

    // Стиль предыдущего блока (фон/цвет текста): комментарий сразу после него.
    const styleMc = /^<!--\s*itsnotes-style\s+(\{[\s\S]*\})\s*-->$/.exec(trimmed);
    if (styleMc) {
      const last = blocks[blocks.length - 1];
      if (last) {
        try {
          const data = JSON.parse(styleMc[1]) as { bg?: unknown; color?: unknown };
          const bg = normalizeBlockColor(data.bg);
          const color = normalizeBlockColor(data.color);
          if (bg) last.bg = bg;
          if (color) last.color = color;
        } catch {
          /* повреждённая метка стиля игнорируется */
        }
      }
      i += 1;
      continue;
    }

    // Сворачиваемый блок: :::toggle Заголовок … :::
    const toggleOpen = /^:::toggle(?:\s+(.*))?$/.exec(trimmed);
    if (toggleOpen) {
      const summary = (toggleOpen[1] ?? '').trim();
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== ':::') {
        buf.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blocks.push({ id: newId(), type: 'toggle', text: buf.join('\n').replace(/\n+$/, ''), caption: summary });
      continue;
    }

    if (trimmed === '<!-- itsnotes:children -->') {
      blocks.push({ id: newId(), type: 'children', text: '' });
      i += 1;
      continue;
    }

    if (trimmed === '<!-- itsnotes:tags -->') {
      blocks.push({ id: newId(), type: 'tags', text: '' });
      i += 1;
      continue;
    }

    if (trimmed === '<!-- itsnotes:pagebreak -->') {
      blocks.push({ id: newId(), type: 'pagebreak', text: '' });
      i += 1;
      continue;
    }

    const mediaMc =
      /^<!--\s*itsnotes:(audio|video|link)\s+(.*?)\s*-->$/.exec(trimmed);
    if (mediaMc) {
      blocks.push({
        id: newId(),
        type: mediaMc[1] as 'audio' | 'video' | 'link',
        text: '',
        src: mediaMc[2] ?? '',
      });
      i += 1;
      continue;
    }

    const canvas = /^<!--\s*itsnotes:canvas\s+(.+?)\s*-->$/.exec(trimmed);
    if (canvas) {
      blocks.push({ id: newId(), type: 'canvas', text: '', sketchFile: canvas[1] });
      i += 1;
      continue;
    }

    const pdf = /^<!--\s*itsnotes:pdf\s+(.+?)\s*-->$/.exec(trimmed);
    if (pdf) {
      blocks.push({ id: newId(), type: 'pdf', text: '', src: pdf[1] });
      i += 1;
      continue;
    }

    const img = /^!\[(.*?)\]\((.*?)\)$/.exec(trimmed);
    if (img) {
      blocks.push({ id: newId(), type: 'image', text: '', caption: img[1], src: img[2] });
      i += 1;
      continue;
    }

    if (trimmed === '---') {
      blocks.push({ id: newId(), type: 'divider', text: '' });
      i += 1;
      continue;
    }

    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push({ id: newId(), type: (`h${h[1].length}`) as Block['type'], text: h[2] });
      i += 1;
      continue;
    }

    const todo = /^(\s*)[-*]\s+\[([ xX])\]\s?(.*)$/.exec(line);
    if (todo) {
      blocks.push({
        id: newId(),
        type: 'todo',
        text: todo[3],
        checked: todo[2].toLowerCase() === 'x',
        indent: Math.floor(todo[1].length / 2),
      });
      i += 1;
      continue;
    }

    const bullets = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (bullets) {
      blocks.push({
        id: newId(),
        type: 'bullets',
        text: bullets[2],
        indent: Math.floor(bullets[1].length / 2),
      });
      i += 1;
      continue;
    }

    const ordered = /^(\s*)\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      blocks.push({
        id: newId(),
        type: 'ordered',
        text: ordered[2],
        indent: Math.floor(ordered[1].length / 2),
      });
      i += 1;
      continue;
    }

    const callout = /^>\s*\[!(note|warning|tip)\]\s?(.*)$/i.exec(line);
    if (callout) {
      blocks.push({
        id: newId(),
        type: 'callout',
        text: callout[2],
        ...(callout[1].toLowerCase() !== 'note' ? { caption: callout[1].toLowerCase() } : {}),
      });
      i += 1;
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      blocks.push({ id: newId(), type: 'quote', text: quote[1] });
      i += 1;
      continue;
    }

    // Markdown-таблица: строка `| a | b |`, под ней разделитель `| --- | --- |`.
    if (isTableRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const buf: string[] = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && isTableRow(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      // Метаданные таблицы (ширины, типы колонок, итоги) — комментарий сразу после таблицы.
      if (i < lines.length && /^<!--\s*itsnotes-table\b.*-->$/.test(lines[i].trim())) {
        buf.push(lines[i].trim());
        i += 1;
      }
      blocks.push({ id: newId(), type: 'table', text: buf.join('\n') });
      continue;
    }

    blocks.push({ id: newId(), type: 'p', text: line });
    i += 1;
  }

  return blocks;
}

export function parsePage(md: string, id = newId('p')): Page {
  const { meta, body } = parseFrontmatter(md);
  const blocks = parseMarkdown(body);

  const title = typeof meta.title === 'string' && meta.title ? meta.title : tr("Без названия");
  const tags = Array.isArray(meta.tags) ? (meta.tags as unknown[]).map(String) : [];
  const comments = normalizeComments(meta.comments);
  const properties: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (KNOWN_FRONTMATTER_KEYS.has(k)) continue;
    if (v === undefined || v === null) continue;
    if (!PROPERTY_KEY_RE.test(k)) continue;
    properties[k] = Array.isArray(v) ? v.map(String).join(', ') : String(v);
  }
  return {
    id,
    title,
    ...(meta.kind === 'board' ? { kind: 'board' as const } : {}),
    icon: typeof meta.icon === 'string' && meta.icon ? meta.icon : undefined,
    iconColor: typeof meta.iconColor === 'string' && meta.iconColor ? meta.iconColor : undefined,
    tags,
    blocks: blocks.length ? blocks : [{ id: newId(), type: 'p', text: '' }],
    created: typeof meta.created === 'string' && meta.created ? meta.created : undefined,
    edited: typeof meta.edited === 'string' && meta.edited ? meta.edited : undefined,
    parent: typeof meta.parent === 'string' && meta.parent ? meta.parent : undefined,
    pinned: meta.pinned === true,
    ...(Object.keys(properties).length ? { properties } : {}),
    ...(comments ? { comments } : {}),
  };
}
