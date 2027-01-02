import { describe, expect, it } from 'vitest';
import {
  buildDeck,
  deckStats,
  deckToHtml,
  goToSlide,
  isSpeakerNotesBlock,
  nextSlide,
  prevSlide,
  slideToHtml,
  splitSlides,
  splitSpeakerNotes,
} from './presentation';
import type { Block, Page } from './types';

function page(blocks: Block[], extra: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    title: 'Доклад',
    tags: ['работа'],
    blocks,
    ...extra,
  };
}

function blk(type: Block['type'], text: string, extra: Partial<Block> = {}): Block {
  return { id: `b-${type}-${text.slice(0, 8)}`, type, text, ...extra };
}

describe('presentation: splitSlides', () => {
  const deckPage = page([
    blk('p', 'Вступление перед заголовком'),
    blk('h1', 'Первый раздел'),
    blk('p', 'Текст первого раздела'),
    blk('bullets', 'Пункт 1'),
    blk('bullets', 'Пункт 2'),
    blk('h2', 'Подраздел'),
    blk('p', 'Текст подраздела'),
    blk('divider', ''),
    blk('p', 'После разделителя'),
    blk('h2', 'Последний'),
    blk('p', 'Финал'),
  ]);

  it('добавляет титульный слайд с тегами и автором', () => {
    const slides = splitSlides(deckPage, { author: 'Иван' });
    expect(slides[0]?.isTitle).toBe(true);
    expect(slides[0]?.title).toBe('Доклад');
    expect(slides[0]?.subtitle).toBe('работа · Иван');
    expect(slides[0]?.blocks).toEqual([]);
  });

  it('режет по h1/h2 и разделителю, заголовки не попадают в содержимое', () => {
    const slides = splitSlides(deckPage);
    // титул + вступление + Первый раздел + Подраздел + После разделителя + Последний
    expect(slides).toHaveLength(6);
    expect(slides[0]?.isTitle).toBe(true);
    expect(slides[1]?.blocks.map((b) => b.text)).toEqual(['Вступление перед заголовком']);
    expect(slides[2]?.title).toBe('Первый раздел');
    expect(slides[2]?.blocks.map((b) => b.type)).toEqual(['p', 'bullets', 'bullets']);
    expect(slides[3]?.title).toBe('Подраздел');
    expect(slides[4]?.title).toMatch(/^Слайд 5/);
    expect(slides[4]?.blocks.map((b) => b.text)).toEqual(['После разделителя']);
    expect(slides[5]?.title).toBe('Последний');
    expect(slides.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('уважает splitBy: только заголовки и только разделитель', () => {
    const onlyHeadings = splitSlides(deckPage, { splitBy: 'heading' });
    const withDivider = onlyHeadings.find((s) => s.title === 'Подраздел');
    expect(withDivider?.blocks.map((b) => b.type)).toContain('divider');
    expect(withDivider?.blocks.map((b) => b.text)).toContain('После разделителя');

    const onlyDivider = splitSlides(deckPage, { splitBy: 'divider' });
    expect(onlyDivider).toHaveLength(3); // титул + до разделителя + после
    expect(onlyDivider[1]?.blocks.map((b) => b.type)).toContain('h1');
    expect(onlyDivider[1]?.blocks.map((b) => b.type)).toContain('h2');
  });

  it('учитывает headingLevels (например, только h2)', () => {
    const slides = splitSlides(deckPage, { headingLevels: [2] });
    const titles = slides.map((s) => s.title);
    expect(titles).not.toContain('Первый раздел');
    expect(titles).toContain('Подраздел');
    expect(titles).toContain('Последний');
    const firstContent = slides[1];
    expect(firstContent?.blocks.map((b) => b.type)).toContain('h1');
  });

  it('без титульного слайда и на пустой странице даёт хотя бы один слайд', () => {
    const empty = page([], { title: 'Пусто', tags: [] });
    const slides = splitSlides(empty, { includeTitle: false });
    expect(slides).toHaveLength(1);
    expect(slides[0]?.title).toBe('Пусто');
    expect(slides[0]?.isTitle).toBeUndefined();

    const withTitle = splitSlides(empty);
    // Пустая страница с включённым титульным слайдом даёт только титул.
    expect(withTitle).toHaveLength(1);
    expect(withTitle[0]?.isTitle).toBe(true);
    expect(withTitle[0]?.title).toBe('Пусто');
  });

  it('не оставляет пустой хвостовой слайд после разделителя', () => {
    const p = page([blk('p', 'Текст'), blk('divider', '')]);
    const slides = splitSlides(p);
    expect(slides).toHaveLength(2);
  });

  it('корректно обрабатывает страницу без названия', () => {
    const slides = splitSlides(page([blk('p', 'x')], { title: '   ' }));
    expect(slides[0]?.title).toBe('Без названия');
  });
});

describe('presentation: заметки спикера', () => {
  it('распознаёт callout с подписью notes/заметки и префиксом текста', () => {
    expect(isSpeakerNotesBlock(blk('callout', 'Текст', { caption: 'notes' }))).toBe(true);
    expect(isSpeakerNotesBlock(blk('callout', 'Заметки: Текст'))).toBe(true);
    expect(isSpeakerNotesBlock(blk('callout', 'Notes: Text'))).toBe(true);
    expect(isSpeakerNotesBlock(blk('callout', 'Обычная ремарка'))).toBe(false);
    expect(isSpeakerNotesBlock(blk('p', 'Заметки: не callout'))).toBe(false);
  });

  it('выносит заметки из содержимого слайда и склеивает их', () => {
    const p = page([
      blk('h1', 'Слайд 1'),
      blk('p', 'Тезис'),
      blk('callout', 'Заметки: сказать громче', { caption: 'notes' }),
      blk('callout', 'Notes: показать график'),
      blk('callout', 'Обычная ремарка'),
    ]);
    const slides = splitSlides(p);
    const slide = slides[1];
    expect(slide?.title).toBe('Слайд 1');
    expect(slide?.blocks.map((b) => b.text)).toEqual(['Тезис', 'Обычная ремарка']);
    expect(slide?.notes).toBe('сказать громче\nпоказать график');
  });

  it('splitSpeakerNotes не мутирует исходные блоки', () => {
    const blocks = [blk('p', 'a'), blk('callout', 'Заметки: b')];
    const res = splitSpeakerNotes(blocks);
    expect(res.content).toHaveLength(1);
    expect(res.notes).toBe('b');
    expect(blocks).toHaveLength(2);
  });
});

describe('presentation: навигация', () => {
  it('next/prev упираются в границы', () => {
    expect(nextSlide(0, 3)).toBe(1);
    expect(nextSlide(2, 3)).toBe(2);
    expect(prevSlide(2, 3)).toBe(1);
    expect(prevSlide(0, 3)).toBe(0);
    expect(goToSlide(10, 3)).toBe(2);
    expect(goToSlide(-5, 3)).toBe(0);
    expect(goToSlide(Number.NaN, 3)).toBe(0);
  });

  it('безопасен при пустой колоде и мусорных значениях', () => {
    expect(nextSlide(0, 0)).toBe(0);
    expect(prevSlide(1, 0)).toBe(0);
    expect(goToSlide(1, Number.NaN)).toBe(0);
    expect(nextSlide(Number.POSITIVE_INFINITY, 4)).toBe(1); // Infinity → clamp к 0 → +1
  });
});

describe('presentation: статистика и колода', () => {
  it('buildDeck собирает колоду и статистику', () => {
    const p = page([
      blk('h1', 'Первый слайд'),
      blk('p', 'одно два три'),
      blk('bullets', 'четыре пять'),
      blk('callout', 'Заметки: шесть семь восемь'),
      blk('divider', ''),
      blk('p', 'девять десять'),
    ]);
    const deck = buildDeck(p);
    expect(deck.title).toBe('Доклад');
    expect(deck.slides).toHaveLength(3);
    expect(deck.stats.slides).toBe(3);
    expect(deck.stats.blocks).toBe(3);
    expect(deck.stats.slidesWithNotes).toBe(1);
    expect(deck.stats.words).toBe(
      // титул 1 + «Первый слайд» 2 + содержимое 5 + заметки 3 + «Слайд 3» 2 + текст 2
      15,
    );
    expect(deck.stats.estimatedMinutes).toBe(1);
  });

  it('deckStats считает пустую колоду и длинный текст', () => {
    const empty = deckStats([]);
    expect(empty).toEqual({
      slides: 0,
      blocks: 0,
      words: 0,
      chars: 0,
      slidesWithNotes: 0,
      estimatedMinutes: 0,
    });
    const many = deckStats([
      {
        index: 0,
        title: 'T',
        blocks: [{ id: '1', type: 'p', text: Array.from({ length: 300 }, () => 'слово').join(' ') }],
        notes: '',
      },
    ]);
    expect(many.words).toBe(301);
    expect(many.estimatedMinutes).toBe(3); // ceil(301 / 130)
    expect(many.slidesWithNotes).toBe(0);
  });
});

describe('presentation: HTML', () => {
  const deckPage = page(
    [
      blk('h1', 'Раздел <b>'),
      blk('p', 'Текст & "кавычки" <script>alert(1)</script>'),
      blk('bullets', 'Пункт'),
      blk('ordered', 'Шаг'),
      blk('code', 'const x = 1 < 2;'),
      blk('callout', 'Заметки: секрет спикера', { caption: 'notes' }),
    ],
    { title: 'Доклад <script>' },
  );

  it('slideToHtml экранирует разметку и не показывает заметки по умолчанию', () => {
    const slides = splitSlides(deckPage, { includeTitle: false });
    const html = slideToHtml(slides[0]!);
    expect(html).toContain('class="slide"');
    expect(html).toContain('data-slide="1"');
    expect(html).toContain('<h2 class="slide-title">Раздел &lt;b&gt;</h2>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<ul><li>Пункт</li></ul>');
    expect(html).toContain('<ol><li>Шаг</li></ol>');
    expect(html).toContain('slide-code');
    expect(html).not.toContain('секрет спикера');
    expect(slideToHtml(slides[0]!, { includeNotes: true })).toContain('секрет спикера');
  });

  it('deckToHtml собирает автономный документ с навигацией и печатью', () => {
    const deck = buildDeck(deckPage);
    const html = deckToHtml(deck);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain('<title>Доклад &lt;script&gt;</title>');
    expect(html).toContain('.slide--title');
    expect(html).toContain('@media print');
    expect(html).toContain('page-break-after: always');
    expect(html).toContain('id="deck-prev"');
    expect(html).toContain('id="deck-next"');
    expect(html).toContain('id="deck-counter"');
    expect(html).toContain('ArrowRight');
    expect(html.match(/class="slide(?:\s|")/g)?.length).toBe(deck.slides.length);
    expect(html).not.toContain('секрет спикера');
  });

  it('deckToHtml без навигации и с заметками', () => {
    const deck = buildDeck(deckPage);
    const html = deckToHtml(deck, { navigation: false, includeNotes: true, title: 'Свой заголовок' });
    expect(html).toContain('<title>Свой заголовок</title>');
    expect(html).not.toContain('id="deck-prev"');
    expect(html).not.toContain('<script>');
    expect(html).toContain('slide-notes');
    expect(html).toContain('секрет спикера');
  });
});
