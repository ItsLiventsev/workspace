import { tr } from './i18n';
/**
 * ИИ-правки заметок itsnotes (v0.10): протокол propose_edit, применение правок
 * к странице, режимы Write/Review, один undo, чат в доке с историей и разбор
 * потокового ответа (SSE). Модуль чистый: не зависит от DOM и сети.
 */

import { newId } from './ids';
import type { Block, BlockType, Page } from './types';

/** Правка вида «найти фрагмент и заменить» внутри текста одного блока. */
export interface FindReplaceEdit {
  /** Идентификатор правки (присваивается в очереди ревью, если не задан). */
  id?: string;
  /** Блок, в котором искать фрагмент; если не задан — первый подходящий блок страницы. */
  blockId?: string;
  /** Непустой фрагмент текста, который нужно заменить (первое вхождение). */
  find: string;
  /** Текст замены; пустая строка удаляет фрагмент. */
  replace: string;
}

/** Правка над целым блоком: замена, вставка после блока или удаление. */
export interface BlockEdit {
  id?: string;
  type: 'replace' | 'insert' | 'delete';
  /** Целевой блок (для insert — блок, после которого вставляем; 'end' — в конец страницы). */
  blockId: string;
  /** Новый текст блока (для replace/insert). */
  text?: string;
  /** Частичное описание блока (тип, текст и дополнительные поля). */
  block?: Partial<Block>;
}

export type ProposedEdit = FindReplaceEdit | BlockEdit;

/** Отличить правку над блоком от find/replace. */
export function isBlockEdit(edit: ProposedEdit): edit is BlockEdit {
  return (
    !!edit &&
    typeof edit === 'object' &&
    'type' in edit &&
    typeof (edit as { type?: unknown }).type === 'string'
  );
}

export interface ParsedEdits {
  edits: ProposedEdit[];
  errors: string[];
}

