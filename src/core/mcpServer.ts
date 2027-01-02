/**
 * Stdio MCP-сервер над папкой vault itsnotes (режим только чтения + propose_edit).
 *
 * Транспорт: построчный JSON-RPC 2.0 (каждое сообщение — одна строка JSON) в stdin/stdout.
 * В stdout пишутся только JSON-RPC-ответы; диагностика и ошибки запуска — только в stderr.
 *
 * Инструменты: search_notes, get_note, list_backlinks, list_tags, propose_edit.
 * propose_edit НИЧЕГО не пишет на диск: возвращает структурированное предложение и diff.
 * Файловая система используется только для чтения `<vault>/pages/*.md`; пути ограничены
 * корнем vault (никаких `..` и выходов за пределы папки).
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePage, serializePage } from './md';
import { searchPages } from './search';
import { backlinksOf, extractWikiLinks, pageAllTags, pageWikiLinks } from './wiki';
import { diffLines, diffStats, diffSummary } from './diff';
import {
  JSON_RPC_ERRORS,
  ToolRegistry,
  validateToolArguments,
  type JsonRpcId,
  type JsonRpcResponse,
  type JsonSchema,
  type ServerInfo,
  type ToolDefinition,
} from './mcp';
import { tr } from './i18n';
import type { Block, Page } from './types';

/* ------------------------------------------------------------------ */
/* Ошибки инструментов                                                 */
/* ------------------------------------------------------------------ */

/** Ошибка выполнения инструмента/аргументов с машинным кодом (возвращается как MCP isError). */
export class McpToolError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'McpToolError';
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Безопасность путей vault                                            */
/* ------------------------------------------------------------------ */

/** Запрещённые символы в ключе/имени файла страницы (включая разделители путей и управляющие). */
const PAGE_KEY_FORBIDDEN_RE = /[<>:"/\\|?*\u0000-\u001f]/;

/**
 * Проверяет и нормализует ключ страницы (имя файла без `.md`).
 * Отклоняет пустые значения, разделители путей, `..`, абсолютные пути и недопустимые символы.
 */
export function normalizePageKey(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new McpToolError('invalid_page_key', tr("pageKey должен быть строкой"));
  }
  let key = raw.trim();
  if (!key) {
    throw new McpToolError('invalid_page_key', tr("pageKey не должен быть пустым"));
  }
  if (PAGE_KEY_FORBIDDEN_RE.test(key) || key.includes('..') || path.isAbsolute(key)) {
    throw new McpToolError(
      'invalid_page_key',
      tr("Недопустимый pageKey: {0}. Разрешено только имя страницы без путей, «..» и разделителей.", raw),
    );
  }
  if (/\.md$/i.test(key)) key = key.slice(0, -3);
  if (!key || key === '.' || key === '..' || key.startsWith('.')) {
    throw new McpToolError('invalid_page_key', tr("Недопустимый pageKey: {0}", raw));
  }
  return key;
}

/**
 * Разрешает относительный путь внутри корня vault и гарантирует, что результат не выходит за его пределы.
 * Отклоняет абсолютные пути, сегменты `.`/`..`, NUL-байты и выход за корень.
 */
export function resolveInsideVault(vaultRoot: string, relativePath: string): string {
  if (typeof vaultRoot !== 'string' || vaultRoot.trim() === '') {
    throw new McpToolError('invalid_vault', tr("Не задан корень vault"));
  }
  if (typeof relativePath !== 'string' || relativePath.trim() === '') {
    throw new McpToolError('invalid_path', tr("Путь внутри vault не должен быть пустым"));
  }
  if (relativePath.includes('\0') || path.isAbsolute(relativePath) || /^[A-Za-z]:/.test(relativePath)) {
    throw new McpToolError('invalid_path', tr("Недопустимый путь внутри vault: {0}", relativePath));
  }
  const parts = relativePath.replace(/\\/g, '/').split('/').filter((p) => p !== '');
  if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) {
    throw new McpToolError('invalid_path', tr("Недопустимый путь внутри vault: {0}", relativePath));
  }
  const root = path.resolve(vaultRoot);
  const target = path.resolve(root, ...parts);
  const rel = path.relative(root, target);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new McpToolError('invalid_path', tr("Путь выходит за пределы vault: {0}", relativePath));
  }
  return target;
}

/* ------------------------------------------------------------------ */
/* Провайдер vault (только чтение)                                     */
/* ------------------------------------------------------------------ */

/** Ссылка на страницу: pageKey/pageId (имя файла без .md) или title. */
export interface PageRef {
  pageId?: string;
  pageKey?: string;
  title?: string;
}

export interface VaultPageRecord {
  /** Имя файла без `.md`. */
  pageKey: string;
  fileName: string;
  title: string;
  /** Все теги страницы: frontmatter + инлайн `#тег`. */
  tags: string[];
  /** Разобранная страница; id блоков стабильны: `<pageKey>#b<index>`. */
  page: Page;
  /** Исходный markdown файла (как на диске). */
  markdown: string;
  mtimeMs: number;
  size: number;
}

export interface VaultSearchHit {
  pageKey: string;
  fileName: string;
  title: string;
  where: 'title' | 'text' | 'tag';
  snippet: string;
  blockId?: string;
  tags: string[];
}

export interface VaultBacklink {
  pageKey: string;
  title: string;
  contexts: string[];
}

