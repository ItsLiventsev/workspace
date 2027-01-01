import { describe, expect, it } from 'vitest';
import { parsePage, serializeBlock, serializePage } from './md';
import { renderPageHtml } from './render';
import type { Block, Page } from './types';

function makePage(id: string, title: string, tags: string[], blocks: Block[]): Page {
  return {
    id,
    title,
    tags,
    created: '2027-01-01T12:00:00+03:00',
    edited: '2027-01-01T12:00:00+03:00',
    blocks,
  };
}

const tagsBlock: Block = { id: 'tb1', type: 'tags', text: '' };

describe('блок тегов', () => {
  it('serializeBlock пишет маркер <!-- itsnotes:tags -->', () => {
    expect(serializeBlock(tagsBlock)).toBe('<!-- itsnotes:tags -->');
  });

  it('roundtrip .md сохраняет блок tags между соседними блоками', () => {
    const page = makePage('p1', 'Теговая заметка', ['работа'], [
      { id: 'a', type: 'p', text: 'До' },
      tagsBlock,
      { id: 'b', type: 'p', text: 'После' },
    ]);
    const md = serializePage(page);
    expect(md).toContain('<!-- itsnotes:tags -->');
    const back = parsePage(md, 'p1');
    expect(back.blocks.map((b) => b.type)).toEqual(['p', 'tags', 'p']);
    expect(back.blocks[1].text).toBe('');
    expect(back.blocks[2].text).toBe('После');
  });

  it('parsePage разбирает маркер tags', () => {
    const p = parsePage('<!-- itsnotes:tags -->\n', 'p2');
    expect(p.blocks).toHaveLength(1);
    expect(p.blocks[0].type).toBe('tags');
  });

  it('renderPageHtml выводит кликабельные чипы всех тегов со счётчиком страниц', () => {
    const work = makePage('p1', 'Работа', ['работа'], [{ id: '1', type: 'p', text: 'текст' }]);
    const home = makePage('p2', 'Дом', ['дом', 'Работа'], [tagsBlock]);
    const html = renderPageHtml(home, { pages: [work, home] });
    expect(html).toContain('class="md-tags"');
    // Каноническое написание — первое встретившееся (у страницы «Работа» — «работа»).
    expect(html).toContain('data-tag="работа"');
    expect(html).toContain('data-tag="дом"');
    expect(html).not.toContain('data-tag="Работа"');
    // «работа» встречается на обеих страницах, «дом» — только на домашней.
    const rabota = html.slice(html.indexOf('data-tag="работа"'));
    expect(rabota.slice(0, 240)).toContain('md-tag__count">2</span>');
    const dom = html.slice(html.indexOf('data-tag="дом"'));
    expect(dom.slice(0, 240)).toContain('md-tag__count">1</span>');
  });

  it('renderPageHtml без списка страниц использует саму страницу', () => {
    const solo = makePage('p3', 'Один', ['заметки'], [tagsBlock]);
    const html = renderPageHtml(solo);
    expect(html).toContain('data-tag="заметки"');
    expect(html).toContain('<span class="md-tag__count">1</span>');
  });

  it('renderPageHtml без тегов показывает заглушку', () => {
    const empty = makePage('p4', 'Пусто', [], [tagsBlock]);
    const html = renderPageHtml(empty);
    expect(html).toContain('md-placeholder');
    expect(html).toContain('Тегов пока нет');
    expect(html).not.toContain('md-tag__count');
  });
});
