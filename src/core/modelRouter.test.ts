import { describe, expect, it } from 'vitest';
import {
  MODEL_REGISTRY,
  checkBudget,
  chooseModel,
  createUsageLedger,
  estimateCost,
  estimateTokens,
  formatCostEstimate,
  formatCostUsd,
  getModel,
  rankModels,
  recordUsage,
  summarizeUsage,
  type ModelInfo,
} from './modelRouter';

describe('реестр моделей', () => {
  it('содержит уникальные id, корректные поля и несколько провайдеров', () => {
    expect(MODEL_REGISTRY.length).toBeGreaterThanOrEqual(5);
    const ids = MODEL_REGISTRY.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MODEL_REGISTRY) {
      expect(m.id.length).toBeGreaterThan(0);
      expect(m.provider.length).toBeGreaterThan(0);
      expect(m.context).toBeGreaterThan(0);
      expect(m.speed).toBeGreaterThan(0);
      expect(m.costPer1kInput).toBeGreaterThanOrEqual(0);
      expect(m.costPer1kOutput).toBeGreaterThanOrEqual(0);
      expect(m.strengths.length).toBeGreaterThan(0);
    }
    const providers = new Set(MODEL_REGISTRY.map((m) => m.provider));
    expect(providers.size).toBeGreaterThanOrEqual(3);
  });

  it('getModel находит модель без учёта регистра и пробелов, иначе undefined', () => {
    expect(getModel('  GPT-4o-Mini ')?.id).toBe('gpt-4o-mini');
    expect(getModel('llama3.1:8b')?.provider).toBe('ollama');
    expect(getModel('')).toBeUndefined();
    expect(getModel('нет-такой-модели')).toBeUndefined();
  });
});

describe('estimateTokens', () => {
  it('пустой и пробельный текст дают 0 токенов', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('   \n\t  ')).toBe(0);
  });

  it('оценивает кириллицу, латиницу, цифры и пунктуацию приблизительно', () => {
    expect(estimateTokens('hello')).toBe(2); // 5 / 4 = 1.25 → 2
    expect(estimateTokens('привет')).toBe(3); // 6 / 2.5 = 2.4 → 3
    expect(estimateTokens('12345')).toBe(2); // 5 / 2.5 = 2
    expect(estimateTokens('Привет!')).toBe(3); // 2.4 + 0.5 = 2.9 → 3
    expect(estimateTokens('Hello, world!')).toBe(4); // 2.5 + 1 = 3.5 → 4
  });

  it('всегда целое неотрицательное число и растёт вместе с текстом', () => {
    const short = estimateTokens('Заметка');
    const long = estimateTokens('Заметка с длинным продолжением про модели и токены.');
    expect(Number.isInteger(short)).toBe(true);
    expect(short).toBeGreaterThan(0);
    expect(long).toBeGreaterThan(short);
    expect(estimateTokens('a b c d e f g h')).toBeGreaterThanOrEqual(estimateTokens('abc'));
  });
});