export interface VaultBacklinksResult {
  target: { pageKey: string; title: string };
  count: number;
  backlinks: VaultBacklink[];
}

export type ProposeEditOperation = 'replace_block' | 'delete_block' | 'append_block' | 'replace_markdown';

export interface ProposeEditSpec {
  operation?: ProposeEditOperation;
  blockId?: string;
  blockIndex?: number;
  text?: string;
  markdown?: string;
}

export interface ProposeEditResult {
  applied: false;
  dryRun: true;
  readOnly: true;
  warning: string;
  operation: ProposeEditOperation;
  page: { pageKey: string; fileName: string; title: string };
  summary: string;
  stats: { added: number; removed: number; same: number };
  diff: string;
  diffTruncated: boolean;
  proposedMarkdown: string;
  change: Record<string, unknown>;
}

export interface VaultProvider {
  readonly vaultRoot: string;
  readonly pagesDir: string;
  /** Все страницы vault (с кэшем по mtime/size). */
  listPages(): Promise<VaultPageRecord[]>;
  searchNotes(query: string, opts?: { tag?: string; limit?: number }): Promise<VaultSearchHit[]>;
  getPage(ref: PageRef): Promise<VaultPageRecord | null>;
  listBacklinks(ref: PageRef): Promise<VaultBacklinksResult>;
  listTags(): Promise<{ tag: string; count: number }[]>;
  /** Ничего не пишет на диск: возвращает предложение изменения и diff. */
  proposeEdit(ref: PageRef, spec: ProposeEditSpec): Promise<ProposeEditResult>;
  clearCache(): void;
}

interface CacheEntry extends VaultPageRecord {}

interface DirentLike {
  name: string;
  isFile(): boolean;
}

const MAX_DIFF_LINES = 200;

function errnoCode(err: unknown): string | undefined {
  return err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : undefined;
}

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : String(err);
}

/** Стабильные id блоков: `<pageKey>#b<index>` (parsePage генерирует случайные id при каждом разборе). */
function withStableBlockIds(page: Page, pageKey: string): Page {
  return {
    ...page,
    blocks: page.blocks.map((b, i) => ({ ...b, id: `${pageKey}#b${i}` })),
  };
}

