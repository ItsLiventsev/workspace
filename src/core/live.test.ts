import { describe, expect, it, vi } from 'vitest';
import {
  createSingleflight,
  createTtlCache,
  parseLogLines,
  parseMetricSpec,
  renderLineChartSvg,
  renderSparklineSvg,
  simulateSeries,
  substituteVars,
} from './live';

describe('parseMetricSpec', () => {
  it('разбирает полную JSON-спецификацию метрики', () => {
    const spec = parseMetricSpec(
      JSON.stringify({
        title: 'Загрузка CPU',
        value: 42,
        unit: '%',
        ttl: 60000,
        source: 'demo',
        history: [10, 20, 30],
      }),
    );
    expect(spec).toEqual({
      title: 'Загрузка CPU',
      value: 42,
      unit: '%',
      ttl: 60000,
      source: 'demo',
      history: [10, 20, 30],
      series: [
        { t: 0, v: 10 },
        { t: 1, v: 20 },
        { t: 2, v: 30 },
      ],
    });
  });

  it('понимает series, безопасные значения по умолчанию, обёртку ```json и битые данные', () => {
    const spec = parseMetricSpec(
      '```json\n{"series":[{"t":"2027-01-01T10:00:00Z","v":"5,5"},{"t":1700000000000,"v":7},{"t":"плохо","v":1}]}\n```',
    );
    expect(spec).not.toBeNull();
    expect(spec?.title).toBe('Метрика');
    expect(spec?.unit).toBe('');
    expect(spec?.ttl).toBe(60000);
    // Ряд упорядочен по времени (2023 → 2027), поэтому последнее значение — 5.5.
    expect(spec?.value).toBe(5.5);
    expect(spec?.history).toEqual([7, 5.5]);
    expect(spec?.series).toEqual([
      { t: 1700000000000, v: 7 },
      { t: Date.parse('2027-01-01T10:00:00Z'), v: 5.5 },
    ]);

    const minimal = parseMetricSpec('{"value": "13"}');
    expect(minimal).toMatchObject({ title: 'Метрика', value: 13, ttl: 60000, history: [], series: [] });

    const badTtl = parseMetricSpec('{"value":1,"ttl":-5,"history":[1,"x",null,2]}');
    expect(badTtl?.ttl).toBe(60000);
    expect(badTtl?.history).toEqual([1, 2]);
    expect(badTtl?.value).toBe(1);
    // JSON с Infinity — синтаксически битый, модуль не должен бросать исключение.
    expect(parseMetricSpec('{"history":[Infinity]}')).toBeNull();

    const empty = parseMetricSpec('{"title":"Пусто"}');
    expect(empty?.value).toBe(0);
    expect(empty?.history).toEqual([]);

    expect(parseMetricSpec('')).toBeNull();
    expect(parseMetricSpec('не json')).toBeNull();
    expect(parseMetricSpec('[1,2,3]')).toBeNull();
    expect(parseMetricSpec('null')).toBeNull();
  });
});

describe('parseLogLines', () => {
  it('разбирает ISO/CSV-строки, пропускает мусор и сортирует по времени', () => {
    const text = [
      '# комментарий',
      't,v',
      '2027-01-01T10:02:00Z 15',
      '2027-01-01T10:00:00Z 10',
      '2027-01-01T10:01:00Z,12.5',
      'плохая строка',
      '2027-01-01T10:03:00Z abc',
      '1700000000000 42',
      '200 7,5',
      '   ',
    ].join('\n');
    const points = parseLogLines(text);
    expect(points).toEqual([
      { t: 200, v: 7.5 },
      { t: 1700000000000, v: 42 },
      { t: Date.parse('2027-01-01T10:00:00Z'), v: 10 },
      { t: Date.parse('2027-01-01T10:01:00Z'), v: 12.5 },
      { t: Date.parse('2027-01-01T10:02:00Z'), v: 15 },
    ]);
    expect(parseLogLines('')).toEqual([]);
    expect(parseLogLines('нет данных тут')).toEqual([]);
  });
});

describe('substituteVars', () => {
  it('подставляет $key и ${key}, поддерживает $$ и оставляет неизвестные', () => {
    const text = 'Пользователь $user, город ${city}, цена $$5, $unknown, $missing';
    expect(
      substituteVars(text, {
        user: 'Анна',
        city: 'Москва',
        unknown: null,
      }),
    ).toBe('Пользователь Анна, город Москва, цена $5, $unknown, $missing');
    expect(substituteVars('ключ $ключ_1', { ключ_1: 42 })).toBe('ключ 42');
    expect(substituteVars('$a$b', { a: 1, b: 2 })).toBe('12');
    expect(substituteVars('', { a: 1 })).toBe('');
    expect(substituteVars('без переменных', { a: 1 })).toBe('без переменных');
  });
});

