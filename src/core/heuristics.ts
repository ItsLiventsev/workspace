/**
 * Детерминированные офлайн-эвристики «псевдо-ИИ» для itsnotes.
 *
 * Чистые функции без DOM, сети и внешних зависимостей: резюме текста,
 * похожие страницы (TF-IDF/косинус), BM25-поиск, подсказки тегов,
 * список → Mermaid/чек-лист, разбор метаданных todo, сводка дня,
 * статистика текста и CSV/TSV → markdown-таблица.
 *
 * Все функции устойчивы к пустым и некорректным входам: при непригодных
 * данных возвращают пустой результат, а не выбрасывают исключение.
 */
import { createBlock } from './blocks';
import { tr } from './i18n';
import type { Block, Page } from './types';

/* ------------------------------------------------------------------ */
/* Токенизация, стоп-слова и лёгкий стемминг                           */
/* ------------------------------------------------------------------ */

/** Unicode-токен слова: буквы и цифры (кириллица, латиница и другие алфавиты). */
const WORD_RE = /[\p{L}\p{N}]+/gu;

/** Токен для статистики: дефис и апостроф внутри слова считаются частью слова. */
const STAT_WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

/** Разбивает текст на слова в нижнем регистре (Unicode). */
export function tokenize(text: string): string[] {
  if (typeof text !== 'string' || !text) return [];
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(WORD_RE)) out.push(m[0]);
  return out;
}

/** i18n-keep: русские служебные слова (предлоги, союзы, местоимения, частицы) — данные морфологии, не UI. */
const STOP_WORDS_RU = new Set(
  (
    'и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее её мне было вот от меня еще ещё нет о об из ему теперь когда даже ну ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее неё сейчас были куда зачем всех никогда можно при наконец два другой хоть после над больше тот через эти нас про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между это также такие такая такое которые который которая которое которых котором которой'
  ).split(/\s+/),
);

/** Английские служебные слова. */
const STOP_WORDS_EN = new Set(
  (
    'a an the and or but if then else of to in on at by for with from as is are was were be been being am do does did have has had not no nor so than that this these those it its he she they them him her his their we us our you your i me my mine will would can could should may might must shall about into over under after before between out up down off again further once here there when where why how all any both each few more most other some such only own same too very just'
  ).split(/\s+/),
);

/** Служебное слово? Проверяется без учёта регистра. */
export function isStopWord(word: string): boolean {
  const w = (word ?? '').toLowerCase();
  return STOP_WORDS_RU.has(w) || STOP_WORDS_EN.has(w);
}

/** Значимое слово для резюме/тегов: не короче 2 символов, не стоп-слово, с буквой. */
function isContentToken(tok: string): boolean {
  if (!tok || tok.length < 2) return false;
  if (STOP_WORDS_RU.has(tok) || STOP_WORDS_EN.has(tok)) return false;
  return /\p{L}/u.test(tok);
}

/** i18n-keep: окончания русских слов (от длинных к коротким) — данные морфологии, не UI. */
const RU_ENDINGS = [
  'иями', 'ями', 'ами', 'ией', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими',
  'ение', 'ения', 'ений', 'ание', 'ания', 'аний', 'ость', 'ости', 'остью',
  'аться', 'яться', 'иться', 'ться', 'ется', 'ются', 'ится', 'атся', 'ятся',
  'ившись', 'ывшись', 'авши', 'явши',
  'ешь', 'ишь', 'ете', 'ите', 'уют', 'ают', 'яют', 'ует', 'ает', 'яет',
  'ала', 'яла', 'ела', 'или', 'ыли', 'ало', 'яло', 'ело',
  'ить', 'ать', 'ять', 'еть', 'уть', 'оть',
  'ей', 'ой', 'ий', 'ый', 'ым', 'им', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев',
  'ых', 'их', 'ую', 'юю', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие',
  'ть', 'ти', 'чь', 'ла', 'ло', 'ли', 'ал', 'ял', 'ел', 'ил', 'ул',
  'а', 'я', 'о', 'е', 'у', 'ю', 'ы', 'и', 'ь',
].sort((a, b) => b.length - a.length);

/** Отсекает типичное окончание русского слова, если основа не короче 3 букв. */
function stemRu(w: string): string {
  for (const end of RU_ENDINGS) {
    if (w.length - end.length < 3) continue;
    if (w.endsWith(end)) return w.slice(0, w.length - end.length);
  }
  return w;
}

/** Упрощённый английский стеммер (множественное число, -ing, -ed, -ly, -ment, -ness…). */
function stemEn(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('ation') && w.length > 6) return w.slice(0, -5);
  if (w.endsWith('ments') && w.length > 6) return w.slice(0, -1);
  if (w.endsWith('ment') && w.length > 5) return w.slice(0, -4);
  if (w.endsWith('ness') && w.length > 5) return w.slice(0, -4);
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('ly') && w.length > 4) return w.slice(0, -2);
  if (/(?:s|x|z|ch|sh)es$/.test(w) && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

/**
 * Лёгкий стемминг слова: нижний регистр, `ё` → `е`, отсечение типичных
 * окончаний для русского и английского. Детерминирован и не претендует
 * на полноценную морфологию — нужен для сведения словоформ в поиске.
 */
export function stemWord(word: string): string {
  const w = (word ?? '').trim().toLowerCase().replace(/ё/g, 'е'); // i18n-keep
  if (!w) return '';
  if (/^[a-z]+$/.test(w)) return stemEn(w);
  if (/^[а-я]+$/.test(w)) return stemRu(w);
  return w;
}

/* ------------------------------------------------------------------ */
/* Разбиение текста                                                    */
/* ------------------------------------------------------------------ */

/** Строки текста без markdown-разметки и содержимого код-фенсов. */
function contentLines(text: string): string[] {
  const lines = (text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const line = raw
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '')
      .replace(/^\s*\[[ xX]?\]\s+/, '')
      .trim();
    if (line) out.push(line);
  }
  return out;
}

