import { describe, expect, it } from 'vitest';
import {
  ACCENTS,
  FONTS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  RADIUS_MAX,
  RADIUS_MIN,
  accentPreset,
  appearanceToCssVars,
  appearanceToDataset,
  applyAppearance,
  clearAppearance,
  defaultAppearance,
  normalizeAppearance,
  type AppearanceSettings,
  type StyleRoot,
} from './appearance';

describe('ACCENTS и FONTS', () => {
  it('содержит все акцентные палитры с уникальными id', () => {
    expect(ACCENTS.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ACCENTS.map((a) => a.id)).size).toBe(ACCENTS.length);
    const steel = ACCENTS.find((a) => a.id === 'steel');
    expect(steel).toMatchObject({ color: '#2f5b74', soft: '#e1ecf1', colorDark: '#96c2da', softDark: '#1d2c36' });
  });

  it('содержит пресеты шрифтов, включая шрифт по умолчанию Golos Text', () => {
    const golos = FONTS.find((f) => f.id === 'golos');
    expect(golos?.stack).toContain('Golos Text');
    expect(FONTS.some((f) => f.id === 'unbounded' && f.stack.includes('Golos Text'))).toBe(true);
    expect(FONTS.some((f) => f.id === 'mono' && f.stack.includes('JetBrains Mono'))).toBe(true);
    expect(FONTS.some((f) => f.id === 'system')).toBe(true);
    expect(FONTS.some((f) => f.id === 'serif')).toBe(true);
  });
});

describe('defaultAppearance', () => {
  it('возвращает настройки по умолчанию', () => {
    expect(defaultAppearance()).toEqual({
      accent: 'steel',
      font: 'golos',
      fontSize: 15,
      density: 'normal',
      radius: 10,
    });
  });

  it('каждый вызов возвращает новый объект', () => {
    const a = defaultAppearance();
    const b = defaultAppearance();
    expect(a).not.toBe(b);
    a.accent = 'clay';
    expect(b.accent).toBe('steel');
  });
});

describe('normalizeAppearance', () => {
  const fallback = defaultAppearance();

  it('возвращает значения по умолчанию для мусора', () => {
    expect(normalizeAppearance(null)).toEqual(fallback);
    expect(normalizeAppearance(undefined)).toEqual(fallback);
    expect(normalizeAppearance('строка')).toEqual(fallback);
    expect(normalizeAppearance(42)).toEqual(fallback);
    expect(normalizeAppearance([])).toEqual(fallback);
    expect(normalizeAppearance({})).toEqual(fallback);
  });

  it('заменяет неизвестные значения акцента и шрифта', () => {
    const n = normalizeAppearance({ accent: 'neon', font: 'comic-sans', density: 'ultra' });
    expect(n.accent).toBe('steel');
    expect(n.font).toBe('golos');
    expect(n.density).toBe('normal');
  });

  it('неверные типы полей дают значения по умолчанию', () => {
    const n = normalizeAppearance({
      accent: 123,
      font: {},
      fontSize: 'большой',
      density: true,
      radius: null,
    });
    expect(n).toEqual(fallback);
  });

  it('принимает корректные значения как есть', () => {
    const input: AppearanceSettings = {
      accent: 'clay',
      font: 'serif',
      fontSize: 18,
      density: 'compact',
      radius: 4,
    };
    expect(normalizeAppearance(input)).toEqual(input);
  });

  it('округляет и ограничивает размер шрифта', () => {
    expect(normalizeAppearance({ fontSize: 100 }).fontSize).toBe(FONT_SIZE_MAX);
    expect(normalizeAppearance({ fontSize: 1 }).fontSize).toBe(FONT_SIZE_MIN);
    expect(normalizeAppearance({ fontSize: 16.6 }).fontSize).toBe(17);
    expect(normalizeAppearance({ fontSize: 13.2 }).fontSize).toBe(13);
    expect(normalizeAppearance({ fontSize: Number.NaN }).fontSize).toBe(15);
    expect(normalizeAppearance({ fontSize: Number.POSITIVE_INFINITY }).fontSize).toBe(15);
  });

  it('ограничивает радиус', () => {
    expect(normalizeAppearance({ radius: -5 }).radius).toBe(RADIUS_MIN);
    expect(normalizeAppearance({ radius: 999 }).radius).toBe(RADIUS_MAX);
    expect(normalizeAppearance({ radius: 7.4 }).radius).toBe(7);
    expect(normalizeAppearance({ radius: Number.NaN }).radius).toBe(10);
  });

  it('дополняет отсутствующие поля значениями по умолчанию', () => {
    const n = normalizeAppearance({ accent: 'green', density: 'comfortable' });
    expect(n).toEqual({
      accent: 'green',
      font: 'golos',
      fontSize: 15,
      density: 'comfortable',
      radius: 10,
    });
  });
});

describe('accentPreset', () => {
  it('находит палитру по id', () => {
    expect(accentPreset('clay').label).toBe('Терракота');
    expect(accentPreset('ochre').color).toBe('#8a5a00');
  });

  it('при неизвестном id возвращает первую палитру (Сталь)', () => {
    expect(accentPreset('unknown').id).toBe('steel');
    expect(accentPreset('')).toBe(ACCENTS[0]);
  });
});

