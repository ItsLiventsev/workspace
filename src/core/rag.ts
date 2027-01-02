import { tr } from './i18n';
/**
 * Локальный RAG по заметкам itsnotes: чанки страниц по блокам/абзацам,
 * BM25-индекс, поиск с опциональным гибридным (эмбеддинги) скорингом и
 * сборка промпта с цитатами. Детерминированно, без сети и внешних зависимостей.
 */
import { isStopWord, stemWord, tokenize } from './heuristics';
import { estimateTokens } from './modelRouter';
import type { Page } from './types';

const DEFAULT_CHUNK_TOKENS = 160;

/** Типы блоков, которые не несут текста для поиска. */
const SKIP_BLOCK_TYPES = new Set([
  'canvas', 'db', 'divider', 'pagebreak', 'image', 'pdf', 'audio', 'video', 'tags', 'columns', 'children',
]);

export interface ChunkOptions {
  /** Максимальный размер чанка в токенах (по умолчанию 160). */
  maxTokens?: number;
}

export interface RagChunk {
  id: string;
  /** Порядковый номер чанка внутри страницы (с 0). */
  index: number;
  pageId: string;
  /** Ключ страницы для ссылок itsnotes:// (id или fileName). */
  pageKey: string;
  pageTitle: string;
  /** Основной блок чанка (первый). */
  blockId: string;
  blockIds: string[];
  text: string;
  tokens: number;
}

