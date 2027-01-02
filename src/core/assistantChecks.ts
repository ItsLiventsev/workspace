import { tr } from './i18n';
/**
 * Офлайн-проверки и эвристики ассистента itsnotes (P1-18).
 *
 * Чистые детерминированные функции без DOM и сети:
 * - линтер текста (повторы слов, двойные пробелы, прямые кавычки,
 *   дефис вместо тире, пропущенная «ё» как рекомендация);
 * - определение языка fenced-кода по эвристикам и разбор блоков кода;
 * - преобразование markdown-списка в Mermaid flowchart и чек-лист
 *   (делегируется в `outlineToMermaid`/`listToChecklist` из heuristics.ts);
 * - расширенная сводка дня по страницам (задачи/завершённые/недавние/теги);
 * - авто-подбор тегов по ключевым словам (правила + `suggestTags`).
 */
import type { Block, Page } from './types';
import {
  daySummary,
  isValidIsoDate,
  listToChecklist,
  outlineToMermaid,
  stemWord,
  suggestTags,
  tokenize,
} from './heuristics';
import type { DayTask, OutlineDirection } from './heuristics';
import { pageAllTags } from './wiki';

/* ------------------------------------------------------------------ */
/* Общие вспомогательные функции                                      */
/* ------------------------------------------------------------------ */

/** Детерминированное сравнение строк. */
function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/* ------------------------------------------------------------------ */
/* 1. Линтер текста                                                   */
/* ------------------------------------------------------------------ */

export type LintSeverity = 'error' | 'warning' | 'info';

export type LintRuleId =
  | 'repeated-word'
  | 'double-space'
  | 'straight-quotes'
  | 'wrong-dash'
  | 'missing-yo';

export interface LintIssue {
  rule: LintRuleId;
  severity: LintSeverity;
  /** Русское описание замечания. */
  message: string;
  /** Позиция начала фрагмента в исходном тексте (0-based). */
  index: number;
  /** Номер строки (1-based). */
  line: number;
  /** Номер столбца (1-based). */
  column: number;
  /** Фрагмент текста с проблемой (обрезан до 80 символов). */
  snippet: string;
  /** Рекомендуемая замена фрагмента (если применима). */
  replacement?: string;
}

export interface LintOptions {
  /** Проверять ли пропущенную «ё» (по умолчанию true). */
  checkYo?: boolean;
  /** Максимум замечаний (по умолчанию 200). */
  limit?: number;
}

export interface LintBySeverity {
  error: number;
  warning: number;
  info: number;
}

/** Подсчёт замечаний по важности. */
export function lintSummary(issues: LintIssue[]): LintBySeverity {
  const out: LintBySeverity = { error: 0, warning: 0, info: 0 };
  for (const issue of Array.isArray(issues) ? issues : []) {
    if (!issue) continue;
    out[issue.severity] += 1;
  }
  return out;
}