/** Делит текст на предложения (русская и английская пунктуация, переносы строк). */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const line of contentLines(text)) {
    let start = 0;
    let i = 0;
    while (i < line.length) {
      const ch = line[i];
      if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
        let j = i;
        while (j < line.length && '.!?…'.includes(line[j])) j++;
        // Десятичная дробь вида 3.14 не является концом предложения.
        if (ch === '.' && /\d/.test(line[i - 1] ?? '') && /\d/.test(line[j] ?? '')) {
          i = j;
          continue;
        }
        let k = j;
        while (k < line.length && /\s/.test(line[k])) k++;
        const next = k < line.length ? line[k] : '';
        const boundary = !next || /[A-ZА-ЯЁ«"“„'(\d]/.test(next);
        if (boundary) {
          const frag = line.slice(start, j).trim().replace(/\s+/g, ' ');
          if (frag) out.push(frag);
          start = k;
        }
        i = j;
      } else {
        i += 1;
      }
    }
    const tail = line.slice(start).trim().replace(/\s+/g, ' ');
    if (tail) out.push(tail);
  }
  return out;
}

/** Обрезает строку до `max` символов с многоточием; `Infinity` — без ограничения. */
function truncateText(text: string, max: number): string {
  if (!Number.isFinite(max) || text.length <= max) return text;
  if (max <= 0) return '';
  if (max <= 1) return text.slice(0, max);
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/* ------------------------------------------------------------------ */
/* summarizeText: авто-резюме                                          */
/* ------------------------------------------------------------------ */

export interface SummarizeOptions {
  /** Максимальное число предложений в резюме (по умолчанию 3; минимум 1). */
  maxSentences?: number;
  /** Ограничение длины резюме в символах (неположительное значение игнорируется). */
  maxChars?: number;
  /** Сколько ключевых фраз вернуть (по умолчанию 5; 0 — не вычислять). */
  maxKeyPhrases?: number;
}

export interface SummaryResult {
  /** Итоговый текст резюме (предложения в исходном порядке). */
  summary: string;
  /** Выбранные предложения в исходном порядке. */
  sentences: string[];
  /** Ключевые слова и повторяющиеся фразы по убыванию весомости. */
  keyPhrases: string[];
}

/** Ключевые фразы: частотные слова + повторяющиеся биграммы значимых слов. */
function extractKeyPhrases(sentences: string[], limit: number): string[] {
  interface Uni {
    count: number;
    forms: Map<string, number>;
  }
  interface Bi {
    count: number;
    firstForm: string;
  }
  const unigrams = new Map<string, Uni>();
  const bigrams = new Map<string, Bi>();

  for (const sentence of sentences) {
    const content: Array<{ stem: string; form: string }> = [];
    for (const tok of tokenize(sentence)) {
      if (!isContentToken(tok)) continue;
      const st = stemWord(tok);
      if (!st) continue;
      const form = tok.toLowerCase();
      content.push({ stem: st, form });
      let agg = unigrams.get(st);
      if (!agg) {
        agg = { count: 0, forms: new Map() };
        unigrams.set(st, agg);
      }
      agg.count += 1;
      agg.forms.set(form, (agg.forms.get(form) ?? 0) + 1);
    }
    for (let i = 0; i + 1 < content.length; i += 1) {
      const a = content[i];
      const b = content[i + 1];
      const key = `${a.stem} ${b.stem}`;
      const phrase = `${a.form} ${b.form}`;
      const cur = bigrams.get(key);
      if (cur) cur.count += 1;
      else bigrams.set(key, { count: 1, firstForm: phrase });
    }
  }

  const candidates: Array<{ phrase: string; weight: number }> = [];
  for (const info of unigrams.values()) {
    let bestForm = '';
    let bestCount = -1;
    for (const [form, count] of info.forms) {
      if (count > bestCount) {
        bestForm = form;
        bestCount = count;
      }
    }
    if (bestForm) candidates.push({ phrase: bestForm, weight: info.count });
  }
  for (const info of bigrams.values()) {
    if (info.count >= 2) candidates.push({ phrase: info.firstForm, weight: info.count * 1.5 });
  }
  candidates.sort(
    (a, b) => b.weight - a.weight || a.phrase.localeCompare(b.phrase, 'ru'),
  );
  return candidates.slice(0, limit).map((c) => c.phrase);
}

/**
 * Авто-резюме текста по частотным предложениям.
 *
 * Предложения оцениваются суммой частот их значимых слов (с лёгким
 * стеммингом), делённой на корень из числа слов (первому предложению даётся
 * небольшой бонус как лид-абзацу); выбираются лучшие
 * `maxSentences`, затем они возвращаются в исходном порядке. Дополнительно
 * извлекаются ключевые слова/фразы (частые биграммы получают бонус).
 * Русский и английский текст обрабатываются одинаково (стоп-слова обоих языков).
 */
export function summarizeText(text: string, opts: SummarizeOptions = {}): SummaryResult {
  const src = typeof text === 'string' ? text : '';
  const sentences = splitSentences(src);
  if (sentences.length === 0) return { summary: '', sentences: [], keyPhrases: [] };

  const maxSentencesRaw = Math.floor(opts.maxSentences ?? 3);
  const maxSentences = Math.max(
    1,
    Number.isFinite(maxSentencesRaw) ? maxSentencesRaw : 3,
  );
  const maxKeyPhrasesRaw = Math.floor(opts.maxKeyPhrases ?? 5);
  const maxKeyPhrases = Math.max(
    0,
    Number.isFinite(maxKeyPhrasesRaw) ? maxKeyPhrasesRaw : 5,
  );
  const maxChars =
    typeof opts.maxChars === 'number' && Number.isFinite(opts.maxChars) && opts.maxChars > 0
      ? Math.floor(opts.maxChars)
      : Infinity;

  const termFreq = new Map<string, number>();
  for (const s of sentences) {
    for (const tok of tokenize(s)) {
      if (!isContentToken(tok)) continue;
      const st = stemWord(tok);
      if (!st) continue;
      termFreq.set(st, (termFreq.get(st) ?? 0) + 1);
    }
  }

  const keyPhrases = maxKeyPhrases > 0 ? extractKeyPhrases(sentences, maxKeyPhrases) : [];

  const scored = sentences.map((sentence, idx) => {
    const stems = tokenize(sentence)
      .filter(isContentToken)
      .map(stemWord)
      .filter(Boolean);
    if (stems.length === 0) return { idx, score: 0 };
    let sum = 0;
    for (const st of stems) sum += termFreq.get(st) ?? 0;
    // Небольшой бонус первому предложению как лид-абзацу текста.
    const leadBonus = idx === 0 ? 1.1 : 1;
    return { idx, score: (sum / Math.sqrt(stems.length)) * leadBonus };
  });
  const ranked = [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx);

  const limit = Math.min(maxSentences, sentences.length);
  const chosen: number[] = [];
  let totalLen = 0;
  for (const r of ranked) {
    if (chosen.length >= limit) break;
    const sLen = sentences[r.idx].length;
    if (maxChars !== Infinity) {
      const add = sLen + (chosen.length > 0 ? 1 : 0);
      if (chosen.length === 0) {
        if (sLen > maxChars) continue;
      } else if (totalLen + add > maxChars) {
        continue;
      }
      totalLen += add;
    }
    chosen.push(r.idx);
  }

  let summary: string;
  if (chosen.length === 0) {
    const best = ranked[0]?.idx ?? 0;
    chosen.push(best);
    summary = truncateText(sentences[best], maxChars);
  } else {
    chosen.sort((a, b) => a - b);
    summary = chosen.map((i) => sentences[i]).join(' ');
    if (summary.length > maxChars) summary = truncateText(summary, maxChars);
  }

  return {
    summary,
    sentences: chosen.map((i) => sentences[i]),
    keyPhrases,
  };
}

/* ------------------------------------------------------------------ */
/* Общие документы для similarPages и bm25Search                       */
/* ------------------------------------------------------------------ */

/** Упрощённый документ: страница целиком, фрагмент с текстом или просто строка. */
export interface LiteDoc {
  id?: string;
  title?: string;
  text?: string;
  tags?: string[];
  blocks?: Array<{ text?: string; type?: string }>;
}

/** Текст документа с весами: заголовок и теги весомее тела. */
function addTermFreq(tf: Map<string, number>, text: string, weight: number): void {
  if (!text) return;
  for (const tok of tokenize(text)) {
    if (!isContentToken(tok)) continue;
    const st = stemWord(tok);
    if (!st) continue;
    tf.set(st, (tf.get(st) ?? 0) + weight);
  }
}

/** Взвешенные частоты значимых термов документа. */
function docTermFreq(doc: LiteDoc | string): Map<string, number> {
  const tf = new Map<string, number>();
  if (typeof doc === 'string') {
    addTermFreq(tf, doc, 1);
    return tf;
  }
  if (!doc) return tf;
  const lite = doc as LiteDoc;
  addTermFreq(tf, lite.title ?? '', 2);
  if (Array.isArray(lite.tags)) {
    for (const tag of lite.tags) addTermFreq(tf, tag ?? '', 2);
  }
  if (typeof lite.text === 'string') addTermFreq(tf, lite.text, 1);
  if (Array.isArray(lite.blocks)) {
    for (const b of lite.blocks) {
      if (!b) continue;
      if (b.type === 'canvas' || b.type === 'db') continue;
      addTermFreq(tf, b.text ?? '', 1);
    }
  }
  return tf;
}

/** Подпись документа для детерминированной сортировки при равных оценках. */
function docLabel(doc: LiteDoc | string): string {
  if (typeof doc === 'string') return doc.slice(0, 40);
  return (doc.title ?? doc.id ?? '') as string;
}

/** Идентификатор документа для сортировки при равных оценках. */
function docId(doc: LiteDoc | string): string {
  if (typeof doc === 'string') return '';
  return (doc.id ?? '') as string;
}

/* ------------------------------------------------------------------ */
/* similarPages: TF-IDF / косинусная близость                          */
/* ------------------------------------------------------------------ */

export interface SimilarPageHit<T = Page> {
  /** Исходная страница/документ. */
  page: T;
  /** Косинусная близость TF-IDF, от 0 до 1. */
  score: number;
  /** Общие термы (стемы) по убыванию вклада. */
  terms: string[];
}

export interface SimilarPagesOptions {
  /** Максимум результатов (по умолчанию без ограничения). */
  limit?: number;
  /** Минимальная оценка (по умолчанию 0 — нулевые близости не входят). */
  minScore?: number;
  /** Сколько общих термов вернуть на страницу (по умолчанию 5). */
  maxTerms?: number;
}

/**
 * Похожие на запрос страницы по TF-IDF и косинусной близости.
 *
 * Принимает страницы (`Page`) или упрощённые документы `LiteDoc`/строки.
 * Заголовок и теги учитываются с весом 2, тело и блоки — с весом 1;
 * блоки `canvas` и `db` пропускаются. Возвращает только документы с
 * ненулевой близостью, отсортированные по убыванию оценки.
 */
export function similarPages<T extends LiteDoc | string>(
  query: string,
  pages: T[],
  opts: SimilarPagesOptions = {},
): Array<SimilarPageHit<T>> {
  const q = typeof query === 'string' ? query : '';
  const list = Array.isArray(pages)
    ? pages.filter((p): p is T => p !== null && p !== undefined)
    : [];
  if (!q.trim() || list.length === 0) return [];

  const qtf = new Map<string, number>();
  addTermFreq(qtf, q, 1);
  if (qtf.size === 0) return [];

  const docTfs = list.map((p) => docTermFreq(p));
  const df = new Map<string, number>();
  for (const tf of docTfs) {
    for (const term of tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const n = docTfs.length;
  const idf = (term: string): number => Math.log((n + 1) / ((df.get(term) ?? 0) + 1)) + 1;
  const vector = (tf: Map<string, number>): Map<string, number> => {
    const v = new Map<string, number>();
    for (const [term, count] of tf) v.set(term, (1 + Math.log(count)) * idf(term));
    return v;
  };

  const qv = vector(qtf);
  let qNorm = 0;
  for (const w of qv.values()) qNorm += w * w;
  qNorm = Math.sqrt(qNorm);
  if (qNorm === 0) return [];

  const minScore =
    typeof opts.minScore === 'number' && Number.isFinite(opts.minScore) ? opts.minScore : 0;
  const maxTerms =
    typeof opts.maxTerms === 'number' && Number.isFinite(opts.maxTerms)
      ? Math.max(0, Math.floor(opts.maxTerms))
      : 5;

  const hits: Array<SimilarPageHit<T>> = [];
  list.forEach((doc, index) => {
    const dv = vector(docTfs[index]);
    let dNorm = 0;
    for (const w of dv.values()) dNorm += w * w;
    dNorm = Math.sqrt(dNorm);
    if (dNorm === 0) return;

    let dot = 0;
    const shared: Array<{ term: string; weight: number }> = [];
    for (const [term, qw] of qv) {
      const dw = dv.get(term);
      if (dw === undefined) continue;
      const product = qw * dw;
      dot += product;
      shared.push({ term, weight: product });
    }
    if (dot <= 0) return;
    const score = Math.min(1, Math.max(0, dot / (qNorm * dNorm)));
    if (!(score > 0) || score < minScore) return;

    shared.sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term, 'ru'));
    hits.push({
      page: doc,
      score,
      terms: shared.slice(0, maxTerms).map((s) => s.term),
    });
  });

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      docLabel(a.page).localeCompare(docLabel(b.page), 'ru') ||
      docId(a.page).localeCompare(docId(b.page)),
  );
  if (typeof opts.limit === 'number' && Number.isFinite(opts.limit)) {
    return hits.slice(0, Math.max(0, Math.floor(opts.limit)));
  }
  return hits;
}