describe('chooseModel и rankModels', () => {
  it('summarize выбирает быструю дешёвую модель (gemini-1.5-flash)', () => {
    expect(chooseModel('summarize')?.id).toBe('gemini-1.5-flash');
  });

  it('reasoning выбирает gpt-4o, а code — тоже gpt-4o как лучший баланс', () => {
    expect(chooseModel('reasoning')?.id).toBe('gpt-4o');
    expect(chooseModel('code')?.id).toBe('gpt-4o');
  });

  it('cheap выбирает бесплатную локальную модель (qwen2.5-coder:7b)', () => {
    expect(chooseModel('cheap')?.id).toBe('qwen2.5-coder:7b');
  });

  it('auto выбирает сбалансированную gpt-4o', () => {
    expect(chooseModel('auto')?.id).toBe('gpt-4o');
    expect(chooseModel('auto')?.provider).toBe('openai');
  });

  it('preferSpeed повышает вес скорости и меняет выбор auto на gpt-4o-mini', () => {
    expect(chooseModel('auto', { preferSpeed: true })?.id).toBe('gpt-4o-mini');
  });

  it('ограничение availableModels оставляет только доступные модели', () => {
    expect(chooseModel('summarize', { availableModels: ['llama3.1:8b'] })?.id).toBe('llama3.1:8b');
    expect(chooseModel('code', { availableModels: ['llama3.1:8b'] })?.id).toBe('llama3.1:8b');
    expect(chooseModel('auto', { availableModels: [] })).toBeUndefined();
    expect(chooseModel('auto', { availableModels: ['нет-модели'] })).toBeUndefined();
  });

  it('бюджет maxCostPer1k отсекает дорогие модели и выбирает подходящую по силе', () => {
    // При лимите 0.003 reasoning-модели остаются только deepseek-reasoner (gpt-4o и claude дороже).
    expect(chooseModel('reasoning', { maxCostPer1k: 0.003 })?.id).toBe('deepseek-reasoner');
    // При лимите 0.001 для кода остаётся gpt-4o-mini.
    expect(chooseModel('code', { maxCostPer1k: 0.001 })?.id).toBe('gpt-4o-mini');
    // Облачный cheap при выборе только из платных — gemini-1.5-flash.
    expect(
      chooseModel('cheap', { availableModels: ['gpt-4o-mini', 'gemini-1.5-flash'] })?.id,
    ).toBe('gemini-1.5-flash');
    // Отрицательный бюджет не оставляет кандидатов.
    expect(chooseModel('auto', { maxCostPer1k: -1 })).toBeUndefined();
  });

  it('minContext, обязательные силы и исключённые провайдеры учитываются', () => {
    expect(chooseModel('reasoning', { minContext: 500000 })?.id).toBe('gemini-1.5-flash');
    expect(
      chooseModel('reasoning', { requiredStrengths: ['reasoning'], maxCostPer1k: 0.001 }),
    ).toBeUndefined();
    expect(chooseModel('reasoning', { excludeProviders: ['openai'] })?.id).toBe('claude-3-5-sonnet');
    expect(
      chooseModel('auto', { availableProviders: ['anthropic'] })?.id,
    ).toBe('claude-3-5-sonnet');
  });

  it('rankModels возвращает модели по убыванию оценки и разрешает равные оценки по id', () => {
    const ranked = rankModels('reasoning');
    expect(ranked.length).toBe(MODEL_REGISTRY.length);
    for (let i = 1; i < ranked.length; i += 1) {
      expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score);
    }
    expect(ranked[0].model.id).toBe('gpt-4o');

    const reg: ModelInfo[] = [
      {
        id: 'b-model', provider: 'test', context: 1000, speed: 5,
        costPer1kInput: 0.001, costPer1kOutput: 0.001, strengths: ['code'],
      },
      {
        id: 'a-model', provider: 'test', context: 1000, speed: 5,
        costPer1kInput: 0.001, costPer1kOutput: 0.001, strengths: ['code'],
      },
    ];
    expect(chooseModel('code', { registry: reg })?.id).toBe('a-model');
    const byStrength = chooseModel('summarize', {
      registry: [
        { ...reg[0], id: 'code-only', strengths: ['code'] },
        { ...reg[1], id: 'sum-only', strengths: ['summarize', 'cheap'] },
      ],
    });
    expect(byStrength?.id).toBe('sum-only');
  });
});

describe('estimateCost и форматирование стоимости', () => {
  it('считает стоимость по цене за 1K токенов раздельно для входа и выхода', () => {
    const mini = estimateCost('gpt-4o-mini', 1000, 1000);
    expect(mini).toEqual({
      modelId: 'gpt-4o-mini',
      inputTokens: 1000,
      outputTokens: 1000,
      inputCost: 0.00015,
      outputCost: 0.0006,
      totalCost: 0.00075,
    });
    const gpt4o = estimateCost('gpt-4o', 2000, 500);
    expect(gpt4o.inputCost).toBeCloseTo(0.005, 10);
    expect(gpt4o.outputCost).toBeCloseTo(0.005, 10);
    expect(gpt4o.totalCost).toBeCloseTo(0.01, 10);
  });

  it('отрицательные и NaN-токены обнуляются, неизвестная модель — ошибка', () => {
    const zero = estimateCost('gpt-4o-mini', -100, Number.NaN);
    expect(zero.inputTokens).toBe(0);
    expect(zero.outputTokens).toBe(0);
    expect(zero.totalCost).toBe(0);
    const local = estimateCost('llama3.1:8b', 50000, 50000);
    expect(local.totalCost).toBe(0);
    expect(() => estimateCost('нет-модели', 10, 10)).toThrow(/Неизвестная модель/);
  });

  it('formatCostUsd форматирует суммы с нужной точностью и без лишних нулей', () => {
    expect(formatCostUsd(0)).toBe('$0.00');
    expect(formatCostUsd(-5)).toBe('$0.00');
    expect(formatCostUsd(Number.NaN)).toBe('$0.00');
    expect(formatCostUsd(0.00015)).toBe('$0.00015');
    expect(formatCostUsd(0.00075)).toBe('$0.00075');
    expect(formatCostUsd(0.05)).toBe('$0.05');
    expect(formatCostUsd(0.01)).toBe('$0.01');
    expect(formatCostUsd(1.2)).toBe('$1.20');
    expect(formatCostUsd(12.3)).toBe('$12.30');
  });

  it('formatCostEstimate выводит итог и разбивку вход/выход', () => {
    const est = estimateCost('gpt-4o-mini', 1000, 1000);
    expect(formatCostEstimate(est)).toBe('$0.00075 (вход $0.00015, выход $0.0006)');
  });
});