/** Диапазоны кода: fenced-блоки (``` / ~~~) и инлайн-код `…`. */
function computeCodeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let pos = 0;
  let fenceStart = -1;
  let fenceChar = '';
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos);
    const lineEnd = nl === -1 ? text.length : nl;
    const line = text.slice(pos, lineEnd).replace(/\r$/, '');
    const trimmed = line.trimStart();
    const nextPos = nl === -1 ? text.length + 1 : nl + 1;
    if (fenceStart < 0) {
      const m = /^(`{3,}|~{3,})/.exec(trimmed);
      if (m) {
        fenceStart = pos;
        fenceChar = m[1][0];
      }
    } else {
      const m = /^(`{3,}|~{3,})\s*$/.exec(trimmed);
      if (m && m[1][0] === fenceChar) {
        ranges.push([fenceStart, nextPos]);
        fenceStart = -1;
      }
    }
    if (nl === -1) break;
    pos = nextPos;
  }
  if (fenceStart >= 0) ranges.push([fenceStart, text.length]);

  const inFence = (index: number): boolean =>
    ranges.some(([start, end]) => index >= start && index < end);
  // Инлайн-код вне fenced-блоков.
  const inlineRe = /(`+)([^`\n]*?)\1/g;
  let m: RegExpExecArray | null;
  while ((m = inlineRe.exec(text)) !== null) {
    if (inFence(m.index)) continue;
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function isInsideRanges(
  ranges: Array<[number, number]>,
  index: number,
  length: number,
): boolean {
  const end = index + length;
  return ranges.some(([start, stop]) => index < stop && end > start);
}

function lineColumnAt(text: string, index: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  const limit = Math.max(0, Math.min(index, text.length));
  for (let i = 0; i < limit; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: limit - lineStart + 1 };
}

function clipSnippet(snippet: string): string {
  const s = snippet.replace(/\r?\n/g, ' ');
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
}

/**
 * Слова, в которых пропуск «ё» почти однозначен (без спорных вроде «все»).
 * Значения — рекомендуемое написание в нижнем регистре.
 */
const YO_HINTS: Record<string, string> = {
  еще: "ещё" /* i18n-keep */,
  ее: "её" /* i18n-keep */,
  нее: "неё" /* i18n-keep */,
  своем: "своём" /* i18n-keep */,
  моем: "моём" /* i18n-keep */,
  твоем: "твоём" /* i18n-keep */,
  причем: "причём" /* i18n-keep */,
  идет: "идёт" /* i18n-keep */,
  идем: "идём" /* i18n-keep */,
  пойдем: "пойдём" /* i18n-keep */,
  найдем: "найдём" /* i18n-keep */,
  придет: "придёт" /* i18n-keep */,
  придется: "придётся" /* i18n-keep */,
  пойдет: "пойдёт" /* i18n-keep */,
  зайдет: "зайдёт" /* i18n-keep */,
  войдет: "войдёт" /* i18n-keep */,
  перейдет: "перейдёт" /* i18n-keep */,
  начнет: "начнёт" /* i18n-keep */,
  поймет: "поймёт" /* i18n-keep */,
  живет: "живёт" /* i18n-keep */,
  живется: "живётся" /* i18n-keep */,
  ведет: "ведёт" /* i18n-keep */,
  берет: "берёт" /* i18n-keep */,
  зовет: "зовёт" /* i18n-keep */,
  ждет: "ждёт" /* i18n-keep */,
  дает: "даёт" /* i18n-keep */,
  встает: "встаёт" /* i18n-keep */,
  узнает: "узнаёт" /* i18n-keep */,
  отдохнет: "отдохнёт" /* i18n-keep */,
  уснет: "уснёт" /* i18n-keep */,
  вернет: "вернёт" /* i18n-keep */,
  сдает: "сдаёт" /* i18n-keep */,
  передает: "передаёт" /* i18n-keep */,
  создает: "создаёт" /* i18n-keep */,
  теплый: "тёплый" /* i18n-keep */,
  теплые: "тёплые" /* i18n-keep */,
  теплой: "тёплой" /* i18n-keep */,
  теплого: "тёплого" /* i18n-keep */,
  черный: "чёрный" /* i18n-keep */,
  черная: "чёрная" /* i18n-keep */,
  черное: "чёрное" /* i18n-keep */,
  черные: "чёрные" /* i18n-keep */,
  черного: "чёрного" /* i18n-keep */,
  черной: "чёрной" /* i18n-keep */,
  желтый: "жёлтый" /* i18n-keep */,
  желтая: "жёлтая" /* i18n-keep */,
  желтые: "жёлтые" /* i18n-keep */,
  желтого: "жёлтого" /* i18n-keep */,
  зеленый: "зелёный" /* i18n-keep */,
  зеленая: "зелёная" /* i18n-keep */,
  зеленые: "зелёные" /* i18n-keep */,
  легкий: "лёгкий" /* i18n-keep */,
  легкая: "лёгкая" /* i18n-keep */,
  легкие: "лёгкие" /* i18n-keep */,
  тяжелый: "тяжёлый" /* i18n-keep */,
  тяжелая: "тяжёлая" /* i18n-keep */,
  тяжелые: "тяжёлые" /* i18n-keep */,
  дешевый: "дешёвый" /* i18n-keep */,
  дешевые: "дешёвые" /* i18n-keep */,
  веселый: "весёлый" /* i18n-keep */,
  веселая: "весёлая" /* i18n-keep */,
  веселые: "весёлые" /* i18n-keep */,
  далекий: "далёкий" /* i18n-keep */,
  далекая: "далёкая" /* i18n-keep */,
  далекие: "далёкие" /* i18n-keep */,
  ребенок: "ребёнок" /* i18n-keep */,
  ребенка: "ребёнка" /* i18n-keep */,
  ребенком: "ребёнком" /* i18n-keep */,
  ребенке: "ребёнке" /* i18n-keep */,
  учет: "учёт" /* i18n-keep */,
  учета: "учёта" /* i18n-keep */,
  учету: "учёту" /* i18n-keep */,
  учетом: "учётом" /* i18n-keep */,
  расчет: "расчёт" /* i18n-keep */,
  расчета: "расчёта" /* i18n-keep */,
  расчеты: "расчёты" /* i18n-keep */,
  отчет: "отчёт" /* i18n-keep */,
  отчета: "отчёта" /* i18n-keep */,
  отчеты: "отчёты" /* i18n-keep */,
  зачет: "зачёт" /* i18n-keep */,
  зачета: "зачёта" /* i18n-keep */,
  актер: "актёр" /* i18n-keep */,
  актера: "актёра" /* i18n-keep */,
  актеры: "актёры" /* i18n-keep */,
  шофер: "шофёр" /* i18n-keep */,
  костер: "костёр" /* i18n-keep */,
  ковер: "ковёр" /* i18n-keep */,
  елка: "ёлка" /* i18n-keep */,
  елки: "ёлки" /* i18n-keep */,
  елку: "ёлку" /* i18n-keep */,
  елкой: "ёлкой" /* i18n-keep */,
  пчелы: "пчёлы" /* i18n-keep */,
  пчел: "пчёл" /* i18n-keep */,
  съемка: "съёмка" /* i18n-keep */,
  съемки: "съёмки" /* i18n-keep */,
  съемку: "съёмку" /* i18n-keep */,
  ружье: "ружьё" /* i18n-keep */,
  белье: "бельё" /* i18n-keep */,
  орел: "орёл" /* i18n-keep */,
  осел: "осёл" /* i18n-keep */,
  козел: "козёл" /* i18n-keep */,
};

/** Сохраняет регистр исходного слова при замене на вариант с «ё». */
function applyYoCase(original: string, replacement: string): string {
  if (!original) return replacement;
  if (original.length > 1 && original === original.toUpperCase() && original !== original.toLowerCase()) {
    return replacement.toUpperCase();
  }
  const first = original[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Линтер текста: возвращает замечания, отсортированные по позиции.
 * Содержимое fenced-блоков и инлайн-кода не проверяется.
 */
export function lintText(text: string, opts: LintOptions = {}): LintIssue[] {
  const src = typeof text === 'string' ? text : '';
  if (!src) return [];
  const checkYo = opts.checkYo !== false;
  const limitRaw =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit) ? opts.limit : 200;
  const limit = Math.max(0, Math.floor(limitRaw));
  if (limit === 0) return [];

  const ranges = computeCodeRanges(src);
  const issues: LintIssue[] = [];

  const pushIssue = (
    rule: LintRuleId,
    severity: LintSeverity,
    message: string,
    index: number,
    snippetText: string,
    replacement?: string,
  ): void => {
    const pos = lineColumnAt(src, index);
    const issue: LintIssue = {
      rule,
      severity,
      message,
      index,
      line: pos.line,
      column: pos.column,
      snippet: clipSnippet(snippetText),
    };
    if (replacement !== undefined) issue.replacement = replacement;
    issues.push(issue);
  };

  // 1. Повторяющиеся слова рядом («это это», «Слово слово»).
  {
    const re = /(?<![\p{L}\p{N}])([\p{L}]{2,})([ \t]+)\1(?![\p{L}\p{N}])/giu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      if (isInsideRanges(ranges, m.index, m[0].length)) continue;
      const word = m[1];
      pushIssue(
        'repeated-word',
        'warning',
        tr("Повтор слова «{0}»", word),
        m.index,
        m[0],
        word,
      );
    }
  }

  // 2. Двойные пробелы (ведущий отступ строки не считается).
  {
    const re = / {2,}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      if (isInsideRanges(ranges, m.index, m[0].length)) continue;
      const lineStart = src.lastIndexOf('\n', m.index - 1) + 1;
      const prefix = src.slice(lineStart, m.index);
      if (prefix.trim() === '') continue;
      pushIssue(
        'double-space',
        'info',
        tr("Лишний пробел: несколько пробелов подряд"),
        m.index,
        m[0],
        ' ',
      );
    }
  }

  // 3. Прямые двойные кавычки вместо «ёлочек».
  {
    const re = /"([^"\n]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      if (isInsideRanges(ranges, m.index, m[0].length)) continue;
      pushIssue(
        'straight-quotes',
        'warning',
        tr("Прямые кавычки — используйте «ёлочки»"),
        m.index,
        m[0],
        `«${m[1]}»`,
      );
    }
  }

  // 4. Дефис или двойной дефис вместо тире (между пробелами).
  {
    const re = /(?<=\s)(?:--|-)(?=\s)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      if (isInsideRanges(ranges, m.index, m[0].length)) continue;
      pushIssue(
        'wrong-dash',
        'info',
        tr("Дефис вместо тире — используйте «—»"),
        m.index,
        m[0],
        '—',
      );
    }
  }

  // 5. Пропущенная «ё» — рекомендация (info).
  if (checkYo) {
    const re = /[\p{L}]+/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      if (isInsideRanges(ranges, m.index, m[0].length)) continue;
      const original = m[0];
      const lower = original.toLowerCase();
      const target = YO_HINTS[lower];
      if (!target) continue;
      const replacement = applyYoCase(original, target);
      pushIssue(
        'missing-yo',
        'info',
        tr("Пропущена буква «ё»: «{0}» → «{1}»", original, replacement),
        m.index,
        original,
        replacement,
      );
    }
  }

  issues.sort((a, b) => a.index - b.index || cmpStr(a.rule, b.rule));
  return issues.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* 2. Определение языка fenced-кода                                   */