/* ------------------------------------------------------------------ */
/* bm25Search: BM25 по страницам и фрагментам                          */
/* ------------------------------------------------------------------ */

export interface Bm25Options {
  /** Насыщение частоты терма (по умолчанию 1.5). */
  k1?: number;
  /** Нормировка по длине документа, 0..1 (по умолчанию 0.75). */
  b?: number;
  /** Максимум результатов (по умолчанию без ограничения). */
  limit?: number;
}

export interface Bm25Hit<T = LiteDoc> {
  /** Исходный документ. */
  doc: T;
  /** Индекс документа во входном массиве. */
  index: number;
  /** Оценка BM25 (больше — релевантнее). */
  score: number;
  /** Уникальные термы запроса (стемы), найденные в документе. */
  matchedTerms: string[];
}

/** Токены документа для поиска: без стоп-слов, со стеммингом. */
function docSearchTokens(doc: LiteDoc | string): string[] {
  const out: string[] = [];
  const add = (text: string): void => {
    for (const tok of tokenize(text)) {
      if (isStopWord(tok)) continue;
      const st = stemWord(tok);
      if (st) out.push(st);
    }
  };
  if (typeof doc === 'string') {
    add(doc);
    return out;
  }
  if (!doc) return out;
  const lite = doc as LiteDoc;
  add(lite.title ?? '');
  if (Array.isArray(lite.tags)) {
    for (const tag of lite.tags) add(tag ?? '');
  }
  if (typeof lite.text === 'string') add(lite.text);
  if (Array.isArray(lite.blocks)) {
    for (const b of lite.blocks) {
      if (!b) continue;
      if (b.type === 'canvas' || b.type === 'db') continue;
      add(b.text ?? '');
    }
  }
  return out;
}

