import { tr } from './i18n';
/**
 * Правила автоматизации «Если → То» (P2-32) для itsnotes.
 *
 * Чистый core-модуль без DOM, сети и побочных эффектов: модель Rule
 * (триггер, условия, действия), разбор/валидация JSON, вычисление правил на
 * событие (evaluateRules), применение действий к Page-подобным объектам без
 * мутации (applyActions), журнал срабатываний и защита от петель (RuleJournal,
 * AutomationEngine). Внешние побочные действия (notify, run-ai) возвращаются
 * вызывающему коду как запросы и не выполняются внутри модуля.
 */

import type { Block, BlockType, Page } from './types';

/* ------------------------------------------------------------------ */
/* Модель                                                              */
/* ------------------------------------------------------------------ */

export type Trigger = 'page-create' | 'page-save' | 'tag-added' | 'daily' | 'schedule' | 'prop-changed';

export const TRIGGERS: readonly Trigger[] = Object.freeze([
  'page-create',
  'page-save',
  'tag-added',
  'daily',
  'schedule',
  'prop-changed',
]);

const KNOWN_TRIGGERS: ReadonlySet<string> = new Set<string>(TRIGGERS);

export type ConditionType = 'tag' | 'field' | 'section' | 'contains';

export const CONDITION_TYPES: readonly ConditionType[] = Object.freeze([
  'tag',
  'field',
  'section',
  'contains',
]);

const KNOWN_CONDITION_TYPES: ReadonlySet<string> = new Set<string>(CONDITION_TYPES);

export interface RuleCondition {
  /** Тип условия. */
  type: ConditionType;
  /** Тег / имя свойства / заголовок раздела / подстрока. */
  value: string;
  /** Для `field`: ожидаемое значение свойства (без equals — свойство непустое). */
  equals?: string;
  /** Инвертировать результат условия. */
  negate?: boolean;
  /** Учитывать регистр (по умолчанию — нет). */
  caseSensitive?: boolean;
}

export type ActionType =
  | 'apply-template'
  | 'add-tag'
  | 'append-block'
  | 'notify'
  | 'set-property'
  | 'run-ai';

export const ACTION_TYPES: readonly ActionType[] = Object.freeze([
  'apply-template',
  'add-tag',
  'append-block',
  'notify',
  'set-property',
  'run-ai',
]);

const KNOWN_ACTION_TYPES: ReadonlySet<string> = new Set<string>(ACTION_TYPES);

/** Типы блоков, которые разрешено добавлять правилами. */
export const RULE_BLOCK_TYPES: readonly BlockType[] = Object.freeze([
  'p',
  'h1',
  'h2',
  'h3',
  'bullets',
  'ordered',
  'todo',
  'quote',
  'callout',
  'code',
  'divider',
]);

const KNOWN_RULE_BLOCK_TYPES: ReadonlySet<string> = new Set<string>(RULE_BLOCK_TYPES);

export type RuleAction =
  | { type: 'add-tag'; tag: string }
  | { type: 'set-property'; key: string; value: string }
  | { type: 'append-block'; text: string; blockType?: BlockType }
  | { type: 'apply-template'; templateId: string }
  | { type: 'notify'; message: string }
  | { type: 'run-ai'; prompt: string };

export interface Rule {
  /** Уникальный id правила. */
  id: string;
  /** Человекочитаемое название. */
  name: string;
  /** Выключенное правило не срабатывает; по умолчанию включено. */
  enabled?: boolean;
  /** Событие-триггер. */
  trigger: Trigger;
  /**
   * Уточнение триггера: для `tag-added` — конкретный тег, для `prop-changed` —
   * имя свойства, для `schedule` — имя расписания.
   */
  triggerFilter?: string;
  conditions?: RuleCondition[];
  /** Как объединять условия: `all` (по умолчанию) или `any`. */
  match?: 'all' | 'any';
  /** Действия, выполняемые при срабатывании. */
  actions: RuleAction[];
  /** Описание правила (необязательно). */
  description?: string;
}

/** Минимальный Page-подобный объект; Page из types.ts ему структурно соответствует. */
export interface RulePage {
  id: string;
  title: string;
  tags: string[];
  blocks: Block[];
  created?: string;
  edited?: string;
  properties?: Record<string, string>;
  parent?: string;
  pinned?: boolean;
  fileName?: string;
}

export interface RuleEvent {
  type: Trigger;
  /** Страница события (обязательна для условий и действий над страницей). */
  page?: RulePage;
  /** Для `tag-added`: добавленный тег. */
  tag?: string;
  /** Для `prop-changed`: имя свойства. */
  field?: string;
  /** Для `prop-changed`: новое значение. */
  value?: string;
  /** Для `prop-changed`: прежнее значение. */
  previousValue?: string;
  /** Для `schedule` / `daily`: имя расписания. */
  schedule?: string;
  /** Момент события (ISO-строка или Date) — для журнала и лимитов. */
  now?: Date | string;
}

/** Действие с указанием правила-источника. */
export type TriggeredAction = RuleAction & { ruleId: string };

