import { describe, expect, it } from 'vitest';
import type { Page } from './types';
import {
  backlinksOf,
  extractEmbeds,
  extractInlineTags,
  outgoingLinks,
  pageAllTags,
  pageEmbeds,
  pageWikiLinks,
} from './wiki';
import { parsePage, serializePage } from './md';
import { renderInline, renderPageHtml } from './render';
import { allTags, searchGroups } from './search';
import { addComment, addReply } from './comments';

const mk = (id: string, title: string, texts: string[], tags: string[] = []): Page => ({
  id,
  title,
  tags,
  blocks: texts.map((text, i) => ({ id: `${id}-b${i}`, type: 'p', text })),
});

describe('embeds (![[…]]) — наследование/встраивание страниц', () => {
  it('extractEmbeds находит цели без подписи и дублей', () => {
    expect(extractEmbeds('см. ![[Страница]] и ![[Другая|подпись]] и [[Обычная]]')).toEqual([
      'Страница',
      'Другая',
    ]);
    expect(extractEmbeds('![[Страница]] ![[страница]]')).toEqual(['Страница']);
  });

  it('pageEmbeds собирает встраивания по блокам, пропуская код', () => {
    const p = mk('p1', 'Главная', ['![[Одна]]', 'текст ![[Две]]', 'x']);
    p.blocks.push({ id: 'c', type: 'code', text: '![[Код]]' });
    expect(pageEmbeds(p)).toEqual(['Одна', 'Две']);
  });

  it('встраивание считается ссылкой: backlinks и outgoingLinks', () => {
    const target = mk('t', 'Цель', ['текст']);
    const src = mk('s', 'Источник', ['![[Цель]]']);
    expect(pageWikiLinks(src)).toEqual(['Цель']);
    expect(backlinksOf([target, src], target).map((p) => p.title)).toEqual(['Источник']);
    const out = outgoingLinks([target, src], src);
    expect(out).toHaveLength(1);
    expect(out[0].page?.title).toBe('Цель');
  });

  it('outgoingLinks помечает несуществующие страницы как page=undefined', () => {
    const src = mk('s', 'Источник', ['[[Новая страница]]']);
    const out = outgoingLinks([src], src);
    expect(out[0].title).toBe('Новая страница');
    expect(out[0].page).toBeUndefined();
  });
});

describe('инлайн-теги #тег', () => {
  it('extractInlineTags извлекает теги после пробела/в начале строки', () => {
    expect(extractInlineTags('#один текст #два и#не_тег')).toEqual(['один', 'два']);
    expect(extractInlineTags('почта a#b и номер #1')).toEqual(['1']);
    expect(extractInlineTags('#Тег #тег')).toEqual(['Тег']);
  });

  it('pageAllTags объединяет свойства страницы и инлайн-теги', () => {
    const p = mk('p', 'П', ['текст #работа и ещё #важное'], ['работа', 'дом']);
    expect(pageAllTags(p)).toEqual(['работа', 'дом', 'важное']);
  });

  it('поиск по тегу учитывает инлайн-теги', () => {
    const p = mk('p', 'П', ['текст #работа']);
    expect(allTags([p])).toEqual(['работа']);
    const res = searchGroups([p], '', { tag: 'работа' });
    expect(res.total).toBe(1);
    expect(res.groups[0].page.title).toBe('П');
  });

  it('renderInline превращает #тег в кликабельный span, не трогая код и якоря', () => {
    expect(renderInline('смотри #работа далее')).toContain(
      '<span class="inline-tag" data-tag="работа">#работа</span>',
    );
    expect(renderInline('`#код`')).toBe('<code>#код</code>');
    expect(renderInline('https://example.com/#якорь')).not.toContain('inline-tag');
    expect(renderInline('см. [[Страница]]')).not.toContain('inline-tag');
  });
});

describe('renderPageHtml: встраивание страниц', () => {
  it('без списка страниц встраивание не разворачивается', () => {
    const p = mk('p', 'Главная', ['![[Цель]]']);
    expect(renderPageHtml(p)).not.toContain('md-embed');
  });

  it('с pages разворачивает содержимое встроенной страницы', () => {
    const target = mk('t', 'Цель', ['Внутренний текст']);
    const p = mk('p', 'Главная', ['До', '![[Цель]]', 'После']);
    const html = renderPageHtml(p, { pages: [p, target] });
    expect(html).toContain('class="md-embed"');
    expect(html).toContain('data-embed="Цель"');
    expect(html).toContain('Внутренний текст');
    expect(html.indexOf('До')).toBeLessThan(html.indexOf('md-embed'));
    expect(html.indexOf('md-embed')).toBeLessThan(html.indexOf('После'));
  });

  it('циклическое встраивание не зацикливается', () => {
    const a = mk('a', 'А', ['текст А', '![[Б]]']);
    const b = mk('b', 'Б', ['текст Б', '![[А]]']);
    const html = renderPageHtml(a, { pages: [a, b] });
    expect(html).toContain('текст А');
    expect(html).toContain('текст Б');
    // А вложена в Б внутри А — второй раз не разворачивается
    expect((html.match(/class="md-embed"/g) ?? []).length).toBe(1);
  });

  it('самовстраивание страницы игнорируется', () => {
    const a = mk('a', 'А', ['текст', '![[А]]']);
    const html = renderPageHtml(a, { pages: [a] });
    expect(html).not.toContain('md-embed');
  });

  it('глубина вложенности ограничена', () => {
    const p1 = mk('1', 'П1', ['![[П2]]']);
    const p2 = mk('2', 'П2', ['![[П3]]']);
    const p3 = mk('3', 'П3', ['![[П4]]']);
    const p4 = mk('4', 'П4', ['![[П5]]']);
    const p5 = mk('5', 'П5', ['глубокий текст']);
    const html = renderPageHtml(p1, { pages: [p1, p2, p3, p4, p5] });
    expect((html.match(/class="md-embed"/g) ?? []).length).toBeLessThanOrEqual(3);
  });
});

describe('комментарии в .md', () => {
  it('сериализует и восстанавливает комментарии с ответами', () => {
    let p = mk('p', 'Заметка', ['Первое предложение. Второе предложение.']);
    p = addComment(p, { blockId: 'p-b0', quote: 'Второе предложение', text: 'Уточнить' });
    const cid = p.comments![0].id;
    p = addReply(p, cid, 'Уточнил');
    const md = serializePage(p);
    expect(md).toContain('comments: [');
    const back = parsePage(md, 'p');
    expect(back.comments).toHaveLength(1);
    expect(back.comments![0]).toMatchObject({
      blockId: 'p-b0',
      quote: 'Второе предложение',
      text: 'Уточнить',
    });
    expect(back.comments![0].replies).toHaveLength(1);
    expect(back.comments![0].replies![0].text).toBe('Уточнил');
  });

  it('без комментариев строка comments не пишется', () => {
    const p = mk('p', 'Пусто', ['текст']);
    const md = serializePage(p);
    expect(md).not.toContain('comments:');
    expect(parsePage(md).comments).toBeUndefined();
  });
});
