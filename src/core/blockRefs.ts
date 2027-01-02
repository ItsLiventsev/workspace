import { tr } from './i18n';
import type { Block, Page } from './types';
import { keyOf } from './pages';

/** Максимальная глубина трансклюзии (защита от бесконечной вложенности). */
export const BLOCK_REF_MAX_DEPTH = 3;

/** Максимальное число узлов дерева трансклюзии. */
export const BLOCK_REF_MAX_NODES = 200;

/**
 * Ссылка на блок: `((blockId))` или `((blockId|подпись))`.
 * Трансклюзия — та же ссылка с восклицательным знаком: `!((blockId))`.
 * Поддерживается уточнение страницы: `((pageKey#blockId))`.
 */
export const BLOCK_REF_RE = /(!?)\(\(([^()\n]{1,200}?)(?:\|([^()\n]{1,200}?))?\)\)/g;

export interface BlockRef {
  /** Исходный фрагмент вместе со скобками. */
  raw: string;
  /** Идентификатор блока или `pageKey#blockId`. */
  id: string;
  /** Подпись после `|`, если задана. */
  alias?: string;
  /** Трансклюзия (`!((…))`). */
  embed: boolean;
  /** Позиция начала в тексте. */
  start: number;
  /** Позиция конца (не включительно). */
  end: number;
}

export interface ResolvedBlockRef {
  ref: BlockRef;
  page?: Page;
  block?: Block;
  resolved: boolean;
}

export interface TransclusionNode {
  blockId: string;
  pageId?: string;
  pageTitle?: string;
  block?: Block;
  depth: number;
  /** Блок не найден среди страниц. */
  missing?: boolean;
  /** Ссылка ведёт на блок, уже присутствующий в цепочке (цикл). */
  cycle?: boolean;
  /** Дальше не раскрываем: превышена глубина или лимит узлов. */
  truncated?: boolean;
  children: TransclusionNode[];
}

export interface TransclusionOptions {
  /** Максимальная глубина вложенности (по умолчанию `BLOCK_REF_MAX_DEPTH`). */
  maxDepth?: number;
  /** Максимальное число узлов дерева (по умолчанию `BLOCK_REF_MAX_NODES`). */
  maxNodes?: number;
}

export interface BuildTransclusionOptions extends TransclusionOptions {
  /** Блоки-предки (id), в контексте которых строится дерево — для защиты от циклов. */
  ancestors?: string[];
}

/** Разбирает все ссылки на блоки в тексте (в порядке появления). */
export function parseBlockRefs(text: string): BlockRef[] {
  const src = text ?? '';
  const out: BlockRef[] = [];
  BLOCK_REF_RE.lastIndex = 0;
  for (const m of src.matchAll(BLOCK_REF_RE)) {
    const raw = m[0];
    const embed = m[1] === '!';
    const id = (m[2] ?? '').trim();
    if (!id) continue;
    const alias = (m[3] ?? '').trim();
    const start = m.index ?? 0;
    const ref: BlockRef = { raw, id, embed, start, end: start + raw.length };
    if (alias) ref.alias = alias;
    out.push(ref);
  }
  return out;
}

/** Уникальные id блоков, на которые ссылается текст (порядок первого появления). */
export function extractBlockRefIds(
  text: string,
  opts?: { includeEmbeds?: boolean; embedsOnly?: boolean },
): string[] {
  const refs = parseBlockRefs(text);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of refs) {
    if (opts?.embedsOnly && !r.embed) continue;
    if (opts?.includeEmbeds === false && r.embed) continue;
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r.id);
  }
  return out;
}

/** Ищет блок по id (или `pageKey#blockId`) среди всех страниц. */
export function findBlockById(pages: Page[], id: string): { page: Page; block: Block } | null {
  const raw = (id ?? '').trim();
  if (!raw) return null;
  const list = pages ?? [];
  const hash = raw.indexOf('#');
  if (hash > 0) {
    const pageKey = raw.slice(0, hash).trim();
    const blockId = raw.slice(hash + 1).trim();
    if (!blockId) return null;
    const page = list.find(
      (p) =>
        keyOf(p) === pageKey ||
        p.id === pageKey ||
        (p.title ?? '').trim().toLowerCase() === pageKey.toLowerCase(),
    );
    if (!page) return null;
    const block = page.blocks?.find((b) => b.id === blockId);
    return block ? { page, block } : null;
  }
  for (const page of list) {
    const block = page.blocks?.find((b) => b.id === raw);
    if (block) return { page, block };
  }
  return null;
}

/** Разрешает разобранную ссылку в страницу и блок. */
export function resolveBlockRef(ref: BlockRef, pages: Page[]): ResolvedBlockRef {
  const found = findBlockById(pages, ref.id);
  if (!found) return { ref, resolved: false };
  return { ref, page: found.page, block: found.block, resolved: true };
}

/** Разрешает все ссылки из текста. */
export function resolveBlockRefs(text: string, pages: Page[]): ResolvedBlockRef[] {
  return parseBlockRefs(text).map((ref) => resolveBlockRef(ref, pages));
}

