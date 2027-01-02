import { tr } from './i18n';
/**
 * P2-05: презентация из страницы.
 *
 * Чистые функции без DOM и внешних библиотек:
 * - `splitSlides` режет страницу на слайды по заголовкам h1/h2 (или разделителям);
 * - `buildDeck` добавляет титульный слайд, выносит заметки спикера и считает статистику;
 * - `slideToHtml` / `deckToHtml` собирают автономный HTML для просмотра и печати;
 * - `nextSlide` / `prevSlide` / `goToSlide` — навигация по колоде.
 *
 * Заметки спикера — блок `callout`, у которого подпись `notes`/`заметки`
 * либо текст начинается с `Заметки:` / `Notes:`. Такие блоки не попадают
 * в содержимое слайда, а выносятся в поле `notes`.
 */

import { escapeHtml, renderInline } from './render';
import type { Block, Page } from './types';

/** Один слайд колоды. */
export interface Slide {
  /** Порядковый номер слайда, с 0. */
  index: number;
  /** Заголовок слайда (для титульного — название страницы). */
  title: string;
  /** Содержимое слайда без заголовка и без заметок спикера. */
  blocks: Block[];
  /** Заметки спикера (текст без префикса). */
  notes: string;
  /** true только у титульного слайда. */
  isTitle?: boolean;
  /** Подзаголовок титульного слайда (теги страницы). */
  subtitle?: string;
}

/** Как резать страницу на слайды. */
export type SlideSplitMode = 'heading' | 'divider' | 'both';

export interface PresentationOptions {
  /** Добавлять титульный слайд (по умолчанию true). */
  includeTitle?: boolean;
  /** Источник разрезов: заголовки, разделитель или оба (по умолчанию 'both'). */
  splitBy?: SlideSplitMode;
  /** Уровни заголовков-разрезов (по умолчанию [1, 2]). */
  headingLevels?: number[];
  /** Имя автора для титульного слайда (необязательно). */
  author?: string;
}

export interface PresentationStats {
  /** Число слайдов. */
  slides: number;
  /** Число содержательных блоков (без заметок). */
  blocks: number;
  /** Число слов в заголовках, содержимом и заметках. */
  words: number;
  /** Число символов. */
  chars: number;
  /** Число слайдов с заметками спикера. */
  slidesWithNotes: number;
  /** Оценка длительности доклада в минутах (130 слов/мин). */
  estimatedMinutes: number;
}

export interface Deck {
  title: string;
  slides: Slide[];
  stats: PresentationStats;
}

const NOTES_CAPTION_RE = /^(notes|заметки)$/i;
const NOTES_PREFIX_RE = /^(?:заметки|notes)\s*:\s*/i;
const DEFAULT_LEVELS = [1, 2];
const WORDS_PER_MINUTE = 130;

function normalizeLevels(levels?: number[]): number[] {
  if (!Array.isArray(levels) || levels.length === 0) return [...DEFAULT_LEVELS];
  const clean = levels.filter((n) => Number.isInteger(n) && n >= 1 && n <= 3);
  return clean.length ? clean : [...DEFAULT_LEVELS];
}

/** Является ли блок заметками спикера. */
export function isSpeakerNotesBlock(block: Block): boolean {
  if (block.type !== 'callout') return false;
  if (block.caption !== undefined && NOTES_CAPTION_RE.test(block.caption.trim())) return true;
  return NOTES_PREFIX_RE.test((block.text ?? '').trim());
}

function noteText(block: Block): string {
  const text = (block.text ?? '').trim();
  if (block.caption !== undefined && NOTES_CAPTION_RE.test(block.caption.trim())) {
    return text.replace(NOTES_PREFIX_RE, '').trim();
  }
  return text.replace(NOTES_PREFIX_RE, '').trim();
}

/** Разделяет блоки слайда на содержимое и заметки спикера. */
export function splitSpeakerNotes(blocks: Block[]): { content: Block[]; notes: string } {
  const content: Block[] = [];
  const notes: string[] = [];
  for (const b of blocks ?? []) {
    if (isSpeakerNotesBlock(b)) {
      const t = noteText(b);
      if (t) notes.push(t);
    } else {
      content.push(b);
    }
  }
  return { content, notes: notes.join('\n') };
}

function headingLevel(block: Block): number {
  const m = /^h([1-3])$/.exec(block.type);
  return m ? Number(m[1]) : 0;
}

function slideTitle(block: Block): string {
  return (block.text ?? '').trim();
}

