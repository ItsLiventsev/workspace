import { tr } from './i18n';
import type { Page } from './types';
import { pageAllTags } from './wiki';

/**
 * Мини-DSL для блока-запроса в заметках (без eval и внешних библиотек).
 *
 * Синтаксис:
 *   LIST [FROM #тег[, #тег2 …] | FROM ALL]
 *        [WHERE условие]
 *        [SORT поле [ASC|DESC][, поле2 [ASC|DESC]…]]
 *        [LIMIT N]
 *   (SORT можно записать как ORDER BY)
 *
 * Условия: `поле оператор значение`, операторы `=`, `!=`, `>`, `>=`,
 * `<`, `<=`, `CONTAINS`; логика `AND`, `OR`, `NOT` и скобки.
 * Поля: `title`, `text`, `tags`/`tag`, `prop.<ключ>` (или `properties.<ключ>`),
 * а также имя свойства без префикса.
 */

export type QueryComparisonOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'contains';

export interface QueryField {
  kind: 'title' | 'text' | 'tags' | 'prop';
  /** Ключ свойства (только для kind === 'prop'). */
  key?: string;
}

export interface QueryLiteral {
  value: string;
  kind: 'string' | 'number' | 'date' | 'boolean';
}

export interface QueryComparison {
  type: 'comparison';
  field: QueryField;
  op: QueryComparisonOp;
  value: QueryLiteral;
}

export interface QueryAnd {
  type: 'and';
  left: QueryCondition;
  right: QueryCondition;
}

export interface QueryOr {
  type: 'or';
  left: QueryCondition;
  right: QueryCondition;
}

export interface QueryNot {
  type: 'not';
  expr: QueryCondition;
}

export type QueryCondition = QueryComparison | QueryAnd | QueryOr | QueryNot;

export interface QuerySort {
  field: QueryField;
  direction: 'asc' | 'desc';
}

export interface QueryAst {
  /** Теги из FROM; страница должна содержать все перечисленные теги. */
  tags: string[];
  where?: QueryCondition;
  sort: QuerySort[];
  limit?: number;
}

export type QueryParseResult =
  | { ok: true; ast: QueryAst }
  | { ok: false; error: string };

export interface QueryColumn {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'list';
}

export interface QueryRow {
  page: Page;
  /** Значения колонок: ключ колонки → строка. */
  cells: Record<string, string>;
}

export interface QueryResult {
  columns: QueryColumn[];
  rows: QueryRow[];
  /** Сколько строк удовлетворяет условиям до применения LIMIT. */
  total: number;
  /** true, если LIMIT отрезал часть строк. */
  limited: boolean;
}

export type QueryRunResult =
  | { ok: true; result: QueryResult }
  | { ok: false; error: string };

/* ------------------------------------------------------------------ */
/* Токенизатор                                                         */
/* ------------------------------------------------------------------ */

type TokenKind = 'word' | 'string' | 'tag' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eof';

interface Token {
  kind: TokenKind;
  value: string;
  pos: number;
}

/** Ошибка разбора с позицией в исходной строке. */
class QueryParseError extends Error {
  pos: number;
  constructor(message: string, pos: number) {
    super(message);
    this.pos = pos;
  }
}

const WORD_CHAR_RE = /[\p{L}\p{N}_\-./:]/u;
const TAG_CHAR_RE = /[\p{L}\p{N}_-]/u;

