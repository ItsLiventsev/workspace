import { describe, expect, it } from 'vitest';
import {
  ACTION_TYPES,
  AutomationEngine,
  DEFAULT_LOOP_LIMITS,
  RULE_BLOCK_TYPES,
  RuleJournal,
  TRIGGERS,
  applyActions,
  createAutomationEngine,
  evaluateCondition,
  evaluateConditions,
  evaluateRules,
  evaluateRulesDetailed,
  parseRule,
  parseRules,
  serializeRules,
  type Rule,
  type RulePage,
  type RuleTemplate,
} from './automationRules';

function makePage(overrides: Partial<RulePage> = {}): RulePage {
  return {
    id: 'p1',
    title: 'Заметка',
    tags: ['работа'],
    blocks: [
      { id: 'b1', type: 'h1', text: 'Введение' },
      { id: 'b2', type: 'p', text: 'Текст про бюджет проекта' },
    ],
    properties: { status: 'draft', author: 'Иван' },
    ...overrides,
  };
}

const baseRule: Rule = {
  id: 'r1',
  name: 'Правило 1',
  trigger: 'page-save',
  actions: [{ type: 'add-tag', tag: 'обработано' }],
};

describe('разбор и валидация правил', () => {
  it('разбирает корректное JSON-правило', () => {
    const raw = JSON.stringify({
      id: 'auto-1',
      name: 'Автотег',
      trigger: 'page-save',
      conditions: [{ type: 'tag', value: 'работа' }],
      match: 'all',
      actions: [
        { type: 'add-tag', tag: '#готово' },
        { type: 'append-block', text: 'Добавлено правилом' },
        { type: 'notify', message: 'Готово' },
      ],
    });
    const res = parseRule(raw);
    expect(res.errors).toEqual([]);
    expect(res.rule).toEqual({
      id: 'auto-1',
      name: 'Автотег',
      trigger: 'page-save',
      conditions: [{ type: 'tag', value: 'работа' }],
      match: 'all',
      actions: [
        { type: 'add-tag', tag: 'готово' },
        { type: 'append-block', text: 'Добавлено правилом' },
        { type: 'notify', message: 'Готово' },
      ],
    });
  });

  it('отклоняет некорректный JSON и не-объекты', () => {
    expect(parseRule('{').errors[0]).toMatch(/JSON/);
    expect(parseRule('').errors).toEqual(['Правило пусто.']);
    expect(parseRule([]).errors[0]).toMatch(/объектом/);
    expect(parseRule(42).errors[0]).toMatch(/объектом/);
  });

  it('сообщает об отсутствующих обязательных полях и неизвестных значениях', () => {
    const res = parseRule({
      id: 'Bad Id',
      name: '',
      trigger: 'unknown',
      match: 'some',
      conditions: [{ type: 'nope', value: 'x' }],
      actions: [{ type: 'unknown' }],
    });
    const text = res.errors.join('\n');
    expect(text).toMatch(/id правила/);
    expect(text).toMatch(/name/);
    expect(text).toMatch(/Неизвестный триггер/);
    expect(text).toMatch(/match/);
    expect(text).toMatch(/тип условия/);
    expect(text).toMatch(/тип действия/);
    expect(res.rule).toBeUndefined();
  });

  it('валидирует параметры действий', () => {
    const bad = (actions: unknown[]): string =>
      parseRule({ id: 'r1', name: 'П', trigger: 'page-save', actions }).errors.join('\n');
    expect(bad([{ type: 'add-tag', tag: '#' }])).toMatch(/tag/);
    expect(bad([{ type: 'set-property', key: 'k', value: 5 }])).toMatch(/строкой/);
    expect(bad([{ type: 'append-block', text: 'x', blockType: 'canvas' }])).toMatch(/blockType/);
    expect(bad([{ type: 'apply-template' }])).toMatch(/templateId/);
    expect(bad([{ type: 'notify', message: '  ' }])).toMatch(/message/);
    expect(bad([{ type: 'run-ai', prompt: '' }])).toMatch(/prompt/);
    expect(bad([])).toMatch(/хотя бы одно действие/);
    expect(parseRule({ id: 'r1', name: 'П', trigger: 'page-save', actions: 'нет' }).errors[0]).toMatch(
      /массивом/,
    );
  });

  it('сохраняет enabled: false и triggerFilter', () => {
    const res = parseRule({
      id: 'r1',
      name: 'П',
      enabled: false,
      trigger: 'tag-added',
      triggerFilter: '#Важное',
      actions: [{ type: 'notify', message: 'Тег добавлен' }],
    });
    expect(res.rule?.enabled).toBe(false);
    expect(res.rule?.triggerFilter).toBe('#Важное');
  });

  it('parseRules разбирает массив и объект { rules }, пропуская невалидные и дубли', () => {
    const input = {
      rules: [
        { id: 'r1', name: 'Первое', trigger: 'page-save', actions: [{ type: 'add-tag', tag: 'a' }] },
        { id: 'r1', name: 'Дубль', trigger: 'page-save', actions: [{ type: 'add-tag', tag: 'b' }] },
        { id: 'r2', name: 'Плохое', trigger: 'page-save', actions: [] },
        { id: 'r3', name: 'Третье', trigger: 'daily', actions: [{ type: 'notify', message: 'Утро' }] },
      ],
    };
    const res = parseRules(JSON.stringify(input));
    expect(res.rules.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(res.errors.some((e) => e.path === 'rules[1].id' && /уже встречается/.test(e.message))).toBe(true);
    expect(res.errors.some((e) => e.index === 2)).toBe(true);

    const fromArray = parseRules(input.rules);
    expect(fromArray.rules.map((r) => r.id)).toEqual(['r1', 'r3']);

    expect(parseRules('').errors[0].message).toMatch(/пуст/);
    expect(parseRules('{"x":1}').errors[0].message).toMatch(/Ожидается массив/);
    expect(parseRules('{').errors[0].message).toMatch(/JSON/);
  });

  it('serializeRules → parseRules сохраняет правила', () => {
    const rules: Rule[] = [
      {
        id: 'r1',
        name: 'Шаблон',
        trigger: 'page-create',
        triggerFilter: undefined,
        conditions: [{ type: 'section', value: 'План' }],
        actions: [
          { type: 'apply-template', templateId: 'tpl-daily' },
          { type: 'set-property', key: 'status', value: 'new' },
        ],
      },
    ];
    const parsed = parseRules(serializeRules(rules));
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).toEqual(rules);
  });
});