export type SkipReason =
  | 'disabled'
  | 'trigger'
  | 'trigger_filter'
  | 'no_page'
  | 'condition'
  | 'loop_limit'
  | 'event_limit';

export interface FiredRuleInfo {
  ruleId: string;
  ruleName: string;
  actions: RuleAction[];
}

export interface SkippedRuleInfo {
  ruleId: string;
  reason: SkipReason;
}

export interface EvaluateResult {
  actions: TriggeredAction[];
  fired: FiredRuleInfo[];
  skipped: SkippedRuleInfo[];
}

/* ------------------------------------------------------------------ */
/* Вспомогательные функции                                             */
/* ------------------------------------------------------------------ */

function normalizeTag(value: string): string {
  return String(value ?? '').replace(/^#+/, '').trim().toLowerCase();
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function compareText(a: string, b: string, caseSensitive: boolean): boolean {
  if (caseSensitive) return a === b;
  return a.toLowerCase() === b.toLowerCase();
}

function containsText(haystack: string, needle: string, caseSensitive: boolean): boolean {
  if (caseSensitive) return haystack.includes(needle);
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function pageFullText(page: RulePage): string {
  const parts: string[] = [page.title ?? ''];
  for (const block of page.blocks ?? []) {
    if (block && typeof block.text === 'string') parts.push(block.text);
  }
  return parts.join('\n');
}

/* ------------------------------------------------------------------ */
/* Условия и триггеры                                                  */
/* ------------------------------------------------------------------ */

/** Проверяет одно условие на странице. Пустое значение условия → false. */
export function evaluateCondition(condition: RuleCondition, page: RulePage | undefined): boolean {
  if (!condition || typeof condition !== 'object') return false;
  const value = asString(condition.value);
  if (!value) return false;
  const caseSensitive = condition.caseSensitive === true;
  let result = false;

  if (page && typeof page === 'object') {
    if (condition.type === 'tag') {
      const wanted = normalizeTag(value);
      const tags = Array.isArray(page.tags) ? page.tags : [];
      result = tags.some((tag) => normalizeTag(String(tag ?? '')) === wanted);
    } else if (condition.type === 'field') {
      const props = page.properties && typeof page.properties === 'object' ? page.properties : {};
      const actual = props[value];
      if (condition.equals !== undefined) {
        const expected = String(condition.equals);
        result = actual !== undefined && compareText(String(actual), expected, caseSensitive);
      } else {
        result = actual !== undefined && String(actual).trim() !== '';
      }
    } else if (condition.type === 'section') {
      const blocks = Array.isArray(page.blocks) ? page.blocks : [];
      result = blocks.some((b) => {
        if (!b || typeof b !== 'object') return false;
        if (b.type !== 'h1' && b.type !== 'h2' && b.type !== 'h3') return false;
        return containsText(String(b.text ?? ''), value, caseSensitive);
      });
    } else if (condition.type === 'contains') {
      result = containsText(pageFullText(page), value, caseSensitive);
    }
  }
  return condition.negate === true ? !result : result;
}

/** Проверяет набор условий с учётом match ('all' по умолчанию). */
export function evaluateConditions(
  conditions: readonly RuleCondition[] | undefined,
  page: RulePage | undefined,
  match: 'all' | 'any' = 'all',
): boolean {
  const list = Array.isArray(conditions) ? conditions : [];
  if (list.length === 0) return true;
  if (match === 'any') return list.some((c) => evaluateCondition(c, page));
  return list.every((c) => evaluateCondition(c, page));
}

function matchesTriggerFilter(rule: Rule, event: RuleEvent): boolean {
  const filter = asString(rule.triggerFilter);
  if (!filter) return true;
  if (event.type === 'tag-added') {
    return normalizeTag(event.tag ?? '') === normalizeTag(filter);
  }
  if (event.type === 'prop-changed') {
    return asString(event.field) === filter;
  }
  if (event.type === 'schedule' || event.type === 'daily') {
    return asString(event.schedule) === filter;
  }
  return false;
}

function ruleHasPageActions(rule: Rule): boolean {
  return rule.actions.some(
    (a) => a.type !== 'notify' && a.type !== 'run-ai',
  );
}

/* ------------------------------------------------------------------ */
/* Вычисление правил                                                   */
/* ------------------------------------------------------------------ */

interface DetailedEvaluation {
  result: EvaluateResult;
  /** Правила, прошедшие триггер и условия, в порядке объявления. */
  matched: Array<{ rule: Rule; actions: RuleAction[] }>;
}

function evaluateInternal(
  rules: readonly Rule[],
  event: RuleEvent,
  skipFilter?: (rule: Rule, firedSoFar: number) => SkipReason | null,
): DetailedEvaluation {
  const result: EvaluateResult = { actions: [], fired: [], skipped: [] };
  const matched: Array<{ rule: Rule; actions: RuleAction[] }> = [];
  const list = Array.isArray(rules) ? rules : [];
  if (!event || typeof event !== 'object' || !KNOWN_TRIGGERS.has(event.type)) {
    for (const rule of list) {
      if (rule && typeof rule === 'object' && typeof rule.id === 'string') {
        result.skipped.push({ ruleId: rule.id, reason: 'trigger' });
      }
    }
    return { result, matched };
  }

  for (const rule of list) {
    if (!rule || typeof rule !== 'object' || typeof rule.id !== 'string') continue;
    const skip = (reason: SkipReason): void => {
      result.skipped.push({ ruleId: rule.id, reason });
    };
    if (rule.enabled === false) {
      skip('disabled');
      continue;
    }
    if (rule.trigger !== event.type) {
      skip('trigger');
      continue;
    }
    if (!matchesTriggerFilter(rule, event)) {
      skip('trigger_filter');
      continue;
    }
    if (skipFilter) {
      const custom = skipFilter(rule, matched.length);
      if (custom) {
        skip(custom);
        continue;
      }
    }

    const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
    if (conditions.length > 0 && !event.page) {
      skip(event.page === undefined ? 'no_page' : 'condition');
      continue;
    }
    if (!evaluateConditions(conditions, event.page, rule.match === 'any' ? 'any' : 'all')) {
      skip('condition');
      continue;
    }
    if (!event.page && ruleHasPageActions(rule)) {
      skip('no_page');
      continue;
    }
    const actions = Array.isArray(rule.actions)
      ? rule.actions.filter((a: RuleAction): a is RuleAction => !!a && typeof a === 'object')
      : [];
    matched.push({ rule, actions });
    result.fired.push({ ruleId: rule.id, ruleName: rule.name, actions });
    for (const action of actions) {
      result.actions.push({ ...action, ruleId: rule.id } as TriggeredAction);
    }
  }
  return { result, matched };
}

/**
 * Вычисляет правила на событие и возвращает список действий (каждое действие
 * помечено ruleId правила-источника). Чистая функция без журнала и лимитов:
 * проверяет включённость, триггер (с triggerFilter), условия и наличие
 * страницы для действий над страницей.
 */
export function evaluateRules(rules: readonly Rule[], event: RuleEvent): TriggeredAction[] {
  return evaluateInternal(rules, event).result.actions;
}

/** Подробный результат вычисления: действия, сработавшие и пропущенные правила. */
export function evaluateRulesDetailed(rules: readonly Rule[], event: RuleEvent): EvaluateResult {
  return evaluateInternal(rules, event).result;
}

/* ------------------------------------------------------------------ */
/* Применение действий к странице (чистые функции)                     */
/* ------------------------------------------------------------------ */

export interface RuleTemplateBlock {
  type: BlockType;
  text: string;
}

/** Описание шаблона для действия apply-template. */
export interface RuleTemplate {
  id: string;
  titlePrefix?: string;
  tags?: string[];
  blocks?: RuleTemplateBlock[];
}

export interface ApplyOptions {
  /** Момент применения (для edited); если не задан — edited не меняется. */
  now?: Date | string;
  /** Шаблоны для apply-template: массив или карта по id. */
  templates?: readonly RuleTemplate[] | Record<string, RuleTemplate>;
  /** Префикс id новых блоков; по умолчанию `rule`. */
  idPrefix?: string;
  /** Лимит числа действий за один вызов; по умолчанию 50. */
  maxActions?: number;
}

export type AppliedStatus = 'applied' | 'skipped';

export interface AppliedAction {
  action: RuleAction;
  status: AppliedStatus;
  reason?: string;
}

export interface ApplyResult {
  /** Новая страница (вход не мутирован). */
  page: RulePage;
  /** Статус каждого действия в порядке применения. */
  applied: AppliedAction[];
  /** Сообщения для показа пользователю (действия notify). */
  notifications: string[];
  /** Запросы к ИИ для внешнего исполнения (действия run-ai). */
  aiRequests: string[];
  /** Были ли фактические изменения страницы. */
  changed: boolean;
}

function clonePage(page: RulePage): RulePage {
  const copy: RulePage = {
    ...page,
    tags: Array.isArray(page.tags) ? [...page.tags] : [],
    blocks: Array.isArray(page.blocks)
      ? page.blocks.map((b) => (b && typeof b === 'object' ? { ...b } : b))
      : [],
  };
  if (page.properties && typeof page.properties === 'object') {
    copy.properties = { ...page.properties };
  }
  return copy;
}

function findTemplate(
  templates: ApplyOptions['templates'],
  templateId: string,
): RuleTemplate | undefined {
  if (!templates) return undefined;
  if (Array.isArray(templates)) {
    return templates.find((t) => t && t.id === templateId);
  }
  const map = templates as Record<string, RuleTemplate>;
  return Object.prototype.hasOwnProperty.call(map, templateId) ? map[templateId] : undefined;
}

function nextBlockId(page: RulePage, prefix: string, counter: { value: number }): string {
  const existing = new Set<string>();
  for (const b of page.blocks ?? []) if (b && typeof b.id === 'string') existing.add(b.id);
  let id = '';
  do {
    counter.value += 1;
    id = `${prefix}-b${counter.value}`;
  } while (existing.has(id));
  return id;
}

function makeRuleBlock(id: string, type: BlockType, text: string): Block {
  const block: Block = { id, type, text };
  if (type === 'todo') block.checked = false;
  return block;
}

/**
 * Применяет действия правил к Page-подобному объекту, не мутируя вход:
 * add-tag, set-property, append-block, apply-template изменяют копию страницы;
 * notify и run-ai только собираются в notifications / aiRequests.
 * При отсутствии шаблона, дубле тега, неизменном значении свойства или
 * превышении лимита действие получает статус skipped с причиной.
 */
export function applyActions(
  page: RulePage,
  actions: readonly RuleAction[],
  options: ApplyOptions = {},
): ApplyResult {
  const working = clonePage(page);
  const applied: AppliedAction[] = [];
  const notifications: string[] = [];
  const aiRequests: string[] = [];
  let changed = false;
  const maxActions =
    typeof options.maxActions === 'number' && Number.isFinite(options.maxActions) && options.maxActions >= 0
      ? Math.floor(options.maxActions)
      : 50;
  const prefix =
    typeof options.idPrefix === 'string' && options.idPrefix.trim()
      ? options.idPrefix.trim()
      : 'rule';
  const counter = { value: 0 };
  const list = Array.isArray(actions) ? actions : [];

  for (let i = 0; i < list.length; i += 1) {
    const action = list[i];
    if (!action || typeof action !== 'object') {
      applied.push({
        action: { type: 'notify', message: '' },
        status: 'skipped',
        reason: 'invalid-action',
      });
      continue;
    }
    if (i >= maxActions) {
      applied.push({ action, status: 'skipped', reason: 'limit-exceeded' });
      continue;
    }

    if (action.type === 'add-tag') {
      const tag = String(action.tag ?? '').trim();
      if (!tag) {
        applied.push({ action, status: 'skipped', reason: 'empty-tag' });
        continue;
      }
      const exists = working.tags.some((t) => normalizeTag(String(t ?? '')) === normalizeTag(tag));
      if (exists) {
        applied.push({ action, status: 'skipped', reason: 'already-present' });
        continue;
      }
      working.tags.push(tag);
      changed = true;
      applied.push({ action, status: 'applied' });
      continue;
    }

    if (action.type === 'set-property') {
      const key = String(action.key ?? '').trim();
      if (!key) {
        applied.push({ action, status: 'skipped', reason: 'empty-key' });
        continue;
      }
      const value = String(action.value ?? '');
      if (!working.properties) working.properties = {};
      if (working.properties[key] === value) {
        applied.push({ action, status: 'skipped', reason: 'unchanged' });
        continue;
      }
      working.properties[key] = value;
      changed = true;
      applied.push({ action, status: 'applied' });
      continue;
    }

    if (action.type === 'append-block') {
      const text = typeof action.text === 'string' ? action.text : '';
      if (!text.trim()) {
        applied.push({ action, status: 'skipped', reason: 'empty-text' });
        continue;
      }
      const requested = action.blockType ?? 'p';
      const blockType: BlockType = KNOWN_RULE_BLOCK_TYPES.has(requested) ? requested : 'p';
      const id = nextBlockId(working, prefix, counter);
      working.blocks.push(makeRuleBlock(id, blockType, text));
      changed = true;
      applied.push({ action, status: 'applied' });
      continue;
    }

    if (action.type === 'apply-template') {
      const templateId = String(action.templateId ?? '').trim();
      const template = templateId ? findTemplate(options.templates, templateId) : undefined;
      if (!template) {
        applied.push({ action, status: 'skipped', reason: 'template-not-found' });
        continue;
      }
      let templateChanged = false;
      const prefixText = typeof template.titlePrefix === 'string' ? template.titlePrefix : '';
      if (prefixText.trim() && !working.title.startsWith(prefixText)) {
        working.title = `${prefixText}${working.title}`;
        templateChanged = true;
      }
      for (const rawTag of Array.isArray(template.tags) ? template.tags : []) {
        const tag = String(rawTag ?? '').trim();
        if (!tag) continue;
        const exists = working.tags.some(
          (t) => normalizeTag(String(t ?? '')) === normalizeTag(tag),
        );
        if (!exists) {
          working.tags.push(tag);
          templateChanged = true;
        }
      }
      for (const rawBlock of Array.isArray(template.blocks) ? template.blocks : []) {
        if (!rawBlock || typeof rawBlock !== 'object') continue;
        const type: BlockType = KNOWN_RULE_BLOCK_TYPES.has(rawBlock.type) ? rawBlock.type : 'p';
        const text = typeof rawBlock.text === 'string' ? rawBlock.text : '';
        if (!text.trim() && type !== 'divider') continue;
        const id = nextBlockId(working, prefix, counter);
        working.blocks.push(makeRuleBlock(id, type, text));
        templateChanged = true;
      }
      if (!templateChanged) {
        applied.push({ action, status: 'skipped', reason: 'template-no-changes' });
        continue;
      }
      changed = true;
      applied.push({ action, status: 'applied' });
      continue;
    }

    if (action.type === 'notify') {
      const message = typeof action.message === 'string' ? action.message.trim() : '';
      if (!message) {
        applied.push({ action, status: 'skipped', reason: 'empty-message' });
        continue;
      }
      notifications.push(message);
      applied.push({ action, status: 'applied' });
      continue;
    }

    if (action.type === 'run-ai') {
      const prompt = typeof action.prompt === 'string' ? action.prompt.trim() : '';
      if (!prompt) {
        applied.push({ action, status: 'skipped', reason: 'empty-prompt' });
        continue;
      }
      aiRequests.push(prompt);
      applied.push({ action, status: 'applied' });
      continue;
    }

    applied.push({ action, status: 'skipped', reason: 'unknown-action' });
  }

  if (changed && options.now !== undefined) {
    const date = options.now instanceof Date ? options.now : new Date(options.now);
    if (!Number.isNaN(date.getTime())) working.edited = date.toISOString();
  }
  return { page: working, applied, notifications, aiRequests, changed };
}

/* ------------------------------------------------------------------ */
/* Разбор и валидация JSON                                             */
/* ------------------------------------------------------------------ */

export interface RuleParseError {
  /** Индекс правила в списке (если применимо). */
  index?: number;
  /** Путь к полю, например `rules[0].actions[1].tag`. */
  path: string;
  /** Описание ошибки. */
  message: string;
}

export interface ParseRuleResult {
  rule?: Rule;
  errors: string[];
}

const RULE_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_RULES = 500;
const MAX_CONDITIONS = 20;
const MAX_ACTIONS = 20;
const MAX_TEXT_LENGTH = 2000;

function parseCondition(raw: unknown, path: string, errors: string[]): RuleCondition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(tr("{0}: условие должно быть объектом.", path));
    return null;
  }
  const o = raw as Record<string, unknown>;
  const type = asString(o.type) as ConditionType;
  if (!KNOWN_CONDITION_TYPES.has(type)) {
    errors.push(tr("{0}.type: неизвестный тип условия «{1}».", path, String(o.type ?? '')));
    return null;
  }
  const value = asString(o.value);
  if (!value) {
    errors.push(tr("{0}.value: значение условия не может быть пустым.", path));
    return null;
  }
  if (value.length > MAX_TEXT_LENGTH) {
    errors.push(tr("{0}.value: значение условия слишком длинное.", path));
    return null;
  }
  const condition: RuleCondition = { type, value };
  if (o.equals !== undefined && o.equals !== null) {
    if (typeof o.equals !== 'string') {
      errors.push(tr("{0}.equals: должно быть строкой.", path));
      return null;
    }
    condition.equals = o.equals;
  }
  if (o.negate !== undefined) {
    if (typeof o.negate !== 'boolean') {
      errors.push(tr("{0}.negate: должно быть булевым.", path));
      return null;
    }
    condition.negate = o.negate;
  }
  if (o.caseSensitive !== undefined) {
    if (typeof o.caseSensitive !== 'boolean') {
      errors.push(tr("{0}.caseSensitive: должно быть булевым.", path));
      return null;
    }
    condition.caseSensitive = o.caseSensitive;
  }
  return condition;
}

function parseAction(raw: unknown, path: string, errors: string[]): RuleAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(tr("{0}: действие должно быть объектом.", path));
    return null;
  }
  const o = raw as Record<string, unknown>;
  const type = asString(o.type) as ActionType;
  if (!KNOWN_ACTION_TYPES.has(type)) {
    errors.push(tr("{0}.type: неизвестный тип действия «{1}».", path, String(o.type ?? '')));
    return null;
  }
  const textField = (field: string): string | null => {
    const value = asString(o[field]);
    if (!value) {
      errors.push(tr("{0}.{1}: не может быть пустым.", path, field));
      return null;
    }
    if (value.length > MAX_TEXT_LENGTH) {
      errors.push(tr("{0}.{1}: слишком длинное значение.", path, field));
      return null;
    }
    return value;
  };

  if (type === 'add-tag') {
    const tag = textField('tag');
    if (!tag) return null;
    const clean = tag.replace(/^#+/, '');
    if (!clean) {
      errors.push(tr("{0}.tag: тег не может состоять только из #.", path));
      return null;
    }
    return { type, tag: clean };
  }
  if (type === 'set-property') {
    const key = textField('key');
    if (!key) return null;
    if (o.value === undefined || typeof o.value !== 'string') {
      errors.push(tr("{0}.value: значение свойства должно быть строкой.", path));
      return null;
    }
    if (o.value.length > MAX_TEXT_LENGTH) {
      errors.push(tr("{0}.value: слишком длинное значение свойства.", path));
      return null;
    }
    return { type, key, value: o.value };
  }
  if (type === 'append-block') {
    const text = textField('text');
    if (!text) return null;
    let blockType: BlockType | undefined;
    if (o.blockType !== undefined && o.blockType !== null) {
      const bt = asString(o.blockType);
      if (!KNOWN_RULE_BLOCK_TYPES.has(bt)) {
        errors.push(tr("{0}.blockType: недопустимый тип блока «{1}».", path, bt));
        return null;
      }
      blockType = bt as BlockType;
    }
    const action: RuleAction = { type, text };
    if (blockType) action.blockType = blockType;
    return action;
  }
  if (type === 'apply-template') {
    const templateId = textField('templateId');
    if (!templateId) return null;
    return { type, templateId };
  }
  if (type === 'notify') {
    const message = textField('message');
    if (!message) return null;
    return { type, message };
  }
  const prompt = textField('prompt');
  if (!prompt) return null;
  return { type: 'run-ai', prompt };
}

