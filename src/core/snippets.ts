import { tr } from './i18n';
/**
 * Библиотека сниппетов (шаблонов фрагментов) для itsnotes.
 *
 * Чистые функции без DOM: создание сниппета из блоков или markdown,
 * встроенные сниппеты (встреча, чек-лист, таблица, callout/warning/tip),
 * поиск и фильтр, вставка блоков с подстановкой плейсхолдеров
 * `{{date}}`/`{{time}}`/`{{datetime}}`/`{{title}}` и пользовательских
 * переменных, сериализация/десериализация JSON.
 *
 * Блоки сниппета хранятся без `id` (и без рантайм-скетча) — при каждой
 * вставке блоки получают свежие идентификаторы.
 */
import { newId } from './ids';
import { parseMarkdown } from './md';
import { applyTemplatePlaceholders } from './templates';
import type { Block, BlockType } from './types';

/** Блок сниппета: без id (назначается при вставке) и без рантайм-скетча. */
export type SnippetBlock = Omit<Block, 'id' | 'sketch'>;

/** Сниппет — именованный набор блоков-заготовок. */
export interface Snippet {
  id: string;
  name: string;
  /** Короткое описание для списка и поиска. */
  hint?: string;
  /** Категория/группа («встречи», «чек-листы», «таблицы», «callout», …). */
  category?: string;
  /** Теги для поиска и фильтра (без ведущего `#`). */
  tags: string[];
  blocks: SnippetBlock[];
  /** Встроенный сниппет (нельзя считать пользовательским). */
  builtin?: boolean;
}

/** Вход для создания сниппета. */
export interface SnippetInput {
  id?: string;
  name?: string;
  hint?: string;
  category?: string;
  tags?: string[];
  blocks?: Array<Block | SnippetBlock>;
  builtin?: boolean;
}

/** Метаданные при сохранении выделения/блоков как сниппета. */
export type SnippetDraft = Pick<SnippetInput, 'name' | 'hint' | 'category' | 'tags'>;

/** Контекст подстановки плейсхолдеров при вставке сниппета. */
export interface SnippetContext {
  now?: Date;
  title?: string;
  /** Пользовательские переменные: `{{имя}}` → значение (регистр не важен). */
  vars?: Record<string, string>;
}

export interface SnippetSearchOptions {
  /** Точное совпадение категории (без учёта регистра). */
  category?: string;
  /** true — только встроенные, false — только пользовательские. */
  builtin?: boolean;
  /** Сниппет должен иметь все перечисленные теги. */
  tags?: string[];
  /** Максимум результатов. */
  limit?: number;
}

export interface SnippetLibraryFile {
  version: number;
  snippets: Snippet[];
}

export const SNIPPETS_VERSION = 1;
export const SNIPPETS_STORAGE_KEY = 'itsnotes.snippets';
export const DEFAULT_SNIPPET_NAME = tr("Новый сниппет");

/** Допустимые типы блоков (совпадает с core/types.ts). */
const BLOCK_TYPES: ReadonlySet<string> = new Set<BlockType>([
  'p',
  'h1',
  'h2',
  'h3',
  'bullets',
  'ordered',
  'todo',
  'quote',
  'code',
  'callout',
  'divider',
  'image',
  'canvas',
  'pdf',
  'table',
  'db',
  'mermaid',
  'children',
  'tags',
  'pagebreak',
  'audio',
  'video',
  'link',
  'toggle',
  'math',
  'metric',
  'columns',
]);

/** Теги: обрезка пробелов, без ведущего `#`, без дублей (регистр не важен). */
export function normalizeSnippetTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/** Копирует только известные поля блока; id и sketch отбрасываются. */
function cleanBlock(raw: unknown): SnippetBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type =
    typeof r.type === 'string' && BLOCK_TYPES.has(r.type) ? (r.type as BlockType) : 'p';
  const text = typeof r.text === 'string' ? r.text : '';
  const block: SnippetBlock = { type, text };
  if (type === 'todo' && typeof r.checked === 'boolean') block.checked = r.checked;
  if (typeof r.indent === 'number' && Number.isFinite(r.indent) && r.indent > 0) {
    block.indent = Math.floor(r.indent);
  }
  if (typeof r.caption === 'string' && r.caption) block.caption = r.caption;
  if (typeof r.src === 'string' && r.src) block.src = r.src;
  if (typeof r.language === 'string' && r.language) block.language = r.language;
  if (typeof r.sketchFile === 'string' && r.sketchFile) block.sketchFile = r.sketchFile;
  return block;
}