function extractJsonLoose(raw: string): { value?: unknown; error?: string } {
  const text = raw.replace(/^\uFEFF/, '').trim();
  if (!text) return { error: tr("Пустой ответ: нет JSON.") };
  const candidates: string[] = [];
  const fenceRe = /```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(text)) !== null) {
    if (m[1] && m[1].trim()) candidates.push(m[1].trim());
  }
  candidates.push(text);
  // Если вокруг JSON есть пояснительный текст, пробуем вырезать крайние скобки.
  for (const open of ['[', '{']) {
    const close = open === '[' ? ']' : '}';
    const start = text.indexOf(open);
    const end = text.lastIndexOf(close);
    if (start !== -1 && end > start) candidates.push(text.slice(start, end + 1));
  }
  let lastError = '';
  for (const candidate of candidates) {
    try {
      return { value: JSON.parse(candidate) };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  return { error: tr("Не удалось разобрать JSON правок: {0}", lastError) };
}

function normalizeBlockPatch(raw: unknown, where: string): { patch?: Partial<Block>; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: tr("{0}: поле block должно быть объектом.", where) };
  }
  const o = raw as Record<string, unknown>;
  const patch: Partial<Block> = {};
  if (o.id !== undefined) {
    if (typeof o.id !== 'string' || !o.id.trim()) return { error: tr("{0}: block.id должен быть непустой строкой.", where) };
    patch.id = o.id.trim();
  }
  if (o.type !== undefined) {
    if (typeof o.type !== 'string' || !o.type.trim()) return { error: tr("{0}: block.type должен быть непустой строкой.", where) };
    patch.type = o.type.trim() as BlockType;
  }
  if (o.text !== undefined) {
    if (typeof o.text !== 'string') return { error: tr("{0}: block.text должен быть строкой.", where) };
    patch.text = o.text;
  }
  if (o.checked !== undefined) {
    if (typeof o.checked !== 'boolean') return { error: tr("{0}: block.checked должен быть логическим значением.", where) };
    patch.checked = o.checked;
  }
  if (o.indent !== undefined) {
    if (typeof o.indent !== 'number' || !Number.isFinite(o.indent)) return { error: tr("{0}: block.indent должен быть числом.", where) };
    patch.indent = o.indent;
  }
  if (o.sketch !== undefined) {
    if (!o.sketch || typeof o.sketch !== 'object') return { error: tr("{0}: block.sketch должен быть объектом.", where) };
    patch.sketch = o.sketch as Block['sketch'];
  }
  if (o.sketchFile !== undefined) {
    if (typeof o.sketchFile !== 'string') return { error: tr("{0}: block.sketchFile должен быть строкой.", where) };
    patch.sketchFile = o.sketchFile;
  }
  if (o.src !== undefined) {
    if (typeof o.src !== 'string') return { error: tr("{0}: block.src должен быть строкой.", where) };
    patch.src = o.src;
  }
  if (o.caption !== undefined) {
    if (typeof o.caption !== 'string') return { error: tr("{0}: block.caption должен быть строкой.", where) };
    patch.caption = o.caption;
  }
  return { patch };
}

function normalizeEdit(raw: unknown, index: number): { edit?: ProposedEdit; error?: string } {
  const where = tr("Правка №{0}", index + 1);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: tr("{0}: ожидается объект.", where) };
  }
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : undefined;

  // find/replace — если в объекте есть find или replace.
  if ('find' in o || 'replace' in o) {
    if (typeof o.find !== 'string' || o.find.length === 0) {
      return { error: tr("{0}: поле find должно быть непустой строкой.", where) };
    }
    if (typeof o.replace !== 'string') {
      return { error: tr("{0}: поле replace должно быть строкой.", where) };
    }
    let blockId: string | undefined;
    if (o.blockId !== undefined && o.blockId !== null) {
      if (typeof o.blockId !== 'string' || !o.blockId.trim()) {
        return { error: tr("{0}: поле blockId должно быть непустой строкой.", where) };
      }
      blockId = o.blockId.trim();
    }
    const edit: FindReplaceEdit = { find: o.find, replace: o.replace };
    if (id) edit.id = id;
    if (blockId) edit.blockId = blockId;
    return { edit };
  }

  // Правка над блоком.
  const type = o.type;
  if (type !== 'replace' && type !== 'insert' && type !== 'delete') {
    return { error: tr("{0}: неизвестный тип правки «{1}».", where, String(type ?? '')) };
  }
  const blockId = typeof o.blockId === 'string' ? o.blockId.trim() : '';
  if (!blockId) return { error: tr("{0}: поле blockId обязательно.", where) };

  let text: string | undefined;
  if (o.text !== undefined) {
    if (typeof o.text !== 'string') return { error: tr("{0}: поле text должно быть строкой.", where) };
    text = o.text;
  }
  let blockPatch: Partial<Block> | undefined;
  if (o.block !== undefined) {
    const r = normalizeBlockPatch(o.block, where);
    if (r.error) return { error: r.error };
    blockPatch = r.patch;
  }
  if (type !== 'delete' && text === undefined && !blockPatch) {
    return { error: tr("{0}: для правки «{1}» нужен text или block.", where, type) };
  }
  const edit: BlockEdit = { type, blockId };
  if (id) edit.id = id;
  if (text !== undefined) edit.text = text;
  if (blockPatch) edit.block = blockPatch;
  return { edit };
}

/**
 * Разбирает ответ модели с propose_edit: JSON-строку (в том числе в ```-блоке),
 * массив правок или объект { edits: [...] }. Битые и неполные правки отбрасываются
 * и попадают в errors, корректные — в edits.
 */
export function parseProposedEdits(raw: unknown): ParsedEdits {
  const errors: string[] = [];
  let value: unknown = raw;
  if (typeof raw === 'string') {
    const res = extractJsonLoose(raw);
    if (res.error) return { edits: [], errors: [res.error] };
    value = res.value;
  }
  let items: unknown[];
  if (Array.isArray(value)) {
    items = value;
  } else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (Array.isArray(o.edits)) items = o.edits;
    else if ('find' in o || 'replace' in o || 'type' in o) items = [o];
    else return { edits: [], errors: [tr("В ответе нет списка правок (edits).")] };
  } else {
    return { edits: [], errors: [tr("Ожидается массив правок или JSON-строка.")] };
  }
  const edits: ProposedEdit[] = [];
  items.forEach((item, i) => {
    const r = normalizeEdit(item, i);
    if (r.edit) edits.push(r.edit);
    else if (r.error) errors.push(r.error);
  });
  return { edits, errors };
}