/**
 * BM25-поиск по страницам, фрагментам или строкам.
 *
 * Строит инвертированный индекс по токенам (Unicode, без стоп-слов,
 * лёгкий стемминг RU/EN) и ранжирует документы по формуле BM25 (Okapi).
 * Запрос из одних стоп-слов или пустой запрос → пустой список.
 * При равных оценках порядок сохраняется по исходному индексу.
 */
export function bm25Search<T extends LiteDoc | string>(
  query: string,
  docs: T[],
  opts: Bm25Options = {},
): Array<Bm25Hit<T>> {
  const q = typeof query === 'string' ? query : '';
  const list = Array.isArray(docs)
    ? docs.filter((d): d is T => d !== null && d !== undefined)
    : [];
  if (!q.trim() || list.length === 0) return [];

  const qTokens: string[] = [];
  for (const tok of tokenize(q)) {
    if (isStopWord(tok)) continue;
    const st = stemWord(tok);
    if (st) qTokens.push(st);
  }
  if (qTokens.length === 0) return [];

  const qtf = new Map<string, number>();
  for (const t of qTokens) qtf.set(t, (qtf.get(t) ?? 0) + 1);

  const n = list.length;
  const k1 =
    typeof opts.k1 === 'number' && Number.isFinite(opts.k1) && opts.k1 >= 0 ? opts.k1 : 1.5;
  const bRaw = typeof opts.b === 'number' && Number.isFinite(opts.b) ? opts.b : 0.75;
  const bParam = Math.min(1, Math.max(0, bRaw));

  const docMaps: Array<Map<string, number>> = [];
  const docLens: number[] = [];
  const df = new Map<string, number>();
  let totalLen = 0;
  for (const doc of list) {
    const toks = docSearchTokens(doc);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    docMaps.push(tf);
    docLens.push(toks.length);
    totalLen += toks.length;
    for (const term of tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const avgdl = totalLen > 0 ? totalLen / n : 1;

  const hits: Array<Bm25Hit<T>> = [];
  list.forEach((doc, index) => {
    const tfMap = docMaps[index];
    const dl = docLens[index];
    if (dl === 0) return;
    let score = 0;
    const matched: string[] = [];
    for (const [term, qCount] of qtf) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      matched.push(term);
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (n - docFreq + 0.5) / (docFreq + 0.5));
      const denom = tf + k1 * (1 - bParam + bParam * (dl / avgdl));
      score += (qCount * idf * (tf * (k1 + 1))) / denom;
    }
    if (score <= 0 || matched.length === 0) return;
    matched.sort((a, b) => a.localeCompare(b, 'ru'));
    hits.push({ doc, index, score, matchedTerms: matched });
  });

  hits.sort((a, b) => b.score - a.score || a.index - b.index);
  if (typeof opts.limit === 'number' && Number.isFinite(opts.limit)) {
    return hits.slice(0, Math.max(0, Math.floor(opts.limit)));
  }
  return hits;
}