/** Контексты (фрагменты текста) для wiki-ссылок на целевой заголовок. */
function linkContexts(page: Page, targetTitle: string): string[] {
  const needle = targetTitle.trim().toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  for (const b of page.blocks) {
    if (b.type === 'code' || b.type === 'canvas') continue;
    const text = b.text ?? '';
    if (!text) continue;
    const links = extractWikiLinks(text);
    if (!links.some((l) => l.trim().toLowerCase() === needle)) continue;
    // Находим позицию ссылки, чтобы вырезать фрагмент вокруг неё.
    const linkRe = /\[\[([^\[\]|]+?)(?:\|([^\[\]]+?))?\]\]/g;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(text)) !== null) {
      if ((m[1] ?? '').trim().toLowerCase() !== needle) continue;
      const start = Math.max(0, m.index - 60);
      const end = Math.min(text.length, m.index + m[0].length + 60);
      const snippet = `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
      if (!seen.has(snippet)) {
        seen.add(snippet);
        out.push(snippet);
      }
      if (out.length >= 3) return out;
    }
  }
  return out;
}

function describeRef(ref: PageRef): string {
  if (ref.pageKey !== undefined) return `pageKey=${String(ref.pageKey)}`;
  if (ref.pageId !== undefined) return `pageId=${String(ref.pageId)}`;
  if (ref.title !== undefined) return `title=${String(ref.title)}`;
  return '(не указана)'; // i18n-keep
}

/**
 * Создаёт read-only провайдер vault itsnotes.
 * Читает `<vault>/pages/*.md` через fs/promises и кэширует разобранные страницы по mtime/size.
 */
export function createVaultProvider(vaultRootInput: string): VaultProvider {
  if (typeof vaultRootInput !== 'string' || vaultRootInput.trim() === '') {
    throw new McpToolError('invalid_vault', tr("Не задана папка vault"));
  }
  const vaultRoot = path.resolve(vaultRootInput.trim());
  const pagesDir = resolveInsideVault(vaultRoot, 'pages');
  let cache: Map<string, CacheEntry> | null = null;

  async function listPages(): Promise<VaultPageRecord[]> {
    let entries: DirentLike[];
    try {
      entries = (await readdir(pagesDir, { withFileTypes: true })) as unknown as DirentLike[];
    } catch (err) {
      if (errnoCode(err) === 'ENOENT') {
        cache = new Map();
        return [];
      }
      throw new McpToolError('vault_unreadable', tr("Не удалось прочитать папку pages: {0}", errorMessage(err)));
    }

    const mdFiles = entries
      .filter((e) => e.isFile() && /\.md$/i.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, 'ru'));

    const next = new Map<string, CacheEntry>();
    for (const fileName of mdFiles) {
      try {
        // fileName получен из readdir (без разделителей путей); путь остаётся внутри pagesDir.
        const full = path.resolve(pagesDir, fileName);
        const rel = path.relative(pagesDir, full);
        if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) continue;
        const st = await stat(full);
        if (!st.isFile()) continue;
        const cached = cache?.get(fileName);
        if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
          next.set(fileName, cached);
          continue;
        }
        const markdown = await readFile(full, 'utf8');
        const pageKey = fileName.replace(/\.md$/i, '');
        const parsed = parsePage(markdown, fileName);
        const page = withStableBlockIds({ ...parsed, fileName }, pageKey);
        next.set(fileName, {
          pageKey,
          fileName,
          title: page.title,
          tags: pageAllTags(page),
          page,
          markdown,
          mtimeMs: st.mtimeMs,
          size: st.size,
        });
      } catch {
        // Ошибка чтения/разбора одного файла не должна ронять сервер — пропускаем файл.
        continue;
      }
    }
    cache = next;
    return [...next.values()];
  }

  async function getPage(ref: PageRef): Promise<VaultPageRecord | null> {
    const pages = await listPages();
    if (ref.pageKey !== undefined || ref.pageId !== undefined) {
      const rawKey = ref.pageKey !== undefined ? ref.pageKey : ref.pageId;
      const key = normalizePageKey(rawKey);
      const lower = key.toLowerCase();
      return (
        pages.find((r) => r.pageKey === key || r.pageKey.toLowerCase() === lower || r.fileName.toLowerCase() === `${lower}.md`) ??
        null
      );
    }
    if (ref.title !== undefined) {
      if (typeof ref.title !== 'string' || ref.title.trim() === '') {
        throw new McpToolError('invalid_argument', tr("title должен быть непустой строкой"));
      }
      const needle = ref.title.trim().toLowerCase();
      return pages.find((r) => (r.title ?? '').trim().toLowerCase() === needle) ?? null;
    }
    throw new McpToolError('invalid_argument', tr("Укажите pageKey, pageId или title"));
  }

  async function searchNotes(query: string, opts: { tag?: string; limit?: number } = {}): Promise<VaultSearchHit[]> {
    const records = await listPages();
    const byFileName = new Map(records.map((r) => [r.page.fileName ?? r.fileName, r]));
    const hits = searchPages(
      records.map((r) => r.page),
      query,
      {
        ...(opts.tag !== undefined ? { tag: opts.tag } : {}),
        ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
      },
    );
    return hits.map((hit) => {
      const rec = byFileName.get(hit.page.fileName ?? '') ?? records.find((r) => r.page === hit.page);
      const out: VaultSearchHit = {
        pageKey: rec?.pageKey ?? hit.page.fileName ?? hit.page.id,
        fileName: rec?.fileName ?? hit.page.fileName ?? '',
        title: hit.page.title,
        where: hit.where,
        snippet: hit.snippet,
        tags: pageAllTags(hit.page),
      };
      if (hit.blockId !== undefined) out.blockId = hit.blockId;
      return out;
    });
  }

  async function listBacklinks(ref: PageRef): Promise<VaultBacklinksResult> {
    const records = await listPages();
    const target = await getPage(ref);
    if (!target) {
      throw new McpToolError('not_found', tr("Страница не найдена: {0}", describeRef(ref)));
    }
    const referring = backlinksOf(
      records.map((r) => r.page),
      target.page,
    );
    const refFiles = new Set(referring.map((p) => p.fileName ?? ''));
    const backlinks: VaultBacklink[] = [];
    for (const rec of records) {
      if (rec.pageKey === target.pageKey) continue;
      if (!refFiles.has(rec.fileName) && !referring.includes(rec.page)) continue;
      backlinks.push({
        pageKey: rec.pageKey,
        title: rec.title,
        contexts: linkContexts(rec.page, target.title),
      });
    }
    return {
      target: { pageKey: target.pageKey, title: target.title },
      count: backlinks.length,
      backlinks,
    };
  }

  async function listTags(): Promise<{ tag: string; count: number }[]> {
    const records = await listPages();
    const map = new Map<string, { tag: string; count: number }>();
    for (const rec of records) {
      for (const tag of rec.tags) {
        const k = tag.toLowerCase();
        const existing = map.get(k);
        if (existing) existing.count += 1;
        else map.set(k, { tag, count: 1 });
      }
    }
    return [...map.values()].sort((a, b) => a.tag.localeCompare(b.tag, 'ru'));
  }

  async function proposeEdit(ref: PageRef, spec: ProposeEditSpec): Promise<ProposeEditResult> {
    const rec = await getPage(ref);
    if (!rec) {
      throw new McpToolError('not_found', tr("Страница не найдена: {0}", describeRef(ref)));
    }

    let operation: ProposeEditOperation;
    let proposedMarkdown: string;
    let change: Record<string, unknown>;

    if (spec.markdown !== undefined) {
      if (spec.operation !== undefined && spec.operation !== 'replace_markdown') {
        throw new McpToolError(
          'invalid_arguments',
          tr("Поле markdown несовместимо с operation={0}; используйте operation=replace_markdown", String(spec.operation)),
        );
      }
      if (typeof spec.markdown !== 'string' || spec.markdown.trim() === '') {
        throw new McpToolError('invalid_arguments', tr("markdown должен быть непустой строкой"));
      }
      operation = 'replace_markdown';
      const parsed = parsePage(spec.markdown, rec.fileName);
      proposedMarkdown = spec.markdown.endsWith('\n') ? spec.markdown : `${spec.markdown}\n`;
      change = {
        operation,
        field: 'markdown',
        newTitle: parsed.title,
        titleChanged: parsed.title !== rec.title,
        newBlockCount: parsed.blocks.length,
      };
    } else {
      if (spec.operation === undefined) {
        throw new McpToolError(
          'invalid_arguments',
          tr("Укажите markdown (полная замена) или operation (replace_block, delete_block, append_block) с параметрами"),
        );
      }
      if (spec.operation === 'replace_markdown') {
        throw new McpToolError('invalid_arguments', tr("Для operation=replace_markdown требуется поле markdown"));
      }
      operation = spec.operation;
      const blocks: Block[] = rec.page.blocks.map((b) => ({ ...b }));

      const findIndex = (): number => {
        if (spec.blockId !== undefined) {
          if (typeof spec.blockId !== 'string' || spec.blockId.trim() === '') {
            throw new McpToolError('invalid_arguments', tr("blockId должен быть непустой строкой"));
          }
          const idx = blocks.findIndex((b) => b.id === spec.blockId);
          if (idx < 0) throw new McpToolError('block_not_found', tr("Блок не найден: {0}", spec.blockId));
          return idx;
        }
        if (spec.blockIndex !== undefined) {
          if (
            typeof spec.blockIndex !== 'number' ||
            !Number.isInteger(spec.blockIndex) ||
            spec.blockIndex < 0 ||
            spec.blockIndex >= blocks.length
          ) {
            throw new McpToolError(
              'block_not_found',
              tr("Индекс блока вне диапазона: {0} (всего блоков: {1})", String(spec.blockIndex), blocks.length),
            );
          }
          return spec.blockIndex;
        }
        throw new McpToolError('invalid_arguments', tr("Укажите blockId (из get_note) или blockIndex"));
      };

      if (operation === 'replace_block') {
        const idx = findIndex();
        if (typeof spec.text !== 'string') {
          throw new McpToolError('invalid_arguments', tr("Для operation=replace_block требуется поле text (строка)"));
        }
        const before = blocks[idx].text;
        const nextBlock: Block = { ...blocks[idx], text: spec.text };
        blocks[idx] = nextBlock;
        change = {
          operation,
          blockId: nextBlock.id,
          blockIndex: idx,
          blockType: nextBlock.type,
          before,
          after: spec.text,
        };
      } else if (operation === 'delete_block') {
        const idx = findIndex();
        if (blocks.length <= 1) {
          throw new McpToolError('invalid_operation', tr("Нельзя удалить единственный блок страницы"));
        }
        const [removed] = blocks.splice(idx, 1);
        change = {
          operation,
          blockId: removed.id,
          blockIndex: idx,
          blockType: removed.type,
          removed: removed.text,
        };
      } else if (operation === 'append_block') {
        if (typeof spec.text !== 'string' || spec.text.trim() === '') {
          throw new McpToolError('invalid_arguments', tr("Для operation=append_block требуется непустое поле text"));
        }
        const lines = spec.text.split(/\r?\n/).filter((l) => l.trim() !== '');
        const added: { blockIndex: number; type: Block['type']; text: string }[] = [];
        for (const line of lines) {
          const newBlock: Block = { id: `${rec.pageKey}#new${blocks.length}`, type: 'p', text: line };
          blocks.push(newBlock);
          added.push({ blockIndex: blocks.length - 1, type: 'p', text: line });
        }
        change = { operation, added };
      } else {
        throw new McpToolError('invalid_arguments', tr("Неизвестная операция: {0}", String(operation)));
      }

      const nextPage: Page = { ...rec.page, blocks };
      proposedMarkdown = serializePage(nextPage);
    }

    const diff = diffLines(rec.markdown, proposedMarkdown);
    const stats = diffStats(diff);
    const truncated = diff.length > MAX_DIFF_LINES;
    const shown = diff.slice(0, MAX_DIFF_LINES);
    const sign = (op: (typeof diff)[number]['op']): string => (op === 'add' ? '+' : op === 'del' ? '-' : ' ');
    const diffText =
      shown.map((l) => `${sign(l.op)}${l.text}`).join('\n') +
      (truncated ? `\n${tr("… (diff сокращён: показано {0} из {1} строк)", MAX_DIFF_LINES, diff.length)}` : '');

    return {
      applied: false,
      dryRun: true,
      readOnly: true,
      warning: tr(
        "Изменения НЕ применены: MCP-сервер itsnotes работает в режиме только чтения. Это лишь предложение (diff) — примените его вручную в приложении itsnotes.",
      ),
      operation,
      page: { pageKey: rec.pageKey, fileName: rec.fileName, title: rec.title },
      summary: diffSummary(diff),
      stats: { added: stats.added, removed: stats.removed, same: stats.same },
      diff: diffText,
      diffTruncated: truncated,
      proposedMarkdown,
      change,
    };
  }

  return {
    vaultRoot,
    pagesDir,
    listPages,
    searchNotes,
    getPage,
    listBacklinks,
    listTags,
    proposeEdit,
    clearCache() {
      cache = null;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Инструменты MCP                                                     */
/* ------------------------------------------------------------------ */

/** Расширенная JSON Schema с числовыми/строковыми ограничениями для клиентов MCP. */
export type McpInputSchema = JsonSchema & {
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
};

const REF_PROPERTIES: Record<string, JsonSchema> = {
  pageKey: { type: 'string', description: 'Ключ страницы — имя файла без .md (например, «Мои заметки»)' }, // i18n-keep
  pageId: { type: 'string', description: 'Синоним pageKey (id страницы в MCP = имя файла)' }, // i18n-keep
  title: { type: 'string', description: 'Заголовок страницы (без учёта регистра)' }, // i18n-keep
};

function nonEmptyString(args: Record<string, unknown>, field: string, maxLength = 2000): string {
  const value = args[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new McpToolError('invalid_argument', tr("Поле {0} должно быть непустой строкой", field));
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new McpToolError('invalid_argument', tr("Поле {0} длиннее {1} символов", field, maxLength));
  }
  return trimmed;
}

function optionalLimit(args: Record<string, unknown>, field: string, fallback: number, max: number): number {
  const value = args[field];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new McpToolError('invalid_argument', tr("Поле {0} должно быть целым числом от 1 до {1}", field, max));
  }
  return value;
}

function readPageRef(args: Record<string, unknown>): PageRef {
  const ref: PageRef = {};
  const has = (k: string): boolean => args[k] !== undefined;
  if (!has('pageKey') && !has('pageId') && !has('title')) {
    throw new McpToolError('invalid_argument', tr("Укажите pageKey, pageId или title"));
  }
  if (has('pageKey')) ref.pageKey = nonEmptyString(args, 'pageKey', 500);
  if (has('pageId')) ref.pageId = nonEmptyString(args, 'pageId', 500);
  if (has('title')) ref.title = nonEmptyString(args, 'title', 500);
  return ref;
}

function blockView(b: Block, index: number): Record<string, unknown> {
  return {
    blockId: b.id,
    index,
    type: b.type,
    text: b.text,
    ...(b.checked !== undefined ? { checked: b.checked } : {}),
    ...(b.indent ? { indent: b.indent } : {}),
    ...(b.language ? { language: b.language } : {}),
    ...(b.caption ? { caption: b.caption } : {}),
  };
}

/** Создаёт реестр MCP-инструментов для провайдера vault. */
export function buildVaultTools(provider: VaultProvider): ToolDefinition[] {
  return [
    {
      name: 'search_notes',
      description: tr(
        "Поиск по заметкам vault itsnotes: по заголовкам, тексту блоков и тегам (без учёта регистра). Возвращает совпадения со сниппетами и стабильными blockId.",
      ),
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Поисковый запрос (подстрока; можно prop:ключ=значение)' }, // i18n-keep
          limit: {
            type: 'integer',
            description: 'Максимум результатов (1–50, по умолчанию 10)', // i18n-keep
            minimum: 1,
            maximum: 50,
            default: 10,
          },
          tag: { type: 'string', description: 'Необязательно: только страницы с этим тегом' }, // i18n-keep
        },
        required: ['query'],
        additionalProperties: false,
      } as McpInputSchema,
      handler: async (args) => {
        const query = nonEmptyString(args, 'query', 500);
        const limit = optionalLimit(args, 'limit', 10, 50);
        const tag = args.tag === undefined ? undefined : nonEmptyString(args, 'tag', 200);
        const hits = await provider.searchNotes(query, { limit, ...(tag !== undefined ? { tag } : {}) });
        return { query, count: hits.length, hits };
      },
    },
    {
      name: 'get_note',
      description: tr(
        "Читает страницу заметки по pageKey/pageId/title: возвращает markdown, блоки (со стабильными blockId), теги и метаданные. Ничего не изменяет.",
      ),
      inputSchema: {
        type: 'object',
        properties: { ...REF_PROPERTIES },
        additionalProperties: false,
      } as McpInputSchema,
      handler: async (args) => {
        const ref = readPageRef(args);
        const rec = await provider.getPage(ref);
        if (!rec) throw new McpToolError('not_found', tr("Страница не найдена: {0}", describeRef(ref)));
        return {
          pageKey: rec.pageKey,
          fileName: rec.fileName,
          title: rec.title,
          tags: rec.tags,
          markdown: rec.markdown,
          blocks: rec.page.blocks.map(blockView),
          meta: {
            created: rec.page.created ?? null,
            edited: rec.page.edited ?? null,
            parent: rec.page.parent ?? null,
            icon: rec.page.icon ?? null,
            iconColor: rec.page.iconColor ?? null,
            pinned: Boolean(rec.page.pinned),
            kind: rec.page.kind ?? null,
            properties: rec.page.properties ?? {},
          },
        };
      },
    },
    {
      name: 'list_backlinks',
      description: tr(
        "Возвращает страницы, которые ссылаются на указанную страницу через wiki-ссылки [[...]], с фрагментами контекста.",
      ),
      inputSchema: {
        type: 'object',
        properties: { ...REF_PROPERTIES },
        additionalProperties: false,
      } as McpInputSchema,
      handler: async (args) => {
        const ref = readPageRef(args);
        return provider.listBacklinks(ref);
      },
    },
    {
      name: 'list_tags',
      description: tr("Список всех тегов vault itsnotes с количеством страниц (frontmatter-теги и инлайн #теги)."),
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      } as McpInputSchema,
      handler: async () => {
        const tags = await provider.listTags();
        return { count: tags.length, tags };
      },
    },
    {
      name: 'propose_edit',
      description: tr(
        "Предлагает изменение заметки БЕЗ записи на диск (read-only): возвращает diff, предупреждение и proposedMarkdown. Поддерживает полную замену markdown или операции над блоками: replace_block (blockId/blockIndex + text), delete_block (blockId/blockIndex), append_block (text).",
      ),
      inputSchema: {
        type: 'object',
        properties: {
          ...REF_PROPERTIES,
          operation: {
            type: 'string',
            enum: ['replace_block', 'delete_block', 'append_block', 'replace_markdown'],
            description: 'Операция; можно не указывать при передаче markdown', // i18n-keep
          },
          blockId: { type: 'string', description: 'Стабильный id блока из get_note (например, «Заметка#b2»)' }, // i18n-keep
          blockIndex: { type: 'integer', description: 'Индекс блока (0-based) из get_note', minimum: 0 }, // i18n-keep
          text: { type: 'string', description: 'Новый текст блока (replace_block) или добавляемый текст (append_block)' }, // i18n-keep
          markdown: { type: 'string', description: 'Полный новый markdown страницы (операция replace_markdown)' }, // i18n-keep
        },
        additionalProperties: false,
      } as McpInputSchema,
      handler: async (args) => {
        const ref = readPageRef(args);
        const spec: ProposeEditSpec = {};
        if (args.operation !== undefined) {
          const op = args.operation;
          if (
            op !== 'replace_block' &&
            op !== 'delete_block' &&
            op !== 'append_block' &&
            op !== 'replace_markdown'
          ) {
            throw new McpToolError('invalid_argument', tr("Неизвестная операция: {0}", String(op)));
          }
          spec.operation = op;
        }
        if (args.blockId !== undefined) spec.blockId = nonEmptyString(args, 'blockId', 500);
        if (args.blockIndex !== undefined) {
          if (typeof args.blockIndex !== 'number' || !Number.isInteger(args.blockIndex) || args.blockIndex < 0) {
            throw new McpToolError('invalid_argument', tr("blockIndex должен быть целым числом >= 0"));
          }
          spec.blockIndex = args.blockIndex;
        }
        if (args.text !== undefined) {
          if (typeof args.text !== 'string') {
            throw new McpToolError('invalid_argument', tr("text должен быть строкой"));
          }
          spec.text = args.text;
        }
        if (args.markdown !== undefined) {
          if (typeof args.markdown !== 'string') {
            throw new McpToolError('invalid_argument', tr("markdown должен быть строкой"));
          }
          spec.markdown = args.markdown;
        }
        return provider.proposeEdit(ref, spec);
      },
    },
  ];
}

