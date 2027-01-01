import { describe, expect, it } from 'vitest';
import { TEMPLATES, applyTemplatePlaceholders, createPageFromTemplate } from './templates';

const HEADINGS = ['h1', 'h2', 'h3'];

describe('TEMPLATES', () => {
  it('contains at least six templates with unique ids', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6);
    const ids = new Set(TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(TEMPLATES.length);
  });

  it('every template has a heading, a non-heading block and Russian metadata', () => {
    for (const t of TEMPLATES) {
      expect(t.title.trim().length).toBeGreaterThan(0);
      expect(t.hint.trim().length).toBeGreaterThan(0);
      expect(t.tags.length).toBeGreaterThanOrEqual(1);
      expect(t.tags.length).toBeLessThanOrEqual(2);
      expect(t.blocks.length).toBeGreaterThanOrEqual(5);
      expect(t.blocks.length).toBeLessThanOrEqual(8);
      expect(t.blocks.some((b) => HEADINGS.includes(b.type))).toBe(true);
      expect(t.blocks.some((b) => !HEADINGS.includes(b.type))).toBe(true);
      for (const b of t.blocks) {
        expect(b.text.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe('applyTemplatePlaceholders', () => {
  const now = new Date(2027, 0, 1, 15, 4, 5);

  it('подставляет дату, время, дату-время и заголовок', () => {
    expect(applyTemplatePlaceholders('{{date}}', { now })).toBe('01.01.2027');
    expect(applyTemplatePlaceholders('{{time}}', { now })).toBe('15:04');
    expect(applyTemplatePlaceholders('{{datetime}}', { now })).toBe('01.01.2027 15:04');
    expect(applyTemplatePlaceholders('{{title}}', { now, title: 'Отчёт' })).toBe('Отчёт');
  });

  it('нечувствителен к регистру и пробелам, неизвестные токены не трогает', () => {
    const ctx = { now, title: 'Т' };
    expect(applyTemplatePlaceholders('{{ DATE }} и {{Title}}', ctx)).toBe('01.01.2027 и Т');
    expect(applyTemplatePlaceholders('{{unknown}} и {{date}', ctx)).toBe('{{unknown}} и {{date}');
    expect(applyTemplatePlaceholders('без токенов', ctx)).toBe('без токенов');
  });

  it('создаёт страницу из шаблона с датой в заголовке и {{title}} в тексте', () => {
    const page = createPageFromTemplate('checklist', now.toISOString());
    expect(page.title).toBe('Чек-лист дня 01.01.2027');
    expect(page.blocks[1].text).toContain('Чек-лист дня 01.01.2027');
    expect(page.blocks[1].text).not.toContain('{{');
  });
});

describe('createPageFromTemplate', () => {
  const now = '2027-01-01T12:00:00.000Z';

  it('builds a page for every template with matching title, tags and timestamps', () => {
    for (const tpl of TEMPLATES) {
      const page = createPageFromTemplate(tpl.id, now);
      const date = new Date(now);
      expect(page.title).toBe(applyTemplatePlaceholders(tpl.title, { now: date }));
      expect(page.tags).toEqual(tpl.tags);
      expect(page.created).toBe(now);
      expect(page.edited).toBe(now);
      expect(page.blocks.length).toBe(tpl.blocks.length);
      expect(page.blocks.map((b) => b.type)).toEqual(tpl.blocks.map((b) => b.type));
      expect(page.blocks.map((b) => b.text)).toEqual(
        tpl.blocks.map((b) => applyTemplatePlaceholders(b.text, { now: date, title: page.title })),
      );
      // После подстановки в текстах не остаётся плейсхолдеров.
      expect(page.title).not.toContain('{{');
      for (const b of page.blocks) expect(b.text).not.toContain('{{');

      const blockIds = new Set(page.blocks.map((b) => b.id));
      expect(blockIds.size).toBe(page.blocks.length);
      expect([...blockIds].every((id) => id.length > 0)).toBe(true);
    }
  });

  it('finds a template case-insensitively', () => {
    const page = createPageFromTemplate('MeEtInG', now);
    expect(page.title).toContain('Встреча');
    expect(createPageFromTemplate('MEETING', now).title).toContain('Встреча');
  });

  it('gives fresh ids on every call while keeping content the same', () => {
    const a = createPageFromTemplate('notes', now);
    const b = createPageFromTemplate('notes', now);

    expect(a.id).not.toBe(b.id);
    expect(a.tags).not.toBe(b.tags);
    expect(a.tags).toEqual(b.tags);
    expect(a.blocks.map(({ id: _id, ...rest }) => rest)).toEqual(
      b.blocks.map(({ id: _id, ...rest }) => rest),
    );

    const idsA = a.blocks.map((b) => b.id);
    const idsB = b.blocks.map((b) => b.id);
    for (const id of idsA) expect(idsB).not.toContain(id);

    a.blocks[0].text = 'изменено';
    a.tags.push('лишний');
    ensureTemplateUntouched();
    const c = createPageFromTemplate('notes', now);
    expect(c.blocks[0].text).not.toBe('изменено');
    expect(c.tags).toEqual(['учёба']);
    expect(c.blocks[0]).not.toBe(a.blocks[0]);
    expect(c.tags).not.toBe(a.tags);
  });

  it('falls back to a blank page for an unknown id', () => {
    const page = createPageFromTemplate('no-such-template', now);
    expect(page.id).toMatch(/^new-/);
    expect(page.title).toBe('Без названия');
    expect(page.tags).toEqual([]);
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0].type).toBe('p');
    expect(page.blocks[0].text).toBe('');
    expect(page.blocks[0].id.length).toBeGreaterThan(0);
    expect(page.created).toBe(now);
    expect(page.edited).toBe(now);
  });
});

function ensureTemplateUntouched(): void {
  const notes = TEMPLATES.find((t) => t.id === 'notes');
  expect(notes?.tags).toEqual(['учёба']);
  expect(notes?.blocks[0].text).toBe('Конспект: тема');
}