/** Название по умолчанию — первый непустой текст сниппета. */
function deriveName(blocks: SnippetBlock[]): string {
  for (const b of blocks) {
    const text = (b.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
  }
  return DEFAULT_SNIPPET_NAME;
}

/**
 * Создаёт нормализованный сниппет: сбрасывает id блоков, чистит теги,
 * при пустом имени берёт первый текст блока.
 */
export function createSnippet(input: SnippetInput = {}): Snippet {
  const blocks: SnippetBlock[] = [];
  for (const item of Array.isArray(input.blocks) ? input.blocks : []) {
    const b = cleanBlock(item);
    if (b) blocks.push(b);
  }
  const hasName = typeof input.name === 'string' && input.name.trim().length > 0;
  const snippet: Snippet = {
    id:
      typeof input.id === 'string' && input.id.trim()
        ? input.id.trim()
        : newId('sn'),
    name: hasName ? (input.name as string).trim() : deriveName(blocks),
    tags: normalizeSnippetTags(input.tags),
    blocks,
  };
  if (typeof input.hint === 'string' && input.hint.trim()) snippet.hint = input.hint.trim();
  if (typeof input.category === 'string' && input.category.trim()) {
    snippet.category = input.category.trim();
  }
  if (input.builtin) snippet.builtin = true;
  return snippet;
}

/** Глубокая копия сниппета (блоки и теги — новые массивы/объекты). */
export function cloneSnippet(snippet: Snippet): Snippet {
  return createSnippet({ ...snippet, blocks: snippet.blocks ?? [] });
}

/** Сохранить выделенные блоки как сниппет (исходные блоки не изменяются). */
export function snippetFromBlocks(
  blocks: Array<Block | SnippetBlock>,
  draft: SnippetDraft = {},
): Snippet {
  return createSnippet({ ...draft, blocks });
}

/** Сохранить markdown-фрагмент как сниппет (разбирается в блоки). */
export function snippetFromMarkdown(text: string, draft: SnippetDraft = {}): Snippet {
  const md = typeof text === 'string' ? text : '';
  return createSnippet({ ...draft, blocks: parseMarkdown(md) });
}

/* ------------------------------------------------------------------ */
/* Встроенные сниппеты                                                 */
/* ------------------------------------------------------------------ */

/** Готовые сниппеты: встреча, чек-лист, таблица и callout-блоки. */
export const BUILTIN_SNIPPETS: Snippet[] = [
  createSnippet({
    id: 'builtin-meeting',
    name: tr("Встреча"),
    hint: tr("Повестка, решения и задачи после встречи"),
    category: tr("встречи"),
    tags: [tr("встреча"), tr("протокол")],
    builtin: true,
    blocks: [
      { type: 'h2', text: tr("Встреча: {{title}} — {{date}}") },
      { type: 'p', text: tr("Участники: ") },
      { type: 'h2', text: tr("Повестка") },
      { type: 'bullets', text: tr("Пункт 1") },
      { type: 'bullets', text: tr("Пункт 2") },
      { type: 'h2', text: tr("Решения") },
      { type: 'callout', text: tr("Главное решение встречи"), caption: 'note' },
      { type: 'h2', text: tr("Задачи") },
      { type: 'todo', text: tr("Что сделать после встречи"), checked: false },
    ],
  }),
  createSnippet({
    id: 'builtin-checklist',
    name: tr("Чек-лист"),
    hint: tr("Список задач на день или этап"),
    category: tr("чек-листы"),
    tags: [tr("чек-лист"), tr("задачи")],
    builtin: true,
    blocks: [
      { type: 'h2', text: tr("Чек-лист на {{date}}") },
      { type: 'todo', text: tr("Первая задача"), checked: false },
      { type: 'todo', text: tr("Вторая задача"), checked: false },
      { type: 'todo', text: tr("Третья задача"), checked: false },
    ],
  }),
  createSnippet({
    id: 'builtin-table',
    name: tr("Таблица"),
    hint: tr("Пустая таблица 3×3 с заголовком"),
    category: tr("таблицы"),
    tags: [tr("таблица"), tr("структура")],
    builtin: true,
    blocks: [
      {
        type: 'table',
        text: [
          tr("| Задача | Ответственный | Срок |"),
          '| --- | --- | --- |',
          '|  |  |  |',
          '|  |  |  |',
        ].join('\n'),
      },
    ],
  }),
  createSnippet({
    id: 'builtin-warning',
    name: tr("Предупреждение"),
    hint: tr("Callout-блок «Предупреждение» для важных замечаний"),
    category: 'callout',
    tags: ['callout', tr("предупреждение")],
    builtin: true,
    blocks: [
      {
        type: 'callout',
        text: tr("Важно: опишите, что случится, если не учесть это предупреждение."),
        caption: 'warning',
      },
    ],
  }),
  createSnippet({
    id: 'builtin-tip',
    name: tr("Совет"),
    hint: tr("Callout-блок «Совет» с полезной подсказкой"),
    category: 'callout',
    tags: ['callout', tr("совет")],
    builtin: true,
    blocks: [
      {
        type: 'callout',
        text: tr("Совет: короткая подсказка по теме «{{title}}»."),
        caption: 'tip',
      },
    ],
  }),
];

/** Копии встроенных сниппетов (безопасно изменять у вызывающего кода). */
export function builtinSnippets(): Snippet[] {
  return BUILTIN_SNIPPETS.map(cloneSnippet);
}

/* ------------------------------------------------------------------ */
/* Плейсхолдеры и вставка                                              */
/* ------------------------------------------------------------------ */

function lookupVar(vars: Record<string, string> | undefined, key: string): string | undefined {
  if (!vars || typeof vars !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(vars, key)) {
    const v = vars[key];
    return v === undefined || v === null ? '' : String(v);
  }
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(vars)) {
    if (k.toLowerCase() === lower) return v === undefined || v === null ? '' : String(v);
  }
  return undefined;
}