const registryCache = new WeakMap<VaultProvider, ToolRegistry>();

function registryFor(provider: VaultProvider): ToolRegistry {
  let registry = registryCache.get(provider);
  if (!registry) {
    registry = new ToolRegistry(buildVaultTools(provider));
    registryCache.set(provider, registry);
  }
  return registry;
}

/* ------------------------------------------------------------------ */
/* JSON-RPC 2.0 поверх stdio (MCP)                                     */
/* ------------------------------------------------------------------ */

export const MCP_SERVER_INFO: ServerInfo = { name: 'itsnotes-vault-mcp', version: '0.1.0' };
export const MCP_PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18'] as const;
export const DEFAULT_PROTOCOL_VERSION = '2024-11-05';

export interface McpLineOptions {
  protocolVersion?: string;
  serverInfo?: ServerInfo;
}

function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function rpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidId(value: unknown): value is JsonRpcId {
  return value === null || typeof value === 'string' || typeof value === 'number';
}

function toolTextResult(value: unknown): unknown {
  let text: string;
  try {
    text = JSON.stringify(value === undefined ? null : value);
    if (text === undefined) text = 'null';
  } catch {
    return {
      content: [{ type: 'text', text: tr("Инструмент вернул несериализуемый результат") }],
      isError: true,
    };
  }
  return {
    content: [{ type: 'text', text }],
    structuredContent: value === undefined ? null : value,
    isError: false,
  };
}