function makeSlide(
  index: number,
  title: string,
  blocks: Block[],
  extra: { isTitle?: boolean; subtitle?: string } = {},
): Slide {
  const { content, notes } = splitSpeakerNotes(blocks);
  return {
    index,
    title,
    blocks: content,
    notes,
    ...(extra.isTitle ? { isTitle: true } : {}),
    ...(extra.subtitle ? { subtitle: extra.subtitle } : {}),
  };
}

/**
 * Режет страницу на слайды.
 * Первый слайд — титульный (если `includeTitle !== false`).
 * Заголовки указанных уровней становятся заголовками новых слайдов
 * (сам блок-заголовок в содержимое не входит). Разделитель `divider`
 * (и `pagebreak`) закрывает текущий слайд.
 */
export function splitSlides(page: Page, opts: PresentationOptions = {}): Slide[] {
  const includeTitle = opts.includeTitle !== false;
  const splitBy = opts.splitBy ?? 'both';
  const levels = normalizeLevels(opts.headingLevels);
  const byHeading = splitBy === 'heading' || splitBy === 'both';
  const byDivider = splitBy === 'divider' || splitBy === 'both';

  const pageTitle = (page.title ?? '').trim() || tr("Без названия");
  const slides: Slide[] = [];

  if (includeTitle) {
    const subtitle = (page.tags ?? []).filter(Boolean).join(' · ');
    const author = (opts.author ?? '').trim();
    const fullSubtitle = [subtitle, author].filter(Boolean).join(' · ');
    slides.push(makeSlide(slides.length, pageTitle, [], { isTitle: true, subtitle: fullSubtitle }));
  }

  let current: { title: string; blocks: Block[]; started: boolean } | null = null;

  const flush = (): void => {
    if (!current) return;
    if (!current.started && current.blocks.length === 0) {
      current = null;
      return;
    }
    const index = slides.length;
    const title = current.title || (slides.length === 0 ? pageTitle : tr("Слайд {0}", index + 1));
    slides.push(makeSlide(index, title, current.blocks));
    current = null;
  };

  const ensure = (): { title: string; blocks: Block[]; started: boolean } => {
    if (!current) current = { title: '', blocks: [], started: false };
    return current;
  };

  for (const block of page.blocks ?? []) {
    const lvl = headingLevel(block);
    if (byHeading && lvl > 0 && levels.includes(lvl)) {
      flush();
      const title = slideTitle(block);
      current = { title: title || '', blocks: [], started: true };
      continue;
    }
    if (byDivider && (block.type === 'divider' || block.type === 'pagebreak')) {
      flush();
      continue;
    }
    if (block.type === 'children' || block.type === 'tags') continue;
    const cur = ensure();
    cur.blocks.push(block);
    cur.started = true;
  }
  flush();

  // Если слайдов нет (например, титульный выключен и страница пуста) —
  // добавляем хотя бы один слайд с заголовком страницы.
  if (slides.length === 0) {
    slides.push(makeSlide(0, pageTitle, []));
  }

  // Перенумеровываем после всех разрезов.
  return slides.map((s, i) => ({ ...s, index: i }));
}

