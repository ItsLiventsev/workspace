import { tr } from './i18n';
/**
 * UI-хелперы диалога «Инструменты»: чистые функции и небольшие адаптеры
 * над готовыми core-модулями (корзина, быстрый захват, импорт/экспорт,
 * напоминания, шифрование заметок, презентации). Без DOM-привязок —
 * хранилище передаётся параметром, время — аргументом.
 */

import { newId } from './ids';
import { parsePage, serializePage } from './md';
import { importMarkdownFolder, type ImportStats } from './importers';
import {
  exportHtmlDocument,
  exportMarkdownArchive,
  exportVaultJson,
} from './exporters';
import { buildDeck, deckToHtml, type PresentationStats } from './presentation';
import {
  buildPageFromCapture,
  type QuickCapturePageOptions,
  type QuickCapturePageResult,
  type QuickCaptureResult,
} from './quickCapture';
import {
  complete,
  computeDueReminders,
  nextOccurrence,
  parseDateTime,
  type DueBuckets,
  type Reminder,
  type ReminderPriority,
  type ReminderRecurrence,
} from './reminders';
import {
  DEFAULT_TRASH_MAX_AGE_MS,
  parseTrash,
  purgeOlderThan,
  restore,
  serializeTrash,
  softDelete,
  type TrashEntry,
} from './trash';
import {
  decryptPageText,
  encryptPageText,
  parseEncryptedPayload,
  serializeEncryptedPayload,
  type PageCryptoOptions,
} from './noteCrypto';
import type { Page } from './types';

/* ------------------------------------------------------------------ */
/* Хранилище localStorage                                               */
/* ------------------------------------------------------------------ */

export const TRASH_STORAGE_KEY = 'itsnotes.trash';
export const REMINDERS_STORAGE_KEY = 'itsnotes.reminders';

/** Минимальный интерфейс хранилища (localStorage или фейк в тестах). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage браузера либо null, если он недоступен. */
export function getBrowserStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Загружает корзину из хранилища; битые данные дают пустой список. */
export function loadTrashEntries(storage?: KeyValueStorage | null): TrashEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(TRASH_STORAGE_KEY);
    if (!raw) return [];
    return parseTrash(raw);
  } catch {
    return [];
  }
}

/** Сохраняет корзину в хранилище (ошибки переполнения игнорируются). */
export function saveTrashEntries(
  entries: TrashEntry[],
  storage?: KeyValueStorage | null,
): void {
  if (!storage) return;
  try {
    storage.setItem(TRASH_STORAGE_KEY, serializeTrash(entries));
  } catch {
    /* переполнение localStorage — молча игнорируем */
  }
}

function normalizeStoredReminder(raw: unknown): Reminder | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
  const text = typeof r.text === 'string' ? r.text.trim() : '';
  const due = typeof r.due === 'string' && Number.isFinite(Date.parse(r.due)) ? r.due : '';
  if (!id || !text || !due) return null;
  const reminder: Reminder = {
    id,
    pageId: typeof r.pageId === 'string' ? r.pageId : '',
    text,
    due,
    done: r.done === true,
  };
  if (typeof r.blockId === 'string' && r.blockId) reminder.blockId = r.blockId;
  if (
    typeof r.remindAt === 'string' &&
    r.remindAt &&
    Number.isFinite(Date.parse(r.remindAt))
  ) {
    reminder.remindAt = r.remindAt;
  }
  if (r.priority === 'high' || r.priority === 'med' || r.priority === 'low') {
    reminder.priority = r.priority;
  }
  if (r.recurrence === 'daily' || r.recurrence === 'weekly' || r.recurrence === 'monthly') {
    reminder.recurrence = r.recurrence;
  } else if (r.recurrence === null) {
    reminder.recurrence = null;
  }
  return reminder;
}

