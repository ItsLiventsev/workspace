import { tr } from './i18n';
/**
 * Быстрый захват (P1-17, core) для itsnotes.
 *
 * Разбирает строку быстрого захвата в структуру заметки: первая непустая
 * строка — заголовок с токенами `#тег`, `@дата`, `!приоритет`, `//раздел`
 * или `>раздел`; последующие строки — тело заметки (блоки). Модуль чистый,
 * без DOM и сети; спецификация хоткея/команды Electron описана данными и не
 * импортирует electron. Все функции детерминированы при переданном `now`.
 */

import type { Block, BlockType, Page } from './types';
import { parseDateTime, type ReminderPriority } from './reminders';

export type QuickPriority = ReminderPriority;

/* ------------------------------------------------------------------ */
/* Токены                                                              */
/* ------------------------------------------------------------------ */

const TAG_TOKEN_RE = /(^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_-]*)/gu;

const DATE_TOKEN_RE =
  /(^|\s)@(через\s+\d+\s+(?:день|дня|дней)|сегодня|завтра|послезавтра|\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})/giu;

const PRIORITY_ALIASES: Readonly<Record<string, QuickPriority>> = Object.freeze({
  high: 'high',
  h: 'high',
  p1: 'high',
  важно: 'high',
  важное: 'high',
  высокий: 'high',
  срочно: 'high',
  med: 'med',
  medium: 'med',
  m: 'med',
  p2: 'med',
  средне: 'med',
  средний: 'med',
  low: 'low',
  l: 'low',
  p3: 'low',
  низко: 'low',
  низкий: 'low',
});

const PRIORITY_TOKEN_RE = /(^|\s)!([\p{L}\p{N}]+)(?=$|\s|[.,;:!?)])/gu;

const SECTION_TOKEN_RE = /(^|\s)(?:\/\/|>)([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function normalizeTag(tag: string): string {
  return tag.replace(/^#+/, '').trim().toLowerCase();
}

/** Безопасное имя раздела: обрезает пробелы и ведущие маркеры. */
function normalizeSection(section: string): string {
  return section.replace(/^(?:\/\/|>)+/, '').trim();
}

/* ------------------------------------------------------------------ */
/* Результат разбора                                                   */
/* ------------------------------------------------------------------ */

export interface QuickCaptureOptions {
  /** Приоритет по умолчанию, если в тексте нет `!приоритет`. */
  defaultPriority?: QuickPriority;
  /** Раздел по умолчанию, если в тексте нет `//раздел` / `>раздел`. */
  defaultSection?: string;
  /** Префикс id блоков тела; по умолчанию `qc`. */
  idPrefix?: string;
}

export interface QuickCaptureResult {
  /** Заголовок без токенов; пустая строка при невалидном вводе. */
  title: string;
  /** Теги без `#`, в нижнем регистре, без повторов, в порядке появления. */
  tags: string[];
  /** Срок в ISO 8601, если указан валидный `@дата`. */
  due?: string;
  /** Приоритет из `!токена` или значения по умолчанию. */
  priority?: QuickPriority;
  /** Раздел из `//раздел` или `>раздел` (либо значение по умолчанию). */
  section?: string;
  /** Блоки тела из строк после заголовка. */
  bodyBlocks: Block[];
  /** Ввод пригоден для создания заметки. */
  valid: boolean;
  /** Причина отказа при `valid: false`. */
  error?: string;
}

export interface QuickCaptureValidation {
  ok: boolean;
  error?: string;
}

/** Проверяет, что ввод не пустой и содержит текст заголовка. */
export function validateQuickCapture(text: string): QuickCaptureValidation {
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, error: tr("Пустой быстрый захват: введите текст заметки.") };
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let hasContent = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!hasContent) {
      hasContent = true;
      const stripped = stripTitleTokens(trimmed).text;
      if (!stripped) {
        return {
          ok: false,
          error: tr("Не удалось получить заголовок: после удаления токенов текст пуст."),
        };
      }
    }
  }
  if (!hasContent) return { ok: false, error: tr("Пустой быстрый захват: введите текст заметки.") };
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Разбор строки заголовка                                             */
/* ------------------------------------------------------------------ */

interface StrippedTitle {
  text: string;
  tags: string[];
  due?: string;
  priority?: QuickPriority;
  section?: string;
}

function stripTitleTokens(line: string, now?: Date): StrippedTitle {
  let working = line;
  const tags: string[] = [];
  const seenTags = new Set<string>();
  let due: string | undefined;
  let priority: QuickPriority | undefined;
  let section: string | undefined;

  working = working.replace(TAG_TOKEN_RE, (whole, prefix: string, tag: string) => {
    const normalized = normalizeTag(tag);
    if (normalized && !seenTags.has(normalized)) {
      seenTags.add(normalized);
      tags.push(normalized);
    }
    return prefix;
  });

  working = working.replace(DATE_TOKEN_RE, (whole, prefix: string, value: string) => {
    const parsed = parseDateTime(value, now ?? new Date());
    if (parsed && due === undefined) {
      due = parsed;
      return prefix;
    }
    // Невалидная дата (например, @2027-02-30) не становится сроком и
    // остаётся в заголовке как обычный текст; валидный повторный токен
    // убирается, чтобы не дублировать срок в заголовке.
    return parsed ? prefix : whole;
  });

  working = working.replace(PRIORITY_TOKEN_RE, (whole, prefix: string, word: string) => {
    const mapped = PRIORITY_ALIASES[word.toLowerCase()];
    if (!mapped) return whole;
    if (priority === undefined) priority = mapped;
    return prefix;
  });

  working = working.replace(SECTION_TOKEN_RE, (whole, prefix: string, name: string) => {
    if (section === undefined) {
      const clean = normalizeSection(name);
      if (clean) section = clean;
      else return whole;
    }
    return prefix;
  });

  const result: StrippedTitle = {
    text: normalizeSpace(working).replace(/\s+([.,;:?)])/g, '$1').trim(),
    tags,
  };
  if (due !== undefined) result.due = due;
  if (priority !== undefined) result.priority = priority;
  if (section !== undefined) result.section = section;
  return result;
}