/** Делит текст на предложения (знаки конца предложения и переводы строк). */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Аварийное дробление длинной строки без пробелов на части не больше maxTokens. */
function hardSplit(text: string, maxTokens: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ch of text) {
    if (cur && estimateTokens(cur + ch) > maxTokens) {
      if (cur.trim()) out.push(cur.trim());
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Разбивает абзац на части не больше maxTokens по предложениям/словам/символам. */
function splitParagraph(paragraph: string, maxTokens: number): string[] {
  if (estimateTokens(paragraph) <= maxTokens) return [paragraph];
  const units: string[] = [];
  for (const sentence of splitSentences(paragraph)) {
    if (estimateTokens(sentence) <= maxTokens) {
      units.push(sentence);
      continue;
    }
    let cur = '';
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      const cand = cur ? `${cur} ${word}` : word;
      if (estimateTokens(cand) <= maxTokens) {
        cur = cand;
        continue;
      }
      if (cur) {
        units.push(cur);
        cur = '';
      }
      if (estimateTokens(word) <= maxTokens) cur = word;
      else for (const part of hardSplit(word, maxTokens)) units.push(part);
    }
    if (cur) units.push(cur);
  }
  const out: string[] = [];
  let cur = '';
  for (const unit of units) {
    const cand = cur ? `${cur} ${unit}` : unit;
    if (cur && estimateTokens(cand) > maxTokens) {
      out.push(cur);
      cur = unit;
    } else {
      cur = cand;
    }
  }
  if (cur) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Режет страницу на чанки по блокам и абзацам, склеивая мелкие соседние фрагменты. */
export function chunkPage(page: Page, opts: ChunkOptions = {}): RagChunk[] {
  if (!page || typeof page !== 'object') return [];
  const maxRaw = typeof opts.maxTokens === 'number' && Number.isFinite(opts.maxTokens)
    ? Math.floor(opts.maxTokens)
    : DEFAULT_CHUNK_TOKENS;
  const maxTokens = Math.max(1, maxRaw);
  const pageKey = String(page.id || page.fileName || 'page').trim() || 'page';
  const pageId = String(page.id || pageKey);
  const pageTitle = String(page.title ?? '');
  const blocks = Array.isArray(page.blocks) ? page.blocks : [];

  const pieces: Array<{ blockId: string; text: string; tokens: number }> = [];
  blocks.forEach((b, bi) => {
    if (!b || SKIP_BLOCK_TYPES.has(String(b.type))) return;
    const text = String(b.text ?? '').replace(/\r\n?/g, '\n').trim();
    if (!text) return;
    const blockId = String(b.id || `b${bi}`);
    for (const para of text.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)) {
      for (const part of splitParagraph(para, maxTokens)) {
        pieces.push({ blockId, text: part, tokens: estimateTokens(part) });
      }
    }
  });

  const chunks: RagChunk[] = [];
  let accTexts: string[] = [];
  let accBlockIds: string[] = [];
  let accFirstBlock = '';

  const flush = (): void => {
    if (accTexts.length === 0) return;
    const text = accTexts.join('\n\n');
    const idx = chunks.length;
    chunks.push({
      id: `${pageKey}::${idx}`,
      index: idx,
      pageId,
      pageKey,
      pageTitle,
      blockId: accFirstBlock,
      blockIds: accBlockIds.slice(),
      text,
      tokens: estimateTokens(text),
    });
    accTexts = [];
    accBlockIds = [];
    accFirstBlock = '';
  };

  for (const piece of pieces) {
    if (accTexts.length > 0) {
      const candidate = `${accTexts.join('\n\n')}\n\n${piece.text}`;
      if (estimateTokens(candidate) > maxTokens) flush();
    }
    if (accTexts.length === 0) accFirstBlock = piece.blockId;
    accTexts.push(piece.text);
    if (!accBlockIds.includes(piece.blockId)) accBlockIds.push(piece.blockId);
  }
  flush();
  return chunks;
}

export interface RagDoc {
  chunk: RagChunk;
  tf: Map<string, number>;
  len: number;
}

export interface RagIndex {
  chunks: RagChunk[];
  docs: RagDoc[];
  df: Map<string, number>;
  avgLen: number;
  n: number;
  k1: number;
  b: number;
}

export interface RagIndexOptions {
  maxTokens?: number;
}

/** Значимые термы текста: токенизация, без стоп-слов, со стеммингом. */
function contentTokens(text: string): string[] {
  const out: string[] = [];
  for (const tok of tokenize(text)) {
    if (isStopWord(tok)) continue;
    const st = stemWord(tok);
    if (st) out.push(st);
  }
  return out;
}

/** Строит BM25-индекс по всем страницам (заголовок страницы учитывается в термах). */
export function buildRagIndex(pages: Page[], opts: RagIndexOptions = {}): RagIndex {
  const list = Array.isArray(pages) ? pages.filter((p): p is Page => Boolean(p)) : [];
  const chunks: RagChunk[] = [];
  for (const page of list) {
    chunks.push(...chunkPage(page, { maxTokens: opts.maxTokens }));
  }
  const docs: RagDoc[] = [];
  const df = new Map<string, number>();
  let totalLen = 0;
  for (const chunk of chunks) {
    const tokens = contentTokens(`${chunk.pageTitle}\n${chunk.text}`);
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const term of tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
    docs.push({ chunk, tf, len: tokens.length });
    totalLen += tokens.length;
  }
  const n = chunks.length;
  return {
    chunks,
    docs,
    df,
    avgLen: n > 0 ? totalLen / n : 0,
    n,
    k1: 1.5,
    b: 0.75,
  };
}

/** Экранирует подпись markdown-ссылки. */
function escapeLinkText(title: string): string {
  const t = String(title ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .trim();
  return t || tr("Без названия");
}

/** Ссылка itsnotes на блок страницы. */
export function ragUrl(pageKey: string, blockId: string): string {
  return `itsnotes://page/${encodeURIComponent(String(pageKey ?? ''))}#${encodeURIComponent(String(blockId ?? ''))}`;
}

/** Цитата в формате `[Название](itsnotes://page/<key>#<blockId>)`. */
export function formatCitation(pageTitle: string, pageKey: string, blockId: string): string {
  return `[${escapeLinkText(pageTitle)}](${ragUrl(pageKey, blockId)})`;
}

export interface RagHit {
  chunk: RagChunk;
  pageId: string;
  pageKey: string;
  pageTitle: string;
  blockId: string;
  blockIds: string[];
  /** Итоговая оценка (BM25 или гибридная). */
  score: number;
  /** Чистая оценка BM25. */
  bm25: number;
  /** Косинусная близость эмбеддингов (0..1), если провайдер использовался. */
  cosine?: number;
  matchedTerms: string[];
  url: string;
  citation: string;
}

function makeHit(
  chunk: RagChunk,
  score: number,
  bm25: number,
  cosine: number | undefined,
  matchedTerms: string[],
): RagHit {
  const hit: RagHit = {
    chunk,
    pageId: chunk.pageId,
    pageKey: chunk.pageKey,
    pageTitle: chunk.pageTitle,
    blockId: chunk.blockId,
    blockIds: chunk.blockIds.slice(),
    score,
    bm25,
    matchedTerms: matchedTerms.slice(),
    url: ragUrl(chunk.pageKey, chunk.blockId),
    citation: formatCitation(chunk.pageTitle, chunk.pageKey, chunk.blockId),
  };
  if (cosine !== undefined) hit.cosine = cosine;
  return hit;
}

export interface RetrieveOptions {
  limit?: number;
  k1?: number;
  b?: number;
  minScore?: number;
  /** Провайдер эмбеддингов для гибридного скоринга. */
  embeddingProvider?: EmbeddingProvider;
  /** Вес косинусной близости в гибридной оценке, 0..1 (по умолчанию 0.4). */
  embeddingWeight?: number;
  /** Готовые эмбеддинги чанков (по порядку index.chunks), чтобы не считать их заново. */
  embeddings?: number[][];
}

function limitOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 5;
}

function resolveLimit(optsOrLimit: number | RetrieveOptions | undefined): number {
  if (typeof optsOrLimit === 'number') return limitOf(optsOrLimit);
  return limitOf(optsOrLimit?.limit);
}

/** Синхронный BM25-поиск по готовому индексу. */
export function retrieveBm25(
  query: string,
  index: RagIndex,
  optsOrLimit: number | RetrieveOptions = {},
): RagHit[] {
  const opts: RetrieveOptions = typeof optsOrLimit === 'number' ? { limit: optsOrLimit } : (optsOrLimit ?? {});
  const limit = resolveLimit(optsOrLimit);
  if (limit === 0 || !index || !Array.isArray(index.chunks) || index.chunks.length === 0) return [];
  const q = typeof query === 'string' ? query : '';
  if (!q.trim()) return [];
  const qtf = new Map<string, number>();
  for (const t of contentTokens(q)) qtf.set(t, (qtf.get(t) ?? 0) + 1);
  if (qtf.size === 0) return [];

  const n = index.n || index.docs.length;
  const k1 = typeof opts.k1 === 'number' && Number.isFinite(opts.k1) && opts.k1 >= 0 ? opts.k1 : index.k1;
  const bRaw = typeof opts.b === 'number' && Number.isFinite(opts.b) ? opts.b : index.b;
  const b = Math.min(1, Math.max(0, bRaw));
  const avgdl = index.avgLen > 0 ? index.avgLen : 1;
  const minScore = typeof opts.minScore === 'number' && Number.isFinite(opts.minScore) ? opts.minScore : 0;

  const hits: RagHit[] = [];
  index.docs.forEach((doc) => {
    if (doc.len === 0) return;
    let score = 0;
    const matched: string[] = [];
    for (const [term, qCount] of qtf) {
      const tf = doc.tf.get(term) ?? 0;
      if (tf === 0) continue;
      matched.push(term);
      const df = index.df.get(term) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      const denom = tf + k1 * (1 - b + b * (doc.len / avgdl));
      score += (qCount * idf * (tf * (k1 + 1))) / denom;
    }
    if (score <= 0 || matched.length === 0 || score < minScore) return;
    matched.sort((x, y) => x.localeCompare(y, 'ru'));
    hits.push(makeHit(doc.chunk, score, score, undefined, matched));
  });
  hits.sort(
    (x, y) =>
      y.score - x.score ||
      x.chunk.id.localeCompare(y.chunk.id) ||
      x.blockId.localeCompare(y.blockId),
  );
  return hits.slice(0, limit);
}

/** Провайдер эмбеддингов (в тестах — детерминированная заглушка). */
export interface EmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>;
}