describe('TTL-кэш', () => {
  it('хранит значения до истечения ttl и удаляет их после', () => {
    let t = 1000;
    const cache = createTtlCache<string>(100, () => t);
    cache.set('a', 'значение');
    expect(cache.get('a')).toBe('значение');
    expect(cache.has('a')).toBe(true);
    expect(cache.size()).toBe(1);
    t = 1099;
    expect(cache.get('a')).toBe('значение');
    t = 1100;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.has('a')).toBe(false);
    expect(cache.get('нет')).toBeUndefined();
  });

  it('prune считает удалённые записи, size показывает живые, clear очищает', () => {
    let t = 0;
    const cache = createTtlCache<number>(50, () => t);
    cache.set('a', 1);
    t = 30;
    cache.set('b', 2);
    t = 60;
    expect(cache.size()).toBe(1);
    expect(cache.get('b')).toBe(2);
    t = 100;
    expect(cache.prune()).toBe(1);
    expect(cache.prune()).toBe(0);
    expect(cache.size()).toBe(0);
    cache.set('c', 3);
    cache.clear();
    expect(cache.size()).toBe(0);

    const zero = createTtlCache<number>(-10, () => 0);
    zero.set('x', 1);
    expect(zero.get('x')).toBeUndefined();
  });
});

describe('singleflight', () => {
  it('одновременные вызовы с одним ключом получают один промис', async () => {
    const sf = createSingleflight();
    let calls = 0;
    let resolve!: (v: string) => void;
    const fn = vi.fn(() => {
      calls++;
      return new Promise<string>((r) => {
        resolve = r;
      });
    });
    const p1 = sf.run('key', fn);
    const p2 = sf.run('key', fn);
    const p3 = sf.run('other', () => Promise.resolve('другой'));
    expect(p1).toBe(p2);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(calls).toBe(1);
    expect(sf.size()).toBe(2);
    expect(await p3).toBe('другой');
    resolve('результат');
    expect(await p1).toBe('результат');
    expect(await p2).toBe('результат');
    expect(sf.size()).toBe(0);
    expect(sf.has('key')).toBe(false);
  });

  it('после завершения ключ освобождается, ошибки пробрасываются и не залипают', async () => {
    const sf = createSingleflight();
    let n = 0;
    const first = sf.run('k', async () => {
      n++;
      return n;
    });
    await expect(first).resolves.toBe(1);
    const second = sf.run('k', async () => {
      n++;
      return n;
    });
    await expect(second).resolves.toBe(2);
    expect(first).not.toBe(second);

    const errFn = vi.fn(async () => {
      throw new Error('сбой');
    });
    const e1 = sf.run('err', errFn);
    const e2 = sf.run('err', errFn);
    expect(e1).toBe(e2);
    await expect(e1).rejects.toThrow('сбой');
    expect(errFn).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(sf.size()).toBe(0);

    const retry = sf.run('err', async () => 'ok');
    await expect(retry).resolves.toBe('ok');

    const syncErr = sf.run('sync', () => {
      throw new Error('синхронный сбой');
    });
    await expect(syncErr).rejects.toThrow('синхронный сбой');
    await Promise.resolve();
    expect(sf.size()).toBe(0);
  });
});

describe('simulateSeries', () => {
  it('детерминирован, конечен и уважает диапазон и тренд', () => {
    const a = simulateSeries(42, 20, { start: 1000, stepMs: 1000, min: 10, max: 20, decimals: 2 });
    const b = simulateSeries(42, 20, { start: 1000, stepMs: 1000, min: 10, max: 20, decimals: 2 });
    expect(a).toEqual(b);
    expect(a).toHaveLength(20);
    expect(a[0]).toEqual({ t: 1000, v: expect.any(Number) });
    expect(a[19].t).toBe(20000);
    for (const p of a) {
      expect(Number.isFinite(p.v)).toBe(true);
      expect(p.v).toBeGreaterThanOrEqual(10);
      expect(p.v).toBeLessThanOrEqual(20);
    }
    const c = simulateSeries(43, 20, { start: 1000, stepMs: 1000, min: 10, max: 20, decimals: 2 });
    expect(c).not.toEqual(a);

    const trend = simulateSeries(7, 3, { min: 0, max: 1000, base: 100, amplitude: 0, trend: 200, integer: true });
    expect(trend.map((p) => p.v)).toEqual([100, 200, 300]);
    expect(trend.every((p) => Number.isInteger(p.v))).toBe(true);

    expect(simulateSeries(1, 0)).toEqual([]);
    expect(simulateSeries(1, -5)).toEqual([]);
    expect(simulateSeries(1, 1, { base: 55, amplitude: 0 })).toEqual([{ t: 0, v: 55 }]);
    const swapped = simulateSeries(5, 5, { min: 30, max: 10 });
    for (const p of swapped) {
      expect(p.v).toBeGreaterThanOrEqual(10);
      expect(p.v).toBeLessThanOrEqual(30);
    }
  });
});