export interface ApplyEditResult {
  page: Page;
  applied: boolean;
  reason?: string;
}

function buildInsertBlock(edit: BlockEdit, existingIds: Set<string>): Block {
  const patch = edit.block && typeof edit.block === 'object' ? edit.block : undefined;
  const text =
    typeof edit.text === 'string' ? edit.text : patch && typeof patch.text === 'string' ? patch.text : '';
  let id = patch && typeof patch.id === 'string' && patch.id.trim() ? patch.id.trim() : '';
  if (!id || existingIds.has(id)) id = newId('b');
  const type: BlockType =
    patch && typeof patch.type === 'string' && patch.type.trim()
      ? (patch.type.trim() as BlockType)
      : 'p';
  const block: Block = { id, type, text };
  if (patch) {
    if (typeof patch.checked === 'boolean') block.checked = patch.checked;
    if (typeof patch.indent === 'number' && Number.isFinite(patch.indent)) block.indent = patch.indent;
    if (patch.sketch) block.sketch = patch.sketch;
    if (typeof patch.sketchFile === 'string') block.sketchFile = patch.sketchFile;
    if (typeof patch.src === 'string') block.src = patch.src;
    if (typeof patch.caption === 'string') block.caption = patch.caption;
  }
  return block;
}

function mergeBlock(original: Block, edit: BlockEdit): Block {
  const patch = edit.block && typeof edit.block === 'object' ? edit.block : undefined;
  const next: Block = { ...original };
  if (patch) {
    if (typeof patch.type === 'string' && patch.type.trim()) next.type = patch.type.trim() as BlockType;
    if (typeof patch.text === 'string') next.text = patch.text;
    if (typeof patch.checked === 'boolean') next.checked = patch.checked;
    if (typeof patch.indent === 'number' && Number.isFinite(patch.indent)) next.indent = patch.indent;
    if (patch.sketch) next.sketch = patch.sketch;
    if (typeof patch.sketchFile === 'string') next.sketchFile = patch.sketchFile;
    if (typeof patch.src === 'string') next.src = patch.src;
    if (typeof patch.caption === 'string') next.caption = patch.caption;
  }
  if (typeof edit.text === 'string') next.text = edit.text;
  next.id = original.id;
  return next;
}

/**
 * Применяет одну правку к странице. Чистая функция: исходная страница и её
 * блоки не изменяются. При неуспехе возвращает исходную страницу, applied:false
 * и причину в reason.
 */
export function applyProposedEdit(page: Page, edit: ProposedEdit): ApplyEditResult {
  if (!edit || typeof edit !== 'object') {
    return { page, applied: false, reason: tr("Некорректная правка.") };
  }
  const blocks = page.blocks ?? [];

  if (!isBlockEdit(edit)) {
    const find = typeof edit.find === 'string' ? edit.find : '';
    if (!find) return { page, applied: false, reason: tr("Пустой шаблон поиска (find).") };
    if (typeof edit.replace !== 'string') {
      return { page, applied: false, reason: tr("Поле replace должно быть строкой.") };
    }
    let idx = -1;
    if (edit.blockId) {
      idx = blocks.findIndex((b) => b.id === edit.blockId);
      if (idx < 0) return { page, applied: false, reason: tr("Блок «{0}» не найден.", edit.blockId) };
      if (!blocks[idx].text.includes(find)) {
        return { page, applied: false, reason: tr("Фрагмент не найден в блоке «{0}».", edit.blockId) };
      }
    } else {
      idx = blocks.findIndex((b) => typeof b.text === 'string' && b.text.includes(find));
      if (idx < 0) return { page, applied: false, reason: tr("Фрагмент не найден ни в одном блоке.") };
    }
    const block = blocks[idx];
    const pos = block.text.indexOf(find);
    const text = block.text.slice(0, pos) + edit.replace + block.text.slice(pos + find.length);
    if (text === block.text) {
      return { page, applied: false, reason: tr("Текст блока не изменится.") };
    }
    const nextBlocks = blocks.map((b, i) => (i === idx ? { ...b, text } : b));
    return { page: { ...page, blocks: nextBlocks }, applied: true };
  }

  if (edit.type === 'insert') {
    let insertAt: number;
    if (edit.blockId === 'end' || edit.blockId === '*') {
      insertAt = blocks.length;
    } else {
      const idx = blocks.findIndex((b) => b.id === edit.blockId);
      if (idx < 0) return { page, applied: false, reason: tr("Блок «{0}» не найден.", edit.blockId) };
      insertAt = idx + 1;
    }
    const ids = new Set(blocks.map((b) => b.id));
    const block = buildInsertBlock(edit, ids);
    const nextBlocks = [...blocks.slice(0, insertAt), block, ...blocks.slice(insertAt)];
    return { page: { ...page, blocks: nextBlocks }, applied: true };
  }

  if (edit.type === 'replace') {
    const idx = blocks.findIndex((b) => b.id === edit.blockId);
    if (idx < 0) return { page, applied: false, reason: tr("Блок «{0}» не найден.", edit.blockId) };
    const next = mergeBlock(blocks[idx], edit);
    const nextBlocks = blocks.map((b, i) => (i === idx ? next : b));
    return { page: { ...page, blocks: nextBlocks }, applied: true };
  }

  if (edit.type === 'delete') {
    const idx = blocks.findIndex((b) => b.id === edit.blockId);
    if (idx < 0) return { page, applied: false, reason: tr("Блок «{0}» не найден.", edit.blockId) };
    const nextBlocks = blocks.filter((_, i) => i !== idx);
    return { page: { ...page, blocks: nextBlocks }, applied: true };
  }

  return { page, applied: false, reason: tr("Неизвестный тип правки.") };
}