function formatPos(source: string, pos: number): string {
  return tr("позиции {0}", pos) + (pos >= 0 && pos < source.length ? ` («${source[pos]}»)` : '');
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const len = source.length;
  let i = 0;
  while (i < len) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(', pos: i });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')', pos: i });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ',', pos: i });
      i++;
      continue;
    }
    if (ch === '=' || ch === '>' || ch === '<' || ch === '!') {
      const two = source.slice(i, i + 2);
      if (two === '!=' || two === '>=' || two === '<=') {
        tokens.push({ kind: 'op', value: two, pos: i });
        i += 2;
        continue;
      }
      if (ch === '!') {
        throw new QueryParseError(
          tr("Неизвестный оператор «!» в {0}; возможно, имелось в виду «!=»", formatPos(source, i)),
          i,
        );
      }
      tokens.push({ kind: 'op', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      let out = '';
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\' && i + 1 < len) {
          const next = source[i + 1];
          if (next === 'n') out += '\n';
          else out += next;
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i++;
          break;
        }
        out += c;
        i++;
      }
      if (!closed) {
        throw new QueryParseError(tr("Незакрытая кавычка в {0}", formatPos(source, start)), start);
      }
      tokens.push({ kind: 'string', value: out, pos: start });
      continue;
    }
    if (ch === '#') {
      const start = i;
      i++;
      let tag = '';
      while (i < len && TAG_CHAR_RE.test(source[i])) {
        tag += source[i];
        i++;
      }
      if (!tag) {
        throw new QueryParseError(tr("Ожидалось имя тега после «#» в {0}", formatPos(source, start)), start);
      }
      tokens.push({ kind: 'tag', value: tag, pos: start });
      continue;
    }
    if (WORD_CHAR_RE.test(ch)) {
      const start = i;
      let word = '';
      while (i < len && WORD_CHAR_RE.test(source[i])) {
        word += source[i];
        i++;
      }
      tokens.push({ kind: 'word', value: word, pos: start });
      continue;
    }
    throw new QueryParseError(tr("Неожиданный символ «{0}» в {1}", ch, formatPos(source, i)), i);
  }
  tokens.push({ kind: 'eof', value: '', pos: len });
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Парсер                                                              */
/* ------------------------------------------------------------------ */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_RE = /^-?\d+(?:[.,]\d+)?$/;

function isValidIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1000 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
  );
}

class Parser {
  private tokens: Token[];
  private index = 0;
  private source: string;