/* ------------------------------------------------------------------ */
/* suggestTags: подсказки тегов по ключевым словам                     */
/* ------------------------------------------------------------------ */

export interface TagSuggestion {
  /** Предлагаемый тег (для существующего — его каноническое написание). */
  tag: string;
  /** Оценка: частота с бонусом для уже существующих тегов. */
  score: number;
  /** Сколько раз слово (слова) встретились в тексте. */
  count: number;
  /** Тег уже есть в списке существующих (совпадение с точностью до регистра/ё). */
  existing: boolean;
}

export interface SuggestTagsOptions {
  /** Максимум подсказок (по умолчанию 8). */
  limit?: number;
  /** Минимальная частота слова (по умолчанию 1). */
  minCount?: number;
  /** Минимальная длина нового тега в символах (по умолчанию 3). */
  minLength?: number;
}

/** Очистка тега: без ведущих #, лишних пробелов. */
function normalizeTagText(raw: string): string {
  return (raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Подсказки тегов по тексту.
 *
 * Считает частоты значимых слов (со стеммингом). Если слово или все слова
 * тега из `existingTags` встречаются в тексте, предлагается существующий тег
 * в его каноническом написании с бонусом к оценке; остальные частотные слова
 * предлагаются как новые теги. Результат отсортирован по оценке (затем
 * существующие, затем по алфавиту) и ограничен `limit`.
 */
export function suggestTags(
  text: string,
  existingTags: string[] = [],
  opts: SuggestTagsOptions = {},
): TagSuggestion[] {
  const src = typeof text === 'string' ? text : '';
  const tokens = tokenize(src);
  if (tokens.length === 0) return [];

  const limitRaw = Math.floor(opts.limit ?? 8);
  const limit = Math.max(0, Number.isFinite(limitRaw) ? limitRaw : 8);
  const minCountRaw = Math.floor(opts.minCount ?? 1);
  const minCount = Math.max(1, Number.isFinite(minCountRaw) ? minCountRaw : 1);
  const minLengthRaw = Math.floor(opts.minLength ?? 3);
  const minLength = Math.max(1, Number.isFinite(minLengthRaw) ? minLengthRaw : 3);

  interface Agg {
    count: number;
    forms: Map<string, number>;
  }
  const unigrams = new Map<string, Agg>();
  for (const tok of tokens) {
    if (!isContentToken(tok)) continue;
    const st = stemWord(tok);
    if (!st) continue;
    const form = tok.toLowerCase();
    let agg = unigrams.get(st);
    if (!agg) {
      agg = { count: 0, forms: new Map() };
      unigrams.set(st, agg);
    }
    agg.count += 1;
    agg.forms.set(form, (agg.forms.get(form) ?? 0) + 1);
  }

  const lowerText = src.toLowerCase().replace(/ё/g, 'е'); // i18n-keep
  const suggestions = new Map<string, TagSuggestion>();
  const coveredStems = new Set<string>();
  const existingList = Array.isArray(existingTags) ? existingTags : [];
  const seenExisting = new Set<string>();

  for (const rawTag of existingList) {
    const tag = normalizeTagText(rawTag);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seenExisting.has(key)) continue;
    seenExisting.add(key);

    const tagStems: string[] = [];
    for (const tok of tokenize(tag)) {
      if (isStopWord(tok)) continue;
      const st = stemWord(tok);
      if (st) tagStems.push(st);
    }
    if (tagStems.length === 0) continue;

    const allPresent = tagStems.every((st) => (unigrams.get(st)?.count ?? 0) > 0);
    const phrase = tag.toLowerCase().replace(/ё/g, 'е'); // i18n-keep
    const substring = phrase.length >= 2 && lowerText.includes(phrase);
    if (!allPresent && !substring) continue;

    let count = 0;
    for (const st of tagStems) count += unigrams.get(st)?.count ?? 0;
    if (count === 0) count = 1;
    if (count < minCount) continue;

    const score = count * 1.5 + 1;
    const prev = suggestions.get(key);
    if (!prev || score > prev.score) {
      suggestions.set(key, { tag, score, count, existing: true });
    }
    for (const st of tagStems) coveredStems.add(st);
  }

  const entries = [...unigrams.entries()].sort(
    (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], 'ru'),
  );
  for (const [stem, agg] of entries) {
    if (coveredStems.has(stem)) continue;
    if (agg.count < minCount) continue;
    let bestForm = '';
    let bestCount = -1;
    for (const [form, count] of agg.forms) {
      if (count > bestCount) {
        bestForm = form;
        bestCount = count;
      }
    }
    if (!bestForm || bestForm.length < minLength) continue;
    const key = bestForm.toLowerCase();
    if (suggestions.has(key)) continue;
    suggestions.set(key, { tag: bestForm, score: agg.count, count: agg.count, existing: false });
  }

  const out = [...suggestions.values()];
  out.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.existing) - Number(a.existing) ||
      a.tag.localeCompare(b.tag, 'ru'),
  );
  return out.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Списки: outlineToMermaid и listToChecklist                          */
/* ------------------------------------------------------------------ */

/** Предел числа элементов списка (защита от гигантского вывода). */
const MAX_LIST_ITEMS = 200;

interface ListLine {
  indent: number;
  text: string;
  checked?: boolean;
}

/** Разбирает маркированный/нумерованный список (с отступами и чекбоксами). */
function parseListLines(text: string): ListLine[] {
  if (typeof text !== 'string' || !text) return [];
  const out: ListLine[] = [];
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  for (const raw of lines) {
    if (!raw.trim()) continue;
    let indentStr = '';
    let body = '';
    let checked: boolean | undefined;

    const bullet = /^([ \t]*)(?:[-*+•]|\d+[.)])\s+(.*)$/.exec(raw);
    if (bullet) {
      indentStr = bullet[1];
      body = bullet[2].trim();
    } else {
      const chk = /^([ \t]*)\[([ xX]?)\]\s+(.*)$/.exec(raw);
      if (!chk) continue;
      indentStr = chk[1];
      checked = chk[2].toLowerCase() === 'x';
      body = chk[3].trim();
    }
    if (!body) continue;

    if (checked === undefined) {
      const box = /^\[([ xX]?)\]\s*(.*)$/.exec(body);
      if (box) {
        checked = box[1].toLowerCase() === 'x';
        body = box[2].trim();
      }
    }
    if (!body) continue;

    const indent = indentStr.replace(/\t/g, '    ').length;
    out.push({ indent, text: body, checked });
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out;
}