function toolErrorResult(message: string): unknown {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

/**
 * Обрабатывает одну строку JSON-RPC (MCP stdio).
 * Возвращает строку JSON-ответа или null для уведомлений (нет ответа).
 * Никогда не бросает исключений наружу: ошибки превращаются в JSON-RPC error / isError.
 */
export async function handleMcpLine(
  line: string,
  provider: VaultProvider,
  options: McpLineOptions = {},
): Promise<string | null> {
  let id: JsonRpcId = null;
  try {
    const rawLine = typeof line === 'string' ? line.replace(/^\uFEFF/, '').trim() : '';
    if (rawLine === '') return null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawLine);
    } catch {
      return JSON.stringify(rpcError(null, JSON_RPC_ERRORS.PARSE_ERROR, tr("Некорректный JSON")));
    }

    if (!isPlainObject(parsed)) {
      return JSON.stringify(
        rpcError(null, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Запрос должен быть объектом JSON-RPC 2.0")),
      );
    }

    const hasId = 'id' in parsed && parsed.id !== undefined;
    if (hasId) {
      if (!isValidId(parsed.id)) {
        return JSON.stringify(rpcError(null, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Недопустимый id запроса")));
      }
      id = parsed.id;
    }
    const isNotification = !hasId;

    if (parsed.jsonrpc !== '2.0') {
      return isNotification
        ? null
        : JSON.stringify(
            rpcError(id, JSON_RPC_ERRORS.INVALID_REQUEST, tr('Поле jsonrpc должно быть "2.0"')),
          );
    }

    if (typeof parsed.method !== 'string' || parsed.method.trim() === '') {
      return isNotification
        ? null
        : JSON.stringify(rpcError(id, JSON_RPC_ERRORS.INVALID_REQUEST, tr("Поле method должно быть непустой строкой")));
    }

    // Уведомления (без id), включая notifications/initialized, не требуют ответа.
    if (isNotification) return null;

    const method = parsed.method;
    const params = parsed.params;

    if (method === 'initialize') {
      if (params !== undefined && !isPlainObject(params)) {
        return JSON.stringify(rpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, tr("initialize: params должен быть объектом")));
      }
      const requested = isPlainObject(params) && typeof params.protocolVersion === 'string' ? params.protocolVersion : undefined;
      const supported = MCP_PROTOCOL_VERSIONS as readonly string[];
      const protocolVersion =
        requested && supported.includes(requested)
          ? requested
          : options.protocolVersion ?? DEFAULT_PROTOCOL_VERSION;
      return JSON.stringify(
        rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: options.serverInfo ?? MCP_SERVER_INFO,
        }),
      );
    }

    if (method === 'ping') {
      return JSON.stringify(rpcResult(id, {}));
    }

    const registry = registryFor(provider);

    if (method === 'tools/list') {
      if (params !== undefined && !isPlainObject(params)) {
        return JSON.stringify(rpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/list: params должен быть объектом")));
      }
      return JSON.stringify(rpcResult(id, { tools: registry.list() }));
    }

    if (method === 'tools/call') {
      if (!isPlainObject(params)) {
        return JSON.stringify(rpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/call: params должен быть объектом")));
      }
      const name = params.name;
      if (typeof name !== 'string' || name.trim() === '') {
        return JSON.stringify(
          rpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/call: params.name должен быть непустой строкой")),
        );
      }
      if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
        return JSON.stringify(
          rpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, tr("tools/call: params.arguments должен быть объектом")),
        );
      }
      const tool = registry.get(name);
      if (!tool) {
        return JSON.stringify(
          rpcError(id, JSON_RPC_ERRORS.INVALID_PARAMS, tr("Неизвестный инструмент: {0}", name)),
        );
      }
      const args: Record<string, unknown> = isPlainObject(params.arguments) ? params.arguments : {};
      const validationErrors = validateToolArguments(tool.inputSchema, args);
      if (validationErrors.length > 0) {
        return JSON.stringify(rpcResult(id, toolErrorResult(validationErrors.join('; '))));
      }
      try {
        const value = await tool.handler(args, { scopes: ['vault:read'], requestId: id });
        return JSON.stringify(rpcResult(id, toolTextResult(value)));
      } catch (err) {
        // Ошибки инструмента (нет страницы, недопустимый путь, неверные аргументы) — MCP isError, сервер живёт дальше.
        const message = err instanceof Error && err.message ? err.message : tr("Внутренняя ошибка инструмента");
        return JSON.stringify(rpcResult(id, toolErrorResult(message)));
      }
    }

    return JSON.stringify(rpcError(id, JSON_RPC_ERRORS.METHOD_NOT_FOUND, tr("Метод не найден: {0}", method)));
  } catch (err) {
    // Непредвиденная ошибка обработчика — не роняем сервер.
    const message = err instanceof Error && err.message ? err.message : tr("Внутренняя ошибка сервера");
    return JSON.stringify(rpcError(id, JSON_RPC_ERRORS.INTERNAL_ERROR, message));
  }
}