/**
 * Подставляет плейсхолдеры: `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`
 * (как в шаблонах страниц) и пользовательские переменные из `ctx.vars`
 * (`{{имя}}`, регистр не важен). Неизвестные токены остаются как есть.
 */
export function applySnippetPlaceholders(text: string, ctx: SnippetContext = {}): string {
  const src = typeof text === 'string' ? text : '';
  if (!src) return '';
  const vars = ctx.vars && typeof ctx.vars === 'object' ? ctx.vars : undefined;
  const title =
    ctx.title !== undefined ? ctx.title : (lookupVar(vars, 'title') ?? '');
  const base = applyTemplatePlaceholders(src, { now: ctx.now, title });
  if (!vars) return base;
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(vars)) {
    if (!k) continue;
    lower.set(k.toLowerCase(), v === undefined || v === null ? '' : String(v));
  }
  if (lower.size === 0) return base;
  return base.replace(/\{\{\s*([\p{L}\p{N}_-]+)\s*\}\}/gu, (whole: string, key: string) => {
    const val = lower.get(key.toLowerCase());
    return val === undefined ? whole : val;
  });
}

/**
 * Разворачивает сниппет в блоки для вставки: свежие id, подставленные
 * плейсхолдеры в `text` (и в `caption` у toggle/image; вариант callout
 * `warning`/`tip` не трогается). Исходный сниппет не изменяется.
 */
export function renderSnippet(
  snippet: Snippet | null | undefined,
  ctx: SnippetContext = {},
): Block[] {
  if (!snippet || !Array.isArray(snippet.blocks)) return [];
  return snippet.blocks.map((b) => {
    const block: Block = { ...b, id: newId() };
    block.text = applySnippetPlaceholders(b.text ?? '', ctx);
    if (typeof b.caption === 'string' && (b.type === 'toggle' || b.type === 'image')) {
      block.caption = applySnippetPlaceholders(b.caption, ctx);
    }
    return block;
  });
}

/**
 * Вставляет развёрнутые блоки сниппета в массив на позицию `index`
 * (значение вне диапазона прижимается к границам). Возвращает новый массив.
 */
export function insertSnippet(
  blocks: Block[],
  index: number,
  snippet: Snippet | null | undefined,
  ctx: SnippetContext = {},
): Block[] {
  const list = Array.isArray(blocks) ? blocks : [];
  const raw = typeof index === 'number' && Number.isFinite(index) ? Math.floor(index) : list.length;
  const at = Math.max(0, Math.min(raw, list.length));
  const added = renderSnippet(snippet, ctx);
  if (added.length === 0) return [...list];
  return [...list.slice(0, at), ...added, ...list.slice(at)];
}

/* ------------------------------------------------------------------ */
/* Поиск и фильтр                                                      */
/* ------------------------------------------------------------------ */

function searchNorm(s: string): string {
  return (s ?? '').toLowerCase().replace(/ё/g, 'е' /* i18n-keep */);
}

