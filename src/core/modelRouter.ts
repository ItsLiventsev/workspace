import { tr } from './i18n';
/**
 * Локальный реестр моделей и маршрутизация запросов itsnotes:
 * выбор модели под задачу/бюджет/доступность, приблизительная оценка токенов,
 * учёт расхода (usage ledger), проверка бюджета и форматирование стоимости.
 * Без сети и внешних зависимостей; все цены — ориентировочные (USD за 1K токенов).
 */

export type ModelTask = 'summarize' | 'reasoning' | 'code' | 'cheap' | 'auto';

export type ModelStrength = 'reasoning' | 'code' | 'summarize' | 'cheap' | 'long-context';

export interface ModelInfo {
  id: string;
  provider: string;
  /** Максимальный контекст, токенов. */
  context: number;
  /** Условная скорость 1..10 (больше — быстрее). */
  speed: number;
  /** Цена входных токенов, USD за 1K. */
  costPer1kInput: number;
  /** Цена выходных токенов, USD за 1K. */
  costPer1kOutput: number;
  strengths: ModelStrength[];
}

/** Статический реестр моделей (ориентировочные цены и характеристики). */
export const MODEL_REGISTRY: ModelInfo[] = [
  {
    id: 'gpt-4o-mini',
    provider: 'openai',
    context: 128000,
    speed: 8,
    costPer1kInput: 0.00015,
    costPer1kOutput: 0.0006,
    strengths: ['summarize', 'cheap', 'code'],
  },
  {
    id: 'gpt-4o',
    provider: 'openai',
    context: 128000,
    speed: 5,
    costPer1kInput: 0.0025,
    costPer1kOutput: 0.01,
    strengths: ['reasoning', 'code', 'summarize', 'long-context'],
  },
  {
    id: 'claude-3-5-sonnet',
    provider: 'anthropic',
    context: 200000,
    speed: 5,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
    strengths: ['reasoning', 'code', 'summarize'],
  },
  {
    id: 'gemini-1.5-flash',
    provider: 'google',
    context: 1000000,
    speed: 9,
    costPer1kInput: 0.000075,
    costPer1kOutput: 0.0003,
    strengths: ['summarize', 'cheap', 'long-context'],
  },
  {
    id: 'deepseek-reasoner',
    provider: 'deepseek',
    context: 128000,
    speed: 3,
    costPer1kInput: 0.00055,
    costPer1kOutput: 0.00219,
    strengths: ['reasoning', 'code', 'cheap'],
  },
  {
    id: 'llama3.1:8b',
    provider: 'ollama',
    context: 128000,
    speed: 6,
    costPer1kInput: 0,
    costPer1kOutput: 0,
    strengths: ['summarize', 'cheap'],
  },
  {
    id: 'qwen2.5-coder:7b',
    provider: 'ollama',
    context: 32768,
    speed: 7,
    costPer1kInput: 0,
    costPer1kOutput: 0,
    strengths: ['code', 'cheap'],
  },
];

/** Находит модель реестра по id (без учёта регистра и пробелов по краям). */
export function getModel(id: string): ModelInfo | undefined {
  const key = (id ?? '').trim().toLowerCase();
  if (!key) return undefined;
  return MODEL_REGISTRY.find((m) => m.id.toLowerCase() === key);
}

/**
 * Приблизительная оценка числа токенов без токенизаторов:
 * кириллица ≈ 2.5 символа/токен, латиница ≈ 4, цифры ≈ 2.5, прочие символы ≈ 2.
 */
export function estimateTokens(text: string): number {
  const src = typeof text === 'string' ? text : '';
  let cyr = 0;
  let lat = 0;
  let digits = 0;
  let other = 0;
  for (const ch of src) {
    if (/\s/.test(ch)) continue;
    if (/[а-яё]/i.test(ch)) cyr += 1;
    else if (/[a-z]/i.test(ch)) lat += 1;
    else if (/[0-9]/.test(ch)) digits += 1;
    else other += 1;
  }
  const raw = cyr / 2.5 + lat / 4 + digits / 2.5 + other / 2;
  if (raw === 0) return 0;
  return Math.ceil(raw);
}

export interface ChooseModelOptions {
  /** Доступные id моделей; не задано — доступны все из реестра. */
  availableModels?: string[];
  /** Доступные провайдеры; не задано — все. */
  availableProviders?: string[];
  /** Исключить провайдеров. */
  excludeProviders?: string[];
  /** Максимальная цена за 1K токенов (и входных, и выходных), USD. */
  maxCostPer1k?: number;
  /** Минимальный размер контекста, токенов. */
  minContext?: number;
  /** Обязательные сильные стороны модели. */
  requiredStrengths?: ModelStrength[];
  /** Дополнительный вес скорости при выборе. */
  preferSpeed?: boolean;
  /** Свой реестр (для тестов и расширений). */
  registry?: ModelInfo[];
}

export interface RankedModel {
  model: ModelInfo;
  score: number;
}

function costPenalty(m: ModelInfo): number {
  return Math.log10(1 + (m.costPer1kInput + m.costPer1kOutput) * 1000);
}