export type OutlineDirection = 'TD' | 'LR' | 'RL' | 'BT';

export interface OutlineMermaidOptions {
  /** Направление flowchart (по умолчанию 'TD'). */
  dir?: OutlineDirection;
}

/** Экранирует подпись узла Mermaid: кавычки, угловые скобки, скобки, & и |. */
function escapeMermaidLabel(text: string): string {
  return text
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\[/g, '&#91;')
    .replace(/\]/g, '&#93;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
    .replace(/\|/g, '&#124;');
}

/**
 * Преобразует маркированный/нумерованный список в Mermaid flowchart.
 *
 * Вложенность определяется отступом (табуляция = 4 пробела): элемент
 * становится дочерним к ближайшему предыдущему элементу с меньшим отступом.
 * Идентификаторы узлов — `n1`, `n2`, … (всегда валидные), подписи
 * экранируются. Строки, не являющиеся пунктами списка, игнорируются.
 * Возвращает пустую строку, если пунктов нет.
 */
export function outlineToMermaid(text: string, opts: OutlineMermaidOptions = {}): string {
  const items = parseListLines(text);
  if (items.length === 0) return '';
  const dir: OutlineDirection =
    opts.dir === 'TD' || opts.dir === 'LR' || opts.dir === 'RL' || opts.dir === 'BT'
      ? opts.dir
      : 'TD';

  const lines: string[] = [`flowchart ${dir}`];
  const stack: Array<{ indent: number; id: string }> = [];

  items.forEach((item, i) => {
    const id = `n${i + 1}`;
    lines.push(`  ${id}["${escapeMermaidLabel(item.text)}"]`);
    while (stack.length > 0 && stack[stack.length - 1].indent >= item.indent) stack.pop();
    if (stack.length > 0) lines.push(`  ${stack[stack.length - 1].id} --> ${id}`);
    stack.push({ indent: item.indent, id });
  });

  return lines.join('\n');
}

/**
 * Преобразует список в todo-блоки (`type: 'todo'`).
 *
 * Поддерживаются маркеры `-`, `*`, `+`, `•`, нумерация `1.`/`1)` и чекбоксы
 * `[ ]`/`[x]` (в том числе без маркера). Вложенность по отступам становится
 * `indent` (0 — корень, свойство не задаётся). Текст пункта сохраняется как
 * есть (включая метаданные `@дата`/`!приоритет`); пустые пункты пропускаются.
 */
export function listToChecklist(text: string): Block[] {
  const items = parseListLines(text);
  if (items.length === 0) return [];
  const blocks: Block[] = [];
  const stack: Array<{ indent: number }> = [];
  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1].indent >= item.indent) stack.pop();
    const level = stack.length;
    const block = createBlock('todo', item.text);
    block.checked = Boolean(item.checked);
    if (level > 0) block.indent = level;
    blocks.push(block);
    stack.push({ indent: item.indent });
  }
  return blocks;
}

/* ------------------------------------------------------------------ */
/* parseTodoMeta: даты и приоритеты в todo                             */
/* ------------------------------------------------------------------ */

/** Нормализованный приоритет задачи. */
export type TodoPriority = 'high' | 'med' | 'low';

export interface TodoMeta {
  /** Текст без метаданных (пробелы нормализованы). */
  text: string;
  /** Все валидные даты `@YYYY-MM-DD` в порядке появления. */
  dates: string[];
  /** Первая дата — срок задачи (если есть). */
  due?: string;
  /** Приоритет (если указан; при нескольких выбирается старший). */
  priority?: TodoPriority;
}

const PRIORITY_ALIASES: Record<string, TodoPriority> = {
  high: 'high',
  hi: 'high',
  важно: 'high',
  важное: 'high',
  важная: 'high',
  важный: 'high',
  срочно: 'high',
  высокий: 'high',
  высокая: 'high',
  высокое: 'high',
  med: 'med',
  medium: 'med',
  средне: 'med',
  средний: 'med',
  средняя: 'med',
  среднее: 'med',
  обычно: 'med',
  low: 'low',
  низко: 'low',
  низкий: 'low',
  низкая: 'low',
  низкое: 'low',
};

const PRIORITY_RANK: Record<TodoPriority, number> = { high: 0, med: 1, low: 2 };

/** Проверяет, что год/месяц/день образуют реальную календарную дату. */
function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

/** Строка вида `YYYY-MM-DD` является валидной календарной датой. */
export function isValidIsoDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return false;
  return isValidYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

/**
 * Извлекает из текста задачи метаданные и возвращает очищенный текст.
 *
 * - Даты: `@YYYY-MM-DD` (невалидные даты вроде `@2027-02-30` не извлекаются
 *   и остаются в тексте).
 * - Приоритеты: `!high`, `!med`, `!low`, а также русские `!важно`, `!срочно`
 *   (high), `!средне` (med), `!низко` (low); регистр не важен. Если указано
 *   несколько приоритетов, берётся старший (high > med > low).
 * - Неизвестные `!слово` остаются в тексте.
 */
export function parseTodoMeta(text: string): TodoMeta {
  if (typeof text !== 'string' || !text.trim()) return { text: '', dates: [] };
  let cleaned = text;
  const dates: string[] = [];

  cleaned = cleaned.replace(
    /(^|[\s(])@(\d{4})-(\d{2})-(\d{2})(?=$|[\s.,;:!?)])/g,
    (whole: string, prefix: string, y: string, m: string, d: string) => {
      if (!isValidYmd(Number(y), Number(m), Number(d))) return whole;
      dates.push(`${y}-${m}-${d}`);
      return prefix;
    },
  );

  let priority: TodoPriority | undefined;
  let bestRank = Number.POSITIVE_INFINITY;
  cleaned = cleaned.replace(
    /(^|[\s(])!([\p{L}]+)(?=$|[\s.,;:!?)])/gu,
    (whole: string, prefix: string, word: string) => {
      const p = PRIORITY_ALIASES[word.toLowerCase()];
      if (!p) return whole;
      const rank = PRIORITY_RANK[p];
      if (rank < bestRank) {
        bestRank = rank;
        priority = p;
      }
      return prefix;
    },
  );

  cleaned = cleaned
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:?)])/g, '$1')
    .trim();

  const result: TodoMeta = { text: cleaned, dates };
  if (dates.length > 0) result.due = dates[0];
  if (priority) result.priority = priority;
  return result;
}