function isValidVector(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((x) => typeof x === 'number' && Number.isFinite(x))
  );
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * Поиск по индексу: BM25, а при наличии EmbeddingProvider — гибридный
 * скоринг (нормированный BM25 + косинусная близость). При ошибке провайдера
 * или некорректных векторах тихо возвращается чистый BM25.
 */
export async function retrieve(
  query: string,
  index: RagIndex,
  limitOrOpts: number | RetrieveOptions = {},
): Promise<RagHit[]> {
  const opts: RetrieveOptions = typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : (limitOrOpts ?? {});
  const limit = resolveLimit(limitOrOpts);
  if (limit === 0 || !index || !Array.isArray(index.chunks) || index.chunks.length === 0) return [];
  const q = typeof query === 'string' ? query : '';
  if (!q.trim()) return [];

  const allLexical = retrieveBm25(q, index, { ...opts, limit: index.chunks.length });
  const provider = opts.embeddingProvider;
  if (!provider) return allLexical.slice(0, limit);

  try {
    const chunks = index.chunks;
    let vectors: number[][] | null = null;
    let queryVector: number[] | null = null;
    const pre =
      Array.isArray(opts.embeddings) &&
      opts.embeddings.length === chunks.length &&
      opts.embeddings.every(isValidVector)
        ? opts.embeddings
        : null;
    if (pre) {
      const res = await provider.embed([q]);
      if (!Array.isArray(res) || res.length < 1 || !isValidVector(res[0])) {
        return allLexical.slice(0, limit);
      }
      queryVector = res[0];
      vectors = pre;
    } else {
      const texts = [q, ...chunks.map((c) => c.text)];
      const res = await provider.embed(texts);
      if (!Array.isArray(res) || res.length < texts.length || !isValidVector(res[0])) {
        return allLexical.slice(0, limit);
      }
      queryVector = res[0];
      const rest = res.slice(1, 1 + chunks.length);
      if (rest.length !== chunks.length || !rest.every(isValidVector)) {
        return allLexical.slice(0, limit);
      }
      vectors = rest;
    }
    if (!queryVector || !vectors) return allLexical.slice(0, limit);
    const qVec: number[] = queryVector;
    const vecs: number[][] = vectors;
    const dim = qVec.length;
    if (!vecs.every((v) => v.length === dim)) return allLexical.slice(0, limit);

    const wRaw = typeof opts.embeddingWeight === 'number' && Number.isFinite(opts.embeddingWeight)
      ? opts.embeddingWeight
      : 0.4;
    const weight = Math.min(1, Math.max(0, wRaw));
    const minScore = typeof opts.minScore === 'number' && Number.isFinite(opts.minScore) ? opts.minScore : 0;

    const lexByChunk = new Map<RagChunk, { score: number; matched: string[] }>();
    for (const h of allLexical) lexByChunk.set(h.chunk, { score: h.bm25, matched: h.matchedTerms });
    let maxBm25 = 0;
    for (const h of allLexical) maxBm25 = Math.max(maxBm25, h.bm25);

    const pos = new Map<RagChunk, number>();
    chunks.forEach((c, i) => pos.set(c, i));

    const combined: RagHit[] = [];
    chunks.forEach((chunk, i) => {
      const lex = lexByChunk.get(chunk);
      const bm25 = lex ? lex.score : 0;
      const norm = maxBm25 > 0 ? bm25 / maxBm25 : 0;
      const cos = Math.max(0, Math.min(1, cosine(qVec, vecs[i])));
      const score = (1 - weight) * norm + weight * cos;
      if (score <= 0 || score < minScore) return;
      combined.push(makeHit(chunk, score, bm25, cos, lex ? lex.matched : []));
    });
    combined.sort(
      (x, y) =>
        y.score - x.score ||
        (pos.get(x.chunk) ?? 0) - (pos.get(y.chunk) ?? 0) ||
        x.chunk.id.localeCompare(y.chunk.id),
    );
    return combined.slice(0, limit);
  } catch {
    return allLexical.slice(0, limit);
  }
}