describe('условия', () => {
  const page = makePage();

  it('tag: наличие тега без учёта регистра и negate', () => {
    expect(evaluateCondition({ type: 'tag', value: 'РАБОТА' }, page)).toBe(true);
    expect(evaluateCondition({ type: 'tag', value: 'дом' }, page)).toBe(false);
    expect(evaluateCondition({ type: 'tag', value: 'дом', negate: true }, page)).toBe(true);
    expect(evaluateCondition({ type: 'tag', value: 'работа', negate: true }, page)).toBe(false);
  });

  it('field: равенство, наличие и регистр', () => {
    expect(evaluateCondition({ type: 'field', value: 'status', equals: 'draft' }, page)).toBe(true);
    expect(evaluateCondition({ type: 'field', value: 'status', equals: 'DRAFT' }, page)).toBe(true);
    expect(
      evaluateCondition({ type: 'field', value: 'status', equals: 'DRAFT', caseSensitive: true }, page),
    ).toBe(false);
    expect(evaluateCondition({ type: 'field', value: 'status', equals: 'done' }, page)).toBe(false);
    expect(evaluateCondition({ type: 'field', value: 'author' }, page)).toBe(true);
    expect(evaluateCondition({ type: 'field', value: 'missing' }, page)).toBe(false);
    expect(
      evaluateCondition({ type: 'field', value: 'status', equals: 'done', negate: true }, page),
    ).toBe(true);
  });

  it('section: ищет по заголовкам h1–h3, а не по абзацам', () => {
    expect(evaluateCondition({ type: 'section', value: 'введ' }, page)).toBe(true);
    expect(evaluateCondition({ type: 'section', value: 'бюджет' }, page)).toBe(false);
    expect(evaluateCondition({ type: 'section', value: 'бюджет', negate: true }, page)).toBe(true);
  });

  it('contains: ищет в заголовке и тексте блоков', () => {
    expect(evaluateCondition({ type: 'contains', value: 'БЮДЖЕТ' }, page)).toBe(true);
    expect(evaluateCondition({ type: 'contains', value: 'Заметк' }, page)).toBe(true);
    expect(evaluateCondition({ type: 'contains', value: 'отпуск' }, page)).toBe(false);
    expect(evaluateCondition({ type: 'contains', value: 'отпуск', negate: true }, page)).toBe(true);
  });

  it('пустое значение и отсутствие страницы дают false (negate инвертирует)', () => {
    expect(evaluateCondition({ type: 'tag', value: '' }, page)).toBe(false);
    expect(evaluateCondition({ type: 'contains', value: 'x' }, undefined)).toBe(false);
    expect(evaluateCondition({ type: 'contains', value: 'x', negate: true }, undefined)).toBe(true);
  });

  it('evaluateConditions поддерживает all/any и пустой список', () => {
    expect(evaluateConditions(undefined, page)).toBe(true);
    expect(evaluateConditions([], page, 'any')).toBe(true);
    const conds = [
      { type: 'tag' as const, value: 'работа' },
      { type: 'contains' as const, value: 'отпуск' },
    ];
    expect(evaluateConditions(conds, page, 'all')).toBe(false);
    expect(evaluateConditions(conds, page, 'any')).toBe(true);
  });
});