/* ------------------------------------------------------------------ */
/* Stdio-транспорт                                                     */
/* ------------------------------------------------------------------ */

export interface RunStdioServerOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  provider: VaultProvider;
  protocolVersion?: string;
  serverInfo?: ServerInfo;
  /** Куда писать диагностику (по умолчанию stderr). stdout зарезервирован под JSON-RPC. */
  onError?: (message: string) => void;
}

/**
 * Запускает построчный JSON-RPC-сервер поверх stdio.
 * Промис завершается после закрытия stdin и обработки всех полученных строк.
 * В stdout пишутся только JSON-RPC-сообщения (по одному на строку).
 */
export function runStdioServer(opts: RunStdioServerOptions): Promise<void> {
  const input = opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  const logError = opts.onError ?? ((message: string): void => void process.stderr.write(`${message}\n`));

  let buffer = '';
  let queue: Promise<void> = Promise.resolve();
  let finished = false;

  const writeLine = (line: string): void => {
    try {
      output.write(`${line}\n`);
    } catch (err) {
      logError(`mcp-server: не удалось записать ответ в stdout: ${errorMessage(err)}`); // i18n-keep
    }
  };

  const processLine = async (line: string): Promise<void> => {
    if (line.trim() === '') return;
    try {
      const response = await handleMcpLine(line, opts.provider, {
        ...(opts.protocolVersion !== undefined ? { protocolVersion: opts.protocolVersion } : {}),
        ...(opts.serverInfo !== undefined ? { serverInfo: opts.serverInfo } : {}),
      });
      if (response !== null) writeLine(response);
    } catch (err) {
      logError(`mcp-server: ошибка обработки строки: ${errorMessage(err)}`); // i18n-keep
      writeLine(JSON.stringify(rpcError(null, JSON_RPC_ERRORS.INTERNAL_ERROR, tr("Внутренняя ошибка сервера"))));
    }
  };

  const enqueue = (line: string): void => {
    queue = queue.then(() => processLine(line));
  };

  return new Promise<void>((resolve) => {
    const finish = (): void => {
      if (finished) return;
      finished = true;
      queue.then(() => resolve());
    };

    try {
      input.setEncoding?.('utf8');
    } catch {
      /* поток может не поддерживать setEncoding */
    }

    input.on('data', (chunk: string | Buffer) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      let idx = buffer.indexOf('\n');
      while (idx >= 0) {
        let line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        enqueue(line);
        idx = buffer.indexOf('\n');
      }
    });

    input.on('end', () => {
      const tail = buffer;
      buffer = '';
      if (tail.trim() !== '') enqueue(tail.replace(/\r$/, ''));
      finish();
    });

    input.on('error', (err: Error) => {
      logError(`mcp-server: ошибка чтения stdin: ${errorMessage(err)}`); // i18n-keep
      finish();
    });
  });
}