/* ------------------------------------------------------------------ */

export type KnownLanguage =
  | 'ts'
  | 'js'
  | 'tsx'
  | 'jsx'
  | 'python'
  | 'json'
  | 'html'
  | 'css'
  | 'sql'
  | 'bash'
  | 'yaml'
  | 'java'
  | 'csharp'
  | 'cpp'
  | 'go'
  | 'rust'
  | 'ruby'
  | 'php'
  | 'markdown'
  | 'text';

const LANG_ALIASES: Record<string, string> = {
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  js: 'js',
  javascript: 'js',
  mjs: 'js',
  cjs: 'js',
  node: 'js',
  jsx: 'jsx',
  py: 'python',
  python: 'python',
  python3: 'python',
  json: 'json',
  jsonc: 'json',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  yml: 'yaml',
  yaml: 'yaml',
  java: 'java',
  cs: 'csharp',
  csharp: 'csharp',
  'c#': 'csharp',
  cpp: 'cpp',
  'c++': 'cpp',
  cxx: 'cpp',
  cc: 'cpp',
  go: 'go',
  golang: 'go',
  rs: 'rust',
  rust: 'rust',
  rb: 'ruby',
  ruby: 'ruby',
  php: 'php',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  text: 'text',
  txt: 'text',
  plain: 'text',
  plaintext: 'text',
};

/** Нормализует метку языка из фенса (ts/typescript → ts, py → python, …). */
export function normalizeCodeLanguage(raw: string): string {
  const key = (raw ?? '').trim().toLowerCase();
  if (!key) return 'text';
  return LANG_ALIASES[key] ?? key;
}

export interface LanguageDetection {
  /** Итоговый язык: объявленный (нормализованный) или распознанный. */
  language: string;
  /** Уверенность 0..1. */
  confidence: number;
  /** Язык определён эвристикой, а не объявлен явно. */
  guessed: boolean;
}