export interface NextEditResult {
  page: Page;
  edit: ProposedEdit | null;
  /** Очередь без израсходованной правки. */
  rest: ProposedEdit[];
  applied: boolean;
  reason?: string;
}

/**
 * Применяет правку с указанным индексом из очереди и возвращает новую страницу,
 * саму правку и оставшуюся очередь (без применённой). Индекс за границами —
 * страница без изменений, edit:null.
 */
export function applyNextEdit(page: Page, edits: readonly ProposedEdit[], index: number): NextEditResult {
  const list = Array.isArray(edits) ? edits : [];
  if (!Number.isInteger(index) || index < 0 || index >= list.length) {
    return {
      page,
      edit: null,
      rest: list.slice(),
      applied: false,
      reason: tr("В очереди нет правки с таким индексом."),
    };
  }
  const edit = list[index];
  const res = applyProposedEdit(page, edit);
  const rest = [...list.slice(0, index), ...list.slice(index + 1)];
  const out: NextEditResult = { page: res.page, edit, rest, applied: res.applied };
  if (res.reason) out.reason = res.reason;
  return out;
}

// ---------------------------------------------------------------------------
// Режимы Write/Review: очередь правок с принятием по одной
// ---------------------------------------------------------------------------

export type EditMode = 'write' | 'review';

export type ReviewStatus = 'pending' | 'accepted' | 'rejected';

export interface ReviewQueueItem {
  id: string;
  edit: ProposedEdit;
  status: ReviewStatus;
}

export interface ReviewQueue {
  items: ReviewQueueItem[];
}

/**
 * Создаёт очередь ревью из правок. Правкам без id или с повторяющимся id
 * назначаются уникальные идентификаторы edit-N.
 */
export function createReviewQueue(edits: readonly ProposedEdit[]): ReviewQueue {
  const used = new Set<string>();
  const items: ReviewQueueItem[] = [];
  let counter = 0;
  for (const edit of edits ?? []) {
    if (!edit || typeof edit !== 'object') continue;
    let id = typeof edit.id === 'string' && edit.id.trim() ? edit.id.trim() : '';
    if (!id || used.has(id)) {
      do {
        counter += 1;
        id = `edit-${counter}`;
      } while (used.has(id));
    }
    used.add(id);
    const withId = { ...(edit as FindReplaceEdit | BlockEdit), id } as ProposedEdit;
    items.push({ id, edit: withId, status: 'pending' });
  }
  return { items };
}

/** Сколько правок в очереди ещё ждут решения. */
export function pendingCount(queue: ReviewQueue): number {
  if (!queue || !Array.isArray(queue.items)) return 0;
  return queue.items.filter((it) => it.status === 'pending').length;
}