/** Короткая подпись блока для ссылки/хлебных крошек. */
export function blockExcerpt(block: Block | undefined, maxLen = 60): string {
  if (!block) return '';
  const text = (block.text ?? block.caption ?? block.src ?? '').replace(/\s+/g, ' ').trim();
  const source = text || tr("блок «{0}»", block.type);
  if (source.length <= maxLen) return source;
  return `${source.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * Строит дерево трансклюзии для блока: сам блок и вложенные `!((…))`.
 * Защита от циклов — по цепочке id, глубина и число узлов ограничены.
 */
export function buildTransclusionTree(
  blockId: string,
  pages: Page[],
  options?: BuildTransclusionOptions,
): TransclusionNode {
  const maxDepth = Math.max(0, Math.trunc(options?.maxDepth ?? BLOCK_REF_MAX_DEPTH));
  const maxNodes = Math.max(1, Math.trunc(options?.maxNodes ?? BLOCK_REF_MAX_NODES));
  let count = 0;

  const build = (id: string, depth: number, stack: string[]): TransclusionNode => {
    count += 1;
    const found = findBlockById(pages, id);
    if (!found) {
      return { blockId: id, depth, missing: true, children: [] };
    }
    const { page, block } = found;
    const node: TransclusionNode = {
      blockId: block.id,
      pageId: page.id,
      pageTitle: page.title || tr("Без названия"),
      block,
      depth,
      children: [],
    };
    if (stack.includes(block.id)) {
      node.cycle = true;
      return node;
    }
    if (block.type === 'code' || block.type === 'canvas') return node;
    const embeds = parseBlockRefs(block.text ?? '').filter((r) => r.embed);
    if (!embeds.length) return node;
    if (depth >= maxDepth) {
      node.truncated = true;
      return node;
    }
    const nextStack = [...stack, block.id];
    for (const ref of embeds) {
      if (count >= maxNodes) {
        node.truncated = true;
        break;
      }
      node.children.push(build(ref.id, depth + 1, nextStack));
    }
    return node;
  };

  const ancestors = (options?.ancestors ?? []).map((x) => x.trim()).filter(Boolean);
  const rootFound = findBlockById(pages, blockId);
  if (rootFound && ancestors.includes(rootFound.block.id)) {
    return {
      blockId: rootFound.block.id,
      pageId: rootFound.page.id,
      pageTitle: rootFound.page.title || tr("Без названия"),
      block: rootFound.block,
      depth: 0,
      cycle: true,
      children: [],
    };
  }
  return build(blockId, 0, ancestors);
}

/** Обходит дерево трансклюзии в прямом порядке (родитель → дети). */
export function flattenTransclusion(node: TransclusionNode): TransclusionNode[] {
  const out: TransclusionNode[] = [];
  const walk = (n: TransclusionNode) => {
    out.push(n);
    for (const c of n.children) walk(c);
  };
  walk(node);
  return out;
}

/** Текстовое представление дерева трансклюзии (детерминированное, с пометками циклов/ошибок). */
export function transclusionText(node: TransclusionNode): string {
  const out: string[] = [];
  const walk = (n: TransclusionNode) => {
    const pad = '  '.repeat(Math.max(0, n.depth));
    if (n.missing) {
      out.push(tr("{0}⟦блок не найден: {1}⟧", pad, n.blockId));
      return;
    }
    if (n.cycle) {
      const title = n.pageTitle ? `${n.pageTitle}: ` : '';
      out.push(tr("{0}⟦цикл: {1}{2}⟧", pad, title, blockExcerpt(n.block, 40) || n.blockId));
      return;
    }
    const text = (n.block?.text ?? '').trim();
    if (text) {
      for (const line of text.split('\n')) out.push(`${pad}${line}`);
    } else {
      out.push(`${pad}⟦${n.block?.type ?? tr("блок")}⟧`);
    }
    if (n.truncated) out.push(tr("{0}… дальше не раскрывается (лимит глубины)", pad));
    for (const c of n.children) walk(c);
  };
  walk(node);
  return out.join('\n');
}

/** Текст трансклюзии блока с ограничениями по умолчанию. */
export function renderBlockTransclusion(
  blockId: string,
  pages: Page[],
  options?: BuildTransclusionOptions,
): string {
  return transclusionText(buildTransclusionTree(blockId, pages, options));
}

/**
 * Подставляет в текст результаты ссылок: обычные заменяются подписью или
 * кратким текстом цели, трансклюзии — текстом дерева. Циклы и глубина учитываются.
 */
export function expandBlockRefs(
  text: string,
  pages: Page[],
  options?: TransclusionOptions,
): string {
  const src = text ?? '';
  const refs = parseBlockRefs(src);
  if (!refs.length) return src;
  let out = '';
  let cursor = 0;
  for (const ref of refs) {
    out += src.slice(cursor, ref.start);
    if (ref.embed) {
      out += transclusionText(
        buildTransclusionTree(ref.id, pages, {
          maxDepth: options?.maxDepth ?? BLOCK_REF_MAX_DEPTH,
          maxNodes: options?.maxNodes ?? BLOCK_REF_MAX_NODES,
        }),
      );
    } else {
      const res = resolveBlockRef(ref, pages);
      if (!res.resolved || !res.block) {
        out += ref.alias || tr("⟦блок не найден: {0}⟧", ref.id);
      } else {
        out += ref.alias || blockExcerpt(res.block, 60);
      }
    }
    cursor = ref.end;
  }
  out += src.slice(cursor);
  return out;
}