const LANG_ORDER: KnownLanguage[] = [
  'json',
  'html',
  'css',
  'python',
  'tsx',
  'jsx',
  'ts',
  'js',
  'sql',
  'bash',
  'yaml',
  'go',
  'rust',
  'java',
  'csharp',
  'cpp',
  'ruby',
  'php',
  'markdown',
];

function guessLanguage(src: string): { language: KnownLanguage; score: number } {
  const scores = new Map<string, number>();
  const add = (lang: KnownLanguage, weight: number, ok: boolean): void => {
    if (!ok) return;
    scores.set(lang, (scores.get(lang) ?? 0) + weight);
  };
  const trimmed = src.trim();

  // JSON: строгая проверка через JSON.parse.
  let jsonOk = false;
  if (/^[\[{]/.test(trimmed) && /[\]}]$/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      jsonOk = true;
    } catch {
      jsonOk = false;
    }
  }
  add('json', 12, jsonOk);

  // HTML.
  add('html', 5, /<!doctype html|<html[\s>]|<body[\s>]|<head[\s>]/i.test(src));
  add('html', 3, /<\/[a-z][\w-]*>/i.test(src) && /<[a-z][\w-]*[\s>]/i.test(src));
  add(
    'html',
    2,
    /<div[\s>]|<span[\s>]|<p[\s>]|<a\s+href=|<script[\s>]|<style[\s>]/i.test(src),
  );

  // CSS.
  add(
    'css',
    4,
    /(^|\n)\s*[.#]?[a-z][\w-]*[^{}\n]*\{[^{}]*:[^{}]*;?[^{}]*\}/i.test(src),
  );
  add('css', 2, /(^|\n)\s*[a-z-]+\s*:\s*[^;{}\n]+;/i.test(src) && /\{|\}/.test(src));

  // Python.
  add('python', 5, /^\s*def\s+\w+\s*\([^)]*\)\s*:/m.test(src));
  add('python', 4, /^\s*class\s+\w+[^:\n]*:\s*$/m.test(src));
  add('python', 3, /^\s*(?:elif\b|except\b|finally:|with\s+\w+.*:)/m.test(src));
  add('python', 3, /^\s*(?:from\s+[\w.]+\s+)?import\s+[\w.,\s*]+$/m.test(src));
  add('python', 3, /\bif\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(src));
  add('python', 2, /\bprint\s*\(/.test(src));
  add('python', 1, /\b(?:None|True|False)\b/.test(src));

  // TypeScript / JSX / JavaScript.
  add('ts', 5, /\binterface\s+\w+\s*(?:extends\s+\w+\s*)?\{/.test(src));
  add('ts', 5, /\btype\s+\w+\s*(?:<[^>]*>)?\s*=/.test(src));
  add(
    'ts',
    4,
    /\b(?:const|let)\s+\w+\s*:\s*(?:string|number|boolean|void|unknown|any|never|Record<|Array<|Promise<|readonly\b)/.test(
      src,
    ),
  );
  add(
    'ts',
    3,
    /\)\s*:\s*(?:string|number|boolean|void|unknown|any|never|Promise<|\w+\[\])\s*(?:=>|\{)/.test(
      src,
    ),
  );
  add('ts', 3, /\b(?:enum|namespace)\s+\w+/.test(src));
  add('ts', 3, /\bimport\s+type\b|\bas\s+const\b|\breadonly\s+\w+/.test(src));
  add('tsx', 7, /<[A-Z][\w.]*[\s/>]/.test(src) && /(?:return\s*\(|=>\s*\()/.test(src));
  add('jsx', 6, /return\s*\(\s*<[a-z][\w-]*[\s>]/i.test(src));
  add('js', 4, /\b(?:const|let|var)\s+\w+\s*=/.test(src));
  add('js', 3, /\bfunction\s+\w*\s*\(/.test(src) || /=>\s*\{/.test(src));
  add('js', 2, /\bconsole\.(?:log|error|warn)\(/.test(src));
  add(
    'js',
    2,
    /\b(?:module\.exports|require\(|export\s+(?:default|const|function|class)\b)/.test(src),
  );
  add('js', 1, /\b(?:document|window)\./.test(src));

  // SQL.
  add('sql', 5, /\bSELECT\b[\s\S]+\bFROM\b/i.test(src));
  add(
    'sql',
    4,
    /\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(?:TABLE|INDEX|VIEW)|ALTER\s+TABLE|DROP\s+TABLE)\b/i.test(
      src,
    ),
  );
  add('sql', 2, /\b(?:WHERE|JOIN|GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT)\b/i.test(src));

  // Bash / shell.
  add('bash', 5, /^#!\s*\/.*\b(?:ba)?sh\b/m.test(src));
  add(
    'bash',
    3,
    /^\s*(?:sudo\s+)?(?:apt(?:-get)?|npm|npx|yarn|pnpm|git|docker|kubectl|cd|ls|mkdir|rm|cp|mv|chmod|curl|wget)\s+/m.test(
      src,
    ),
  );
  add('bash', 3, /^\s*(?:fi|done|esac)\s*$/m.test(src));
  add('bash', 2, /^\s*echo\s+/m.test(src));
  add('bash', 2, /^\s*(?:export|alias)\s+\w+=/m.test(src));
  add('bash', 2, /^\s*\$\s+\S+/m.test(src));

  // YAML.
  const yamlPairs = (src.match(/^\s*[\w.-]+:\s*.*$/gm) ?? []).length;
  add('yaml', 4, yamlPairs >= 2 && /^\s+-\s+\S+/m.test(src));
  add('yaml', 2, /^---\s*$/m.test(src) && yamlPairs >= 1);
  add('yaml', 1, yamlPairs >= 3 && !/[{};]/.test(src));

  // Go.
  add('go', 6, /^\s*package\s+\w+\s*$/m.test(src) && /\bfunc\s+\w+\s*\(/.test(src));
  add('go', 4, /:=/.test(src) && /\bfmt\./.test(src));
  add('go', 2, /\bfunc\s+\w+\s*\([^)]*\)\s*[\w*\[\]]+\s*\{/.test(src));

  // Rust.
  add(
    'rust',
    6,
    /\bfn\s+\w+\s*\([^)]*\)\s*(?:->\s*[\w&<>:]+\s*)?\{/.test(src) &&
      /\b(?:let\s+mut|println!|use\s+std::)/.test(src),
  );
  add('rust', 4, /\b(?:println!|format!|vec!)\s*\(/.test(src));
  add('rust', 3, /\blet\s+mut\s+\w+/.test(src));
  add('rust', 2, /\bimpl\b|\bpub\s+fn\b|\buse\s+\w+::/.test(src));

  // Java.
  add(
    'java',
    6,
    /\bpublic\s+(?:final\s+)?class\s+\w+/.test(src) &&
      /\bpublic\s+static\s+void\s+main\s*\(/.test(src),
  );
  add('java', 3, /\bSystem\.out\.println\(/.test(src));
  add('java', 2, /\bimport\s+java\./.test(src) || /\bprivate\s+\w+\s+\w+\s*;/.test(src));

  // C#.
  add('csharp', 6, /^\s*using\s+System\b/m.test(src));
  add('csharp', 5, /\bConsole\.WriteLine\(/.test(src));
  add(
    'csharp',
    4,
    /\bnamespace\s+[\w.]+/.test(src) &&
      /\b(?:public|private|internal)\s+(?:class|interface|record)\b/.test(src),
  );
  add('csharp', 2, /\{\s*get;\s*set;\s*\}/.test(src));

  // C++.
  add('cpp', 6, /#include\s*<(?:iostream|vector|string|algorithm|map|memory|cstdio)>/.test(src));
  add('cpp', 4, /\bstd::\w+/.test(src));
  add('cpp', 3, /\bint\s+main\s*\(/.test(src));
  add('cpp', 3, /\b(?:cout|cin|endl)\b/.test(src));
  add('cpp', 2, /\bclass\s+\w+\s*(?::\s*public\s+\w+\s*)?\{/.test(src) && /;\s*$/m.test(src));

  // Ruby.
  add(
    'ruby',
    5,
    /^\s*def\s+\w+[?!]?\s*(?:\([^)]*\))?\s*$/m.test(src) && /^\s*end\s*$/m.test(src),
  );
  add('ruby', 3, /\bputs\s+/.test(src));
  add('ruby', 2, /^\s*require\s+['"]/.test(src) || /\bdo\s*\|[^|]+\|/.test(src));

  // PHP.
  add('php', 10, /<\?php/.test(src));
  add('php', 3, /\$\w+\s*=/.test(src) && /\becho\s+/.test(src));

  // Markdown.
  add('markdown', 4, /^#{1,6}\s+\S/m.test(src));
  add('markdown', 3, /\*\*[^*\n]+\*\*/.test(src));
  add(
    'markdown',
    2,
    /^\s*[-*]\s+\[[ xX]\]\s+/m.test(src) || /\[[^\]]+\]\([^)]+\)/.test(src),
  );

  // JSX/TSX важнее обычных TS/JS, TS важнее JS.
  const jsxScore = scores.get('jsx') ?? 0;
  const tsScore = scores.get('ts') ?? 0;
  if (jsxScore > 0 && tsScore > 0) {
    // JSX + признаки TypeScript → TSX.
    scores.set('tsx', (scores.get('tsx') ?? 0) + jsxScore + tsScore + 6);
    scores.delete('jsx');
    scores.delete('ts');
  } else {
    if ((scores.get('tsx') ?? 0) > 0) scores.set('tsx', (scores.get('tsx') ?? 0) + 10);
    if (jsxScore > 0) scores.set('jsx', jsxScore + 10);
    if (tsScore > 0) scores.set('ts', tsScore + 5);
  }

  let best: KnownLanguage = 'text';
  let bestScore = 0;
  for (const lang of LANG_ORDER) {
    const score = scores.get(lang) ?? 0;
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return { language: best, score: bestScore };
}

/**
 * Определяет язык кода. Если язык объявлен явно (и это не text/plain),
 * возвращается он с уверенностью 1; иначе язык подбирается эвристиками.
 */
export function detectCodeLanguage(code: string, declared?: string): LanguageDetection {
  const declaredRaw = typeof declared === 'string' ? declared.trim() : '';
  if (declaredRaw) {
    const norm = normalizeCodeLanguage(declaredRaw);
    if (norm && norm !== 'text') {
      return { language: norm, confidence: 1, guessed: false };
    }
  }
  const src = typeof code === 'string' ? code : '';
  if (!src.trim()) return { language: 'text', confidence: 0, guessed: true };
  const { language, score } = guessLanguage(src);
  if (score <= 0 || language === 'text') {
    return { language: 'text', confidence: 0, guessed: true };
  }
  const confidence = Math.round(Math.min(1, score / 12) * 100) / 100;
  return { language, confidence, guessed: true };
}

export interface CodeBlockInfo {
  /** Итоговый язык: объявленный или распознанный эвристикой. */
  language: string;
  /** Язык из открывающего фенса (нормализованный; '' — не указан). */
  declared: string;
  /** Код внутри блока без строк фенсов. */
  code: string;
  /** Номер первой строки кода (1-based). */
  startLine: number;
  /** Язык определён эвристикой, а не объявлен. */
  guessed: boolean;
  /** Уверенность определения 0..1. */
  confidence: number;
}

/** Извлекает fenced-блоки кода (``` и ~~~) и определяет их язык. */
export function extractCodeBlocks(markdown: string): CodeBlockInfo[] {
  if (typeof markdown !== 'string' || !markdown) return [];
  const lines = markdown
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const out: CodeBlockInfo[] = [];
  interface OpenFence {
    fenceChar: string;
    fenceLen: number;
    info: string;
    /** 0-based индекс первой строки кода. */
    codeStart: number;
  }
  let open: OpenFence | null = null;

  const finish = (fence: OpenFence, endIndex: number): void => {
    const code = lines.slice(fence.codeStart, endIndex).join('\n');
    const declaredToken = fence.info.split(/\s+/)[0] ?? '';
    const declared = declaredToken ? normalizeCodeLanguage(declaredToken) : '';
    const det = detectCodeLanguage(code, declared || undefined);
    out.push({
      language: det.language,
      declared,
      code,
      startLine: fence.codeStart + 1,
      guessed: det.guessed,
      confidence: det.confidence,
    });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trimStart();
    if (!open) {
      const m = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
      if (m) {
        open = {
          fenceChar: m[1][0],
          fenceLen: m[1].length,
          info: m[2].trim(),
          codeStart: i + 1,
        };
      }
      continue;
    }
    const closeRe = open.fenceChar === '`' ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
    const cm = closeRe.exec(trimmed);
    if (cm && cm[1].length >= open.fenceLen) {
      finish(open, i);
      open = null;
    }
  }
  if (open) finish(open, lines.length);
  return out;
}

/* ------------------------------------------------------------------ */
/* 3. Markdown-список → Mermaid и чек-лист                            */
/* ------------------------------------------------------------------ */

export interface ListConversionOptions {
  /** Направление Mermaid flowchart (по умолчанию 'TD'). */
  dir?: OutlineDirection;
}

export interface ListConversion {
  /** Mermaid flowchart ('' если пунктов нет). */
  mermaid: string;
  /** Todo-блоки для вставки в страницу. */
  checklist: Block[];
  /** Markdown-чек-лист (`- [ ]` / `- [x]`) с отступами. */
  markdown: string;
  /** Число пунктов списка. */
  count: number;
}

/** Markdown-список → Mermaid flowchart (обёртка над outlineToMermaid). */
export function listToMermaid(text: string, opts: ListConversionOptions = {}): string {
  return outlineToMermaid(text, opts);
}

/** Markdown-список → todo-блоки (обёртка над listToChecklist). */
export function listToChecklistBlocks(text: string): Block[] {
  return listToChecklist(text);
}

/**
 * Преобразует markdown-список одновременно в Mermaid flowchart,
 * todo-блоки и markdown-чек-лист.
 */
export function convertMarkdownList(
  text: string,
  opts: ListConversionOptions = {},
): ListConversion {
  const mermaid = outlineToMermaid(text, opts);
  const checklist = listToChecklist(text);
  const markdown = checklist
    .map((b) => {
      const indent = '  '.repeat(Math.max(0, b.indent ?? 0));
      return `${indent}- [${b.checked ? 'x' : ' '}] ${b.text}`;
    })
    .join('\n');
  return { mermaid, checklist, markdown, count: checklist.length };
}

/* ------------------------------------------------------------------ */
/* 4. Сводка дня по страницам                                         */
/* ------------------------------------------------------------------ */

export interface RecentPageItem {
  id: string;
  title: string;
  edited?: string;
}

export interface DayTagCount {
  tag: string;
  count: number;
}

export interface AssistantDaySummary {
  /** Выбранная дата `YYYY-MM-DD`. */
  date: string;
  /** Невыполненные задачи со сроком на дату. */
  open: DayTask[];
  /** Невыполненные задачи с просроченным сроком. */
  overdue: DayTask[];
  /** Выполненные задачи со сроком на дату. */
  done: DayTask[];
  counts: { open: number; overdue: number; done: number };
  /** Страницы, изменённые в этот день (по полю edited), новые сверху. */
  recent: RecentPageItem[];
  /** Теги страниц задач и недавних страниц, по убыванию частоты. */
  tags: DayTagCount[];
  /** Всего страниц на входе. */
  pageCount: number;
}

export interface AssistantDaySummaryOptions {
  /** Максимум недавних страниц (по умолчанию 10; 0 — не включать). */
  recentLimit?: number;
  /** Максимум тегов (по умолчанию 20; 0 — не включать). */
  maxTags?: number;
}

function limitOr(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

/**
 * Расширенная сводка дня: задачи из `daySummary` (open/overdue/done),
 * недавние страницы (edited начинается с даты) и теги затронутых страниц.
 * При невалидной дате возвращает пустую сводку.
 */
export function assistantDaySummary(
  pages: Page[],
  date: string,
  opts: AssistantDaySummaryOptions = {},
): AssistantDaySummary {
  const list = Array.isArray(pages)
    ? pages.filter((p): p is Page => p !== null && p !== undefined && typeof p === 'object')
    : [];
  const day = typeof date === 'string' ? date.trim() : '';
  const base = daySummary(list, day);
  const result: AssistantDaySummary = {
    date: day,
    open: base.open,
    overdue: base.overdue,
    done: base.done,
    counts: base.counts,
    recent: [],
    tags: [],
    pageCount: list.length,
  };
  if (!isValidIsoDate(day)) return result;

  const recentLimit = limitOr(opts.recentLimit, 10);
  const maxTags = limitOr(opts.maxTags, 20);

  const byId = new Map<string, Page>();
  for (const page of list) {
    if (page && typeof page.id === 'string' && page.id && !byId.has(page.id)) {
      byId.set(page.id, page);
    }
  }

  const recent: RecentPageItem[] = list
    .filter((p) => typeof p.edited === 'string' && p.edited.slice(0, 10) === day)
    .map((p) => {
      const item: RecentPageItem = { id: p.id, title: p.title ?? '' };
      if (p.edited) item.edited = p.edited;
      return item;
    })
    .sort(
      (a, b) =>
        cmpStr(b.edited ?? '', a.edited ?? '') ||
        cmpStr(a.title, b.title) ||
        cmpStr(a.id, b.id),
    );
  result.recent = recent.slice(0, recentLimit);

  // Теги страниц, затронутых сводкой: страницы задач дня + недавние страницы.
  const affectedIds = new Set<string>();
  for (const task of [...base.open, ...base.overdue, ...base.done]) {
    affectedIds.add(task.pageId);
  }
  for (const item of recent) affectedIds.add(item.id);

  const tagCounts = new Map<string, { tag: string; count: number }>();
  for (const id of affectedIds) {
    const page = byId.get(id);
    if (!page) continue;
    for (const tag of pageAllTags(page)) {
      const key = tag.toLowerCase();
      const cur = tagCounts.get(key);
      if (cur) cur.count += 1;
      else tagCounts.set(key, { tag, count: 1 });
    }
  }
  result.tags = [...tagCounts.values()]
    .sort(
      (a, b) => b.count - a.count || cmpStr(a.tag.toLowerCase(), b.tag.toLowerCase()),
    )
    .slice(0, maxTags);

  return result;
}

/* ------------------------------------------------------------------ */
/* 5. Авто-подбор тегов по ключевым словам                            */
/* ------------------------------------------------------------------ */

export interface KeywordTagRule {
  /** Тег, который предлагается при совпадении ключевого слова. */
  tag: string;
  /** Ключевые слова (слова или фразы; сравнение по основам и подстроке). */
  keywords: string[];
}

/** Встроенные правила ключевых слов (детерминированный набор). */
export const DEFAULT_KEYWORD_TAG_RULES: KeywordTagRule[] = [
  {
    tag: "работа" /* i18n-keep */,
    keywords: ["работа" /* i18n-keep */, "проект" /* i18n-keep */, "задача" /* i18n-keep */, "коллега" /* i18n-keep */, "встреча" /* i18n-keep */, "созвон" /* i18n-keep */, "дедлайн" /* i18n-keep */, "офис" /* i18n-keep */],
  },
  {
    tag: "учёба" /* i18n-keep */,
    keywords: ["учёба" /* i18n-keep */, "лекция" /* i18n-keep */, "курс" /* i18n-keep */, "семинар" /* i18n-keep */, "конспект" /* i18n-keep */, "экзамен" /* i18n-keep */, "учебник" /* i18n-keep */, "задание" /* i18n-keep */],
  },
  {
    tag: "идеи" /* i18n-keep */,
    keywords: ["идея" /* i18n-keep */, "мысль" /* i18n-keep */, "задумка" /* i18n-keep */, "концепция" /* i18n-keep */, "придумать" /* i18n-keep */, "вариант" /* i18n-keep */],
  },
  {
    tag: "здоровье" /* i18n-keep */,
    keywords: ["здоровье" /* i18n-keep */, "спорт" /* i18n-keep */, "тренировка" /* i18n-keep */, "врач" /* i18n-keep */, "самочувствие" /* i18n-keep */, "болезнь" /* i18n-keep */],
  },
  {
    tag: "финансы" /* i18n-keep */,
    keywords: ["деньги" /* i18n-keep */, "бюджет" /* i18n-keep */, "расход" /* i18n-keep */, "доход" /* i18n-keep */, "оплата" /* i18n-keep */, "счёт" /* i18n-keep */, "финансы" /* i18n-keep */, "кредит" /* i18n-keep */],
  },
  {
    tag: "покупки" /* i18n-keep */,
    keywords: ["купить" /* i18n-keep */, "покупка" /* i18n-keep */, "магазин" /* i18n-keep */, "заказ" /* i18n-keep */, "корзина" /* i18n-keep */, "цена" /* i18n-keep */],
  },
  {
    tag: "путешествия" /* i18n-keep */,
    keywords: ["поездка" /* i18n-keep */, "путешествие" /* i18n-keep */, "отпуск" /* i18n-keep */, "билет" /* i18n-keep */, "отель" /* i18n-keep */, "маршрут" /* i18n-keep */, "самолёт" /* i18n-keep */],
  },
  {
    tag: "книги" /* i18n-keep */,
    keywords: ["книга" /* i18n-keep */, "чтение" /* i18n-keep */, "автор" /* i18n-keep */, "глава" /* i18n-keep */, "роман" /* i18n-keep */, "библиотека" /* i18n-keep */],
  },
  {
    tag: "рецепты" /* i18n-keep */,
    keywords: ["рецепт" /* i18n-keep */, "готовить" /* i18n-keep */, "блюдо" /* i18n-keep */, "ингредиент" /* i18n-keep */, "кухня" /* i18n-keep */, "ужин" /* i18n-keep */],
  },
  {
    tag: "код" /* i18n-keep */,
    keywords: ["код" /* i18n-keep */, "программа" /* i18n-keep */, "функция" /* i18n-keep */, "баг" /* i18n-keep */, "ошибка" /* i18n-keep */, "релиз" /* i18n-keep */, "деплой" /* i18n-keep */, "тест" /* i18n-keep */, 'git'],
  },
];

export type AutoTagSource = 'existing' | 'keyword' | 'frequency';

export interface AutoTagSuggestion {
  tag: string;
  score: number;
  count: number;
  /** Источник подсказки: существующий тег, ключевое слово или частота слов. */
  source: AutoTagSource;
  /** Сработавшие ключевые слова правил. */
  matched: string[];
  /** Тег уже есть среди существующих. */
  existing: boolean;
}

export interface AutoTagsOptions {
  /** Существующие теги vault (каноническое написание сохраняется). */
  existingTags?: string[];
  /** Правила ключевых слов (по умолчанию DEFAULT_KEYWORD_TAG_RULES). */
  rules?: KeywordTagRule[];
  /** Максимум подсказок (по умолчанию 8; 0 — пустой результат). */
  limit?: number;
}

function normalizeExistingTag(raw: string): string {
  return (raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Авто-подбор тегов: совмещает ключевые слова из правил с частотными
 * и существующими тегами из `suggestTags`. Существующие теги сохраняют
 * каноническое написание и получают приоритет при равных оценках.
 */
export function suggestTagsByKeywords(
  text: string,
  opts: AutoTagsOptions = {},
): AutoTagSuggestion[] {
  const src = typeof text === 'string' ? text : '';
  if (!src.trim()) return [];
  const limitRaw =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit) ? opts.limit : 8;
  const limit = Math.max(0, Math.floor(limitRaw));
  if (limit === 0) return [];

  const existingRaw = Array.isArray(opts.existingTags) ? opts.existingTags : [];
  const existingCanon = new Map<string, string>();
  for (const raw of existingRaw) {
    const tag = normalizeExistingTag(raw);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (!existingCanon.has(key)) existingCanon.set(key, tag);
  }
  const existingList = [...existingCanon.values()];
  const rules = Array.isArray(opts.rules) ? opts.rules : DEFAULT_KEYWORD_TAG_RULES;

  const stemCounts = new Map<string, number>();
  for (const tok of tokenize(src)) {
    const st = stemWord(tok);
    if (!st) continue;
    stemCounts.set(st, (stemCounts.get(st) ?? 0) + 1);
  }
  const lowerText = src.toLowerCase().replace(/ё/g, 'е' /* i18n-keep */);

  const merged = new Map<string, AutoTagSuggestion>();

  // 1. Частотные и существующие теги из heuristics.suggestTags.
  for (const sug of suggestTags(src, existingList, { limit: 50 })) {
    const key = sug.tag.toLowerCase();
    const canon = existingCanon.get(key) ?? sug.tag;
    const isExisting = existingCanon.has(key);
    merged.set(key, {
      tag: isExisting ? canon : sug.tag,
      score: sug.score,
      count: sug.count,
      source: isExisting ? 'existing' : 'frequency',
      matched: [],
      existing: isExisting,
    });
  }

  // 2. Ключевые слова правил.
  for (const rule of rules) {
    if (!rule || typeof rule.tag !== 'string') continue;
    const tag = normalizeExistingTag(rule.tag);
    if (!tag) continue;
    const matched: string[] = [];
    let hits = 0;
    const keywords = Array.isArray(rule.keywords) ? rule.keywords : [];
    for (const rawKw of keywords) {
      const kw = (rawKw ?? '').trim();
      if (!kw) continue;
      const kwTokens = tokenize(kw);
      if (kwTokens.length === 0) continue;
      const stems = kwTokens.map(stemWord).filter(Boolean);
      if (stems.length === 0) continue;
      const allPresent = stems.every((st) => (stemCounts.get(st) ?? 0) > 0);
      const phrase = kw.toLowerCase().replace(/ё/g, 'е' /* i18n-keep */);
      const substring = phrase.length >= 3 && lowerText.includes(phrase);
      if (!allPresent && !substring) continue;
      matched.push(kw);
      for (const st of stems) hits += stemCounts.get(st) ?? 0;
    }
    if (matched.length === 0) continue;

    const key = tag.toLowerCase();
    const canon = existingCanon.get(key);
    const kwScore = 4 + matched.length * 2;
    const prev = merged.get(key);
    if (prev) {
      merged.set(key, {
        tag: canon ?? prev.tag,
        score: prev.score + kwScore,
        count: prev.count + hits,
        source: prev.existing || Boolean(canon) ? 'existing' : 'keyword',
        matched,
        existing: prev.existing || Boolean(canon),
      });
    } else {
      merged.set(key, {
        tag: canon ?? tag,
        score: kwScore,
        count: Math.max(1, hits),
        source: canon ? 'existing' : 'keyword',
        matched,
        existing: Boolean(canon),
      });
    }
  }

  const sourceRank: Record<AutoTagSource, number> = {
    existing: 0,
    keyword: 1,
    frequency: 2,
  };
  return [...merged.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        sourceRank[a.source] - sourceRank[b.source] ||
        cmpStr(a.tag.toLowerCase(), b.tag.toLowerCase()),
    )
    .slice(0, limit);
}
