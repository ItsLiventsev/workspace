import { newId } from './ids';
import type { CommentReply, Page, PageComment } from './types';

export interface QuoteRange {
  start: number;
  end: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Находит цитату комментария в тексте блока: точное совпадение, затем без учёта
 * регистра, затем с произвольными пробелами/переносами между словами.
 * Возвращает диапазон [start, end) или null.
 */
export function findQuoteRange(text: string, quote: string): QuoteRange | null {
  const t = text ?? '';
  const q = (quote ?? '').trim();
  if (!q) return null;
  let idx = t.indexOf(q);
  if (idx >= 0) return { start: idx, end: idx + q.length };
  idx = t.toLowerCase().indexOf(q.toLowerCase());
  if (idx >= 0) return { start: idx, end: idx + q.length };
  const parts = q.split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (parts.length > 1) {
    const re = new RegExp(parts.join('\\s+'), 'i');
    const m = re.exec(t);
    if (m) return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/**
 * Приближённый поиск цитаты после правок текста: пробует укорачивать цитату
 * с концов по словам (не короче ~60% слов и хотя бы одно слово) и находит
 * сохранившийся фрагмент в новом тексте блока.
 */
export function approximateQuoteRange(text: string, quote: string): QuoteRange | null {
  const t = text ?? '';
  const q = (quote ?? '').trim();
  if (!t.trim() || !q) return null;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const exact = findQuoteRange(t, q);
  if (exact) return exact;
  const minWords = Math.max(1, Math.min(words.length, Math.ceil(words.length * 0.6)));
  if (words.length === 1) return null;
  for (let cut = 1; cut <= words.length - minWords; cut++) {
    const prefix = words.slice(0, words.length - cut).join(' ');
    const r1 = findQuoteRange(t, prefix);
    if (r1) return r1;
    const tail = words.slice(cut).join(' ');
    const r2 = findQuoteRange(t, tail);
    if (r2) return r2;
  }
  return null;
}

/**
 * Переякоривает комментарии после правки текста блоков: если точная цитата
 * больше не находится, но сохранился похожий фрагмент — цитата обновляется
 * под фактический текст (и подсветка снова работает). Возвращает страницу
 * без изменений, если переякоривать нечего.
 *
 * `approximate: false` отключает усечение цитаты по сохранившимся словам —
 * используется при вводе текста в редакторе, чтобы промежуточный набор не
 * «обрезал» цитату; приближённое переякоривание выполняется при открытии страницы.
 */
export function reanchorComments(page: Page, opts: { approximate?: boolean } = {}): Page {
  const list = commentsOf(page);
  if (!list.length) return page;
  const blocks = page.blocks ?? [];
  let changed = false;
  const next = list.map((c) => {
    if (!c.quote) return c;
    const block = blocks.find((b) => b.id === c.blockId);
    if (!block) return c;
    const text = block.text ?? '';
    const exact = findQuoteRange(text, c.quote);
    if (exact) {
      const matched = text.slice(exact.start, exact.end);
      if (matched === c.quote) return c;
      changed = true;
      return { ...c, quote: matched };
    }
    if (opts.approximate === false) return c;
    const r = approximateQuoteRange(text, c.quote);
    if (!r) return c;
    const matched = text.slice(r.start, r.end);
    if (matched === c.quote) return c;
    changed = true;
    return { ...c, quote: matched };
  });
  return changed ? { ...page, comments: next } : page;
}

/** Цитата комментария не находится в тексте блока (якорь потерян после правок). */
export function commentAnchorLost(page: Page, comment: PageComment): boolean {
  if (!comment.quote) return false;
  const block = (page.blocks ?? []).find((b) => b.id === comment.blockId);
  if (!block) return true;
  return findQuoteRange(block.text ?? '', comment.quote) === null;
}

/** Ссылка (deep-link) на комментарий: `<адрес>#comment=<id>`. */
export function commentLink(base: string, commentId: string): string {
  const clean = (base ?? '').split('#')[0];
  return `${clean}#comment=${encodeURIComponent(commentId)}`;
}

/** Извлекает id комментария из hash адреса (`#comment=<id>`). */
export function parseCommentHash(hash: string): string | null {
  const m = /(?:^#|&)comment=([^&]+)/.exec(hash ?? '');
  if (!m) return null;
  try {
    const id = decodeURIComponent(m[1]);
    return id || null;
  } catch {
    return m[1] || null;
  }
}

/** Находит страницу, к комментарию которой ведёт deep-link. */
export function findCommentPage(pages: Page[], commentId: string | null | undefined): Page | undefined {
  if (!commentId) return undefined;
  return (pages ?? []).find((p) => commentsOf(p).some((c) => c.id === commentId));
}

export function commentsOf(page: Page): PageComment[] {
  return page.comments ?? [];
}

export function openComments(page: Page): PageComment[] {
  return commentsOf(page).filter((c) => !c.resolved);
}

export function resolvedComments(page: Page): PageComment[] {
  return commentsOf(page).filter((c) => !!c.resolved);
}

/** Число нерешённых комментариев (для бейджа на панели). */
export function commentCount(page: Page): number {
  return openComments(page).length;
}

export interface NewCommentInput {
  blockId: string;
  quote: string;
  text: string;
  author?: string;
}

/** Добавляет комментарий к фрагменту текста блока. */
export function addComment(page: Page, input: NewCommentInput): Page {
  const text = (input.text ?? '').trim();
  if (!text) return page;
  const comment: PageComment = {
    id: newId('c'),
    blockId: input.blockId,
    quote: (input.quote ?? '').trim(),
    text,
    createdAt: new Date().toISOString(),
    ...(input.author ? { author: input.author } : {}),
  };
  return { ...page, comments: [...commentsOf(page), comment] };
}

function mapComment(
  page: Page,
  id: string,
  fn: (c: PageComment) => PageComment | null,
): Page {
  const list = commentsOf(page);
  let changed = false;
  const next: PageComment[] = [];
  for (const c of list) {
    if (c.id !== id) {
      next.push(c);
      continue;
    }
    changed = true;
    const updated = fn(c);
    if (updated) next.push(updated);
  }
  return changed ? { ...page, comments: next } : page;
}

/** Меняет текст комментария. Пустой текст не применяется. */
export function updateCommentText(page: Page, id: string, text: string): Page {
  const t = (text ?? '').trim();
  if (!t) return page;
  return mapComment(page, id, (c) => ({ ...c, text: t }));
}

/** Помечает комментарий решённым или возвращает в работу. */
export function setCommentResolved(page: Page, id: string, resolved: boolean): Page {
  return mapComment(page, id, (c) => ({ ...c, resolved: resolved ? true : undefined }));
}

/** Удаляет комментарий вместе с ответами. */
export function deleteComment(page: Page, id: string): Page {
  return mapComment(page, id, () => null);
}

/** Добавляет ответ в ветку комментария. */
export function addReply(page: Page, id: string, text: string, author?: string): Page {
  const t = (text ?? '').trim();
  if (!t) return page;
  const reply: CommentReply = {
    id: newId('r'),
    text: t,
    createdAt: new Date().toISOString(),
    ...(author ? { author } : {}),
  };
  return mapComment(page, id, (c) => ({ ...c, replies: [...(c.replies ?? []), reply] }));
}

/** Удаляет ответ из ветки комментария. */
export function deleteReply(page: Page, id: string, replyId: string): Page {
  return mapComment(page, id, (c) => ({
    ...c,
    replies: (c.replies ?? []).filter((r) => r.id !== replyId),
  }));
}

/**
 * Находит активный (нерешённый) комментарий, чья цитата покрывает позицию
 * курсора в тексте блока (для клика по подсвеченному фрагменту).
 */
export function commentAtOffset(
  comments: PageComment[],
  blockId: string,
  offset: number,
  text: string,
): PageComment | undefined {
  for (const c of comments) {
    if (c.resolved || c.blockId !== blockId) continue;
    const r = findQuoteRange(text, c.quote);
    if (!r) continue;
    if (offset >= r.start && offset <= r.end) return c;
  }
  return undefined;
}

/** Нормализует комментарии из frontmatter (защита от битых данных). */
export function normalizeComments(raw: unknown): PageComment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PageComment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const id = typeof o.id === 'string' && o.id ? o.id : newId('c');
    const blockId = typeof o.blockId === 'string' ? o.blockId : '';
    const quote = typeof o.quote === 'string' ? o.quote : '';
    const text = typeof o.text === 'string' ? o.text : '';
    if (!text) continue;
    const replies: CommentReply[] = Array.isArray(o.replies)
      ? (o.replies as unknown[])
          .map((r) => {
            if (!r || typeof r !== 'object') return null;
            const ro = r as Record<string, unknown>;
            const rtext = typeof ro.text === 'string' ? ro.text : '';
            if (!rtext) return null;
            return {
              id: typeof ro.id === 'string' && ro.id ? ro.id : newId('r'),
              text: rtext,
              createdAt: typeof ro.createdAt === 'string' ? ro.createdAt : '',
              ...(typeof ro.author === 'string' && ro.author ? { author: ro.author } : {}),
            } as CommentReply;
          })
          .filter((x): x is CommentReply => x !== null)
      : [];
    out.push({
      id,
      blockId,
      quote,
      text,
      createdAt: typeof o.createdAt === 'string' ? o.createdAt : '',
      ...(typeof o.author === 'string' && o.author ? { author: o.author } : {}),
      ...(replies.length ? { replies } : {}),
      ...(o.resolved === true ? { resolved: true } : {}),
    });
  }
  return out.length ? out : undefined;
}

/** Короткая дата-время комментария для панели (ЧЧ:ММ, сегодня / ДД.ММ). */
export function formatCommentTime(iso: string, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hhmm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return hhmm;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const y = d.getFullYear() === now.getFullYear() ? '' : `.${d.getFullYear()}`;
  return `${dd}.${mm}${y} ${hhmm}`;
}