describe('inline SVG-графики', () => {
  it('renderSparklineSvg строит валидный SVG с polyline, viewBox и классом', () => {
    const svg = renderSparklineSvg([1, 2, 3, 2], { width: 100, height: 20, stroke: 'red' });
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 100 20"');
    expect(svg).toContain('width="100"');
    expect(svg).toContain('height="20"');
    expect(svg).toContain('class="itsnotes-sparkline"');
    expect(svg).toContain('<polyline class="sparkline__line"');
    expect(svg).toContain('points="');
    expect(svg).toContain('stroke="red"');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');

    const dotSvg = renderSparklineSvg([5], { showLastDot: true, title: 'Один <точка>' });
    expect(dotSvg).toContain('<circle class="sparkline__dot"');
    expect(dotSvg).toContain('Один &lt;точка&gt;');
    expect(dotSvg).toContain('aria-label="Один &lt;точка&gt;"');

    const flat = renderSparklineSvg([7, 7, 7], { className: 'my-spark' });
    expect(flat).toContain('class="my-spark"');
    expect(flat).toContain('<polyline');
    expect(flat).not.toContain('NaN');
  });

  it('renderSparklineSvg безопасно обрабатывает пустой и нечисловой ряд', () => {
    const empty = renderSparklineSvg([]);
    expect(empty.startsWith('<svg ')).toBe(true);
    expect(empty.endsWith('</svg>')).toBe(true);
    expect(empty).not.toContain('<polyline');
    expect(empty).toContain('viewBox="0 0 120 32"');
    expect(empty).not.toContain('NaN');
    const junk = renderSparklineSvg([NaN, Infinity, 1, 2] as number[]);
    expect(junk).toContain('<polyline');
    expect(junk).not.toContain('NaN');
    expect(junk).not.toContain('Infinity');
    expect(() => renderSparklineSvg(null as unknown as number[])).not.toThrow();
  });

  it('renderLineChartSvg строит график с осями, подписями и экранированием', () => {
    const series = [
      { t: 1700000000000, v: 10 },
      { t: 1700000060000, v: 30 },
      { t: 1700000120000, v: 20 },
    ];
    const svg = renderLineChartSvg(series, {
      width: 300,
      height: 120,
      title: 'Нагрузка <CPU> & память',
      unit: '%',
      labels: true,
      decimals: 0,
      showDots: true,
    });
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('viewBox="0 0 300 120"');
    expect(svg).toContain('width="300"');
    expect(svg).toContain('height="120"');
    expect(svg).toContain('class="itsnotes-chart"');
    expect(svg).toContain('<polyline class="chart__line"');
    expect(svg).toContain('class="chart__axis"');
    expect(svg).toContain('chart__label--max');
    expect(svg).toContain('30%');
    expect(svg).toContain('10%');
    expect(svg).toContain('Нагрузка &lt;CPU&gt; &amp; память');
    expect(svg).toContain('<circle class="chart__dot"');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
  });

  it('renderLineChartSvg обрабатывает пустой ряд, одну точку и отключаемые оси', () => {
    const empty = renderLineChartSvg([], { labels: true });
    expect(empty.startsWith('<svg ')).toBe(true);
    expect(empty.endsWith('</svg>')).toBe(true);
    expect(empty).not.toContain('<polyline');
    expect(empty).toContain('Нет данных');
    expect(empty).not.toContain('NaN');

    const single = renderLineChartSvg([{ t: 5, v: 42 }], { labels: true, unit: ' шт' });
    expect(single).toContain('<polyline class="chart__line"');
    expect(single).toContain('<circle class="chart__dot"');
    expect(single).toContain('42 шт');
    expect(single).not.toContain('NaN');

    const noAxes = renderLineChartSvg([{ t: 0, v: 1 }, { t: 1, v: 2 }], { axes: false });
    expect(noAxes).not.toContain('chart__axis');
    expect(noAxes).toContain('<polyline');

    const unsorted = renderLineChartSvg([{ t: 2, v: 3 }, { t: 0, v: 1 }, { t: 1, v: 2 }]);
    expect(unsorted).toContain('<polyline');
    expect(() => renderLineChartSvg(null as unknown as [])).not.toThrow();
    const same = renderLineChartSvg([{ t: 1, v: 5 }, { t: 1, v: 5 }]);
    expect(same).toContain('<polyline');
    expect(same).not.toContain('NaN');
  });
});