/* ------------------------------------------------------------------ */
/* daySummary: сводка задач на дату                                    */
/* ------------------------------------------------------------------ */

export interface DayTask {
  pageId: string;
  pageTitle: string;
  blockId: string;
  /** Текст задачи без метаданных. */
  text: string;
  checked: boolean;
  /** Срок задачи `YYYY-MM-DD`. */
  due: string;
  priority?: TodoPriority;
  /** Задача не выполнена и её срок раньше выбранной даты. */
  overdue: boolean;
}

export interface DaySummary {
  /** Выбранная дата `YYYY-MM-DD`. */
  date: string;
  /** Невыполненные задачи со сроком на выбранную дату. */
  open: DayTask[];
  /** Невыполненные задачи со сроком раньше выбранной даты. */
  overdue: DayTask[];
  /** Выполненные задачи со сроком на выбранную дату. */
  done: DayTask[];
  counts: { open: number; overdue: number; done: number };
}

/** Порядок задач: приоритет (высокий раньше), срок, страница, текст. */
function compareDayTasks(a: DayTask, b: DayTask): number {
  const pa = a.priority ? PRIORITY_RANK[a.priority] : 3;
  const pb = b.priority ? PRIORITY_RANK[b.priority] : 3;
  if (pa !== pb) return pa - pb;
  if (a.due !== b.due) return a.due < b.due ? -1 : 1;
  return (
    a.pageTitle.localeCompare(b.pageTitle, 'ru') ||
    a.text.localeCompare(b.text, 'ru') ||
    a.blockId.localeCompare(b.blockId)
  );
}

/**
 * Сводка дня по todo-блокам страниц.
 *
 * Учитываются только todo-блоки с датой `@YYYY-MM-DD` в тексте:
 * - `open` — невыполненные со сроком ровно на дату;
 * - `overdue` — невыполненные со сроком раньше даты;
 * - `done` — выполненные со сроком на дату.
 * Задачи без даты, с будущим сроком и выполненные с другим сроком не входят.
 * При некорректной дате возвращается пустая сводка.
 */
export function daySummary(pages: Page[], date: string): DaySummary {
  const day = typeof date === 'string' ? date.trim() : '';
  const result: DaySummary = {
    date: day,
    open: [],
    overdue: [],
    done: [],
    counts: { open: 0, overdue: 0, done: 0 },
  };
  if (!isValidIsoDate(day)) return result;
  const list = Array.isArray(pages) ? pages : [];

  for (const page of list) {
    if (!page) continue;
    for (const b of page.blocks ?? []) {
      if (!b || b.type !== 'todo') continue;
      const meta = parseTodoMeta(b.text ?? '');
      if (!meta.due || !meta.text) continue;

      const task: DayTask = {
        pageId: page.id ?? '',
        pageTitle: page.title ?? '',
        blockId: b.id ?? '',
        text: meta.text,
        checked: Boolean(b.checked),
        due: meta.due,
        overdue: false,
      };
      if (meta.priority) task.priority = meta.priority;

      if (task.checked) {
        if (task.due === day) result.done.push(task);
      } else if (task.due === day) {
        result.open.push(task);
      } else if (task.due < day) {
        task.overdue = true;
        result.overdue.push(task);
      }
    }
  }

  result.open.sort(compareDayTasks);
  result.overdue.sort(compareDayTasks);
  result.done.sort(compareDayTasks);
  result.counts = {
    open: result.open.length,
    overdue: result.overdue.length,
    done: result.done.length,
  };
  return result;
}

/* ------------------------------------------------------------------ */
/* detectTextStats: статистика и читаемость                            */
/* ------------------------------------------------------------------ */

export interface TextStats {
  /** Число символов, включая пробелы. */
  chars: number;
  /** Число символов без пробелов. */
  charsNoSpaces: number;
  /** Число слов (Unicode, дефис/апостроф внутри слова). */
  words: number;
  /** Число уникальных словоформ без учёта регистра. */
  uniqueWords: number;
  /** Число предложений. */
  sentences: number;
  /** Средняя длина слова в символах. */
  avgWordLength: number;
  /** Средняя длина предложения в словах. */
  avgSentenceLength: number;
  /** Время чтения в секундах (200 слов/мин). */
  readingSeconds: number;
  /** Время чтения в минутах (округлено до 0.1; минимум 0.1 для непустого текста). */
  readingMinutes: number;
  /** Простая оценка читаемости 0..100 (адаптированный индекс Флеша; больше — легче). */
  readability: number;
  /** Словесная метка читаемости: «легко» / «средне» / «сложно» / «очень сложно» / «—». */
  readabilityLabel: string;
}

const READ_WORDS_PER_MINUTE = 200;

function roundTo(value: number, digits: number): number {
  const k = Math.pow(10, digits);
  return Math.round(value * k) / k;
}

/** Число слогов по гласным (русские и английские); минимум 1. */
function countSyllables(word: string): number {
  const m = (word ?? '').toLowerCase().match(/[аеёиоуыэюяaeiouy]/g);
  return m ? Math.max(1, m.length) : 1;
}

/**
 * Статистика текста: символы, слова, предложения, время чтения и
 * приблизительная читаемость (индекс Флеша: для кириллицы — коэффициенты
 * Оборневой, для латиницы — классические). Пустой текст → нули и «—».
 */