export interface RagPromptOptions {
  /** Сколько фрагментов включить в промпт (по умолчанию 6). */
  maxHits?: number;
  /** Максимум символов текста одного фрагмента (по умолчанию 600). */
  maxCharsPerHit?: number;
}

/** Собирает промпт для модели: вопрос + пронумерованные фрагменты с цитатами. */
export function buildRagPrompt(query: string, hits: RagHit[], opts: RagPromptOptions = {}): string {
  const q = typeof query === 'string' ? query.trim() : '';
  const list = Array.isArray(hits) ? hits.filter((h): h is RagHit => Boolean(h)) : [];
  const maxHitsRaw = typeof opts.maxHits === 'number' && Number.isFinite(opts.maxHits)
    ? Math.floor(opts.maxHits)
    : 6;
  const maxHits = Math.max(0, maxHitsRaw);
  const maxCharsRaw = typeof opts.maxCharsPerHit === 'number' && Number.isFinite(opts.maxCharsPerHit)
    ? Math.floor(opts.maxCharsPerHit)
    : 600;
  const maxChars = Math.max(1, maxCharsRaw);

  const chosen = list.slice(0, maxHits);
  const lines: string[] = [
    tr("Ответь на вопрос по заметкам, опираясь только на приведённые фрагменты."),
    tr("Если в фрагментах нет ответа, так и скажи; не выдумывай факты и не ссылайся на внешние источники."),
  ];
  if (chosen.length > 0) {
    lines.push(tr("Указывай источники ссылками вида [Название](itsnotes://page/<ключ>#<блок>)."));
  }
  lines.push('', tr("Вопрос: {0}", q), '');
  if (chosen.length === 0) {
    lines.push(tr("Фрагменты не найдены: в заметках нет подходящих записей."));
    return lines.join('\n');
  }
  lines.push(tr("Фрагменты:"));
  chosen.forEach((hit, i) => {
    const rawText = String(hit.chunk?.text ?? '').trim();
    const snippet =
      rawText.length > maxChars
        ? `${rawText.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`
        : rawText;
    const citation =
      hit.citation || formatCitation(hit.pageTitle ?? '', hit.pageKey ?? '', hit.blockId ?? '');
    lines.push('');
    lines.push(`[${i + 1}] ${citation}`);
    lines.push(snippet);
  });
  return lines.join('\n');
}