describe('вычисление правил на событие', () => {
  it('возвращает действия с ruleId при совпадении триггера и условий', () => {
    const rules: Rule[] = [
      baseRule,
      { ...baseRule, id: 'r2', name: 'Правило 2', actions: [{ type: 'notify', message: 'Ещё' }] },
      { ...baseRule, id: 'r3', trigger: 'page-create' },
    ];
    const actions = evaluateRules(rules, { type: 'page-save', page: makePage() });
    expect(actions).toEqual([
      { type: 'add-tag', tag: 'обработано', ruleId: 'r1' },
      { type: 'notify', message: 'Ещё', ruleId: 'r2' },
    ]);
  });

  it('подробный результат объясняет причины пропуска', () => {
    const tagRules: Rule[] = [
      { ...baseRule, id: 'disabled', trigger: 'tag-added', enabled: false },
      { ...baseRule, id: 'other', trigger: 'page-create' },
      {
        ...baseRule,
        id: 'filtered',
        trigger: 'tag-added',
        triggerFilter: 'важное',
        actions: [{ type: 'notify', message: 'x' }],
      },
      {
        ...baseRule,
        id: 'condfail',
        trigger: 'tag-added',
        conditions: [{ type: 'tag', value: 'нет-такого' }],
      },
      { ...baseRule, id: 'ok', trigger: 'tag-added' },
    ];
    const res = evaluateRulesDetailed(tagRules, {
      type: 'tag-added',
      tag: '#Другое',
      page: makePage(),
    });
    const skipped = new Map(res.skipped.map((s) => [s.ruleId, s.reason]));
    expect(skipped.get('disabled')).toBe('disabled');
    expect(skipped.get('other')).toBe('trigger');
    expect(skipped.get('filtered')).toBe('trigger_filter');
    expect(skipped.get('condfail')).toBe('condition');
    expect(res.fired.map((f) => f.ruleId)).toEqual(['ok']);

    const pageRules: Rule[] = [
      {
        ...baseRule,
        id: 'nopage',
        trigger: 'page-save',
        conditions: [{ type: 'tag', value: 'работа' }],
      },
      { ...baseRule, id: 'nopage-action', trigger: 'page-save' },
      { ...baseRule, id: 'notify-only', trigger: 'page-save', actions: [{ type: 'notify', message: 'Ок' }] },
    ];
    const noPage = evaluateRulesDetailed(pageRules, { type: 'page-save' });
    const noPageSkipped = new Map(noPage.skipped.map((s) => [s.ruleId, s.reason]));
    expect(noPageSkipped.get('nopage')).toBe('no_page');
    expect(noPageSkipped.get('nopage-action')).toBe('no_page');
    expect(noPage.fired.map((f) => f.ruleId)).toEqual(['notify-only']);
  });

  it('filter для tag-added, prop-changed и schedule', () => {
    const tagRule: Rule = {
      ...baseRule,
      id: 'tag-rule',
      trigger: 'tag-added',
      triggerFilter: '#Важное',
      actions: [{ type: 'notify', message: 'важно' }],
    };
    expect(evaluateRules([tagRule], { type: 'tag-added', tag: 'важное', page: makePage() })).toHaveLength(1);
    expect(evaluateRules([tagRule], { type: 'tag-added', tag: 'другое', page: makePage() })).toEqual([]);

    const propRule: Rule = {
      ...baseRule,
      id: 'prop-rule',
      trigger: 'prop-changed',
      triggerFilter: 'status',
      conditions: [{ type: 'field', value: 'status', equals: 'done' }],
      actions: [{ type: 'add-tag', tag: 'завершено' }],
    };
    expect(
      evaluateRules([propRule], {
        type: 'prop-changed',
        field: 'status',
        value: 'done',
        page: makePage({ properties: { status: 'done' } }),
      }),
    ).toHaveLength(1);
    expect(
      evaluateRules([propRule], {
        type: 'prop-changed',
        field: 'other',
        value: 'done',
        page: makePage(),
      }),
    ).toEqual([]);

    const scheduleRule: Rule = {
      ...baseRule,
      id: 'sched',
      trigger: 'schedule',
      triggerFilter: 'утренний',
      actions: [{ type: 'notify', message: 'Пора' }],
    };
    expect(evaluateRules([scheduleRule], { type: 'schedule', schedule: 'утренний' })).toHaveLength(1);
    expect(evaluateRules([scheduleRule], { type: 'schedule', schedule: 'вечерний' })).toEqual([]);
  });

  it('уведомления и run-ai срабатывают без страницы, действия над страницей — нет', () => {
    const rules: Rule[] = [
      { ...baseRule, id: 'daily-notify', trigger: 'daily', actions: [{ type: 'notify', message: 'Доброе утро' }] },
      { ...baseRule, id: 'daily-ai', trigger: 'daily', actions: [{ type: 'run-ai', prompt: 'Сделай сводку' }] },
      { ...baseRule, id: 'daily-tag', trigger: 'daily', actions: [{ type: 'add-tag', tag: 'x' }] },
    ];
    const actions = evaluateRules(rules, { type: 'daily' });
    expect(actions.map((a) => a.type)).toEqual(['notify', 'run-ai']);
  });

  it('неизвестный тип события пропускает все правила с причиной trigger', () => {
    const res = evaluateRulesDetailed([baseRule], { type: 'nope' as never, page: makePage() });
    expect(res.actions).toEqual([]);
    expect(res.skipped).toEqual([{ ruleId: 'r1', reason: 'trigger' }]);
  });

  it('match: any срабатывает при выполнении любого условия', () => {
    const rule: Rule = {
      ...baseRule,
      id: 'any-rule',
      match: 'any',
      conditions: [
        { type: 'tag', value: 'нет' },
        { type: 'contains', value: 'бюджет' },
      ],
    };
    expect(evaluateRules([rule], { type: 'page-save', page: makePage() })).toHaveLength(1);
  });
});