/**
 * Разбирает и валидирует одно правило из объекта или JSON-строки.
 * Возвращает нормализованное правило и список ошибок; при ошибках rule не
 * возвращается, но errors содержит все найденные причины.
 */
export function parseRule(raw: unknown): ParseRuleResult {
  const errors: string[] = [];
  let value: unknown = raw;
  if (typeof value === 'string') {
    const text = value.replace(/^\uFEFF/, '').trim();
    if (!text) return { errors: [tr("Правило пусто.")] };
    try {
      value = JSON.parse(text);
    } catch (e) {
      return {
        errors: [tr("Правило: некорректный JSON — {0}", e instanceof Error ? e.message : String(e))],
      };
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { errors: [tr("Правило должно быть объектом.")] };
  }
  const o = value as Record<string, unknown>;

  const id = asString(o.id);
  if (!id) errors.push(tr("Не заполнен идентификатор правила (id)."));
  else if (!RULE_ID_RE.test(id)) {
    errors.push(
      tr("Некорректный id правила «{0}»: допустимы строчные латинские буквы, цифры, дефис, подчёркивание и точка.", id),
    );
  }

  const name = asString(o.name);
  if (!name) errors.push(tr("У правила «{0}» не заполнено название (name).", id || '?'));
  else if (name.length > 200) errors.push(tr("Название правила длиннее 200 символов."));

  let enabled: boolean | undefined;
  if (o.enabled !== undefined) {
    if (typeof o.enabled !== 'boolean') errors.push(tr("Поле enabled должно быть булевым."));
    else enabled = o.enabled;
  }

  const trigger = asString(o.trigger) as Trigger;
  if (!KNOWN_TRIGGERS.has(trigger)) {
    errors.push(tr("Неизвестный триггер правила «{0}».", String(o.trigger ?? '')));
  }

  let triggerFilter: string | undefined;
  if (o.triggerFilter !== undefined && o.triggerFilter !== null) {
    if (typeof o.triggerFilter !== 'string') {
      errors.push(tr("Поле triggerFilter должно быть строкой."));
    } else if (o.triggerFilter.trim()) {
      triggerFilter = o.triggerFilter.trim();
    }
  }

  let description: string | undefined;
  if (o.description !== undefined && o.description !== null) {
    if (typeof o.description !== 'string') errors.push(tr("Поле description должно быть строкой."));
    else if (o.description.trim()) description = o.description.trim();
  }

  let match: 'all' | 'any' | undefined;
  if (o.match !== undefined && o.match !== null) {
    if (o.match !== 'all' && o.match !== 'any') {
      errors.push(tr("Поле match должно быть «all» или «any»."));
    } else {
      match = o.match;
    }
  }

  const conditions: RuleCondition[] = [];
  if (o.conditions !== undefined) {
    if (!Array.isArray(o.conditions)) {
      errors.push(tr("Поле conditions должно быть массивом."));
    } else if (o.conditions.length > MAX_CONDITIONS) {
      errors.push(tr("Слишком много условий (максимум {0}).", MAX_CONDITIONS));
    } else {
      o.conditions.forEach((rawCondition, index) => {
        const cond = parseCondition(rawCondition, `conditions[${index}]`, errors);
        if (cond) conditions.push(cond);
      });
    }
  }

  const actions: RuleAction[] = [];
  if (!Array.isArray(o.actions)) {
    errors.push(tr("Поле actions должно быть массивом."));
  } else if (o.actions.length === 0) {
    errors.push(tr("У правила должно быть хотя бы одно действие."));
  } else if (o.actions.length > MAX_ACTIONS) {
    errors.push(tr("Слишком много действий (максимум {0}).", MAX_ACTIONS));
  } else {
    o.actions.forEach((rawAction, index) => {
      const action = parseAction(rawAction, `actions[${index}]`, errors);
      if (action) actions.push(action);
    });
  }

  if (errors.length > 0) return { errors };
  const rule: Rule = { id, name, trigger, actions };
  if (enabled !== undefined) rule.enabled = enabled;
  if (triggerFilter !== undefined) rule.triggerFilter = triggerFilter;
  if (description !== undefined) rule.description = description;
  if (match !== undefined) rule.match = match;
  if (conditions.length > 0) rule.conditions = conditions;
  return { rule, errors: [] };
}

export interface ParseRulesResult {
  rules: Rule[];
  errors: RuleParseError[];
}

/**
 * Разбирает список правил из JSON-строки (массив или объект `{ rules: [...] }`)
 * либо из готового массива. Невалидные правила пропускаются с описанием ошибок;
 * дубли id отклоняются; лишние правила сверх лимита (500) отбрасываются.
 */
export function parseRules(raw: unknown): ParseRulesResult {
  const errors: RuleParseError[] = [];
  const rules: Rule[] = [];
  let value: unknown = raw;

  if (typeof value === 'string') {
    const text = value.replace(/^\uFEFF/, '').trim();
    if (!text) return { rules: [], errors: [{ path: 'rules', message: tr("Список правил пуст.") }] };
    try {
      value = JSON.parse(text);
    } catch (e) {
      return {
        rules: [],
        errors: [
          {
            path: 'rules',
            message: tr("Некорректный JSON — {0}", e instanceof Error ? e.message : String(e)),
          },
        ],
      };
    }
  }

  let list: unknown;
  if (Array.isArray(value)) {
    list = value;
  } else if (value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).rules)) {
    list = (value as Record<string, unknown>).rules;
  } else {
    return {
      rules: [],
      errors: [{ path: 'rules', message: tr("Ожидается массив правил или объект с полем rules.") }],
    };
  }

  const array = list as unknown[];
  if (array.length > MAX_RULES) {
    errors.push({
      path: 'rules',
      message: tr("Слишком много правил ({0}); обработаны первые {1}.", array.length, MAX_RULES),
    });
  }
  const seenIds = new Set<string>();
  const limit = Math.min(array.length, MAX_RULES);
  for (let i = 0; i < limit; i += 1) {
    const parsed = parseRule(array[i]);
    if (!parsed.rule) {
      for (const message of parsed.errors) {
        errors.push({ index: i, path: `rules[${i}]`, message });
      }
      continue;
    }
    if (seenIds.has(parsed.rule.id)) {
      errors.push({
        index: i,
        path: `rules[${i}].id`,
        message: tr("Правило с id «{0}» уже встречается в списке.", parsed.rule.id),
      });
      continue;
    }
    seenIds.add(parsed.rule.id);
    rules.push(parsed.rule);
  }
  return { rules, errors };
}