/** Загружает напоминания из хранилища; битые записи пропускаются. */
export function loadReminders(storage?: KeyValueStorage | null): Reminder[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(REMINDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { reminders?: unknown }).reminders)
        ? (parsed as { reminders: unknown[] }).reminders
        : [];
    const out: Reminder[] = [];
    for (const item of list) {
      const reminder = normalizeStoredReminder(item);
      if (reminder) out.push(reminder);
    }
    return out;
  } catch {
    return [];
  }
}

/** Сохраняет напоминания в хранилище. */
export function saveReminders(
  reminders: Reminder[],
  storage?: KeyValueStorage | null,
): void {
  if (!storage) return;
  try {
    storage.setItem(
      REMINDERS_STORAGE_KEY,
      JSON.stringify({ v: 1, reminders: reminders ?? [] }),
    );
  } catch {
    /* переполнение localStorage — молча игнорируем */
  }
}

/* ------------------------------------------------------------------ */
/* Корзина (trash)                                                      */
/* ------------------------------------------------------------------ */

/** Добавляет удалённую страницу в корзину (свежие записи — первыми). */
export function trashAfterDelete(
  entries: TrashEntry[],
  page: Page,
  now: Date | string | number = new Date(),
): TrashEntry[] {
  const entry = softDelete(page, now);
  return [entry, ...(entries ?? []).filter((e) => e?.id !== entry.id)];
}

/** Убирает запись из корзины (восстановление или удаление навсегда). */
export function trashAfterRemove(entries: TrashEntry[], entryId: string): TrashEntry[] {
  return (entries ?? []).filter((e) => e?.id !== entryId);
}

/** Чистит корзину от записей старше срока хранения. */
export function trashAfterPurge(
  entries: TrashEntry[],
  now: Date | string | number = new Date(),
  maxAgeMs: number = DEFAULT_TRASH_MAX_AGE_MS,
): TrashEntry[] {
  return purgeOlderThan(entries, now, maxAgeMs);
}

/**
 * Восстанавливает страницу из записи корзины с учётом уже существующих страниц:
 * при конфликте по id или fileName странице выдаётся новый id и сбрасывается
 * fileName, чтобы стореж выдал свободное имя файла и не затёр существующую.
 */
export function restoredPageFromEntry(entry: TrashEntry, existingPages: Page[]): Page {
  const page = restore(entry);
  const conflict = (existingPages ?? []).some(
    (p) => p && (p.id === page.id || (!!page.fileName && p.fileName === page.fileName)),
  );
  if (!conflict) return page;
  return { ...page, id: newId('p'), fileName: undefined };
}

/* ------------------------------------------------------------------ */
/* Быстрый захват (quickCapture)                                        */
/* ------------------------------------------------------------------ */

/** Создаёт шаблон новой страницы из строки быстрого захвата (со свежим id). */
export function capturePageFromText(
  text: string,
  now: Date = new Date(),
  opts: QuickCapturePageOptions = {},
): QuickCapturePageResult {
  return buildPageFromCapture(text, now, {
    ...opts,
    pageId: opts.pageId && opts.pageId.trim() ? opts.pageId : newId('p'),
  });
}

/** Короткая строка-подсказка о разобранных токенах быстрого захвата. */
export function describeCapture(capture: QuickCaptureResult | null | undefined): string {
  if (!capture) return '';
  if (!capture.valid) return capture.error ?? tr("Некорректный ввод");
  const parts: string[] = [];
  if (capture.tags.length) parts.push(tr("теги: {0}", capture.tags.map((t) => `#${t}`).join(', ')));
  if (capture.due) parts.push(tr("срок: {0}", formatReminderTime(capture.due)));
  if (capture.priority) parts.push(tr("приоритет: {0}", capture.priority));
  if (capture.section) parts.push(tr("раздел: {0}", capture.section));
  if (capture.bodyBlocks.length) parts.push(tr("блоков тела: {0}", capture.bodyBlocks.length));
  return parts.join(' · ');
}