describe('применение действий (чистые функции)', () => {
  it('не мутирует исходную страницу и возвращает новую', () => {
    const page = makePage({ pinned: true });
    const snapshot = JSON.stringify(page);
    const res = applyActions(page, [{ type: 'add-tag', tag: 'новый' }], {
      now: new Date('2027-01-05T10:00:00.000Z'),
    });
    expect(JSON.stringify(page)).toBe(snapshot);
    expect(res.page).not.toBe(page);
    expect(res.changed).toBe(true);
    expect(res.page.tags).toEqual(['работа', 'новый']);
    expect(res.page.pinned).toBe(true);
    expect(res.page.edited).toBe('2027-01-05T10:00:00.000Z');
  });

  it('add-tag пропускает дубль без учёта регистра', () => {
    const res = applyActions(makePage(), [{ type: 'add-tag', tag: 'Работа' }]);
    expect(res.applied[0]).toEqual({
      action: { type: 'add-tag', tag: 'Работа' },
      status: 'skipped',
      reason: 'already-present',
    });
    expect(res.changed).toBe(false);
    expect(res.page.tags).toEqual(['работа']);
  });

  it('set-property создаёт properties и пропускает неизменное значение', () => {
    const res = applyActions(makePage({ properties: undefined }), [
      { type: 'set-property', key: 'status', value: 'done' },
      { type: 'set-property', key: 'status', value: 'done' },
    ]);
    expect(res.page.properties).toEqual({ status: 'done' });
    expect(res.applied.map((a) => a.status)).toEqual(['applied', 'skipped']);
    expect(res.applied[1].reason).toBe('unchanged');
  });

  it('append-block добавляет уникальный блок с детерминированным id', () => {
    const page = makePage({
      blocks: [{ id: 'rule-b1', type: 'p', text: 'Уже есть' }],
    });
    const res = applyActions(
      page,
      [
        { type: 'append-block', text: 'Новый абзац' },
        { type: 'append-block', text: 'Задача', blockType: 'todo' },
      ],
      { idPrefix: 'rule' },
    );
    expect(res.page.blocks).toHaveLength(3);
    expect(res.page.blocks[1]).toEqual({ id: 'rule-b2', type: 'p', text: 'Новый абзац' });
    expect(res.page.blocks[2]).toEqual({
      id: 'rule-b3',
      type: 'todo',
      text: 'Задача',
      checked: false,
    });
    const badType = applyActions(makePage(), [
      { type: 'append-block', text: 'Текст', blockType: 'canvas' },
    ]);
    expect(badType.page.blocks[badType.page.blocks.length - 1].type).toBe('p');
  });

  it('apply-template применяет шаблон из массива и карты', () => {
    const template: RuleTemplate = {
      id: 'tpl-daily',
      titlePrefix: 'Дневник: ',
      tags: ['дневник', 'работа'],
      blocks: [
        { type: 'h2', text: 'Итоги дня' },
        { type: 'p', text: 'Что сделано?' },
      ],
    };
    const asArray = applyActions(
      makePage({ title: 'Заметка' }),
      [{ type: 'apply-template', templateId: 'tpl-daily' }],
      { templates: [template], idPrefix: 'tpl' },
    );
    expect(asArray.page.title).toBe('Дневник: Заметка');
    expect(asArray.page.tags).toEqual(['работа', 'дневник']);
    expect(asArray.page.blocks.slice(-2)).toEqual([
      { id: 'tpl-b1', type: 'h2', text: 'Итоги дня' },
      { id: 'tpl-b2', type: 'p', text: 'Что сделано?' },
    ]);

    const asMap = applyActions(
      makePage({ title: 'Заметка' }),
      [{ type: 'apply-template', templateId: 'tpl-daily' }],
      { templates: { 'tpl-daily': template } },
    );
    expect(asMap.page.title).toBe('Дневник: Заметка');

    const missing = applyActions(makePage(), [
      { type: 'apply-template', templateId: 'нет' },
    ]);
    expect(missing.applied[0]).toEqual({
      action: { type: 'apply-template', templateId: 'нет' },
      status: 'skipped',
      reason: 'template-not-found',
    });
    expect(missing.changed).toBe(false);
  });

  it('notify и run-ai собираются отдельно и не меняют страницу', () => {
    const res = applyActions(makePage(), [
      { type: 'notify', message: 'Проверьте задачу' },
      { type: 'run-ai', prompt: 'Суммаризируй' },
    ]);
    expect(res.notifications).toEqual(['Проверьте задачу']);
    expect(res.aiRequests).toEqual(['Суммаризируй']);
    expect(res.changed).toBe(false);
    expect(res.page.tags).toEqual(['работа']);
  });

  it('соблюдает лимит действий и пропускает некорректные действия', () => {
    const res = applyActions(
      makePage(),
      [
        { type: 'notify', message: '1' },
        { type: 'notify', message: '2' },
        { type: 'notify', message: '3' },
      ],
      { maxActions: 2 },
    );
    expect(res.applied.map((a) => a.status)).toEqual(['applied', 'applied', 'skipped']);
    expect(res.applied[2].reason).toBe('limit-exceeded');
    expect(res.notifications).toEqual(['1', '2']);

    const invalid = applyActions(makePage(), [null as never]);
    expect(invalid.applied[0].status).toBe('skipped');
    expect(invalid.applied[0].reason).toBe('invalid-action');
  });

  it('без now не меняет edited и поддерживает все типы действий', () => {
    const page = makePage({ edited: '2027-01-01T00:00:00.000Z' });
    expect(ACTION_TYPES).toContain('run-ai');
    expect(RULE_BLOCK_TYPES).toContain('todo');
    const res = applyActions(page, [{ type: 'add-tag', tag: 'x' }]);
    expect(res.changed).toBe(true);
    expect(res.page.edited).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('журнал срабатываний и лимиты петель', () => {
  it('журнал хранит срабатывания и уважает лимит записей', () => {
    const journal = new RuleJournal(2);
    journal.add({ ruleId: 'r1', trigger: 'page-save', actionCount: 1, status: 'fired', at: '2027-01-05T10:00:00.000Z', atMs: 1000 });
    journal.add({ ruleId: 'r2', trigger: 'page-save', actionCount: 2, status: 'fired', at: '2027-01-05T10:00:01.000Z', atMs: 2000 });
    journal.add({ ruleId: 'r3', trigger: 'page-save', actionCount: 0, status: 'skipped', reason: 'loop_limit', at: '2027-01-05T10:00:02.000Z', atMs: 3000 });
    expect(journal.size).toBe(2);
    expect(journal.entriesList().map((e) => e.ruleId)).toEqual(['r2', 'r3']);
    expect(journal.entriesList()[0].seq).toBe(2);
    expect(journal.countRecent('r2', undefined, 5000, 4000)).toBe(1);
    expect(journal.countRecent('r2', undefined, 500, 4000)).toBe(0);
    expect(journal.countRecent('r3', undefined, 5000, 4000)).toBe(0);
    journal.clear();
    expect(journal.entriesList()).toEqual([]);
  });

  it('dispatch записывает срабатывания в журнал', () => {
    const engine = createAutomationEngine({ rules: [baseRule] });
    const res = engine.dispatch({
      type: 'page-save',
      page: makePage(),
      now: '2027-01-05T10:00:00.000Z',
    });
    expect(res.actions).toHaveLength(1);
    expect(res.journalEntries).toHaveLength(1);
    expect(res.journalEntries[0]).toMatchObject({
      ruleId: 'r1',
      pageId: 'p1',
      trigger: 'page-save',
      actionCount: 1,
      status: 'fired',
      at: '2027-01-05T10:00:00.000Z',
    });
    expect(engine.getJournal()).toHaveLength(1);
    expect(engine.getRules()).toEqual([baseRule]);
  });

  it('не срабатывает при повторном dispatch чаще maxRunsPerRule и пишет loop_limit', () => {
    const engine = new AutomationEngine({
      rules: [baseRule],
      limits: { maxRunsPerRule: 2, windowMs: 10_000 },
    });
    const now = '2027-01-05T10:00:00.000Z';
    expect(engine.dispatch({ type: 'page-save', page: makePage(), now }).actions).toHaveLength(1);
    expect(engine.dispatch({ type: 'page-save', page: makePage(), now }).actions).toHaveLength(1);
    const third = engine.dispatch({ type: 'page-save', page: makePage(), now });
    expect(third.actions).toEqual([]);
    expect(third.skipped).toEqual([{ ruleId: 'r1', reason: 'loop_limit' }]);
    expect(third.journalEntries).toHaveLength(1);
    expect(third.journalEntries[0].status).toBe('skipped');
    expect(third.journalEntries[0].reason).toBe('loop_limit');

    // Другая страница не ограничена.
    const otherPage = engine.dispatch({
      type: 'page-save',
      page: makePage({ id: 'p2' }),
      now,
    });
    expect(otherPage.actions).toHaveLength(1);
  });

  it('после истечения окна windowMs правило снова срабатывает', () => {
    const engine = createAutomationEngine({
      rules: [baseRule],
      limits: { maxRunsPerRule: 1, windowMs: 1000 },
    });
    const page = makePage();
    expect(engine.dispatch({ type: 'page-save', page, now: '2027-01-05T10:00:00.000Z' }).actions).toHaveLength(1);
    expect(engine.dispatch({ type: 'page-save', page, now: '2027-01-05T10:00:00.500Z' }).actions).toEqual([]);
    expect(engine.dispatch({ type: 'page-save', page, now: '2027-01-05T10:00:02.000Z' }).actions).toHaveLength(1);
  });

  it('ограничивает число сработавших правил за одно событие', () => {
    const rules: Rule[] = [
      { ...baseRule, id: 'a', actions: [{ type: 'notify', message: 'A' }] },
      { ...baseRule, id: 'b', actions: [{ type: 'notify', message: 'B' }] },
      { ...baseRule, id: 'c', actions: [{ type: 'notify', message: 'C' }] },
    ];
    const engine = createAutomationEngine({
      rules,
      limits: { maxFiredPerEvent: 2 },
    });
    const res = engine.dispatch({ type: 'page-save', page: makePage(), now: '2027-01-05T10:00:00.000Z' });
    expect(res.fired.map((f) => f.ruleId)).toEqual(['a', 'b']);
    expect(res.skipped).toEqual([{ ruleId: 'c', reason: 'event_limit' }]);
    expect(res.actions.map((a) => a.ruleId)).toEqual(['a', 'b']);
  });

  it('обычные пропуски (триггер/условия) не попадают в журнал', () => {
    const rules: Rule[] = [
      baseRule,
      { ...baseRule, id: 'r2', trigger: 'page-create' },
      { ...baseRule, id: 'r3', conditions: [{ type: 'tag', value: 'нет' }] },
    ];
    const engine = createAutomationEngine({ rules });
    const res = engine.dispatch({ type: 'page-save', page: makePage(), now: '2027-01-05T10:00:00.000Z' });
    expect(res.journalEntries).toHaveLength(1);
    expect(engine.getJournal().map((e) => e.ruleId)).toEqual(['r1']);
  });

  it('setRules, clearJournal и лимиты по умолчанию', () => {
    const engine = createAutomationEngine();
    expect(engine.getLimits()).toEqual(DEFAULT_LOOP_LIMITS);
    expect(TRIGGERS).toHaveLength(6);
    engine.setRules([baseRule]);
    expect(engine.getRules()).toEqual([baseRule]);
    engine.dispatch({ type: 'page-save', page: makePage(), now: '2027-01-05T10:00:00.000Z' });
    expect(engine.getJournal()).toHaveLength(1);
    engine.clearJournal();
    expect(engine.getJournal()).toEqual([]);
    engine.setRules([]);
    expect(engine.getRules()).toEqual([]);
  });
});