/** Сериализует правила в отформатированный JSON (детерминированно). */
export function serializeRules(rules: readonly Rule[]): string {
  const list = Array.isArray(rules) ? rules : [];
  return JSON.stringify(list, null, 2);
}

/* ------------------------------------------------------------------ */
/* Журнал срабатываний и лимиты петель                                 */
/* ------------------------------------------------------------------ */

export interface LoopLimits {
  /** Максимум срабатываний одного правила на одну страницу за окно. */
  maxRunsPerRule: number;
  /** Окно защиты от петель в миллисекундах. */
  windowMs: number;
  /** Максимум сработавших правил за одно событие. */
  maxFiredPerEvent: number;
}

export const DEFAULT_LOOP_LIMITS: LoopLimits = Object.freeze({
  maxRunsPerRule: 3,
  windowMs: 60_000,
  maxFiredPerEvent: 50,
});

export interface RuleJournalEntry {
  readonly seq: number;
  readonly ruleId: string;
  readonly pageId?: string;
  readonly trigger: Trigger;
  readonly actionCount: number;
  readonly status: 'fired' | 'skipped';
  readonly reason?: SkipReason;
  /** Момент события в ISO (из event.now). */
  readonly at: string;
}

interface JournalInternalEntry extends RuleJournalEntry {
  readonly atMs: number;
}