function scoreModel(m: ModelInfo, task: ModelTask, preferSpeed: boolean): number {
  const s = new Set(m.strengths);
  const penalty = costPenalty(m);
  let score: number;
  switch (task) {
    case 'summarize':
      score =
        (s.has('summarize') ? 5 : 0) +
        (s.has('cheap') ? 1 : 0) +
        m.speed * 0.3 +
        (s.has('long-context') ? 0.3 : 0) -
        penalty;
      break;
    case 'reasoning':
      score =
        (s.has('reasoning') ? 6 : 0) +
        (s.has('code') ? 1.2 : 0) +
        (s.has('summarize') ? 0.8 : 0) +
        m.speed * 0.1 -
        penalty;
      break;
    case 'code':
      score =
        (s.has('code') ? 5 : 0) +
        (s.has('reasoning') ? 2 : 0) +
        (s.has('summarize') ? 0.5 : 0) +
        m.speed * 0.1 -
        penalty;
      break;
    case 'cheap':
      score = -penalty * 4 + (s.has('cheap') ? 1 : 0) + m.speed * 0.1;
      break;
    case 'auto':
    default:
      score =
        (s.has('reasoning') ? 1.3 : 0) +
        (s.has('code') ? 1.3 : 0) +
        (s.has('summarize') ? 0.9 : 0) +
        m.speed * 0.1 -
        penalty * 0.8;
      break;
  }
  if (preferSpeed) score += m.speed * 0.5;
  return score;
}

/** Ранжирует подходящие модели под задачу (по убыванию оценки, затем по id). */
export function rankModels(task: ModelTask, opts: ChooseModelOptions = {}): RankedModel[] {
  const registry = Array.isArray(opts.registry) ? opts.registry : MODEL_REGISTRY;
  const available = opts.availableModels
    ? new Set(opts.availableModels.map((id) => (id ?? '').trim().toLowerCase()))
    : null;
  const allowProviders = opts.availableProviders
    ? new Set(opts.availableProviders.map((p) => (p ?? '').trim().toLowerCase()))
    : null;
  const exclude = new Set((opts.excludeProviders ?? []).map((p) => (p ?? '').trim().toLowerCase()));
  const maxCost =
    typeof opts.maxCostPer1k === 'number' && Number.isFinite(opts.maxCostPer1k)
      ? opts.maxCostPer1k
      : null;
  const minContext =
    typeof opts.minContext === 'number' && Number.isFinite(opts.minContext)
      ? opts.minContext
      : null;
  const required = Array.isArray(opts.requiredStrengths) ? opts.requiredStrengths : [];

  const candidates = registry.filter((m) => {
    if (!m || typeof m.id !== 'string') return false;
    const idKey = m.id.toLowerCase();
    const provKey = (m.provider ?? '').toLowerCase();
    if (available && !available.has(idKey)) return false;
    if (allowProviders && !allowProviders.has(provKey)) return false;
    if (exclude.has(provKey)) return false;
    if (maxCost !== null && (m.costPer1kInput > maxCost || m.costPer1kOutput > maxCost)) return false;
    if (minContext !== null && m.context < minContext) return false;
    if (required.length > 0 && !required.every((r) => m.strengths.includes(r))) return false;
    return true;
  });

  const ranked = candidates.map((model) => ({
    model,
    score: scoreModel(model, task, Boolean(opts.preferSpeed)),
  }));
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      a.model.id.localeCompare(b.model.id, 'en'),
  );
  return ranked;
}

/** Выбирает лучшую модель под задачу и ограничения; undefined — ни одна не подошла. */
export function chooseModel(task: ModelTask, opts: ChooseModelOptions = {}): ModelInfo | undefined {
  return rankModels(task, opts)[0]?.model;
}

/** Оценка стоимости запроса для модели (id или объект). */
export interface CostEstimate {
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
}

function round12(x: number): number {
  return Math.round(x * 1e12) / 1e12;
}