export function detectTextStats(text: string): TextStats {
  const src = typeof text === 'string' ? text : '';
  const chars = src.length;
  const charsNoSpaces = src.replace(/\s/gu, '').length;
  const words = src.match(STAT_WORD_RE) ?? [];
  const wordCount = words.length;
  const uniqueWords = new Set(words.map((w) => w.toLowerCase())).size;
  const sentenceCount = splitSentences(src).length;

  const avgWordLength =
    wordCount > 0
      ? roundTo(words.reduce((sum, w) => sum + w.length, 0) / wordCount, 2)
      : 0;
  const avgSentenceLength =
    sentenceCount > 0 ? roundTo(wordCount / sentenceCount, 2) : 0;

  const readingSeconds =
    wordCount > 0 ? Math.ceil((wordCount / READ_WORDS_PER_MINUTE) * 60) : 0;
  const readingMinutes =
    wordCount > 0
      ? Math.max(0.1, roundTo(wordCount / READ_WORDS_PER_MINUTE, 1))
      : 0;

  let readability = 0;
  let readabilityLabel = '—';
  if (wordCount > 0 && sentenceCount > 0) {
    let syllables = 0;
    for (const w of words) syllables += countSyllables(w);
    const asl = wordCount / sentenceCount;
    const asw = syllables / wordCount;
    const cyr = (src.match(/[а-яё]/gi) ?? []).length;
    const lat = (src.match(/[a-z]/gi) ?? []).length;
    const raw =
      lat > cyr
        ? 206.835 - 1.015 * asl - 84.6 * asw
        : 206.835 - 1.3 * asl - 60.1 * asw;
    readability = roundTo(Math.min(100, Math.max(0, raw)), 1);
    readabilityLabel =
      readability >= 80
        ? tr('легко')
        : readability >= 60
          ? tr('средне')
          : readability >= 40
            ? tr('сложно')
            : tr('очень сложно');
  }

  return {
    chars,
    charsNoSpaces,
    words: wordCount,
    uniqueWords,
    sentences: sentenceCount,
    avgWordLength,
    avgSentenceLength,
    readingSeconds,
    readingMinutes,
    readability,
    readabilityLabel,
  };
}

/* ------------------------------------------------------------------ */
/* Таблицы: CSV/TSV → markdown                                         */
/* ------------------------------------------------------------------ */

export type TableAlign = '' | 'left' | 'center' | 'right';

export interface MarkdownTableOptions {
  /** Выравнивание колонок (недостающие — по умолчанию). */
  align?: TableAlign[];
}

export interface ParseDelimitedOptions {
  /** Разделитель (например '\t', ';', ','); без него определяется автоматически. */
  delimiter?: string;
}

export interface CsvToMarkdownOptions extends ParseDelimitedOptions, MarkdownTableOptions {}

/** Определяет разделитель по первой непустой строке (вне кавычек). */
function detectDelimiter(text: string): string {
  const firstLine =
    text
      .split(/\r\n|\r|\n/)
      .find((line) => line.trim() !== '') ?? '';
  const unquoted = firstLine.replace(/"(?:[^"]|"")*"/g, '');
  let best = ',';
  let bestCount = 0;
  for (const d of ['\t', ';', ',']) {
    const count = unquoted.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Разбирает CSV/TSV (RFC 4180-совместимо): кавычки, удвоенные кавычки
 * внутри полей, переводы строк внутри кавычек, CRLF/LF/CR, BOM.
 * Разделитель определяется автоматически (`\t`, `;`, `,`) или задаётся явно.
 * Полностью пустые строки пропускаются; хвостовой перевод строки не создаёт строку.
 */
export function parseDelimited(text: string, opts: ParseDelimitedOptions = {}): string[][] {
  if (typeof text !== 'string') return [];
  const src = text.replace(/^\uFEFF/, '');
  if (!src.trim()) return [];
  const delimiter =
    typeof opts.delimiter === 'string' && opts.delimiter.length > 0
      ? opts.delimiter
      : detectDelimiter(src);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const pushField = (): void => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };
  const pushRow = (): void => {
    pushField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted && field === '') {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      continue;
    }
    if (ch === '\r') {
      if (src[i + 1] === '\n') i += 1;
      pushRow();
      continue;
    }
    if (ch === '\n') {
      pushRow();
      continue;
    }
    field += ch;
    fieldStarted = true;
  }
  if (field !== '' || row.length > 0 || fieldStarted) pushRow();
  return rows;
}

/**
 * Строит markdown-таблицу из строк. Первая строка — заголовок.
 * Ячейки экранируются (`|` → `\|`, переводы строк → `<br>`), короткие
 * строки дополняются пустыми ячейками. Пустой ввод или все пустые ячейки → ''.
 */
export function toMarkdownTable(
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
  opts: MarkdownTableOptions = {},
): string {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  const normalized = rows.map((r) =>
    Array.isArray(r)
      ? r.map((c) => (c === null || c === undefined ? '' : String(c)))
      : [],
  );
  const cols = normalized.reduce((max, r) => Math.max(max, r.length), 0);
  if (cols === 0) return '';
  const escCell = (cell: string): string =>
    cell.replace(/\r\n?|\n/g, '<br>').replace(/\|/g, '\\|').trim();
  const cells = normalized.map((r) => {
    const out: string[] = [];
    for (let i = 0; i < cols; i += 1) out.push(escCell(r[i] ?? ''));
    return out;
  });
  if (cells.every((r) => r.every((c) => c === ''))) return '';

  const align = Array.isArray(opts.align) ? opts.align : [];
  const sep: string[] = [];
  for (let i = 0; i < cols; i += 1) {
    switch (align[i]) {
      case 'left':
        sep.push(':---');
        break;
      case 'center':
        sep.push(':---:');
        break;
      case 'right':
        sep.push('---:');
        break;
      default:
        sep.push('---');
    }
  }
  const line = (r: string[]): string => `| ${r.join(' | ')} |`;
  return [line(cells[0]), `| ${sep.join(' | ')} |`, ...cells.slice(1).map(line)].join('\n');
}

/** CSV/TSV-текст → markdown-таблица (разбор + экранирование). */
export function csvToMarkdownTable(text: string, opts: CsvToMarkdownOptions = {}): string {
  const rows = parseDelimited(text, opts);
  if (rows.length === 0) return '';
  return toMarkdownTable(rows, opts);
}