function snippetHaystack(s: Snippet): string {
  const parts: string[] = [s.name ?? '', s.hint ?? '', s.category ?? '', ...(s.tags ?? [])];
  for (const b of s.blocks ?? []) {
    if (!b) continue;
    parts.push(b.text ?? '', b.caption ?? '');
  }
  return searchNorm(parts.join('\n'));
}

function snippetScore(s: Snippet, q: string, tokens: string[]): number {
  const name = searchNorm(s.name);
  let score = 0;
  if (name === q) score += 100;
  else if (name.startsWith(q)) score += 60;
  else if (name.includes(q)) score += 40;
  const words = name.split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    if (words.some((w) => w.startsWith(t))) score += 8;
  }
  const meta = searchNorm([s.hint ?? '', s.category ?? '', ...(s.tags ?? [])].join(' '));
  if (meta.includes(q)) score += 12;
  else if (tokens.some((t) => meta.includes(t))) score += 4;
  const body = searchNorm(
    (s.blocks ?? []).map((b) => `${b.text ?? ''} ${b.caption ?? ''}`).join(' '),
  );
  if (body.includes(q)) score += 4;
  return score;
}

/**
 * Поиск и фильтр сниппетов.
 *
 * Запрос разбивается на слова (без учёта регистра и `ё`/`е`); все слова
 * должны встречаться в названии, подсказке, категории, тегах или блоках.
 * Результаты сортируются по релевантности (совпадение в названии весомее),
 * затем по названию. Пустой запрос возвращает все подходящие по фильтрам
 * сниппеты. Фильтры `category`/`builtin`/`tags` применяются до поиска.
 */
export function searchSnippets(
  snippets: Snippet[],
  query = '',
  opts: SnippetSearchOptions = {},
): Snippet[] {
  const list = Array.isArray(snippets)
    ? snippets.filter((s): s is Snippet => !!s && typeof s === 'object')
    : [];
  const category = (opts.category ?? '').trim().toLowerCase();
  const requiredTags = normalizeSnippetTags(opts.tags).map((t) => t.toLowerCase());

  let pool = list;
  if (category) {
    pool = pool.filter((s) => (s.category ?? '').toLowerCase() === category);
  }
  if (typeof opts.builtin === 'boolean') {
    pool = pool.filter((s) => Boolean(s.builtin) === opts.builtin);
  }
  if (requiredTags.length > 0) {
    pool = pool.filter((s) => {
      const own = new Set((s.tags ?? []).map((t) => t.toLowerCase()));
      return requiredTags.every((t) => own.has(t));
    });
  }

  const q = searchNorm(String(query ?? '').trim()).replace(/\s+/g, ' ');
  const tokens = q ? q.split(' ').filter(Boolean) : [];
  let found: Array<{ snippet: Snippet; score: number }>;
  if (tokens.length === 0) {
    found = pool.map((snippet) => ({ snippet, score: 0 }));
  } else {
    found = [];
    for (const s of pool) {
      const hay = snippetHaystack(s);
      if (!tokens.every((t) => hay.includes(t))) continue;
      found.push({ snippet: s, score: snippetScore(s, q, tokens) });
    }
  }
  found.sort(
    (a, b) =>
      b.score - a.score ||
      a.snippet.name.localeCompare(b.snippet.name, 'ru') ||
      a.snippet.id.localeCompare(b.snippet.id),
  );
  const limit =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit)
      ? Math.max(0, Math.floor(opts.limit))
      : found.length;
  return found.slice(0, limit).map((f) => f.snippet);
}

/** Синоним `searchSnippets` для читаемости в UI-фильтрах. */
export function filterSnippets(
  snippets: Snippet[],
  query = '',
  opts: SnippetSearchOptions = {},
): Snippet[] {
  return searchSnippets(snippets, query, opts);
}

