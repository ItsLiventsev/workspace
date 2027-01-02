/**
 * Лёгкий токенизатор кода без зависимостей для подсветки синтаксиса
 * в «Просмотре» и HTML-экспорте (один офлайн-HTML, без CDN).
 *
 * Каждый язык описывается упорядоченным списком правил `{ pattern, type }`.
 * Правила собираются в одно регулярное выражение с именованными группами
 * `(?<rN>…)`: движок находит самую левую позицию совпадения, а при равенстве
 * позиций побеждает правило, объявленное раньше. Это даёт линейный проход
 * без катастрофического бэктрекинга и без посимвольного перебора правил.
 *
 * Безопасность: любой фрагмент кода экранируется (`& < > "`) перед вставкой
 * в HTML; разметка состоит только из `<span class="tok-…">`.
 */

/** Канонические идентификаторы поддерживаемых языков. */
export type HighlightLanguage =
  | 'js'
  | 'ts'
  | 'python'
  | 'json'
  | 'html'
  | 'css'
  | 'bash'
  | 'sql'
  | 'markdown'
  | 'diff'
  | 'yaml';

/** Классы токенов (CSS: `.tok-<type>`). */
export type TokenType =
  | 'kw'
  | 'str'
  | 'num'
  | 'com'
  | 'fn'
  | 'op'
  | 'punct'
  | 'type'
  | 'bool'
  | 'key'
  | 'tag'
  | 'attr'
  | 'var'
  | 'prop'
  | 'meta'
  | 'head'
  | 'link'
  | 'strong'
  | 'em'
  | 'quote'
  | 'ins'
  | 'del'
  | 'sel'
  | 'builtin'
  | 'plain';

/** Токен: тип и исходный (неэкранированный) текст. */
export interface Token {
  type: TokenType;
  text: string;
}

/** Правило токенизации: регулярное выражение без флагов и класс токена. */
export interface HighlightRule {
  pattern: RegExp;
  type: TokenType;
}

interface LangSpec {
  id: HighlightLanguage;
  icase?: boolean;
  rules?: HighlightRule[];
  /** Построчный/контекстный токенизатор (markdown, diff, yaml). */
  line?: (code: string) => Token[];
}

/**
 * Создаёт самодостаточное ядро подсветки: функция не ссылается на модульные
 * переменные, поэтому её исходник можно сериализовать в Blob-воркер
 * (`createHighlightCore.toString()`). Один источник правил токенизации
 * для главного потока и Worker.
 */