function countWords(text: string): number {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/** Статистика по слайдам (для читаемости принимает и колоду, и массив слайдов). */
export function deckStats(deckOrSlides: Deck | Slide[]): PresentationStats {
  const slides = Array.isArray(deckOrSlides) ? deckOrSlides : deckOrSlides.slides;
  let blocks = 0;
  let words = 0;
  let chars = 0;
  let slidesWithNotes = 0;

  for (const slide of slides ?? []) {
    words += countWords(slide.title);
    chars += slide.title.length;
    if (slide.notes && slide.notes.trim()) {
      slidesWithNotes += 1;
      words += countWords(slide.notes);
      chars += slide.notes.length;
    }
    for (const b of slide.blocks ?? []) {
      blocks += 1;
      const text = b.text ?? '';
      words += countWords(text);
      chars += text.length;
      if (b.caption) {
        words += countWords(b.caption);
        chars += b.caption.length;
      }
    }
  }

  return {
    slides: slides?.length ?? 0,
    blocks,
    words,
    chars,
    slidesWithNotes,
    estimatedMinutes: words === 0 ? 0 : Math.ceil(words / WORDS_PER_MINUTE),
  };
}

/** Собирает колоду из страницы: титульный слайд, слайды, статистика. */
export function buildDeck(page: Page, opts: PresentationOptions = {}): Deck {
  const slides = splitSlides(page, opts);
  return {
    title: (page.title ?? '').trim() || tr("Без названия"),
    slides,
    stats: deckStats(slides),
  };
}

// ——— Навигация ———

function clampIndex(index: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const max = Math.floor(total) - 1;
  const n = Number.isFinite(index) ? Math.trunc(index) : 0;
  if (n < 0) return 0;
  if (n > max) return max;
  return n;
}

/** Индекс следующего слайда (упирается в последний). */
export function nextSlide(current: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const base = Number.isFinite(current) ? Math.trunc(current) : 0;
  return clampIndex(base + 1, total);
}

/** Индекс предыдущего слайда (упирается в первый). */
export function prevSlide(current: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return clampIndex(clampIndex(current, total) - 1, total);
}

/** Переход к произвольному слайду с ограничением диапазона. */
export function goToSlide(index: number, total: number): number {
  return clampIndex(index, total);
}

// ——— HTML ———

function slideBlockHtml(block: Block): string {
  const text = block.text ?? '';
  switch (block.type) {
    case 'h1':
      return `<h2>${renderInline(text)}</h2>`;
    case 'h2':
      return `<h3>${renderInline(text)}</h3>`;
    case 'h3':
      return `<h4>${renderInline(text)}</h4>`;
    case 'p':
    case 'link':
      return `<p>${renderInline(text)}</p>`;
    case 'todo':
      return `<p class="slide-todo">${block.checked ? '☑' : '☐'} ${renderInline(text)}</p>`;
    case 'quote':
      return `<blockquote>${renderInline(text)}</blockquote>`;
    case 'callout':
      return `<div class="slide-callout">${renderInline(text)}</div>`;
    case 'code':
      return `<pre class="slide-code"><code>${escapeHtml(text)}</code></pre>`;
    case 'divider':
    case 'pagebreak':
      return '<hr>';
    case 'image': {
      const src = block.src ?? '';
      if (/^(data:image\/|https?:\/\/)/i.test(src)) {
        return `<figure class="slide-figure"><img src="${escapeHtml(src)}" alt="${escapeHtml(block.caption ?? '')}"></figure>`;
      }
      return tr("<p class=\"slide-media\">[изображение: {0}]</p>", escapeHtml(block.caption || src || ''));
    }
    case 'canvas':
      return tr("<p class=\"slide-media\">[рисунок: {0}]</p>", escapeHtml(block.sketchFile || block.id));
    case 'table':
    case 'db':
    case 'mermaid':
    case 'math':
    case 'metric':
      return `<pre class="slide-pre">${escapeHtml(text)}</pre>`;
    case 'children':
    case 'tags':
      return '';
    default:
      return text ? `<p>${renderInline(text)}</p>` : '';
  }
}

function blocksToHtml(blocks: Block[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === 'bullets' || b.type === 'ordered') {
      const ordered = b.type === 'ordered';
      const tag = ordered ? 'ol' : 'ul';
      const items: string[] = [];
      while (i < blocks.length && blocks[i].type === b.type) {
        items.push(`<li>${renderInline(blocks[i].text ?? '')}</li>`);
        i += 1;
      }
      out.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }
    const html = slideBlockHtml(b);
    if (html) out.push(html);
    i += 1;
  }
  return out;
}

export interface SlideHtmlOptions {
  /** Показывать заметки спикера в блоке `<aside class="slide-notes">` (по умолчанию false). */
  includeNotes?: boolean;
}

/** Один слайд → HTML-разметка `<section class="slide">`. */
export function slideToHtml(slide: Slide, opts: SlideHtmlOptions = {}): string {
  const classes = slide.isTitle ? 'slide slide--title' : 'slide';
  const parts: string[] = [];
  if (slide.isTitle) {
    parts.push(`<h1>${escapeHtml(slide.title)}</h1>`);
    if (slide.subtitle) parts.push(`<p class="slide-subtitle">${escapeHtml(slide.subtitle)}</p>`);
  } else {
    parts.push(`<h2 class="slide-title">${escapeHtml(slide.title)}</h2>`);
    parts.push(...blocksToHtml(slide.blocks));
  }
  if (opts.includeNotes && slide.notes.trim()) {
    parts.push(
      tr("<aside class=\"slide-notes\"><strong>Заметки:</strong> {0}</aside>", escapeHtml(slide.notes)),
    );
  }
  return `<section class="${classes}" data-slide="${slide.index + 1}">${parts.join('\n')}</section>`;
}

export interface DeckHtmlOptions extends SlideHtmlOptions {
  /** Заголовок документа (по умолчанию — `deck.title`). */
  title?: string;
  /** Язык документа (по умолчанию 'ru'). */
  lang?: string;
  /**
   * Встроить навигацию стрелками/кнопками в режиме просмотра (по умолчанию true).
   * В печати слайды идут подряд с разрывом страниц.
   */
  navigation?: boolean;
}