/* ------------------------------------------------------------------ */
/* Тело заметки                                                        */
/* ------------------------------------------------------------------ */

function stripLeadingTokens(line: string, now?: Date): StrippedTitle {
  return stripTitleTokens(line, now);
}

function makeBlock(
  type: BlockType,
  text: string,
  prefix: string,
  index: number,
  checked?: boolean,
): Block {
  const block: Block = { id: `${prefix}-b${index}`, type, text };
  if (type === 'todo') block.checked = Boolean(checked);
  return block;
}

/**
 * Превращает строки тела в блоки: `- [ ] текст` / `- [x] текст` → todo,
 * `- текст` / `* текст` → bullets, `## текст` → h2, `# текст` → h1,
 * остальное → обычный параграф `p`. Пустые строки пропускаются.
 */
export function bodyLinesToBlocks(lines: readonly string[], idPrefix = 'qc'): Block[] {
  const blocks: Block[] = [];
  let index = 0;
  for (const raw of lines) {
    if (typeof raw !== 'string') continue;
    const line = raw.trim();
    if (!line) continue;
    index += 1;

    const todo = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (todo) {
      blocks.push(makeBlock('todo', todo[2].trim(), idPrefix, index, todo[1].toLowerCase() === 'x'));
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet) {
      blocks.push(makeBlock('bullets', bullet[1].trim(), idPrefix, index));
      continue;
    }
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      blocks.push(makeBlock('h2', h2[1].trim(), idPrefix, index));
      continue;
    }
    const h1 = /^#\s+(.+)$/.exec(line);
    if (h1) {
      blocks.push(makeBlock('h1', h1[1].trim(), idPrefix, index));
      continue;
    }
    blocks.push(makeBlock('p', line, idPrefix, index));
  }
  return blocks;
}

/**
 * Разбирает текст быстрого захвата.
 *
 * Токены заголовка (первая непустая строка):
 *  - `#тег` — теги (нижний регистр, без повторов);
 *  - `@сегодня` / `@завтра` / `@послезавтра` / `@через N дней` /
 *    `@YYYY-MM-DD` / `@DD.MM.YYYY` — срок (первый валидный);
 *  - `!high` / `!med` / `!low` (и русские синонимы) — приоритет;
 *  - `//раздел` или `>раздел` — раздел.
 *
 * Остальные строки становятся bodyBlocks. При пустом вводе или если после
 * удаления токенов заголовок пуст — `valid: false` с текстом ошибки.
 */
export function buildQuickCapture(
  text: string,
  now: Date | string | number = new Date(),
  opts: QuickCaptureOptions = {},
): QuickCaptureResult {
  const raw = typeof text === 'string' ? text.replace(/\r\n/g, '\n').replace(/\r/g, '\n') : '';
  if (!raw.trim()) {
    return {
      title: '',
      tags: [],
      bodyBlocks: [],
      valid: false,
      error: tr("Пустой быстрый захват: введите текст заметки."),
    };
  }

  const lines = raw.split('\n');
  let titleIndex = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim()) {
      titleIndex = i;
      break;
    }
  }
  if (titleIndex < 0) {
    return {
      title: '',
      tags: [],
      bodyBlocks: [],
      valid: false,
      error: tr("Пустой быстрый захват: введите текст заметки."),
    };
  }

  const nowDate = now instanceof Date ? now : new Date(now);
  const stripped = stripLeadingTokens(lines[titleIndex].trim(), nowDate);
  if (!stripped.text) {
    return {
      title: '',
      tags: stripped.tags,
      bodyBlocks: [],
      valid: false,
      error: tr("Не удалось получить заголовок: после удаления токенов текст пуст."),
    };
  }

  const idPrefix =
    typeof opts.idPrefix === 'string' && opts.idPrefix.trim() ? opts.idPrefix.trim() : 'qc';
  const bodyLines = lines.slice(titleIndex + 1);
  const bodyBlocks = bodyLinesToBlocks(bodyLines, idPrefix);

  const result: QuickCaptureResult = {
    title: stripped.text,
    tags: stripped.tags,
    bodyBlocks,
    valid: true,
  };
  const due = stripped.due;
  if (due !== undefined) result.due = due;
  const priority = stripped.priority ?? opts.defaultPriority;
  if (priority !== undefined) result.priority = priority;
  const rawSection = stripped.section ?? opts.defaultSection;
  const section = rawSection !== undefined ? normalizeSection(rawSection) : '';
  if (section) result.section = section;
  return result;
}