export interface AcceptEditResult {
  page: Page;
  queue: ReviewQueue;
  applied: boolean;
  reason?: string;
  edit?: ProposedEdit;
}

/**
 * Принимает одну правку из очереди и применяет её к странице. Если правка
 * не найдена, уже обработана или не применилась — страница и статус не меняются.
 */
export function acceptEdit(page: Page, queue: ReviewQueue, editId: string): AcceptEditResult {
  const items = queue && Array.isArray(queue.items) ? queue.items : [];
  const idx = items.findIndex((it) => it.id === editId);
  if (idx < 0) {
    return { page, queue, applied: false, reason: tr("Правка «{0}» не найдена в очереди.", editId) };
  }
  const item = items[idx];
  if (item.status === 'accepted') {
    return { page, queue, applied: false, reason: tr("Правка уже принята.") };
  }
  if (item.status === 'rejected') {
    return { page, queue, applied: false, reason: tr("Правка отклонена.") };
  }
  const res = applyProposedEdit(page, item.edit);
  if (!res.applied) {
    const out: AcceptEditResult = {
      page,
      queue,
      applied: false,
      reason: res.reason ?? tr("Правка не применилась."),
      edit: item.edit,
    };
    return out;
  }
  const nextItems = items.map((it, i) => (i === idx ? { ...it, status: 'accepted' as const } : it));
  return {
    page: res.page,
    queue: { items: nextItems },
    applied: true,
    edit: item.edit,
  };
}

/**
 * Отклоняет правку: она помечается rejected и больше не применяется.
 * Уже принятые правки не меняются. Возвращает новую очередь.
 */
export function rejectEdit(queue: ReviewQueue, editId: string): ReviewQueue {
  const items = queue && Array.isArray(queue.items) ? queue.items : [];
  const nextItems = items.map((it) =>
    it.id === editId && it.status === 'pending' ? { ...it, status: 'rejected' as const } : it,
  );
  return { items: nextItems };
}

export interface AcceptAllResult {
  page: Page;
  queue: ReviewQueue;
  /** Сколько правок реально применилось. */
  applied: number;
  /** Правки, которые не удалось применить; они остаются pending. */
  failed: Array<{ id: string; reason: string }>;
}

/**
 * Принимает все ожидающие правки по порядку очереди. Отклонённые пропускаются,
 * ошибочные остаются pending и попадают в failed с причиной.
 */
export function acceptAllEdits(page: Page, queue: ReviewQueue): AcceptAllResult {
  const items = queue && Array.isArray(queue.items) ? queue.items : [];
  let currentPage = page;
  let applied = 0;
  const failed: Array<{ id: string; reason: string }> = [];
  const nextItems: ReviewQueueItem[] = [];
  for (const item of items) {
    if (item.status !== 'pending') {
      nextItems.push(item);
      continue;
    }
    const res = applyProposedEdit(currentPage, item.edit);
    if (res.applied) {
      currentPage = res.page;
      applied += 1;
      nextItems.push({ ...item, status: 'accepted' });
    } else {
      failed.push({ id: item.id, reason: res.reason ?? tr("Правка не применилась.") });
      nextItems.push(item);
    }
  }
  return { page: currentPage, queue: { items: nextItems }, applied, failed };
}

// ---------------------------------------------------------------------------
// Один undo для ИИ-правки
// ---------------------------------------------------------------------------

/** Запись об одной ИИ-правке: страница до и после, подпись для истории. */
export interface UndoRecord {
  pageId: string;
  before: Page;
  after: Page;
  label: string;
}

/** Создаёт запись undo для одной ИИ-правки (подпись по умолчанию «ИИ-правка»). */
export function createUndoRecord(before: Page, after: Page, label = tr("ИИ-правка")): UndoRecord {
  const text = typeof label === 'string' && label.trim() ? label.trim() : tr("ИИ-правка");
  return { pageId: before.id, before, after, label: text };
}

/** Вернуть страницу к состоянию до правки. */
export function applyUndoRecord(record: UndoRecord): Page {
  return record.before;
}

/** Повторить правку (состояние после). */
export function applyRedoRecord(record: UndoRecord): Page {
  return record.after;
}