/** Кольцевой журнал срабатываний правил с подсчётом за окно времени. */
export class RuleJournal {
  private readonly entries: JournalInternalEntry[] = [];
  private readonly maxEntries: number;
  private seq = 0;

  constructor(maxEntries = 1000) {
    this.maxEntries =
      typeof maxEntries === 'number' && Number.isFinite(maxEntries) && maxEntries >= 0
        ? Math.floor(maxEntries)
        : 1000;
  }

  get size(): number {
    return this.entries.length;
  }

  add(entry: Omit<RuleJournalEntry, 'seq' | 'at'> & { at: string; atMs?: number }): RuleJournalEntry {
    this.seq += 1;
    const atMs =
      typeof entry.atMs === 'number' && Number.isFinite(entry.atMs)
        ? entry.atMs
        : new Date(entry.at).getTime();
    const full: JournalInternalEntry = {
      seq: this.seq,
      ruleId: entry.ruleId,
      trigger: entry.trigger,
      actionCount: entry.actionCount,
      status: entry.status,
      at: entry.at,
      atMs: Number.isFinite(atMs) ? atMs : 0,
      ...(entry.pageId !== undefined ? { pageId: entry.pageId } : {}),
      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
    };
    if (this.maxEntries > 0) {
      this.entries.push(full);
      while (this.entries.length > this.maxEntries) this.entries.shift();
    }
    return this.toPublic(full);
  }