describe('appearanceToCssVars', () => {
  const base = defaultAppearance();

  it('переключает пару акцента между светлой и тёмной темой', () => {
    const a: AppearanceSettings = { ...base, accent: 'clay' };
    const light = appearanceToCssVars(a, 'light');
    const dark = appearanceToCssVars(a, 'dark');
    expect(light['--ws-accent']).toBe('#a8421c');
    expect(light['--ws-accent-soft']).toBe('#f7e3d7');
    expect(dark['--ws-accent']).toBe('#f0a17f');
    expect(dark['--ws-accent-soft']).toBe('#33231c');
  });

  it('подставляет стек шрифта и display-стек', () => {
    const golos = appearanceToCssVars(base, 'light');
    expect(golos['--hn-font']).toContain('Golos Text');
    expect(golos['--hn-display']).toBe(golos['--hn-font']);

    const unbounded = appearanceToCssVars({ ...base, font: 'unbounded' }, 'light');
    expect(unbounded['--hn-font']).toBe('"Golos Text", "Unbounded", sans-serif');
    expect(unbounded['--hn-display']).toBe('"Unbounded", "Golos Text", sans-serif');
  });

  it('переводит размер шрифта и радиус в пиксели', () => {
    const vars = appearanceToCssVars({ ...base, fontSize: 18, radius: 4 }, 'light');
    expect(vars['--app-fs']).toBe('18px');
    expect(vars['--app-radius']).toBe('4px');
  });

  it('различает варианты плотности', () => {
    const compact = appearanceToCssVars({ ...base, density: 'compact' }, 'light');
    const normal = appearanceToCssVars({ ...base, density: 'normal' }, 'light');
    const comfortable = appearanceToCssVars({ ...base, density: 'comfortable' }, 'light');

    expect(compact['--app-line']).toBe('1.45');
    expect(compact['--app-gap']).toBe('6px');
    expect(normal['--app-line']).toBe('1.6');
    expect(normal['--app-gap']).toBe('10px');
    expect(comfortable['--app-line']).toBe('1.75');
    expect(comfortable['--app-gap']).toBe('14px');
  });

  it('содержит все ожидаемые переменные', () => {
    const vars = appearanceToCssVars(base, 'light');
    expect(Object.keys(vars).sort()).toEqual(
      [
        '--app-fs',
        '--app-gap',
        '--app-line',
        '--app-radius',
        '--hn-display',
        '--hn-font',
        '--ws-accent',
        '--ws-accent-soft',
      ].sort(),
    );
  });
});

describe('appearanceToDataset', () => {
  it('возвращает data-атрибуты плотности, шрифта и акцента', () => {
    expect(appearanceToDataset({ ...defaultAppearance(), accent: 'plum', font: 'mono', density: 'compact' })).toEqual({
      density: 'compact',
      font: 'mono',
      accent: 'plum',
    });
  });
});

function fakeRoot(): StyleRoot & {
  calls: Array<[string, string]>;
  removed: string[];
  dataset: Record<string, string | undefined>;
} {
  const calls: Array<[string, string]> = [];
  const removed: string[] = [];
  return {
    calls,
    removed,
    style: {
      setProperty(name: string, value: string) {
        calls.push([name, value]);
      },
      removeProperty(name: string) {
        removed.push(name);
      },
    } as StyleRoot['style'] & { removeProperty(name: string): void },
    dataset: {},
  };
}

describe('applyAppearance', () => {
  it('записывает CSS-переменные и dataset в переданный корень', () => {
    const root = fakeRoot();
    const a: AppearanceSettings = { ...defaultAppearance(), accent: 'olive', density: 'comfortable', fontSize: 17 };
    applyAppearance(a, 'dark', root);

    const byName = Object.fromEntries(root.calls);
    expect(root.calls).toHaveLength(8);
    expect(byName['--ws-accent']).toBe('#cfd47a');
    expect(byName['--ws-accent-soft']).toBe('#2b2f1a');
    expect(byName['--app-fs']).toBe('17px');
    expect(byName['--app-line']).toBe('1.75');
    expect(byName['--app-gap']).toBe('14px');
    expect(byName['--hn-font']).toContain('Golos Text');

    expect(root.dataset).toEqual({ density: 'comfortable', font: 'golos', accent: 'olive' });
  });

  it('работает с корнем без dataset', () => {
    const calls: Array<[string, string]> = [];
    const root: StyleRoot = {
      style: { setProperty: (name, value) => calls.push([name, value]) },
    };
    expect(() => applyAppearance(defaultAppearance(), 'light', root)).not.toThrow();
    expect(calls).toHaveLength(8);
  });

  it('ничего не делает при root = null', () => {
    expect(() => applyAppearance(defaultAppearance(), 'light', null)).not.toThrow();
  });

  it('без опасности падает без аргумента root в node (document отсутствует)', () => {
    expect(typeof document).toBe('undefined');
    expect(() => applyAppearance(defaultAppearance(), 'dark')).not.toThrow();
  });
});

describe('clearAppearance', () => {
  it('удаляет CSS-переменные и ключи dataset', () => {
    const root = fakeRoot();
    applyAppearance(defaultAppearance(), 'light', root);
    clearAppearance(root);

    expect(root.removed).toEqual([
      '--ws-accent',
      '--ws-accent-soft',
      '--hn-font',
      '--hn-display',
      '--app-fs',
      '--app-line',
      '--app-radius',
      '--app-gap',
    ]);
    expect(root.dataset).toEqual({});
  });

  it('не падает, если removeProperty отсутствует', () => {
    const root: StyleRoot = {
      style: { setProperty() {} },
      dataset: { density: 'compact', font: 'golos', accent: 'steel' },
    };
    expect(() => clearAppearance(root)).not.toThrow();
    expect(root.dataset).toEqual({});
  });

  it('безопасно обрабатывает null и отсутствие root', () => {
    expect(() => clearAppearance(null)).not.toThrow();
    expect(() => clearAppearance()).not.toThrow();
  });
});