/**
 * Минимальный сериализуемый стек undo/redo: past — снимки до текущего
 * состояния (старые → новые), future — отменённые состояния (ближайшее в начале).
 * Текущее состояние хранит вызывающий код (например, page в состоянии UI).
 */
export interface UndoStack<T> {
  past: T[];
  future: T[];
  limit: number;
}

export function createUndoStack<T>(limit = 50): UndoStack<T> {
  const lim = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 50;
  return { past: [], future: [], limit: lim };
}

/**
 * Запоминает состояние перед изменением. Новая ветка после undo очищает redo;
 * самый старый снимок вытесняется при превышении лимита.
 */
export function pushUndo<T>(stack: UndoStack<T>, state: T): UndoStack<T> {
  const limit = stack.limit > 0 ? stack.limit : 50;
  const past = [...(stack.past ?? []), state];
  while (past.length > limit) past.shift();
  return { past, future: [], limit };
}

export interface UndoApplyResult<T> {
  stack: UndoStack<T>;
  /** Восстановленное состояние; undefined, если отменять нечего. */
  state: T | undefined;
  changed: boolean;
}

/**
 * Отменяет последний шаг: берёт последний снимок из past, а текущее состояние
 * кладёт в future для redo. Если отменять нечего — changed:false.
 */
export function applyUndoOnStack<T>(stack: UndoStack<T>, current: T): UndoApplyResult<T> {
  const past = stack.past ?? [];
  if (past.length === 0) return { stack, state: undefined, changed: false };
  const state = past[past.length - 1];
  const limit = stack.limit > 0 ? stack.limit : 50;
  const future = [current, ...(stack.future ?? [])];
  while (future.length > limit) future.pop();
  return {
    stack: { past: past.slice(0, -1), future, limit },
    state,
    changed: true,
  };
}

/** Повторяет отменённый шаг: берёт ближайшее состояние из future. */
export function applyRedoOnStack<T>(stack: UndoStack<T>, current: T): UndoApplyResult<T> {
  const future = stack.future ?? [];
  if (future.length === 0) return { stack, state: undefined, changed: false };
  const state = future[0];
  const limit = stack.limit > 0 ? stack.limit : 50;
  const past = [...(stack.past ?? []), current];
  while (past.length > limit) past.shift();
  return {
    stack: { past, future: future.slice(1), limit },
    state,
    changed: true,
  };
}

// ---------------------------------------------------------------------------
// Чат в доке с историей
// ---------------------------------------------------------------------------

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  createdAt: string;
  pendingEdits?: ProposedEdit[];
}

export interface ChatMessageInput {
  id?: string;
  role: ChatRole;
  text: string;
  createdAt?: string;
  pendingEdits?: ProposedEdit[];
}

export interface ChatStore {
  /** Добавляет сообщение (id и createdAt подставляются при отсутствии), возвращает копию. */
  add(msg: ChatMessageInput): ChatMessage;
  /** Сообщения в порядке добавления (копии). */
  list(): ChatMessage[];
  clear(): void;
  /** Обновляет поля сообщения по id; false — если сообщение не найдено. */
  update(id: string, patch: Partial<Omit<ChatMessage, 'id'>>): boolean;
  /** Сериализация истории в JSON. */
  save(): string;
  /** Загрузка из JSON; возвращает число загруженных сообщений (0 — если данные битые). */
  load(json: string): number;
}

function isChatRole(v: unknown): v is ChatRole {
  return v === 'user' || v === 'assistant' || v === 'system';
}

function cloneChatMessage(m: ChatMessage): ChatMessage {
  const out: ChatMessage = { ...m };
  if (m.pendingEdits) {
    out.pendingEdits = m.pendingEdits.map((e) => ({ ...(e as FindReplaceEdit | BlockEdit) }) as ProposedEdit);
  }
  return out;
}

function sanitizeChatMessage(raw: unknown, fallbackId: () => string, fallbackCreatedAt: () => string): ChatMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!isChatRole(o.role)) return null;
  if (typeof o.text !== 'string') return null;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : fallbackId();
  const createdAt =
    typeof o.createdAt === 'string' && o.createdAt.trim() ? o.createdAt : fallbackCreatedAt();
  const msg: ChatMessage = { id, role: o.role, text: o.text, createdAt };
  if (Array.isArray(o.pendingEdits)) {
    const edits = parseProposedEdits(o.pendingEdits).edits;
    if (edits.length) msg.pendingEdits = edits;
  }
  return msg;
}