describe('журнал использования (usage ledger)', () => {
  it('createUsageLedger создаёт пустой журнал, recordUsage добавляет запись с ценой', () => {
    const ledger = createUsageLedger();
    expect(ledger.entries).toEqual([]);
    const entry = recordUsage(ledger, 'gpt-4o-mini', 1000, 500, { label: 'тест', at: 123 });
    expect(entry.modelId).toBe('gpt-4o-mini');
    expect(entry.provider).toBe('openai');
    expect(entry.inputTokens).toBe(1000);
    expect(entry.outputTokens).toBe(500);
    expect(entry.inputCost).toBeCloseTo(0.00015, 12);
    expect(entry.outputCost).toBeCloseTo(0.0003, 12);
    expect(entry.totalCost).toBeCloseTo(0.00045, 12);
    expect(entry.label).toBe('тест');
    expect(entry.at).toBe(123);
    expect(ledger.entries).toHaveLength(1);
  });

  it('recordUsage принимает объект модели, округляет токены и не пишет при ошибке', () => {
    const ledger = createUsageLedger();
    const model = getModel('gpt-4o');
    if (!model) throw new Error('нет модели в реестре');
    const entry = recordUsage(ledger, model, 10.6, -3);
    expect(entry.inputTokens).toBe(11);
    expect(entry.outputTokens).toBe(0);
    expect(entry.totalCost).toBeCloseTo((11 / 1000) * 0.0025, 12);
    expect(() => recordUsage(ledger, 'нет-модели', 10, 10)).toThrow(/Неизвестная модель/);
    expect(ledger.entries).toHaveLength(1);
  });

  it('summarizeUsage считает итоги и разбивку по моделям и провайдерам', () => {
    const empty = summarizeUsage(createUsageLedger());
    expect(empty.requests).toBe(0);
    expect(empty.totalCost).toBe(0);
    expect(empty.byModel).toEqual({});
    expect(empty.byProvider).toEqual({});

    const ledger = createUsageLedger();
    recordUsage(ledger, 'gpt-4o-mini', 1000, 1000);
    recordUsage(ledger, 'gpt-4o', 1000, 1000);
    const s = summarizeUsage(ledger);
    expect(s.requests).toBe(2);
    expect(s.inputTokens).toBe(2000);
    expect(s.outputTokens).toBe(2000);
    expect(s.totalTokens).toBe(4000);
    expect(s.totalCost).toBeCloseTo(0.01325, 12);
    expect(s.byModel['gpt-4o-mini'].requests).toBe(1);
    expect(s.byModel['gpt-4o-mini'].totalCost).toBeCloseTo(0.00075, 12);
    expect(s.byModel['gpt-4o'].totalCost).toBeCloseTo(0.0125, 12);
    expect(s.byProvider['openai'].requests).toBe(2);
    expect(s.byProvider['openai'].totalCost).toBeCloseTo(0.01325, 12);
  });

  it('checkBudget оценивает остаток, превышение и долю расхода', () => {
    const empty = createUsageLedger();
    const zero = checkBudget(empty, 1);
    expect(zero).toMatchObject({ ok: true, spent: 0, limit: 1, remaining: 1, over: 0, ratio: 0 });

    const ledger = createUsageLedger();
    recordUsage(ledger, 'gpt-4o-mini', 1000, 1000); // 0.00075
    const under = checkBudget(ledger, 0.001);
    expect(under.ok).toBe(true);
    expect(under.remaining).toBeCloseTo(0.00025, 12);
    expect(under.over).toBe(0);
    expect(under.ratio).toBeCloseTo(0.75, 6);

    const exact = checkBudget(ledger, 0.00075);
    expect(exact.ok).toBe(true);
    expect(exact.remaining).toBe(0);
    expect(exact.over).toBe(0);

    const over = checkBudget(ledger, 0.0005);
    expect(over.ok).toBe(false);
    expect(over.remaining).toBe(0);
    expect(over.over).toBeCloseTo(0.00025, 12);
    expect(over.ratio).toBeCloseTo(1.5, 6);

    const withExtra = checkBudget(ledger, 0.001, 0.00025);
    expect(withExtra.ok).toBe(true);
    expect(withExtra.spent).toBeCloseTo(0.001, 12);
    expect(withExtra.remaining).toBe(0);
  });

  it('checkBudget: нулевой лимит пропускает только нулевой расход', () => {
    const empty = createUsageLedger();
    expect(checkBudget(empty, 0).ok).toBe(true);
    expect(checkBudget(empty, -10).ok).toBe(true);
    const ledger = createUsageLedger();
    recordUsage(ledger, 'gpt-4o-mini', 1000, 1000);
    const status = checkBudget(ledger, 0);
    expect(status.ok).toBe(false);
    expect(status.limit).toBe(0);
    expect(status.over).toBeCloseTo(0.00075, 12);
    expect(status.ratio).toBe(1);
  });
});