  private toPublic(entry: JournalInternalEntry): RuleJournalEntry {
    const out: RuleJournalEntry = {
      seq: entry.seq,
      ruleId: entry.ruleId,
      trigger: entry.trigger,
      actionCount: entry.actionCount,
      status: entry.status,
      at: entry.at,
      ...(entry.pageId !== undefined ? { pageId: entry.pageId } : {}),
      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
    };
    return out;
  }

  /** Копия журнала в порядке добавления. */
  entriesList(): RuleJournalEntry[] {
    return this.entries.map((e) => this.toPublic(e));
  }

  /** Число срабатываний правила (на странице) в окне `windowMs` до `nowMs`. */
  countRecent(
    ruleId: string,
    pageId: string | undefined,
    windowMs: number,
    nowMs: number,
  ): number {
    let count = 0;
    const from = nowMs - Math.max(0, windowMs);
    for (const entry of this.entries) {
      if (entry.status !== 'fired') continue;
      if (entry.ruleId !== ruleId) continue;
      if (entry.pageId !== pageId) continue;
      if (entry.atMs > nowMs) continue;
      if (entry.atMs >= from) count += 1;
    }
    return count;
  }

  clear(): void {
    this.entries.length = 0;
  }
}

export interface AutomationEngineOptions {
  rules?: readonly Rule[];
  limits?: Partial<LoopLimits>;
  journal?: RuleJournal;
  /** Размер внутреннего журнала, если он не передан; по умолчанию 1000. */
  maxJournalEntries?: number;
}