/* ------------------------------------------------------------------ */
/* Импорт / экспорт (importers / exporters)                             */
/* ------------------------------------------------------------------ */

export interface ImportTextResult {
  page: Page | null;
  error?: string;
  stats?: ImportStats;
}

/** Имя файла для импорта: безопасное, всегда с .md на конце. */
export function safeImportPath(title: string): string {
  const clean = (title ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return `${clean || tr("Импорт")}.md`;
}

/**
 * Импортирует переданный пользователем Markdown/текст в новую страницу
 * через importMarkdownFolder. Возвращает страницу с новым id и без fileName
 * (стореж назначит свободное имя файла).
 */
export function importTextToPage(
  text: string,
  title: string,
  now: Date = new Date(),
): ImportTextResult {
  if (typeof text !== 'string' || !text.trim()) {
    return { page: null, error: tr("Введите текст заметки для импорта") };
  }
  const res = importMarkdownFolder(
    [{ path: safeImportPath(title), content: text }],
    { source: 'ui-import' },
  );
  const first = res.pages[0];
  if (!first) {
    return {
      page: null,
      error: res.warnings[0]?.message ?? tr("Не удалось разобрать текст"),
      stats: res.stats,
    };
  }
  const nowIso = now.toISOString();
  const cleanTitle = (title ?? '').trim();
  const page: Page = {
    ...first,
    id: newId('p'),
    title: cleanTitle || first.title || tr("Импорт"),
    fileName: undefined,
    created: nowIso,
    edited: nowIso,
  };
  return { page, stats: res.stats };
}

/** Безопасная основа имени файла для скачивания. */
export function safeFileBase(title: string): string {
  const cleaned = (title ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return (cleaned || 'itsnotes').slice(0, 60);
}

export interface VaultExportBundle {
  json: string;
  html: string;
  /** Файлы Markdown-архива: путь → содержимое (для ZIP). */
  markdownZip: Record<string, string>;
}

/** Готовит экспорт всего vault: JSON-дамп, HTML-документ и Markdown-архив. */
export function exportVaultBundle(pages: Page[], now: Date = new Date()): VaultExportBundle {
  const list = pages ?? [];
  const archive = exportMarkdownArchive(list, { includeIndex: true });
  const markdownZip: Record<string, string> = {};
  for (const f of archive) markdownZip[f.path] = f.content;
  return {
    json: exportVaultJson(list, { exportedAt: now.toISOString() }),
    html: exportHtmlDocument(list, { title: tr("Заметки itsnotes") }),
    markdownZip,
  };
}

/** Автономный HTML-документ для одной страницы. */
export function exportCurrentPageHtml(page: Page): string {
  return exportHtmlDocument([page], {
    title: (page.title ?? '').trim() || tr("Без названия"),
  });
}

/* ------------------------------------------------------------------ */
/* Напоминания (reminders)                                              */
/* ------------------------------------------------------------------ */

export interface ReminderInput {
  text: string;
  /** Срок в свободной форме: «завтра 10:00», «2027-02-01», «через 3 дня». */
  due: string;
  pageId: string;
  blockId?: string;
  priority?: ReminderPriority;
  recurrence?: ReminderRecurrence | null;
}

/** Разбирает пользовательский ввод в напоминание; ошибки — текстом. */
export function createReminderFromInput(
  input: ReminderInput,
  now: Date | string | number = new Date(),
): { reminder: Reminder | null; error?: string } {
  const text = (input?.text ?? '').trim();
  if (!text) return { reminder: null, error: tr("Введите текст напоминания") };
  const dueRaw = (input?.due ?? '').trim();
  if (!dueRaw) {
    return {
      reminder: null,
      error: tr("Укажите срок: например «завтра 10:00» или «2027-02-01»"),
    };
  }
  const due = parseDateTime(dueRaw, now);
  if (!due) {
    return {
      reminder: null,
      error: tr("Не удалось разобрать срок. Примеры: завтра 10:00, 2027-02-01, через 3 дня"),
    };
  }
  const reminder: Reminder = {
    id: newId('r'),
    pageId: input?.pageId ?? '',
    text,
    due,
    done: false,
  };
  if (input?.blockId) reminder.blockId = input.blockId;
  if (input?.priority) reminder.priority = input.priority;
  if (input?.recurrence) reminder.recurrence = input.recurrence;
  return { reminder };
}

/** Добавляет напоминание в список (новый массив). */
export function addReminder(reminders: Reminder[], reminder: Reminder): Reminder[] {
  return [...(reminders ?? []), reminder];
}

/**
 * Отмечает напоминание выполненным/невыполненным. Для повторяющегося
 * напоминания при завершении добавляется следующее вхождение с новым id.
 */
export function setReminderDone(
  reminders: Reminder[],
  id: string,
  done: boolean,
): Reminder[] {
  const list = reminders ?? [];
  const idx = list.findIndex((r) => r?.id === id);
  if (idx < 0) return [...list];
  const current = list[idx];
  const next = list.slice();
  next[idx] = done ? complete(current) : { ...current, done: false };
  if (done && current.recurrence) {
    const follow = nextOccurrence(current);
    if (follow) next.push({ ...follow, id: newId('r') });
  }
  return next;
}

/** Удаляет напоминание по id. */
export function removeReminder(reminders: Reminder[], id: string): Reminder[] {
  return (reminders ?? []).filter((r) => r?.id !== id);
}

/** Корзины напоминаний (просрочено / сегодня / скоро / позже / выполнено). */
export function reminderBuckets(
  reminders: Reminder[],
  now: Date | string | number = new Date(),
): DueBuckets {
  return computeDueReminders(reminders ?? [], now);
}

/** Детерминированная локальная дата-время `ДД.ММ.ГГГГ ЧЧ:ММ`. */
export function formatReminderTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ------------------------------------------------------------------ */
/* Шифрование заметки (noteCrypto)                                      */
/* ------------------------------------------------------------------ */

/** Шифрует страницу (serializePage) и возвращает конверт `itsnote1.<base64>`. */
export async function encryptPageEnvelope(
  page: Page,
  passphrase: string,
  opts?: PageCryptoOptions,
): Promise<string> {
  const payload = await encryptPageText(serializePage(page), passphrase, opts);
  return serializeEncryptedPayload(payload);
}

/** Разбирает конверт и расшифровывает его в текст. */
export async function decryptEnvelopeText(
  encrypted: string,
  passphrase: string,
): Promise<string> {
  return decryptPageText(parseEncryptedPayload(encrypted), passphrase);
}

/** Создаёт новую страницу из расшифрованного markdown-текста. */
export function pageFromDecryptedText(
  text: string,
  now: Date = new Date(),
  fallbackTitle = tr("Расшифрованная заметка"),
): Page {
  const parsed = parsePage(text, newId('p'));
  const nowIso = now.toISOString();
  const title =
    parsed.title && parsed.title !== tr("Без названия")
      ? parsed.title
      : (text ?? '').trim().split(/\r?\n/)[0]?.replace(/^#+\s*/, '').trim() || fallbackTitle;
  return {
    ...parsed,
    id: newId('p'),
    title,
    fileName: undefined,
    created: nowIso,
    edited: nowIso,
  };
}

/* ------------------------------------------------------------------ */
/* Презентация (presentation)                                           */
/* ------------------------------------------------------------------ */

export interface PresentationExport {
  html: string;
  filename: string;
  slides: number;
  stats: PresentationStats;
}

/** Собирает автономную HTML-презентацию из страницы. */
export function buildPresentationExport(page: Page): PresentationExport {
  const deck = buildDeck(page);
  return {
    html: deckToHtml(deck),
    filename: `${safeFileBase(deck.title)}-presentation.html`,
    slides: deck.slides.length,
    stats: deck.stats,
  };
}