/**
 * Хранилище истории чата в доке: не более max сообщений (старые обрезаются),
 * сериализация в JSON и устойчивая загрузка битых данных.
 */
export function createChatStore(max = 100): ChatStore {
  const limit = Number.isFinite(max) && max >= 1 ? Math.floor(max) : 100;
  let messages: ChatMessage[] = [];
  let counter = 0;

  const nextId = (): string => {
    let id = '';
    do {
      counter += 1;
      id = `m-${Date.now().toString(36)}-${counter.toString(36)}`;
    } while (messages.some((m) => m.id === id));
    return id;
  };

  const trim = (): void => {
    if (messages.length > limit) messages = messages.slice(messages.length - limit);
  };

  return {
    add(input: ChatMessageInput): ChatMessage {
      const raw = (input ?? {}) as Partial<ChatMessageInput>;
      const role: ChatRole = isChatRole(raw.role) ? raw.role : 'user';
      const text = typeof raw.text === 'string' ? raw.text : '';
      let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : nextId();
      if (messages.some((m) => m.id === id)) id = nextId();
      const createdAt =
        typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt : new Date().toISOString();
      const msg: ChatMessage = { id, role, text, createdAt };
      if (Array.isArray(raw.pendingEdits)) {
        const edits = parseProposedEdits(raw.pendingEdits).edits;
        if (edits.length) msg.pendingEdits = edits;
      }
      messages = [...messages, msg];
      trim();
      return cloneChatMessage(msg);
    },

    list(): ChatMessage[] {
      return messages.map(cloneChatMessage);
    },

    clear(): void {
      messages = [];
    },

    update(id: string, patch: Partial<Omit<ChatMessage, 'id'>>): boolean {
      const idx = messages.findIndex((m) => m.id === id);
      if (idx < 0) return false;
      const cur = messages[idx];
      const p = (patch ?? {}) as Partial<ChatMessage>;
      const next: ChatMessage = { ...cur };
      if (isChatRole(p.role)) next.role = p.role;
      if (typeof p.text === 'string') next.text = p.text;
      if (typeof p.createdAt === 'string' && p.createdAt.trim()) next.createdAt = p.createdAt;
      if (Object.prototype.hasOwnProperty.call(p, 'pendingEdits')) {
        if (Array.isArray(p.pendingEdits)) {
          const edits = parseProposedEdits(p.pendingEdits).edits;
          if (edits.length) next.pendingEdits = edits;
          else delete next.pendingEdits;
        } else {
          delete next.pendingEdits;
        }
      }
      messages = messages.map((m, i) => (i === idx ? next : m));
      return true;
    },

    save(): string {
      return JSON.stringify(messages);
    },

    load(json: string): number {
      if (typeof json !== 'string' || !json.trim()) return 0;
      let data: unknown;
      try {
        data = JSON.parse(json);
      } catch {
        return 0;
      }
      let list: unknown[] | null = null;
      if (Array.isArray(data)) list = data;
      else if (data && typeof data === 'object' && Array.isArray((data as { messages?: unknown }).messages)) {
        list = (data as { messages: unknown[] }).messages;
      }
      if (!list) return 0;
      const loaded: ChatMessage[] = [];
      const usedIds = new Set<string>();
      for (const entry of list) {
        const msg = sanitizeChatMessage(entry, nextIdIn(usedIds), () => new Date().toISOString());
        if (!msg) continue;
        if (usedIds.has(msg.id)) continue;
        usedIds.add(msg.id);
        loaded.push(msg);
      }
      const trimmed = loaded.length > limit ? loaded.slice(loaded.length - limit) : loaded;
      messages = trimmed;
      return trimmed.length;
    },
  };
}

/** Фабрика запасных id для загрузки: учитывает уже занятые в загружаемом наборе. */
function nextIdIn(used: Set<string>): () => string {
  let n = 0;
  return () => {
    let id = '';
    do {
      n += 1;
      id = `m-loaded-${n}`;
    } while (used.has(id));
    return id;
  };
}