/* ------------------------------------------------------------------ */
/* Шаблон новой страницы                                               */
/* ------------------------------------------------------------------ */

export interface QuickCapturePageOptions extends QuickCaptureOptions {
  /** id новой страницы; по умолчанию `qc-<время now>`. */
  pageId?: string;
}

export interface QuickCapturePageResult {
  /** Созданная страница либо null при невалидном вводе. */
  page: Page | null;
  /** Результат разбора (в т.ч. ошибка валидации). */
  capture: QuickCaptureResult;
}

/**
 * Строит шаблон новой страницы из быстрого захвата: заголовок, теги, блоки
 * тела; срок, приоритет и раздел сохраняются в properties страницы.
 * При невалидном вводе возвращает `{ page: null, capture }`.
 */
export function buildPageFromCapture(
  text: string,
  now: Date | string | number = new Date(),
  opts: QuickCapturePageOptions = {},
): QuickCapturePageResult {
  const nowDate = now instanceof Date ? now : new Date(now);
  const capture = buildQuickCapture(text, nowDate, opts);
  if (!capture.valid) return { page: null, capture };

  const stamp = nowDate.getTime();
  const pageId =
    typeof opts.pageId === 'string' && opts.pageId.trim() ? opts.pageId.trim() : `qc-${stamp}`;
  const properties: Record<string, string> = {};
  if (capture.due) properties.due = capture.due;
  if (capture.priority) properties.priority = capture.priority;
  if (capture.section) properties.section = capture.section;

  const iso = nowDate.toISOString();
  const page: Page = {
    id: pageId,
    title: capture.title,
    tags: [...capture.tags],
    blocks: capture.bodyBlocks.map((b) => ({ ...b })),
    created: iso,
    edited: iso,
  };
  if (Object.keys(properties).length > 0) page.properties = properties;
  return { page, capture };
}

/* ------------------------------------------------------------------ */
/* Спецификация Electron: хоткей и команда (без импорта electron)      */
/* ------------------------------------------------------------------ */

export interface QuickCaptureCommandSpec {
  /** id команды для Menu/ipc. */
  readonly id: 'quick-capture';
  /** Заголовок пункта меню. */
  readonly title: string;
  /** Ускоритель Electron (CommandOrControl + Shift + Space). */
  readonly accelerator: string;
  /** Тип пункта меню Electron. */
  readonly type: 'normal';
  /** Команда является глобальным хоткеем окна. */
  readonly globalShortcut: boolean;
}

export interface QuickCaptureWindowSpec {
  readonly width: number;
  readonly height: number;
  readonly resizable: boolean;
  readonly frame: boolean;
  readonly alwaysOnTop: boolean;
  readonly focus: boolean;
}

/** Спецификация команды/хоткея быстрого захвата для electron/main.cjs. */
export const QUICK_CAPTURE_COMMAND: QuickCaptureCommandSpec = Object.freeze({
  id: 'quick-capture',
  title: tr("Быстрый захват"),
  accelerator: 'CommandOrControl+Shift+Space',
  type: 'normal',
  globalShortcut: true,
});

/** Спецификация окна быстрого захвата (для BrowserWindow). */
export const QUICK_CAPTURE_WINDOW: QuickCaptureWindowSpec = Object.freeze({
  width: 640,
  height: 180,
  resizable: false,
  frame: false,
  alwaysOnTop: true,
  focus: true,
});

/** Заголовок пункта меню и ускоритель одной строкой (для подсказок UI). */
export const QUICK_CAPTURE_HINT = tr("Быстрый захват (Ctrl/Cmd+Shift+Space)");

/** Собирает объект пункта меню Electron из спецификации (без импорта electron). */
export function buildQuickCaptureMenuTemplate(): Array<{
  id: string;
  label: string;
  accelerator: string;
  clickCommand: string;
}> {
  return [
    {
      id: QUICK_CAPTURE_COMMAND.id,
      label: QUICK_CAPTURE_COMMAND.title,
      accelerator: QUICK_CAPTURE_COMMAND.accelerator,
      clickCommand: QUICK_CAPTURE_COMMAND.id,
    },
  ];
}