/* ------------------------------------------------------------------ */
/* CLI-запуск                                                          */
/* ------------------------------------------------------------------ */

export interface ServerCliOptions {
  vault: string;
  help: boolean;
}

export function serverUsage(): string {
  return [
    tr("itsnotes MCP-сервер (stdio, только чтение + propose_edit)"),
    '',
    'node dist/mcp-server.mjs --vault <папка vault>', // i18n-keep
    '',
    tr("Опции:"),
    tr("  --vault <path>   папка vault itsnotes (содержит pages/*.md); по умолчанию текущая папка"),
    tr("  --help, -h       показать эту справку (в stderr)"),
    '',
    tr("Транспорт: JSON-RPC 2.0 построчно в stdin/stdout; диагностика — в stderr."),
  ].join('\n');
}

/** Разбирает аргументы командной строки MCP-сервера. */
export function parseServerArgs(argv: string[], cwd: string = process.cwd()): ServerCliOptions {
  let vault: string | undefined;
  let help = false;
  const args = Array.isArray(argv) ? argv.map((a) => String(a)) : [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--vault') {
      const next = args[i + 1];
      if (next === undefined || next.trim() === '' || next.startsWith('--')) {
        throw new McpToolError('invalid_args', tr("Флаг --vault требует путь к папке vault"));
      }
      vault = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--vault=')) {
      const value = arg.slice('--vault='.length);
      if (value.trim() === '') {
        throw new McpToolError('invalid_args', tr("Флаг --vault требует путь к папке vault"));
      }
      vault = value;
      continue;
    }
    throw new McpToolError('invalid_args', tr("Неизвестный аргумент: {0}", arg));
  }
  const usedDefault = vault === undefined;
  const resolved = vault === undefined ? path.resolve(cwd) : path.resolve(cwd, vault);
  void usedDefault;
  return { vault: resolved, help };
}