/** Короткий текстовый предпросмотр содержимого сниппета. */
export function snippetPreview(snippet: Snippet | null | undefined, maxChars = 80): string {
  if (!snippet || !Array.isArray(snippet.blocks)) return '';
  if (!Number.isFinite(maxChars) || maxChars <= 0) return '';
  const parts: string[] = [];
  let len = 0;
  for (const b of snippet.blocks) {
    const t = (b.text ?? '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    parts.push(t);
    len += t.length + (parts.length > 1 ? 1 : 0);
    if (len > maxChars) break;
  }
  const text = parts.join(' ').trim();
  return text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text;
}

/* ------------------------------------------------------------------ */
/* Библиотека и сериализация                                           */
/* ------------------------------------------------------------------ */

/**
 * Приводит произвольное значение (из JSON) к сниппету.
 * Возвращает null, если это не объект или нет ни имени, ни блоков.
 */
export function normalizeSnippet(raw: unknown): Snippet | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const rawBlocks = Array.isArray(r.blocks) ? r.blocks : [];
  const blocks: SnippetBlock[] = [];
  for (const item of rawBlocks) {
    const b = cleanBlock(item);
    if (b) blocks.push(b);
  }
  const hasName = typeof r.name === 'string' && r.name.trim().length > 0;
  if (!hasName && blocks.length === 0) return null;
  const snippet: Snippet = {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim()
        : newId('sn'),
    name: hasName ? (r.name as string).trim() : deriveName(blocks),
    tags: normalizeSnippetTags(r.tags),
    blocks,
  };
  if (typeof r.hint === 'string' && r.hint.trim()) snippet.hint = r.hint.trim();
  if (typeof r.category === 'string' && r.category.trim()) snippet.category = r.category.trim();
  if (r.builtin === true) snippet.builtin = true;
  return snippet;
}

/** Сериализует библиотеку сниппетов в JSON с версией формата. */
export function serializeSnippets(snippets: Snippet[]): string {
  const clean = (Array.isArray(snippets) ? snippets : [])
    .map(normalizeSnippet)
    .filter((s): s is Snippet => s !== null);
  const file: SnippetLibraryFile = { version: SNIPPETS_VERSION, snippets: clean };
  return JSON.stringify(file, null, 2);
}

/**
 * Разбирает JSON библиотеки сниппетов. Принимает и объект
 * `{ version, snippets }`, и просто массив. Некорректный JSON или
 * неподходящие элементы пропускаются; дубли id получают новый id.
 */
export function deserializeSnippets(json: string): Snippet[] {
  if (typeof json !== 'string' || !json.trim()) return [];
  try {
    const data = JSON.parse(json) as unknown;
    const list = Array.isArray(data)
      ? data
      : data && typeof data === 'object' && Array.isArray((data as { snippets?: unknown }).snippets)
        ? ((data as { snippets: unknown[] }).snippets ?? [])
        : [];
    const out: Snippet[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const s = normalizeSnippet(item);
      if (!s) continue;
      if (seen.has(s.id)) {
        const copy = { ...s, id: newId('sn') };
        seen.add(copy.id);
        out.push(copy);
      } else {
        seen.add(s.id);
        out.push(s);
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Добавляет сниппет или заменяет существующий с тем же id. */
export function upsertSnippet(list: Snippet[], snippet: Snippet): Snippet[] {
  const items = Array.isArray(list) ? list : [];
  if (!snippet || typeof snippet.id !== 'string' || !snippet.id) return [...items];
  const idx = items.findIndex((s) => s.id === snippet.id);
  if (idx >= 0) {
    const next = items.slice();
    next[idx] = snippet;
    return next;
  }
  return [...items, snippet];
}

/** Удаляет сниппет по id. */
export function removeSnippet(list: Snippet[], id: string): Snippet[] {
  const items = Array.isArray(list) ? list : [];
  return items.filter((s) => s && s.id !== id);
}

/** Библиотека = встроенные сниппеты (если id не переопределён) + пользовательские. */
export function withBuiltinSnippets(user: Snippet[] = []): Snippet[] {
  const clean = (Array.isArray(user) ? user : [])
    .map(normalizeSnippet)
    .filter((s): s is Snippet => s !== null);
  const ids = new Set(clean.map((s) => s.id));
  const builtins = BUILTIN_SNIPPETS.filter((b) => !ids.has(b.id)).map(cloneSnippet);
  return [...builtins, ...clean];
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && !!localStorage;
  } catch {
    return false;
  }
}

/** Загружает библиотеку из localStorage (встроенные + сохранённые пользовательские). */
export function loadSnippetLibrary(storageKey: string = SNIPPETS_STORAGE_KEY): Snippet[] {
  try {
    if (!hasLocalStorage()) return builtinSnippets();
    const raw = localStorage.getItem(storageKey);
    if (!raw) return builtinSnippets();
    return withBuiltinSnippets(deserializeSnippets(raw));
  } catch {
    return builtinSnippets();
  }
}

/** Сохраняет библиотеку в localStorage (ошибки хранилища игнорируются). */
export function saveSnippetLibrary(
  snippets: Snippet[],
  storageKey: string = SNIPPETS_STORAGE_KEY,
): void {
  try {
    if (!hasLocalStorage()) return;
    localStorage.setItem(storageKey, serializeSnippets(snippets));
  } catch {
    /* localStorage может быть недоступен или переполнен */
  }
}