export interface AutomationDispatchResult extends EvaluateResult {
  /** Новые записи журнала, добавленные этим вызовом. */
  journalEntries: RuleJournalEntry[];
}

function normalizeLimits(limits?: Partial<LoopLimits>): LoopLimits {
  const l = limits && typeof limits === 'object' ? limits : {};
  const positiveInt = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
  return {
    maxRunsPerRule: positiveInt(l.maxRunsPerRule, DEFAULT_LOOP_LIMITS.maxRunsPerRule),
    windowMs: positiveInt(l.windowMs, DEFAULT_LOOP_LIMITS.windowMs),
    maxFiredPerEvent: positiveInt(l.maxFiredPerEvent, DEFAULT_LOOP_LIMITS.maxFiredPerEvent),
  };
}

/**
 * Движок автоматизации: вычисляет правила на событие с учётом журнала и
 * лимитов петель. Одно и то же правило на одну страницу срабатывает не более
 * maxRunsPerRule раз за окно windowMs (по умолчанию 3 раза за 60 с); при
 * превышении правило пропускается с причиной loop_limit. За одно событие
 * срабатывает не более maxFiredPerEvent правил.
 */
export class AutomationEngine {
  private rules: Rule[];
  private readonly limits: LoopLimits;
  private readonly journal: RuleJournal;