// ---------------------------------------------------------------------------
// Потоковый ответ (SSE)
// ---------------------------------------------------------------------------

export interface SseEvent {
  /** Имя события из поля event: (по умолчанию 'message'). */
  event: string;
  /** Данные события; многострочные data склеиваются через '\n'. */
  data: string;
  /** Идентификатор события из поля id:, если был. */
  id?: string;
  /** true для служебного маркера конца потока data: [DONE]. */
  done: boolean;
}

export interface SseParser {
  /** Добавляет фрагмент потока и возвращает завершённые события. */
  feed(chunk: string): SseEvent[];
  /** Завершает поток: обрабатывает остаток буфера и отправляет незакрытое событие. */
  flush(): SseEvent[];
  reset(): void;
}

/**
 * Создаёт инкрементальный разборщик SSE: корректно переносит строки и CRLF
 * через границы чанков, склеивает многострочные data, понимает event:, id:,
 * комментарии (строки с ':') и маркер [DONE].
 */
export function makeSseParser(): SseParser {
  let buffer = '';
  let dataLines: string[] = [];
  let eventName = '';
  let eventId: string | undefined;

  const dispatch = (out: SseEvent[]): void => {
    if (dataLines.length === 0) {
      eventName = '';
      eventId = undefined;
      return;
    }
    const data = dataLines.join('\n');
    const ev: SseEvent = { event: eventName || 'message', data, done: data.trim() === '[DONE]' };
    if (eventId !== undefined) ev.id = eventId;
    out.push(ev);
    dataLines = [];
    eventName = '';
    eventId = undefined;
  };

  const processLine = (rawLine: string, out: SseEvent[]): void => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      dispatch(out);
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    let field: string;
    let value: string;
    if (colon === -1) {
      field = line;
      value = '';
    } else {
      field = line.slice(0, colon);
      value = line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
    }
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') eventName = value;
    else if (field === 'id') eventId = value;
    // Поля retry и прочие неизвестные игнорируем.
  };

  return {
    feed(chunk: string): SseEvent[] {
      const out: SseEvent[] = [];
      if (typeof chunk === 'string' && chunk.length) buffer += chunk;
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        processLine(line, out);
        idx = buffer.indexOf('\n');
      }
      return out;
    },

    flush(): SseEvent[] {
      const out: SseEvent[] = [];
      if (buffer.length > 0) {
        const rest = buffer;
        buffer = '';
        if (rest.includes('\r') && !rest.includes('\n')) {
          for (const line of rest.split('\r')) processLine(line, out);
        } else {
          processLine(rest, out);
        }
      }
      dispatch(out);
      return out;
    },

    reset(): void {
      buffer = '';
      dataLines = [];
      eventName = '';
      eventId = undefined;
    },
  };
}

/** Разовый разбор SSE-фрагмента целиком (включая последнее событие без пустой строки). */
export function parseSseChunk(buffer: string): SseEvent[] {
  const parser = makeSseParser();
  const events = parser.feed(typeof buffer === 'string' ? buffer : '');
  return [...events, ...parser.flush()];
}

/**
 * Достаёт приращение текста из JSON-чанка в стиле OpenAI:
 * choices[0].delta.content, с запасными вариантами message.content и text.
 * На битом JSON, [DONE] и служебных чанках без текста возвращает ''.
 */
export function extractDelta(jsonText: string): string {
  if (typeof jsonText !== 'string') return '';
  let raw = jsonText.trim();
  if (raw.startsWith('data:')) raw = raw.slice(5).trim();
  if (!raw || raw === '[DONE]') return '';
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return '';
  }
  if (!data || typeof data !== 'object') return '';
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const first = choices[0];
  if (!first || typeof first !== 'object') return '';
  const choice = first as Record<string, unknown>;

  const delta = choice.delta;
  if (delta && typeof delta === 'object') {
    const content = (delta as { content?: unknown }).content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      let text = '';
      for (const part of content) {
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          text += (part as { text: string }).text;
        }
      }
      return text;
    }
  }
  const message = choice.message;
  if (message && typeof message === 'object') {
    const content = (message as { content?: unknown }).content;
    if (typeof content === 'string') return content;
  }
  if (typeof choice.text === 'string') return choice.text;
  return '';
}