  constructor(source: string, tokens: Token[]) {
    this.source = source;
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.index];
  }

  private next(): Token {
    return this.tokens[this.index++];
  }

  private isWord(token: Token, word: string): boolean {
    return token.kind === 'word' && token.value.toUpperCase() === word;
  }

  private matchWord(word: string): boolean {
    if (this.isWord(this.peek(), word)) {
      this.index++;
      return true;
    }
    return false;
  }

  private expectWord(word: string, message?: string): Token {
    const tok = this.peek();
    if (!this.isWord(tok, word)) {
      throw new QueryParseError(
        message ?? tr("Ожидалось ключевое слово {0} в {1}", word, formatPos(this.source, tok.pos)),
        tok.pos,
      );
    }
    this.index++;
    return tok;
  }

  private fail(message: string, pos?: number): never {
    throw new QueryParseError(message, pos ?? this.peek().pos);
  }

  parse(): QueryAst {
    const first = this.peek();
    if (first.kind === 'eof') {
      this.fail(tr("Пустой запрос: ожидалось ключевое слово LIST"));
    }
    if (!this.isWord(first, 'LIST')) {
      this.fail(
        tr("Ожидалось ключевое слово LIST в {0}, получено «{1}»", formatPos(this.source, first.pos), first.value),
        first.pos,
      );
    }
    this.next();

    const ast: QueryAst = { tags: [], sort: [] };
    if (this.matchWord('FROM')) {
      ast.tags = this.parseSource();
    }

    let seenWhere = false;
    let seenSort = false;
    let seenLimit = false;

    // Клаузы WHERE / SORT (ORDER BY) / LIMIT допускаются в любом порядке, но по одному разу.
    for (;;) {
      const tok = this.peek();
      if (this.isWord(tok, 'WHERE')) {
        if (seenWhere) this.fail(tr("Клауза WHERE указана повторно"), tok.pos);
        seenWhere = true;
        this.next();
        ast.where = this.parseOr();
        continue;
      }
      if (this.isWord(tok, 'SORT')) {
        if (seenSort) this.fail(tr("Клауза SORT указана повторно"), tok.pos);
        seenSort = true;
        this.next();
        ast.sort = this.parseSortList();
        continue;
      }
      if (this.isWord(tok, 'ORDER')) {
        if (seenSort) this.fail(tr("Клауза сортировки указана повторно"), tok.pos);
        seenSort = true;
        this.next();
        const by = this.peek();
        if (!this.isWord(by, 'BY')) {
          this.fail(
            tr("Ожидалось BY после ORDER в {0}", formatPos(this.source, by.pos)),
            by.pos,
          );
        }
        this.next();
        ast.sort = this.parseSortList();
        continue;
      }
      if (this.isWord(tok, 'LIMIT')) {
        if (seenLimit) this.fail(tr("Клауза LIMIT указана повторно"), tok.pos);
        seenLimit = true;
        this.next();
        const num = this.peek();
        if (num.kind !== 'word' || !/^\d+$/.test(num.value)) {
          this.fail(
            tr("Ожидалось целое неотрицательное число после LIMIT в {0}", formatPos(
              this.source,
              num.pos,
            )),
            num.pos,
          );
        }
        this.next();
        const n = Number(num.value);
        if (!Number.isFinite(n) || n < 0) {
          this.fail(tr("Некорректный LIMIT «{0}»", num.value), num.pos);
        }
        ast.limit = n;
        continue;
      }
      break;
    }

    const rest = this.peek();
    if (rest.kind !== 'eof') {
      this.fail(
        tr("Лишний текст «{0}» в {1}; ", rest.value, formatPos(this.source, rest.pos)) +
          tr("ожидались WHERE, SORT, ORDER BY, LIMIT или конец запроса"),
        rest.pos,
      );
    }
    return ast;
  }

  private parseSource(): string[] {
    const tags: string[] = [];
    for (;;) {
      const tok = this.peek();
      if (tok.kind === 'tag') {
        tags.push(tok.value);
        this.next();
      } else if (tok.kind === 'word' && (tok.value.toUpperCase() === 'ALL' || tok.value === '*')) {
        this.next();
      } else {
        this.fail(
          tr("Ожидался тег вида #тег или ALL после FROM в {0}", formatPos(this.source, tok.pos)),
          tok.pos,
        );
      }
      if (this.peek().kind === 'comma') {
        this.next();
        continue;
      }
      break;
    }
    return tags;
  }

  private parseSortList(): QuerySort[] {
    const list: QuerySort[] = [];
    for (;;) {
      const field = this.parseField();
      let direction: 'asc' | 'desc' = 'asc';
      if (this.matchWord('ASC')) direction = 'asc';
      else if (this.matchWord('DESC')) direction = 'desc';
      list.push({ field, direction });
      if (this.peek().kind === 'comma') {
        this.next();
        continue;
      }
      break;
    }
    return list;
  }

  private parseOr(): QueryCondition {
    let left = this.parseAnd();
    while (this.matchWord('OR')) {
      const right = this.parseAnd();
      left = { type: 'or', left, right };
    }
    return left;
  }

  private parseAnd(): QueryCondition {
    let left = this.parseNot();
    while (this.matchWord('AND')) {
      const right = this.parseNot();
      left = { type: 'and', left, right };
    }
    return left;
  }

  private parseNot(): QueryCondition {
    if (this.matchWord('NOT')) {
      return { type: 'not', expr: this.parseNot() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): QueryCondition {
    const tok = this.peek();
    if (tok.kind === 'lparen') {
      this.next();
      const expr = this.parseOr();
      const close = this.peek();
      if (close.kind !== 'rparen') {
        this.fail(
          tr("Ожидалась закрывающая скобка «)» в {0}", formatPos(this.source, close.pos)),
          close.pos,
        );
      }
      this.next();
      return expr;
    }
    return this.parseComparison();
  }

  private parseField(): QueryField {
    const tok = this.peek();
    if (tok.kind !== 'word') {
      this.fail(
        tr("Ожидалось имя поля в {0}", formatPos(this.source, tok.pos)) +
          (tok.kind === 'eof' ? tr(" (конец запроса)") : tr(", получено «{0}»", tok.value)),
        tok.pos,
      );
    }
    this.next();
    const raw = tok.value;
    const lower = raw.toLowerCase();
    if (lower === 'title') return { kind: 'title' };
    if (lower === 'text') return { kind: 'text' };
    if (lower === 'tag' || lower === 'tags') return { kind: 'tags' };
    if (lower.startsWith('prop.')) {
      const key = raw.slice(5);
      if (!key) this.fail(tr("Пустое имя свойства после «prop.» в {0}", formatPos(this.source, tok.pos)), tok.pos);
      return { kind: 'prop', key };
    }
    if (lower.startsWith('properties.')) {
      const key = raw.slice(11);
      if (!key) {
        this.fail(
          tr("Пустое имя свойства после «properties.» в {0}", formatPos(this.source, tok.pos)),
          tok.pos,
        );
      }
      return { kind: 'prop', key };
    }
    // Неизвестное слово трактуем как имя свойства страницы.
    return { kind: 'prop', key: raw };
  }

  private parseComparison(): QueryCondition {
    const field = this.parseField();
    const opTok = this.peek();
    let op: QueryComparisonOp;
    if (opTok.kind === 'op') {
      this.next();
      op = opTok.value as QueryComparisonOp;
    } else if (this.isWord(opTok, 'CONTAINS')) {
      this.next();
      op = 'contains';
    } else {
      this.fail(
        tr("Ожидался оператор сравнения (=, !=, >, >=, <, <=, CONTAINS) в {0}, получено «{1}»", formatPos(
          this.source,
          opTok.pos,
        ), opTok.value || 'конец запроса'),
        opTok.pos,
      );
    }

    const valueTok = this.peek();
    let value: QueryLiteral;
    if (valueTok.kind === 'string') {
      this.next();
      value = { value: valueTok.value, kind: 'string' };
    } else if (valueTok.kind === 'word') {
      this.next();
      const v = valueTok.value;
      if (ISO_DATE_RE.test(v)) {
        if (!isValidIsoDate(v)) {
          this.fail(tr("Некорректная дата «{0}» в {1}", v, formatPos(this.source, valueTok.pos)), valueTok.pos);
        }
        value = { value: v, kind: 'date' };
      } else if (NUMBER_RE.test(v)) {
        value = { value: v.replace(',', '.'), kind: 'number' };
      } else if (v.toLowerCase() === 'true' || v.toLowerCase() === 'false') {
        value = { value: v.toLowerCase(), kind: 'boolean' };
      } else {
        value = { value: v, kind: 'string' };
      }
    } else {
      this.fail(
        tr("Ожидалось значение после оператора «{0}» в {1}", op, formatPos(this.source, valueTok.pos)),
        valueTok.pos,
      );
    }

    // Сравнения порядка (> и т. п.) осмысленны только для чисел/дат/строк;
    // CONTAINS с числом или датой допустим как подстрока, но обычно это текст.
    return { type: 'comparison', field, op, value };
  }
}

/**
 * Разбирает строку запроса в AST. Не выполняет код и не использует eval.
 * При ошибке возвращает ok: false и понятное сообщение с позицией.
 */
export function parseQuery(source: string): QueryParseResult {
  const src = typeof source === 'string' ? source : '';
  try {
    const tokens = tokenize(src);
    const ast = new Parser(src, tokens).parse();
    return { ok: true, ast };
  } catch (e) {
    if (e instanceof QueryParseError) return { ok: false, error: e.message };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/* ------------------------------------------------------------------ */
/* Выполнение                                                          */
/* ------------------------------------------------------------------ */

function normalizeTag(tag: string): string {
  return (tag ?? '').replace(/^#+/, '').trim().toLowerCase();
}

function pageHasAllTags(page: Page, tags: string[]): boolean {
  if (tags.length === 0) return true;
  const own = new Set(pageAllTags(page).map(normalizeTag));
  return tags.every((t) => own.has(normalizeTag(t)));
}

function pagePropertyValue(page: Page, key: string): string | undefined {
  const props = page?.properties;
  if (!props) return undefined;
  if (Object.prototype.hasOwnProperty.call(props, key)) return props[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(props)) {
    if (k.toLowerCase() === lower) return props[k];
  }
  return undefined;
}

function pageText(page: Page): string {
  return (page.blocks ?? [])
    .filter((b) => b && b.type !== 'canvas' && b.type !== 'db')
    .map((b) => b.text ?? '')
    .join('\n');
}

function toNumber(value: string): number | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  if (!NUMBER_RE.test(v)) return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function isDateString(value: string): boolean {
  return isValidIsoDate((value ?? '').trim());
}

/** Сырое строковое значение поля (для свойств — регистр ключа не важен). */
function fieldString(page: Page, field: QueryField): string | undefined {
  switch (field.kind) {
    case 'title':
      return page.title ?? '';
    case 'text':
      return pageText(page);
    case 'tags':
      return pageAllTags(page).join(', ');
    case 'prop':
      return pagePropertyValue(page, field.key ?? '');
    default:
      return undefined;
  }
}

function compareStrings(a: string, b: string): number {
  return a.localeCompare(b, 'ru', { sensitivity: 'base' });
}

/** Проверяет одно сравнение для страницы. */
function evalComparison(page: Page, cond: QueryComparison): boolean {
  const { field, op, value } = cond;

  // Теги сравниваются как список значений.
  if (field.kind === 'tags') {
    const tags = pageAllTags(page).map(normalizeTag);
    const needle = value.value.trim().toLowerCase();
    if (op === 'contains') return tags.some((t) => t.includes(needle));
    if (op === '=') return tags.some((t) => t === needle);
    if (op === '!=') return !tags.some((t) => t === needle);
    // Порядковые сравнения для тегов — по объединённой строке.
    return evalOrdering(tags.join(', '), op, value);
  }

  const raw = fieldString(page, field);
  const missing = raw === undefined || raw === null;
  const text = missing ? '' : String(raw);

  if (op === 'contains') {
    if (missing) return false;
    return text.toLowerCase().includes(value.value.toLowerCase());
  }

  if (op === '=' || op === '!=') {
    let equal: boolean;
    if (value.kind === 'number') {
      const n = toNumber(text);
      equal = n !== null && n === Number(value.value);
    } else if (value.kind === 'date') {
      equal = isDateString(text) ? text.trim() === value.value : text.trim() === value.value;
    } else if (value.kind === 'boolean') {
      equal = text.trim().toLowerCase() === value.value;
    } else {
      // Строковое равенство без учёта регистра; числовое значение свойства
      // тоже сравнивается с строковым литералом как строка.
      equal = text.trim().toLowerCase() === value.value.trim().toLowerCase();
    }
    return op === '=' ? equal : !equal;
  }

  if (missing) return false;
  return evalOrdering(text, op, value);
}

function evalOrdering(
  text: string,
  op: QueryComparisonOp,
  value: QueryLiteral,
): boolean {
  const left = text.trim();
  let cmp: number;
  const leftNum = toNumber(left);
  if (leftNum !== null && (value.kind === 'number' || toNumber(value.value) !== null)) {
    const rightNum = Number(value.value.replace(',', '.'));
    if (!Number.isFinite(rightNum)) return false;
    cmp = leftNum === rightNum ? 0 : leftNum < rightNum ? -1 : 1;
  } else if (isDateString(left) && isDateString(value.value)) {
    cmp = left === value.value.trim() ? 0 : left < value.value.trim() ? -1 : 1;
  } else if (leftNum !== null && value.kind === 'number') {
    return false;
  } else if (left === '' || value.value.trim() === '') {
    // Пустые значения не участвуют в порядковых сравнениях.
    return false;
  } else {
    cmp = compareStrings(left, value.value.trim());
  }
  switch (op) {
    case '>':
      return cmp > 0;
    case '>=':
      return cmp >= 0;
    case '<':
      return cmp < 0;
    case '<=':
      return cmp <= 0;
    case '=':
      return cmp === 0;
    case '!=':
      return cmp !== 0;
    default:
      return false;
  }
}

/** Вычисляет условие WHERE по странице. */
export function evaluateCondition(page: Page, cond: QueryCondition): boolean {
  switch (cond.type) {
    case 'comparison':
      return evalComparison(page, cond);
    case 'and':
      return evaluateCondition(page, cond.left) && evaluateCondition(page, cond.right);
    case 'or':
      return evaluateCondition(page, cond.left) || evaluateCondition(page, cond.right);
    case 'not':
      return !evaluateCondition(page, cond.expr);
    default:
      return false;
  }
}

/** Сортировочное значение поля (undefined/пусто — в конец списка). */
function sortValue(page: Page, field: QueryField): string {
  if (field.kind === 'tags') return pageAllTags(page).join(', ');
  const raw = fieldString(page, field);
  return raw === undefined || raw === null ? '' : String(raw).trim();
}

function compareSortValues(a: string, b: string, direction: 'asc' | 'desc'): number {
  const aEmpty = a === '';
  const bEmpty = b === '';
  // Пустые значения всегда в конце, независимо от направления.
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  const na = toNumber(a);
  const nb = toNumber(b);
  let cmp: number;
  if (na !== null && nb !== null) {
    cmp = na === nb ? 0 : na < nb ? -1 : 1;
  } else if (isDateString(a) && isDateString(b)) {
    cmp = a === b ? 0 : a < b ? -1 : 1;
  } else {
    cmp = compareStrings(a, b);
  }
  return direction === 'desc' ? -cmp : cmp;
}

/** Собирает имена свойств, упомянутые в условии и сортировке. */
function collectPropertyKeys(ast: QueryAst): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const addField = (field: QueryField): void => {
    if (field.kind !== 'prop') return;
    const key = field.key ?? '';
    const lower = key.toLowerCase();
    if (!key || seen.has(lower)) return;
    seen.add(lower);
    keys.push(key);
  };
  const walk = (cond: QueryCondition | undefined): void => {
    if (!cond) return;
    switch (cond.type) {
      case 'comparison':
        addField(cond.field);
        break;
      case 'and':
      case 'or':
        walk(cond.left);
        walk(cond.right);
        break;
      case 'not':
        walk(cond.expr);
        break;
      default:
        break;
    }
  };
  walk(ast.where);
  for (const s of ast.sort) addField(s.field);
  return keys;
}

/** Определяет тип колонки свойства по сравнениям в WHERE (число/дата/текст). */
function inferPropType(ast: QueryAst, key: string): 'text' | 'number' | 'date' {
  let type: 'text' | 'number' | 'date' = 'text';
  const walk = (cond: QueryCondition | undefined): void => {
    if (!cond) return;
    if (cond.type === 'comparison' && cond.field.kind === 'prop') {
      if ((cond.field.key ?? '').toLowerCase() !== key.toLowerCase()) return;
      if (cond.value.kind === 'number') type = 'number';
      else if (cond.value.kind === 'date') type = 'date';
    } else if (cond.type === 'and' || cond.type === 'or') {
      walk(cond.left);
      walk(cond.right);
    } else if (cond.type === 'not') {
      walk(cond.expr);
    }
  };
  walk(ast.where);
  return type;
}

/**
 * Выполняет разобранный запрос по массиву страниц.
 * Порядок при равных значениях сортировки сохраняет исходный порядок страниц.
 */
export function executeQuery(ast: QueryAst, pages: Page[]): QueryResult {
  const list = (Array.isArray(pages) ? pages : []).filter(
    (p): p is Page => Boolean(p) && pageHasAllTags(p, ast.tags ?? []),
  );
  const matched = list.filter((p) => !ast.where || evaluateCondition(p, ast.where));

  const sort = ast.sort ?? [];
  const ordered =
    sort.length === 0
      ? matched.slice()
      : matched
          .map((page, index) => ({ page, index }))
          .sort((a, b) => {
            for (const s of sort) {
              const cmp = compareSortValues(
                sortValue(a.page, s.field),
                sortValue(b.page, s.field),
                s.direction,
              );
              if (cmp !== 0) return cmp;
            }
            return a.index - b.index;
          })
          .map((e) => e.page);

  const propKeys = collectPropertyKeys(ast);
  const columns: QueryColumn[] = [
    { key: 'title', label: tr("Заголовок"), type: 'text' },
    { key: 'tags', label: tr("Теги"), type: 'list' },
  ];
  for (const key of propKeys) {
    columns.push({ key: `prop.${key}`, label: key, type: inferPropType(ast, key) });
  }

  const total = ordered.length;
  const limitedList =
    typeof ast.limit === 'number' && Number.isFinite(ast.limit)
      ? ordered.slice(0, Math.max(0, Math.floor(ast.limit)))
      : ordered;

  const rows: QueryRow[] = limitedList.map((page) => {
    const cells: Record<string, string> = {
      title: page.title ?? '',
      tags: pageAllTags(page).join(', '),
    };
    for (const key of propKeys) {
      const raw = pagePropertyValue(page, key);
      cells[`prop.${key}`] = raw === undefined || raw === null ? '' : String(raw);
    }
    return { page, cells };
  });

  return {
    columns,
    rows,
    total,
    limited: rows.length < total,
  };
}

/**
 * Разбирает и выполняет запрос. Возвращает ok: true с результатом или
 * ok: false с понятной ошибкой парсинга.
 */
export function runQuery(source: string, pages: Page[]): QueryRunResult {
  const parsed = parseQuery(source);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return { ok: true, result: executeQuery(parsed.ast, pages) };
}