const DECK_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; background: #111827; color: #111827; }
.deck { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 16px; }
.slide { width: min(960px, 100%); min-height: 540px; background: #ffffff; border-radius: 12px; padding: 40px 48px; box-shadow: 0 10px 30px rgba(0,0,0,.35); display: none; }
.slide.is-active { display: block; }
.slide--title { display: none; flex-direction: column; justify-content: center; text-align: center; }
.slide--title.is-active { display: flex; }
.slide--title h1 { font-size: 44px; margin: 0 0 16px; }
.slide-subtitle { font-size: 20px; color: #6b7280; margin: 0; }
.slide-title { font-size: 30px; margin: 0 0 20px; border-bottom: 2px solid #e5e7eb; padding-bottom: 10px; }
.slide p, .slide li { font-size: 20px; line-height: 1.5; }
.slide blockquote { border-left: 4px solid #93c5fd; margin: 12px 0; padding: 4px 16px; color: #374151; }
.slide-callout { background: #eff6ff; border-radius: 8px; padding: 12px 16px; margin: 12px 0; }
.slide-code, .slide-pre { background: #f3f4f6; padding: 12px 16px; border-radius: 8px; overflow: auto; font-size: 15px; }
.slide-figure img { max-width: 100%; max-height: 360px; }
.slide-media { color: #6b7280; }
.slide-notes { margin-top: 24px; padding: 10px 14px; background: #fef9c3; border-radius: 8px; font-size: 15px; }
.deck-nav { display: flex; gap: 12px; align-items: center; color: #e5e7eb; font-size: 15px; }
.deck-nav button { padding: 6px 14px; border-radius: 6px; border: 1px solid #4b5563; background: #1f2937; color: #f9fafb; cursor: pointer; }
.deck-nav button:disabled { opacity: .4; cursor: default; }
@media print {
  body { background: #fff; }
  .deck { display: block; padding: 0; }
  .slide, .slide--title { display: block !important; width: 100%; min-height: 0; box-shadow: none; border-radius: 0; padding: 24px 0; break-after: page; page-break-after: always; }
  .slide--title { text-align: center; padding-top: 120px; }
  .deck-nav { display: none; }
}
`.trim();

const DECK_JS = `
(function () {
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var current = 0;
  var counter = document.getElementById('deck-counter');
  var prev = document.getElementById('deck-prev');
  var next = document.getElementById('deck-next');
  function render() {
    slides.forEach(function (s, i) { s.classList.toggle('is-active', i === current); });
    if (counter) counter.textContent = (current + 1) + ' / ' + slides.length;
    if (prev) prev.disabled = current === 0;
    if (next) next.disabled = current === slides.length - 1;
  }
  function go(delta) {
    current = Math.max(0, Math.min(slides.length - 1, current + delta));
    render();
  }
  if (prev) prev.addEventListener('click', function () { go(-1); });
  if (next) next.addEventListener('click', function () { go(1); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    else if (e.key === 'Home') { current = 0; render(); }
    else if (e.key === 'End') { current = slides.length - 1; render(); }
  });
  render();
})();
`.trim();

/** Колода → автономный HTML-документ (просмотр с навигацией и печать с разрывом страниц). */
export function deckToHtml(deck: Deck, opts: DeckHtmlOptions = {}): string {
  const title = opts.title ?? deck.title;
  const lang = opts.lang ?? 'ru';
  const navigation = opts.navigation !== false;
  const slides = deck.slides ?? [];
  const slidesHtml = slides.map((s) => slideToHtml(s, opts)).join('\n');
  const navHtml = navigation
    ? tr("<nav class=\"deck-nav\" aria-label=\"Навигация по слайдам\">") +
      tr("<button type=\"button\" id=\"deck-prev\" disabled>← Назад</button>") +
      `<span id="deck-counter">1 / ${slides.length}</span>` +
      tr("<button type=\"button\" id=\"deck-next\"{0}>Вперёд →</button>", slides.length <= 1 ? ' disabled' : '') +
      `</nav>`
    : '';
  const script = navigation && slides.length > 0 ? `<script>${DECK_JS}</script>` : '';
  return (
    `<!DOCTYPE html>\n` +
    `<html lang="${escapeHtml(lang)}">\n` +
    `<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escapeHtml(title)}</title>\n<style>${DECK_CSS}</style>\n</head>\n` +
    `<body>\n<main class="deck">\n${slidesHtml}\n${navHtml}\n</main>\n${script}\n</body>\n</html>\n`
  );
}