export function createHighlightCore() {
  function rule(pattern: RegExp, type: TokenType): HighlightRule {
    return { pattern, type };
  }

  /** Поддерживаемые языки в порядке для селекта в UI. */
  const SUPPORTED_LANGUAGES: readonly HighlightLanguage[] = [
  'js',
  'ts',
  'python',
  'json',
  'html',
  'css',
  'bash',
  'sql',
  'markdown',
  'yaml',
  'diff',
];

const LANG_ALIASES = new Map<string, HighlightLanguage>([
  ['js', 'js'],
  ['javascript', 'js'],
  ['jsx', 'js'],
  ['mjs', 'js'],
  ['cjs', 'js'],
  ['node', 'js'],
  ['ecmascript', 'js'],
  ['ts', 'ts'],
  ['typescript', 'ts'],
  ['tsx', 'ts'],
  ['mts', 'ts'],
  ['cts', 'ts'],
  ['py', 'python'],
  ['python', 'python'],
  ['python3', 'python'],
  ['py3', 'python'],
  ['sh', 'bash'],
  ['shell', 'bash'],
  ['bash', 'bash'],
  ['zsh', 'bash'],
  ['ksh', 'bash'],
  ['console', 'bash'],
  ['json', 'json'],
  ['jsonc', 'json'],
  ['json5', 'json'],
  ['geojson', 'json'],
  ['html', 'html'],
  ['htm', 'html'],
  ['xml', 'html'],
  ['xhtml', 'html'],
  ['svg', 'html'],
  ['vue', 'html'],
  ['svelte', 'html'],
  ['css', 'css'],
  ['scss', 'css'],
  ['sass', 'css'],
  ['less', 'css'],
  ['md', 'markdown'],
  ['markdown', 'markdown'],
  ['mdx', 'markdown'],
  ['sql', 'sql'],
  ['postgres', 'sql'],
  ['postgresql', 'sql'],
  ['mysql', 'sql'],
  ['sqlite', 'sql'],
  ['plsql', 'sql'],
  ['yaml', 'yaml'],
  ['yml', 'yaml'],
  ['diff', 'diff'],
  ['patch', 'diff'],
  ['udiff', 'diff'],
]);

/**
 * Нормализует язык/алиас к каноническому идентификатору.
 * Пустая строка и «без языка» → `''`; неизвестный язык возвращается
 * в нижнем регистре (сохраняем как есть, но без подсветки).
 */
function normalizeLang(lang?: string | null): string {
  const raw = String(lang ?? '')
    .trim()
    .toLowerCase()
    // Info-строка fence: берём только первый токен и убираем обратные кавычки.
    .split(/\s+/)[0]
    .replace(/`/g, '');
  if (!raw) return '';
  return LANG_ALIASES.get(raw) ?? raw;
}

/** Есть ли для языка подсветка синтаксиса. */
function supportsHighlight(lang?: string | null): boolean {
  const id = normalizeLang(lang);
  return id !== '' && Object.prototype.hasOwnProperty.call(LANGS, id);
}

function escapeCodeHtml(text: string): string {
  return (text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function compileRules(rules: HighlightRule[], icase: boolean): RegExp {
  return new RegExp(
    rules.map((r, i) => `(?<r${i}>${r.pattern.source})`).join('|'),
    icase ? 'gi' : 'g',
  );
}

function pushToken(out: Token[], type: TokenType, text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === type) {
    last.text += text;
    return;
  }
  out.push({ type, text });
}

function pushTokens(out: Token[], tokens: Token[]): void {
  for (const t of tokens) pushToken(out, t.type, t.text);
}

function scanRules(code: string, rules: HighlightRule[], re: RegExp): Token[] {
  const out: Token[] = [];
  if (!code) return out;
  if (rules.length === 0) {
    out.push({ type: 'plain', text: code });
    return out;
  }
  re.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    if (m[0].length === 0) {
      // Защита от бесконечного цикла на пустых совпадениях.
      re.lastIndex += 1;
      continue;
    }
    if (m.index > last) pushToken(out, 'plain', code.slice(last, m.index));
    const groups = m.groups;
    let type: TokenType = 'plain';
    if (groups) {
      for (let k = 0; k < rules.length; k += 1) {
        if (groups[`r${k}`] !== undefined) {
          type = rules[k].type;
          break;
        }
      }
    }
    pushToken(out, type, m[0]);
    last = m.index + m[0].length;
  }
  if (last < code.length) pushToken(out, 'plain', code.slice(last));
  return out;
}

interface CompiledLang {
  rules: HighlightRule[];
  re: RegExp;
}

const compiled = new Map<HighlightLanguage, CompiledLang>();

function compileLang(id: HighlightLanguage, spec: LangSpec): CompiledLang {
  const rules = spec.rules ?? [];
  const entry: CompiledLang = {
    rules,
    re: rules.length ? compileRules(rules, spec.icase === true) : /(?:)/g,
  };
  compiled.set(id, entry);
  return entry;
}

function getCompiled(spec: LangSpec): CompiledLang {
  return compiled.get(spec.id) ?? compileLang(spec.id, spec);
}

// ---------------------------------------------------------------------------
// Правила языков
// ---------------------------------------------------------------------------

const JS_KEYWORDS =
  'break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|finally|for|function|if|import|in|instanceof|let|new|of|return|static|super|switch|this|throw|try|typeof|var|void|while|with|yield|async|await|from|as|get|set';
const TS_KEYWORDS =
  'interface|type|implements|declare|namespace|module|enum|readonly|public|private|protected|abstract|keyof|infer|is|satisfies|override';
const JS_TYPES = 'string|number|boolean|symbol|bigint|object|any|unknown|never|void';
const JS_GLOBALS =
  'console|window|document|Math|JSON|Object|Array|String|Number|Boolean|Promise|Map|Set|WeakMap|WeakSet|Date|RegExp|Error|Symbol|BigInt|NaN|Infinity|globalThis|process|setTimeout|setInterval|clearTimeout|clearInterval|fetch|localStorage|sessionStorage|navigator|location|history';

const JS_RULES: HighlightRule[] = [
  rule(/\/\/[^\n]*|\/\*[\s\S]*?\*\//, 'com'),
  rule(/`(?:\\[\s\S]|[^`\\])*`|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/, 'str'),
  rule(
    /\b(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?n?)\b|\.\d[\d_]*(?:[eE][+-]?\d+)?/,
    'num',
  ),
  rule(/\b(?:true|false|null|undefined)\b/, 'bool'),
  rule(new RegExp(`\\b(?:${JS_KEYWORDS})\\b`), 'kw'),
  rule(new RegExp(`\\b(?:${TS_KEYWORDS})\\b`), 'type'),
  rule(new RegExp(`\\b(?:${JS_TYPES})\\b`), 'type'),
  rule(new RegExp(`\\b(?:${JS_GLOBALS})\\b`), 'builtin'),
  rule(/\b[A-Za-z_$][\w$]*(?=\s*\()/, 'fn'),
  rule(/\b[A-Za-z_$][\w$]*(?=\s*:)/, 'key'),
  rule(/(?:=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?=?|\+\+|--|\.\.\.|[+\-*/%!&|^~<>?:=])/, 'op'),
  rule(/[{}()[\].,;@#]/, 'punct'),
];

const CSS_RULES: HighlightRule[] = [
  rule(/\/\*[\s\S]*?\*\//, 'com'),
  rule(/"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/, 'str'),
  rule(/@[A-Za-z-]+/, 'kw'),
  rule(/!\s*important\b/, 'kw'),
  rule(/#[0-9a-fA-F]{3,8}\b/, 'num'),
  rule(
    /\b(?:\d*\.\d+|\d+\.?\d*)(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|pt|pc|s|ms|deg|rad|turn|fr|%)?/,
    'num',
  ),
  rule(/[.:]{1,2}[A-Za-z-][\w-]*/, 'sel'),
  rule(/\.[A-Za-z_-][\w-]*/, 'sel'),
  rule(/#[A-Za-z_-][\w-]*/, 'sel'),
  rule(/-{0,2}[A-Za-z][A-Za-z0-9-]*(?=\s*:)/, 'prop'),
  rule(/\b[A-Za-z-]+(?=\s*\()/, 'fn'),
  rule(/[{}();:,>+~*]/, 'punct'),
  rule(/=/, 'op'),
];

const HTML_RULES: HighlightRule[] = [
  rule(/<!--[\s\S]*?-->/, 'com'),
  rule(/<!DOCTYPE[^>]*>/, 'meta'),
  rule(/<\/?[A-Za-z][\w:.-]*/, 'tag'),
  rule(/\/?>/, 'tag'),
  rule(/[A-Za-z_:][\w:.-]*(?=\s*=)/, 'attr'),
  rule(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/, 'str'),
  rule(/&[A-Za-z#0-9]+;/, 'meta'),
  rule(/=/, 'op'),
];

const BASH_KEYWORDS =
  'if|then|else|elif|fi|for|while|until|do|done|case|esac|in|function|return|exit|export|local|readonly|declare|unset|shift|break|continue|select|time|source|alias|trap|set|eval|exec|command|builtin|wait|read';
const BASH_COMMANDS =
  'echo|cd|pwd|ls|cat|grep|egrep|fgrep|sed|awk|curl|wget|git|npm|npx|yarn|pnpm|node|mkdir|rmdir|rm|cp|mv|touch|chmod|chown|sudo|apt|brew|docker|kubectl|python|python3|pip|pip3|make|printf|find|xargs|sort|uniq|head|tail|wc|tee|ln|tar|zip|unzip|kill|ps|env|which|date|sleep|basename|dirname|realpath|jq|ssh|scp|rsync|cargo|go|rustc|tsc|vitest|eslint';

const BASH_RULES: HighlightRule[] = [
  rule(/#[^\n]*/, 'com'),
  rule(/"(?:\\[\s\S]|[^"\\])*"|'[^']*'/, 'str'),
  rule(/\$\{[^}\n]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?$!-]/, 'var'),
  rule(new RegExp(`\\b(?:${BASH_KEYWORDS})\\b`), 'kw'),
  rule(new RegExp(`\\b(?:${BASH_COMMANDS})\\b`), 'builtin'),
  rule(/\b\d+\b/, 'num'),
  rule(/(?<=\s)--?[A-Za-z0-9][\w-]*/, 'attr'),
  rule(/\b[A-Za-z_][\w-]*(?=\s*\()/, 'fn'),
  rule(/(?:&&|\|\||>>|<<|\|&|[|&;<>])/, 'op'),
  rule(/[{}()[\]=]/, 'punct'),
];

const SQL_KEYWORDS =
  'select|from|where|insert|into|values|value|update|set|delete|create|table|drop|alter|add|column|primary|key|foreign|references|not|is|in|and|or|as|on|join|left|right|inner|outer|full|cross|group|by|order|having|limit|offset|distinct|union|all|case|when|then|else|end|index|view|database|schema|if|exists|between|like|ilike|default|constraint|unique|check|returning|with|recursive|asc|desc|truncate|begin|commit|rollback|grant|revoke|explain|analyze';
const SQL_TYPES =
  'int|integer|bigint|smallint|tinyint|serial|bigserial|text|varchar|char|boolean|bool|timestamp|timestamptz|date|time|numeric|decimal|real|double|precision|json|jsonb|uuid|bytea|blob|float';

const SQL_RULES: HighlightRule[] = [
  rule(/--[^\n]*|\/\*[\s\S]*?\*\//, 'com'),
  rule(/'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`/, 'str'),
  rule(/\b(?:true|false|null)\b/, 'bool'),
  rule(new RegExp(`\\b(?:${SQL_KEYWORDS})\\b`), 'kw'),
  rule(new RegExp(`\\b(?:${SQL_TYPES})\\b`), 'type'),
  rule(/\b\d+(?:\.\d+)?\b/, 'num'),
  rule(/\b[A-Za-z_][\w]*(?=\s*\()/, 'fn'),
  rule(/(?:<>|!=|<=|>=|\|\||::|[=<>+\-*/%])/, 'op'),
  rule(/[(),.;]/, 'punct'),
];

const PY_KEYWORDS =
  'and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield|match|case';
const PY_BUILTINS =
  'print|len|range|str|int|float|bool|list|dict|set|tuple|type|isinstance|issubclass|super|open|enumerate|zip|map|filter|sorted|sum|min|max|abs|round|input|format|repr|any|all|getattr|setattr|hasattr|iter|next|reversed|self|cls';

const PY_RULES: HighlightRule[] = [
  rule(/#[^\n]*/, 'com'),
  rule(
    /(?:[rRbBfFuU]{1,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/,
    'str',
  ),
  rule(/@[A-Za-z_][\w.]*/, 'meta'),
  rule(/\b(?:True|False|None)\b/, 'bool'),
  rule(new RegExp(`\\b(?:${PY_KEYWORDS})\\b`), 'kw'),
  rule(new RegExp(`\\b(?:${PY_BUILTINS})\\b`), 'builtin'),
  rule(
    /\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?[jJ]?)\b|\.\d[\d_]*(?:[eE][+-]?\d+)?[jJ]?/,
    'num',
  ),
  rule(/\b[A-Za-z_]\w*(?=\s*\()/, 'fn'),
  rule(/\b[A-Za-z_]\w*(?=\s*:)/, 'key'),
  rule(/(?:\/\/=?|\*\*=?|->|:=|==|!=|<=|>=|\*\*|<<|>>|[+\-*/%&|^~<>!=@])/, 'op'),
  rule(/[{}()[\].,:;]/, 'punct'),
];

const JSON_RULES: HighlightRule[] = [
  rule(/"(?:\\[\s\S]|[^"\\\n])*"(?=\s*:)/, 'key'),
  rule(/"(?:\\[\s\S]|[^"\\\n])*"/, 'str'),
  rule(/-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/, 'num'),
  rule(/\b(?:true|false|null)\b/, 'bool'),
  rule(/[{}\[\],:]/, 'punct'),
];

const YAML_INLINE_RULES: HighlightRule[] = [
  rule(/#[^\n]*/, 'com'),
  rule(/"(?:\\[\s\S]|[^"\\\n])*"|'(?:''|[^'\n])*'/, 'str'),
  rule(/\b(?:true|false|null|yes|no|on|off|True|False|Null|TRUE|FALSE|NULL)\b/, 'bool'),
  rule(/-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/, 'num'),
  rule(/[&*!|>]/, 'op'),
  rule(/[\[\]{},:-]/, 'punct'),
];
const YAML_INLINE_RE = compileRules(YAML_INLINE_RULES, false);

const MD_INLINE_RULES: HighlightRule[] = [
  rule(/`[^`\n]*`/, 'str'),
  rule(/!?\[[^\]\n]*\]\([^)\n]*\)/, 'link'),
  rule(/\*\*[^*\n]+\*\*|__[^_\n]+__/, 'strong'),
  rule(/~~[^~\n]+~~/, 'del'),
  rule(/==[^=\n]+==/, 'strong'),
  rule(/(?<!\*)\*[^*\n]+\*(?!\*)/, 'em'),
  rule(/(?<![\w_])_[^_\n]+_(?![\w_])/, 'em'),
  rule(/<https?:\/\/[^>\n]+>|https?:\/\/[^\s)\]>]+/, 'link'),
];
const MD_INLINE_RE = compileRules(MD_INLINE_RULES, false);

function yamlTokens(code: string): Token[] {
  const out: Token[] = [];
  const lines = code.split('\n');
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (idx > 0) pushToken(out, 'plain', '\n');
    const line = lines[idx];
    if (!line) continue;
    if (/^\s*#/.test(line)) {
      pushToken(out, 'com', line);
      continue;
    }
    if (/^\s*(?:---|\.\.\.)\s*$/.test(line)) {
      pushToken(out, 'meta', line);
      continue;
    }
    const kv = /^(\s*)(-\s+)?(?:"[^"]*"|'[^']*'|[^:#\n]+?)(\s*:)(?=\s|$)/.exec(line);
    if (kv && (kv[0] ?? '').length > 0) {
      const lead = kv[1] ?? '';
      if (lead) pushToken(out, 'plain', lead);
      if (kv[2]) pushToken(out, 'punct', kv[2]);
      const keyText = kv[0].slice(lead.length + (kv[2]?.length ?? 0), kv[0].length - (kv[3]?.length ?? 0));
      pushToken(out, 'key', keyText);
      pushToken(out, 'punct', kv[3] ?? ':');
      pushTokens(out, scanRules(line.slice(kv[0].length), YAML_INLINE_RULES, YAML_INLINE_RE));
      continue;
    }
    pushTokens(out, scanRules(line, YAML_INLINE_RULES, YAML_INLINE_RE));
  }
  return out;
}

function diffTokens(code: string): Token[] {
  const out: Token[] = [];
  const lines = code.split('\n');
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (idx > 0) pushToken(out, 'plain', '\n');
    const line = lines[idx];
    if (!line) continue;
    if (/^(?:---|\+\+\+)(?:\s|$)/.test(line)) {
      pushToken(out, 'meta', line);
      continue;
    }
    if (/^@@ .*@@/.test(line) || /^@@ -\d/.test(line)) {
      pushToken(out, 'meta', line);
      continue;
    }
    if (/^(?:diff |index |new file|deleted file|similarity index|rename from |rename to |Binary files )/.test(line)) {
      pushToken(out, 'meta', line);
      continue;
    }
    if (/^\+/.test(line)) {
      pushToken(out, 'ins', line);
      continue;
    }
    if (/^-/.test(line)) {
      pushToken(out, 'del', line);
      continue;
    }
    pushToken(out, 'plain', line);
  }
  return out;
}

function markdownInline(out: Token[], text: string): void {
  if (!text) return;
  pushTokens(out, scanRules(text, MD_INLINE_RULES, MD_INLINE_RE));
}

function markdownTokens(code: string): Token[] {
  const out: Token[] = [];
  const lines = code.split('\n');
  let inFence = false;
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (idx > 0) pushToken(out, 'plain', '\n');
    const line = lines[idx];
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      pushToken(out, 'meta', line);
      continue;
    }
    if (inFence) {
      if (line) pushToken(out, 'plain', line);
      continue;
    }
    if (!line) continue;
    const head = /^(#{1,6})(\s+)(.*)$/.exec(line);
    if (head) {
      pushToken(out, 'head', head[1]);
      pushToken(out, 'plain', head[2]);
      markdownInline(out, head[3]);
      continue;
    }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      pushToken(out, 'meta', line);
      continue;
    }
    const quote = /^(\s*>+\s?)(.*)$/.exec(line);
    if (quote) {
      pushToken(out, 'quote', quote[1]);
      markdownInline(out, quote[2]);
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/.exec(line);
    if (item) {
      if (item[1]) pushToken(out, 'plain', item[1]);
      pushToken(out, 'op', item[2]);
      pushToken(out, 'plain', item[3]);
      markdownInline(out, item[4]);
      continue;
    }
    if (/^[\s:|-]+$/.test(line) && line.includes('|') && /-{2,}/.test(line)) {
      pushToken(out, 'meta', line);
      continue;
    }
    markdownInline(out, line);
  }
  return out;
}

const LANGS: Record<HighlightLanguage, LangSpec> = {
  js: { id: 'js', rules: JS_RULES },
  ts: { id: 'ts', rules: JS_RULES },
  python: { id: 'python', rules: PY_RULES },
  json: { id: 'json', rules: JSON_RULES },
  html: { id: 'html', icase: true, rules: HTML_RULES },
  css: { id: 'css', rules: CSS_RULES },
  bash: { id: 'bash', rules: BASH_RULES },
  sql: { id: 'sql', icase: true, rules: SQL_RULES },
  markdown: { id: 'markdown', line: markdownTokens },
  diff: { id: 'diff', line: diffTokens },
  yaml: { id: 'yaml', line: yamlTokens },
};

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/** Разбивает код на токены (текст токенов в сумме равен исходному коду). */
function tokenize(code: string, lang?: string | null): Token[] {
  const src = code ?? '';
  if (!src) return [];
  const id = normalizeLang(lang);
  if (!id || !Object.prototype.hasOwnProperty.call(LANGS, id)) {
    return [{ type: 'plain', text: src }];
  }
  const spec = LANGS[id as HighlightLanguage];
  if (spec.line) return spec.line(src);
  const { rules, re } = getCompiled(spec);
  return scanRules(src, rules, re);
}

/**
 * Подсвечивает код: возвращает HTML с экранированным текстом и
 * `<span class="tok-<type>">`. Неизвестный язык → безопасный экранированный
 * моно-текст без разметки.
 */
function highlightCode(code: string, lang?: string | null): string {
  const tokens = tokenize(code, lang);
  let html = '';
  for (const t of tokens) {
    const escaped = escapeCodeHtml(t.text);
    html += t.type === 'plain' ? escaped : `<span class="tok-${t.type}">${escaped}</span>`;
  }
  return html;
}

  return { SUPPORTED_LANGUAGES, normalizeLang, supportsHighlight, tokenize, highlightCode };
}

const highlightCore = createHighlightCore();

export const SUPPORTED_LANGUAGES = highlightCore.SUPPORTED_LANGUAGES;
export const normalizeLang = highlightCore.normalizeLang;
export const supportsHighlight = highlightCore.supportsHighlight;
export const tokenize = highlightCore.tokenize;
export const highlightCode = highlightCore.highlightCode;

/**
 * Эвристика определения языка по содержимому блока (для авто-подсветки и
 * выбора языка при вставке). Возвращает канонический id или `''`.
 */
export function detectLanguage(code: string): string {
  const src = (code ?? '').trim();
  if (!src) return '';
  const firstLine = src.split('\n')[0] ?? '';

  // Shebang.
  if (/^#!.*\bpython3?\b/.test(firstLine)) return 'python';
  if (/^#!.*\bnode\b/.test(firstLine)) return 'js';
  if (/^#!.*\b(?:ba|z|k|da)?sh\b/.test(firstLine)) return 'bash';

  // Diff.
  if (/^diff --git /m.test(src)) return 'diff';
  if (/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(src)) return 'diff';
  if (/^--- .+/m.test(src) && /^\+\+\+ .+/m.test(src)) return 'diff';

  // HTML / XML.
  if (/^\s*<!doctype html/i.test(src)) return 'html';
  if (/<\?xml\b/i.test(src)) return 'html';
  if (/<\/?(?:html|head|body|div|span|script|style|section|article|header|footer|nav|template|svg|table|form|ul|li|p|a|img|h[1-6])\b[^>]*>/i.test(src)) {
    return 'html';
  }
  if (/<([A-Za-z][\w:-]*)[^>]*>[\s\S]*<\/\1>/.test(src)) return 'html';

  // JSON.
  if (/^(?:\{|\[)/.test(src) && /(?:\}|\])\s*$/.test(src)) {
    try {
      JSON.parse(src);
      return 'json';
    } catch {
      if (/"[^"\n]+"\s*:/.test(src)) return 'json';
    }
  }

  // SQL.
  if (
    /\bselect\b[\s\S]*\bfrom\b/i.test(src) ||
    /\binsert\s+into\b/i.test(src) ||
    /\bcreate\s+(?:table|index|view|database|schema)\b/i.test(src) ||
    /\bupdate\s+\w+\s+set\b/i.test(src) ||
    /\bdelete\s+from\b/i.test(src)
  ) {
    return 'sql';
  }

  // Markdown (до JS/Python: заголовки и списки легко спутать с комментариями).
  {
    const mdSignals = [
      /^#{1,6}\s+\S/m,
      /^\s*(?:[-*+]|\d+[.)])\s+\S/m,
      /\[[^\]\n]+\]\([^)\s]+\)/,
      /\*\*[^*\n]+\*\*/,
      /^\s*>\s+\S/m,
      /^\s*```/m,
      /^\s*\|.*\|\s*$/m,
      /!\[[^\]\n]*\]\([^)]+\)/,
    ].filter((re) => re.test(src)).length;
    if (mdSignals >= 2) return 'markdown';
  }

  // Python.
  {
    let py = 0;
    if (/^\s*def\s+\w+\s*\([^)]*\)\s*(?:->[^:\n]+)?:/m.test(src)) py += 3;
    if (/^\s*class\s+\w+(?:\([^)]*\))?\s*:/m.test(src)) py += 2;
    if (/^\s*from\s+[\w.]+\s+import\b/m.test(src)) py += 2;
    if (/^\s*import\s+[\w.]+(?:\s+as\s+\w+)?\s*$/m.test(src)) py += 1;
    if (/\bif\s+__name__\s*==\s*['"]__main__['"]/.test(src)) py += 3;
    if (/\b(?:elif|None|True|False|self\.|isinstance\(|__init__)\b/.test(src)) py += 1;
    if (/^\s*(?:for\s+\w+\s+in\s+[^\n:]+:|while\s+[^\n:]+:|if\s+[^\n:]+:|with\s+[^\n:]+:|else\s*:|try\s*:|except\b[^\n:]*:)\s*$/m.test(src)) {
      py += 1;
    }
    if (/\bprint\s*\(/.test(src)) py += 1;
    if (/\b(?:const|let|var|function|=>)\b/.test(src)) py -= 2;
    if (py >= 3) return 'python';
  }

  // CSS (до JS: проверяем блоки объявлений и отсутствие JS-сигналов).
  {
    const jsLike = /\b(?:const|let|var|function|=>|return|import\s+\w|export\s+|class\s+\w+\s*\{)/.test(src);
    if (!jsLike) {
      if (/^\s*@(?:media|import|charset|keyframes|font-face|supports)\b/im.test(src)) return 'css';
      if (
        /(?:^|\n)\s*(?:[.#][A-Za-z_-][\w-]*|[A-Za-z][A-Za-z0-9-]*)\s*(?:,[^{\n]+)?\{[^{}]*[A-Za-z-]+\s*:\s*[^{};\n]+;?\s*\}/.test(src)
      ) {
        return 'css';
      }
    }
  }

  // TypeScript / JavaScript.
  {
    const tsSignals =
      /\binterface\s+\w+/.test(src) ||
      /\btype\s+\w+\s*=/.test(src) ||
      /\b(?:implements|readonly|declare|namespace|enum)\b/.test(src) ||
      /\b(?:public|private|protected)\s+\w+/.test(src) ||
      /:\s*(?:string|number|boolean|void|unknown|never|any)\b/.test(src) ||
      /\bimport\s+type\b/.test(src) ||
      /\bas\s+const\b/.test(src) ||
      /\bfunction\s+\w+\s*<[^>]+>/.test(src) ||
      /\)\s*:\s*[\w<>\[\]|]+\s*\{/.test(src) ||
      /\bexport\s+(?:type|interface)\b/.test(src) ||
      /\b(?:const|let|var)\s+\w+\s*:\s*[\w<>\[\]|]+/.test(src);
    const jsSignals =
      /\b(?:const|let|var|function|return|new|class|import|export|async|await|typeof|instanceof)\b/.test(src) ||
      /=>/.test(src) ||
      /\bconsole\.(?:log|error|warn|info)\b/.test(src) ||
      /\brequire\s*\(/.test(src) ||
      /\bmodule\.exports\b/.test(src);
    if (tsSignals) return 'ts';
    if (jsSignals) return 'js';
  }

  // Bash / Shell.
  {
    let sh = 0;
    if (/\$\{[A-Za-z_]\w*[^}]*\}|\$\([^)]+\)/.test(src)) sh += 2;
    if (
      /^\s*(?:echo|export|cd|ls|cat|grep|sed|awk|curl|wget|git|npm|npx|node|mkdir|rm|cp|mv|chmod|sudo|apt|brew|docker|python3?|pip3?|make|find|tar|ssh|systemctl|journalctl)\b/m.test(src)
    ) {
      sh += 2;
    }
    if (/^\s*(?:if|for|while|case)\b[\s\S]*\b(?:then|do|in)\b/m.test(src)) sh += 1;
    if (/\b(?:fi|done|esac)\b/.test(src)) sh += 2;
    if (/\w+\s*\(\)\s*\{/.test(src)) sh += 2;
    if (/\b(?:const|let|function|=>)\b/.test(src)) sh -= 2;
    if (sh >= 2) return 'bash';
  }

  // YAML.
  {
    if (/^---\s*$/m.test(src) && /^[\w.-]+:\s+.+$/m.test(src)) return 'yaml';
    const nonEmpty = src.split('\n').filter((l) => l.trim() !== '');
    const yamlLines = nonEmpty.filter((l) =>
      /^\s*(?:-\s+)?[A-Za-z_][\w.-]*:\s*(?:.*)$/.test(l),
    );
    if (nonEmpty.length >= 2 && yamlLines.length >= 2 && yamlLines.length >= nonEmpty.length * 0.6) {
      return 'yaml';
    }
  }

  return '';
}