function toTokens(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function resolveModel(model: ModelInfo | string): ModelInfo {
  if (typeof model === 'string') {
    const found = getModel(model);
    if (!found) throw new Error(tr("Неизвестная модель: {0}", model));
    return found;
  }
  if (!model || typeof model.id !== 'string') throw new Error(tr("Не указана модель"));
  return model;
}

/** Оценивает стоимость запроса по ценам модели за 1K токенов. */
export function estimateCost(
  model: ModelInfo | string,
  inputTokens: number,
  outputTokens: number,
): CostEstimate {
  const m = resolveModel(model);
  const inTok = toTokens(inputTokens);
  const outTok = toTokens(outputTokens);
  const inputCost = round12((inTok / 1000) * m.costPer1kInput);
  const outputCost = round12((outTok / 1000) * m.costPer1kOutput);
  return {
    modelId: m.id,
    inputTokens: inTok,
    outputTokens: outTok,
    inputCost,
    outputCost,
    totalCost: round12(inputCost + outputCost),
  };
}

/** Запись учёта расхода в журнале. */
export interface UsageEntry {
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
  label?: string;
  at?: number;
}

export interface UsageLedger {
  entries: UsageEntry[];
}

/** Создаёт пустой журнал учёта. */
export function createUsageLedger(): UsageLedger {
  return { entries: [] };
}

/** Добавляет запрос в журнал и возвращает созданную запись. */
export function recordUsage(
  ledger: UsageLedger,
  model: ModelInfo | string,
  inputTokens: number,
  outputTokens: number,
  opts: { label?: string; at?: number } = {},
): UsageEntry {
  const m = resolveModel(model);
  const cost = estimateCost(m, inputTokens, outputTokens);
  const entry: UsageEntry = {
    modelId: m.id,
    provider: m.provider,
    inputTokens: cost.inputTokens,
    outputTokens: cost.outputTokens,
    inputCost: cost.inputCost,
    outputCost: cost.outputCost,
    totalCost: cost.totalCost,
  };
  if (typeof opts.label === 'string' && opts.label) entry.label = opts.label;
  if (typeof opts.at === 'number' && Number.isFinite(opts.at)) entry.at = opts.at;
  ledger.entries.push(entry);
  return entry;
}

export interface UsageBucket {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
}

export interface UsageSummary {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
  byModel: Record<string, UsageBucket>;
  byProvider: Record<string, UsageBucket>;
}

function emptyBucket(): UsageBucket {
  return { requests: 0, inputTokens: 0, outputTokens: 0, inputCost: 0, outputCost: 0, totalCost: 0 };
}

function addToBucket(b: UsageBucket, e: UsageEntry): void {
  b.requests += 1;
  b.inputTokens += e.inputTokens;
  b.outputTokens += e.outputTokens;
  b.inputCost = round12(b.inputCost + e.inputCost);
  b.outputCost = round12(b.outputCost + e.outputCost);
  b.totalCost = round12(b.totalCost + e.totalCost);
}

/** Сводка расхода: итоги, по моделям и по провайдерам. */
export function summarizeUsage(ledger: UsageLedger): UsageSummary {
  const entries = Array.isArray(ledger?.entries) ? ledger.entries : [];
  const summary: UsageSummary = {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    inputCost: 0,
    outputCost: 0,
    totalCost: 0,
    byModel: {},
    byProvider: {},
  };
  for (const e of entries) {
    if (!e) continue;
    summary.requests += 1;
    summary.inputTokens += e.inputTokens;
    summary.outputTokens += e.outputTokens;
    summary.inputCost = round12(summary.inputCost + e.inputCost);
    summary.outputCost = round12(summary.outputCost + e.outputCost);
    summary.totalCost = round12(summary.totalCost + e.totalCost);
    if (!summary.byModel[e.modelId]) summary.byModel[e.modelId] = emptyBucket();
    addToBucket(summary.byModel[e.modelId], e);
    if (!summary.byProvider[e.provider]) summary.byProvider[e.provider] = emptyBucket();
    addToBucket(summary.byProvider[e.provider], e);
  }
  summary.totalTokens = summary.inputTokens + summary.outputTokens;
  return summary;
}

export interface BudgetStatus {
  ok: boolean;
  spent: number;
  limit: number;
  remaining: number;
  over: number;
  /** Доля израсходованного бюджета (0..1+ при превышении; 0 при нулевом лимите). */
  ratio: number;
}

/** Проверяет, укладывается ли расход журнала (плюс extraCost) в лимит USD. */
export function checkBudget(ledger: UsageLedger, limitUsd: number, extraCost = 0): BudgetStatus {
  const summary = summarizeUsage(ledger);
  const extra = typeof extraCost === 'number' && Number.isFinite(extraCost) && extraCost > 0 ? extraCost : 0;
  const spent = round12(summary.totalCost + extra);
  const limit = typeof limitUsd === 'number' && Number.isFinite(limitUsd) && limitUsd > 0 ? limitUsd : 0;
  const eps = 1e-12;
  const ok = spent <= limit + eps;
  return {
    ok,
    spent,
    limit,
    remaining: round12(Math.max(0, limit - spent)),
    over: round12(Math.max(0, spent - limit)),
    ratio: limit > 0 ? Math.round((spent / limit) * 1e6) / 1e6 : spent > 0 ? 1 : 0,
  };
}

/** Форматирует сумму в USD: от 2 до 6 знаков после точки, без лишних нулей. */
export function formatCostUsd(amount: number): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return '$0.00';
  const digits = amount >= 1 ? 2 : amount >= 0.01 ? 4 : 6;
  let s = amount.toFixed(digits);
  if (s.includes('.')) {
    s = s.replace(/0+$/, '');
    if (s.endsWith('.')) s += '00';
    const dot = s.indexOf('.');
    if (s.length - dot - 1 < 2) s += '0'.repeat(2 - (s.length - dot - 1));
  }
  return `$${s}`;
}

/** Строковое представление оценки стоимости: итог и разбивка вход/выход. */
export function formatCostEstimate(est: CostEstimate): string {
  return tr("{0} (вход {1}, выход {2})", formatCostUsd(est.totalCost), formatCostUsd(est.inputCost), formatCostUsd(est.outputCost));
}