  constructor(options: AutomationEngineOptions = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    this.rules = Array.isArray(opts.rules) ? [...opts.rules] : [];
    this.limits = normalizeLimits(opts.limits);
    this.journal =
      opts.journal instanceof RuleJournal
        ? opts.journal
        : new RuleJournal(
            typeof opts.maxJournalEntries === 'number' ? opts.maxJournalEntries : 1000,
          );
  }

  setRules(rules: readonly Rule[]): void {
    this.rules = Array.isArray(rules) ? [...rules] : [];
  }

  getRules(): Rule[] {
    return [...this.rules];
  }

  getLimits(): LoopLimits {
    return { ...this.limits };
  }

  getJournal(): RuleJournalEntry[] {
    return this.journal.entriesList();
  }

  clearJournal(): void {
    this.journal.clear();
  }

  /** Вычисляет и применяет правила к событию, ведя журнал и лимиты петель. */
  dispatch(event: RuleEvent): AutomationDispatchResult {
    const nowDate = resolveEventNow(event);
    const nowMs = nowDate.getTime();
    const atIso = nowDate.toISOString();
    const pageId = event && event.page ? event.page.id : undefined;

    const journalEntries: RuleJournalEntry[] = [];
    let firedCount = 0;

    const evaluation = evaluateInternal(this.rules, event, (rule, firedSoFar) => {
      if (firedSoFar >= this.limits.maxFiredPerEvent) return 'event_limit';
      const runs = this.journal.countRecent(rule.id, pageId, this.limits.windowMs, nowMs);
      if (runs >= this.limits.maxRunsPerRule) return 'loop_limit';
      return null;
    });
    firedCount = evaluation.result.fired.length;

    const firedIds = new Set(evaluation.result.fired.map((f) => f.ruleId));
    for (const info of evaluation.result.fired) {
      journalEntries.push(
        this.journal.add({
          ruleId: info.ruleId,
          pageId,
          trigger: event.type,
          actionCount: info.actions.length,
          status: 'fired',
          at: atIso,
          atMs: nowMs,
        }),
      );
    }
    for (const skip of evaluation.result.skipped) {
      if (firedIds.has(skip.ruleId)) continue;
      if (skip.reason === 'loop_limit' || skip.reason === 'event_limit') {
        journalEntries.push(
          this.journal.add({
            ruleId: skip.ruleId,
            pageId,
            trigger: event.type,
            actionCount: 0,
            status: 'skipped',
            reason: skip.reason,
            at: atIso,
            atMs: nowMs,
          }),
        );
      }
    }

    return { ...evaluation.result, journalEntries };
  }
}

function resolveEventNow(event: RuleEvent | undefined): Date {
  if (event && typeof event === 'object' && event.now !== undefined) {
    const d = event.now instanceof Date ? event.now : new Date(event.now);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

export function createAutomationEngine(options: AutomationEngineOptions = {}): AutomationEngine {
  return new AutomationEngine(options);
}