/** Проверяет, запущен ли этот файл напрямую (`node ...mcp-server.mjs`), корректно для Windows. */
export function isDirectRun(argv1: string | undefined, moduleUrl: string): boolean {
  if (typeof argv1 !== 'string' || argv1 === '') return false;
  const canonical = (p: string): string => {
    let resolved = path.resolve(p);
    try {
      resolved = realpathSync(resolved);
    } catch {
      /* файл может быть недоступен для realpath — сравниваем как есть */
    }
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  try {
    const modulePath = fileURLToPath(moduleUrl);
    return canonical(modulePath) === canonical(argv1);
  } catch {
    return false;
  }
}

/**
 * Точка входа CLI: `node dist/mcp-server.mjs --vault <path>`.
 * Ошибки запуска пишутся в stderr; stdout остаётся чистым для JSON-RPC.
 * Возвращает код выхода (0 — нормальное завершение по закрытию stdin).
 */
export async function runServerCli(
  argv: string[],
  cwd: string = process.cwd(),
  streams: { input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream; stderr?: NodeJS.WritableStream } = {},
): Promise<number> {
  const errOut = streams.stderr ?? process.stderr;
  const writeErr = (msg: string): void => void errOut.write(`${msg}\n`);

  let options: ServerCliOptions;
  try {
    options = parseServerArgs(argv, cwd);
  } catch (err) {
    writeErr(`mcp-server: ${errorMessage(err)}`);
    writeErr(serverUsage());
    return 2;
  }
  if (options.help) {
    writeErr(serverUsage());
    return 0;
  }
  try {
    const st = await stat(options.vault);
    if (!st.isDirectory()) {
      writeErr(`mcp-server: путь не является папкой: ${options.vault}`); // i18n-keep
      return 2;
    }
  } catch {
    writeErr(`mcp-server: папка vault не найдена: ${options.vault}`); // i18n-keep
    return 2;
  }

  const provider = createVaultProvider(options.vault);
  writeErr(`mcp-server: vault = ${provider.vaultRoot} (stdio JSON-RPC; только чтение + propose_edit)`); // i18n-keep
  try {
    await runStdioServer({
      provider,
      ...(streams.input ? { input: streams.input } : {}),
      ...(streams.output ? { output: streams.output } : {}),
      onError: writeErr,
    });
  } catch (err) {
    writeErr(`mcp-server: ${errorMessage(err)}`);
    return 1;
  }
  return 0;
}

if (isDirectRun(process.argv[1], import.meta.url)) {
  runServerCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      process.stderr.write(`mcp-server: ${errorMessage(err)}\n`);
      process.exitCode = 1;
    });
}
