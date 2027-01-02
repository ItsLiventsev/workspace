import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  PSEUDO_LOCALE,
  SUPPORTED_LOCALES,
  createI18n,
  dictionaryKeys,
  formatDate,
  formatNumber,
  formatRelativeTime,
  getRuntimeLocale,
  isPseudoLocale,
  normalizeLocale,
  plural,
  pseudoDictionary,
  pseudoLocalize,
  setRuntimeLocale,
  t,
  tr,
  type Locale,
  type PluralForms,
  type TranslationKey,
} from './i18n';
import { AUTO_EN } from './i18nAuto';

const RU_FORMS: PluralForms = { one: 'файл', few: 'файла', many: 'файлов' };
const EN_FORMS: PluralForms = { one: 'file', other: 'files' };

function nbspToSpace(value: string): string {
  return value.replace(/[\u00a0\u202f]/g, ' ');
}

describe('normalizeLocale', () => {
  it('распознаёт простые локали в любом регистре', () => {
    expect(normalizeLocale('ru')).toBe('ru');
    expect(normalizeLocale('RU')).toBe('ru');
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('EN')).toBe('en');
  });

  it('понимает региональные варианты с дефисом и подчёркиванием', () => {
    expect(normalizeLocale('ru-RU')).toBe('ru');
    expect(normalizeLocale('ru_RU')).toBe('ru');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('EN_gb')).toBe('en');
    expect(normalizeLocale('ru-by')).toBe('ru');
    expect(normalizeLocale('  en-US  ')).toBe('en');
  });

  it('неизвестные локали дают запасную ru', () => {
    expect(normalizeLocale('de-DE')).toBe('ru');
    expect(normalizeLocale('fr')).toBe('ru');
    expect(normalizeLocale('xx-YY')).toBe('ru');
  });

  it('безопасно обрабатывает пустые и мусорные значения', () => {
    expect(normalizeLocale('')).toBe(DEFAULT_LOCALE);
    expect(normalizeLocale('   ')).toBe(DEFAULT_LOCALE);
    expect(normalizeLocale(null)).toBe('ru');
    expect(normalizeLocale(undefined)).toBe('ru');
    expect(normalizeLocale(42)).toBe('ru');
    expect(normalizeLocale(true)).toBe('ru');
    expect(normalizeLocale({})).toBe('ru');
    expect(normalizeLocale([])).toBe('ru');
  });

  it('список поддерживаемых локалей фиксирован и уникален', () => {
    expect(SUPPORTED_LOCALES).toEqual(['ru', 'en']);
    expect(new Set(SUPPORTED_LOCALES).size).toBe(SUPPORTED_LOCALES.length);
    expect(DEFAULT_LOCALE).toBe('ru');
  });
});

describe('словари', () => {
  it('ru и en содержат одинаковый набор ключей', () => {
    const ruKeys = Object.keys(DICTIONARIES.ru).sort();
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    expect(enKeys).toEqual(ruKeys);
    expect(ruKeys.length).toBeGreaterThanOrEqual(100);
  });

  it('каждый ключ имеет непустой перевод без лишних пробелов', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const entries = Object.entries(DICTIONARIES[locale]);
      expect(entries.length).toBeGreaterThan(0);
      for (const [key, value] of entries) {
        expect(typeof value).toBe('string');
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
        expect(value, `${locale}:${key}`).toBe(value.trim());
      }
    }
  });

  it('русский словарь содержит кириллицу, английский — нет', () => {
    const cyrillic = /[а-яА-ЯёЁ]/;
    for (const value of Object.values(DICTIONARIES.ru)) {
      expect(cyrillic.test(value), value).toBe(true);
    }
    /**
     * Явный список исключений для EN-значений, где кириллица допустима
     * (имена собственные, примеры). Сейчас таких ключей нет.
     */
    const cyrillicAllowedInEn = new Set<string>([]);
    for (const [key, value] of Object.entries(DICTIONARIES.en)) {
      if (cyrillicAllowedInEn.has(key)) continue;
      expect(cyrillic.test(value), key).toBe(false);
    }
  });

  it('AUTO_EN: все строки компонентов переведены, без кириллицы и с теми же плейсхолдерами', () => {
    const cyrillic = /[а-яА-ЯёЁ]/;
    const entries = Object.entries(AUTO_EN);
    expect(entries.length).toBeGreaterThanOrEqual(1000);
    for (const [source, value] of entries) {
      expect(typeof value, source).toBe('string');
      expect(value.trim().length, source).toBeGreaterThan(0);
      expect(cyrillic.test(value), `${source} → ${value}`).toBe(false);
      const srcPh = [...new Set(source.match(/\{\d+\}/g) ?? [])].sort();
      const dstPh = [...new Set(value.match(/\{\d+\}/g) ?? [])].sort();
      expect(dstPh, `${source} → ${value}`).toEqual(srcPh);
    }
  });

  it('псевдолокаль AUTO_EN не содержит кириллицы', () => {
    const cyrillic = /[а-яА-ЯёЁ]/;
    for (const [source, value] of Object.entries(AUTO_EN)) {
      const pseudo = pseudoLocalize(value);
      expect(pseudo.startsWith('⟦') && pseudo.endsWith('⟧'), source).toBe(true);
      expect(cyrillic.test(pseudo), `${source} → ${pseudo}`).toBe(false);
    }
  });

  it('tr переключает язык и псевдолокаль без кириллицы', () => {
    const cyrillic = /[а-яА-ЯёЁ]/;
    const prev = getRuntimeLocale();
    try {
      const sample = Object.keys(AUTO_EN).slice(0, 25);
      setRuntimeLocale('en');
      for (const source of sample) {
        expect(tr(source)).toBe(AUTO_EN[source]);
        expect(cyrillic.test(tr(source))).toBe(false);
      }
      setRuntimeLocale('ru');
      for (const source of sample) expect(tr(source)).toBe(source);
      setRuntimeLocale('x-pseudo');
      for (const source of sample) {
        const pseudo = tr(source);
        expect(pseudo.startsWith('⟦') && pseudo.endsWith('⟧'), source).toBe(true);
        expect(cyrillic.test(pseudo), `${source} → ${pseudo}`).toBe(false);
      }
    } finally {
      setRuntimeLocale(prev);
    }
  });

  it('паритет ключей RU/EN: каждый ключ RU переведён в EN и наоборот', () => {
    const ruKeys = Object.keys(DICTIONARIES.ru).sort();
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    const missingInEn = ruKeys.filter((key) => !(key in DICTIONARIES.en));
    const extraInEn = enKeys.filter((key) => !(key in DICTIONARIES.ru));
    expect(missingInEn).toEqual([]);
    expect(extraInEn).toEqual([]);
    expect(enKeys).toEqual(ruKeys);
  });

  it('ключи сайдбара и панели «Сегодня» присутствуют и переведены', () => {
    const required = [
      'sidebar.nav',
      'sidebar.pinned',
      'sidebar.pages',
      'sidebar.tags',
      'today.title',
      'today.tasksToday',
      'today.recent',
      'today.favorites',
    ];
    for (const key of required) {
      expect(Object.prototype.hasOwnProperty.call(DICTIONARIES.ru, key), key).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(DICTIONARIES.en, key), key).toBe(true);
      expect(t('ru', key)).not.toBe(key);
      expect(t('en', key)).not.toBe(key);
      expect(t('en', key)).not.toBe(t('ru', key));
    }
  });

  it('наборы переменных {var} совпадают в обеих локалях для каждого ключа', () => {
    const placeholders = (value: string) => Array.from(value.matchAll(/\{([A-Za-z0-9_]+)\}/g), (m) => m[1]).sort();
    for (const key of Object.keys(DICTIONARIES.ru) as TranslationKey[]) {
      expect(placeholders(DICTIONARIES.en[key]), key).toEqual(placeholders(DICTIONARIES.ru[key]));
    }
  });

  it('словари доступны только для чтения и не мутируются снаружи', () => {
    expect(Object.isFrozen(DICTIONARIES)).toBe(true);
    expect(Object.isFrozen(DICTIONARIES.ru)).toBe(true);
    expect(Object.isFrozen(DICTIONARIES.en)).toBe(true);
  });

  it('dictionaryKeys возвращает ключи локали и откатывается к ru', () => {
    expect(dictionaryKeys('en')).toEqual(Object.keys(DICTIONARIES.en));
    expect(dictionaryKeys('ru')).toEqual(Object.keys(DICTIONARIES.ru));
    expect(dictionaryKeys('de-DE')).toEqual(Object.keys(DICTIONARIES.ru));
    expect(dictionaryKeys(undefined)).toEqual(Object.keys(DICTIONARIES.ru));
  });
});

describe('t — перевод и подстановка', () => {
  it('переводит известные ключи на обе локали', () => {
    expect(t('ru', 'common.save')).toBe('Сохранить');
    expect(t('en', 'common.save')).toBe('Save');
    expect(t('ru', 'menu.file')).toBe('Файл');
    expect(t('en', 'menu.view.sidebar')).toBe('Toggle left sidebar');
    expect(t('ru', 'settings.title')).toBe('Настройки');
    expect(t('en', 'error.timeout')).toBe('Request timed out');
  });

  it('нормализует локаль при вызове', () => {
    expect(t('en-US', 'common.cancel')).toBe('Cancel');
    expect(t('RU-ru', 'common.cancel')).toBe('Отмена');
    expect(t('de-DE', 'common.cancel')).toBe('Отмена');
    expect(t(null, 'common.cancel')).toBe('Отмена');
  });

  it('подставляет одну и несколько переменных', () => {
    expect(t('ru', 'search.resultsCount', { count: 5 })).toBe('Найдено: 5');
    expect(t('en', 'search.resultsCount', { count: 0 })).toBe('Found: 0');
    expect(t('ru', 'status.selectedOfTotal', { selected: 2, total: 10 })).toBe('Выбрано 2 из 10');
    expect(t('en', 'status.selectedOfTotal', { selected: 1, total: 3 })).toBe('1 of 3 selected');
  });

  it('приводит числовые, булевы и bigint-переменные к строке', () => {
    expect(t('ru', 'save.savedAt', { time: 12 })).toBe('Сохранено: 12');
    expect(t('en', 'search.resultsCount', { count: false })).toBe('Found: false');
    expect(t('ru', 'search.resultsCount', { count: 7n })).toBe('Найдено: 7');
  });

  it('оставляет placeholder, если переменная отсутствует или null/undefined', () => {
    expect(t('ru', 'status.selectedOfTotal', { selected: 1 })).toBe('Выбрано 1 из {total}');
    expect(t('ru', 'search.resultsCount', { count: null })).toBe('Найдено: {count}');
    expect(t('en', 'save.savedAt', {})).toBe('Saved: {time}');
  });

  it('подстановка одноразовая — значение переменной не разбирается повторно', () => {
    expect(t('ru', 'status.selectedOfTotal', { selected: '{total}', total: 5 })).toBe('Выбрано {total} из 5');
  });

  it('не экранирует HTML и специальные символы', () => {
    expect(t('ru', 'search.resultsCount', { count: '<b>&"' })).toBe('Найдено: <b>&"');
  });

  it('возвращает сам ключ при отсутствии перевода', () => {
    expect(t('ru', 'нет.такого.ключа')).toBe('нет.такого.ключа');
    expect(t('en', 'unknown.key')).toBe('unknown.key');
    expect(t('ru', 'admin.only')).toBe('admin.only');
  });

  it('не находит методы прототипа как переводы', () => {
    expect(t('ru', 'toString')).toBe('toString');
    expect(t('ru', 'constructor')).toBe('constructor');
    expect(t('ru', '__proto__')).toBe('__proto__');
    expect(t('en', 'hasOwnProperty')).toBe('hasOwnProperty');
  });

  it('безопасно обрабатывает пустой и нестроковый ключ', () => {
    expect(t('ru', '')).toBe('');
    expect(t('ru', null as unknown as string)).toBe('');
    expect(t('ru', undefined as unknown as string)).toBe('');
    expect(t('ru', 123 as unknown as string)).toBe('');
  });

  it('игнорирует мусорные переменные и не падает', () => {
    const template = t('ru', 'search.resultsCount', 'строка' as unknown as Record<string, string>);
    expect(template).toBe('Найдено: {count}');
    expect(t('ru', 'search.resultsCount', 42 as unknown as Record<string, string>)).toBe('Найдено: {count}');
    expect(t('ru', 'search.resultsCount', null)).toBe('Найдено: {count}');
    expect(t('ru', 'search.resultsCount', { count: { nested: 1 } as unknown as string })).toBe('Найдено: {count}');
  });
});

describe('plural — русские формы', () => {
  it('выбирает one для 1, 21, 101 и подобных', () => {
    for (const n of [1, 21, 31, 101, 1001]) {
      expect(plural('ru', n, RU_FORMS), String(n)).toBe('файл');
    }
  });

  it('выбирает few для 2–4, 22–24 и подобных', () => {
    for (const n of [2, 3, 4, 22, 24, 32, 102]) {
      expect(plural('ru', n, RU_FORMS), String(n)).toBe('файла');
    }
  });

  it('выбирает many для 0, 5–20, 25–30 и подобных', () => {
    for (const n of [0, 5, 6, 10, 11, 12, 13, 14, 15, 20, 25, 100, 111, 114]) {
      expect(plural('ru', n, RU_FORMS), String(n)).toBe('файлов');
    }
  });

  it('использует модуль для отрицательных чисел', () => {
    expect(plural('ru', -1, RU_FORMS)).toBe('файл');
    expect(plural('ru', -2, RU_FORMS)).toBe('файла');
    expect(plural('ru', -5, RU_FORMS)).toBe('файлов');
    expect(plural('ru', -21, RU_FORMS)).toBe('файл');
  });

  it('для дробных чисел берёт форму few', () => {
    expect(plural('ru', 1.5, RU_FORMS)).toBe('файла');
    expect(plural('ru', 0.5, RU_FORMS)).toBe('файла');
    expect(plural('ru', 2.25, RU_FORMS)).toBe('файла');
    expect(plural('ru', -3.7, RU_FORMS)).toBe('файла');
  });

  it('NaN и бесконечность считает нулём', () => {
    expect(plural('ru', Number.NaN, RU_FORMS)).toBe('файлов');
    expect(plural('ru', Number.POSITIVE_INFINITY, RU_FORMS)).toBe('файлов');
    expect(plural('ru', Number.NEGATIVE_INFINITY, RU_FORMS)).toBe('файлов');
  });

  it('неизвестную локаль трактует как ru', () => {
    expect(plural('de-DE', 1, RU_FORMS)).toBe('файл');
    expect(plural('de-DE', 2, RU_FORMS)).toBe('файла');
    expect(plural('de-DE', 5, RU_FORMS)).toBe('файлов');
  });
});

describe('plural — английские формы', () => {
  it('выбирает one только для 1 и -1', () => {
    expect(plural('en', 1, EN_FORMS)).toBe('file');
    expect(plural('en', -1, EN_FORMS)).toBe('file');
    expect(plural('en-US', 1, EN_FORMS)).toBe('file');
  });

  it('выбирает other для остальных целых и дробных', () => {
    for (const n of [0, 2, 5, 11, 21, 1.5, -2]) {
      expect(plural('en', n, EN_FORMS), String(n)).toBe('files');
    }
  });

  it('NaN и бесконечность дают other', () => {
    expect(plural('en', Number.NaN, EN_FORMS)).toBe('files');
    expect(plural('en', Number.POSITIVE_INFINITY, EN_FORMS)).toBe('files');
  });
});

describe('plural — устойчивость форм', () => {
  it('недостающая форма заменяется резервной', () => {
    expect(plural('ru', 2, { one: 'день', many: 'дней' })).toBe('дней');
    expect(plural('ru', 5, { one: 'день', few: 'дня' })).toBe('дня');
    expect(plural('ru', 1, { many: 'дней' })).toBe('дней');
    expect(plural('en', 2, { one: 'item' })).toBe('item');
  });

  it('пустые строки пропускаются как отсутствующие', () => {
    expect(plural('ru', 1, { one: '', few: 'дня' })).toBe('дня');
    expect(plural('ru', 2, { one: 'день', few: '', many: 'дней' })).toBe('дней');
    expect(plural('en', 5, { one: 'file', other: '' })).toBe('file');
  });

  it('мусорные формы дают пустую строку без падений', () => {
    expect(plural('ru', 1, null)).toBe('');
    expect(plural('ru', 1, undefined)).toBe('');
    expect(plural('ru', 1, {} as PluralForms)).toBe('');
    expect(plural('ru', 1, 'файл' as unknown as PluralForms)).toBe('');
    expect(plural('ru', 1, { one: 42 } as unknown as PluralForms)).toBe('');
  });

  it('мусорное число трактуется как 0', () => {
    expect(plural('ru', '5' as unknown as number, RU_FORMS)).toBe('файлов');
    expect(plural('ru', null as unknown as number, RU_FORMS)).toBe('файлов');
  });
});

describe('formatDate', () => {
  const date = new Date(Date.UTC(2024, 2, 5, 23, 30, 0));

  it('форматирует дату по локали и стилю', () => {
    expect(formatDate('ru', date, { dateStyle: 'short', timeZone: 'UTC' })).toBe('05.03.2024');
    expect(formatDate('en', date, { dateStyle: 'short', timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat('en', { dateStyle: 'short', timeZone: 'UTC' }).format(date),
    );
    expect(formatDate('ru', date, { dateStyle: 'medium', timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeZone: 'UTC' }).format(date),
    );
    expect(formatDate('en', date, { dateStyle: 'full', timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' }).format(date),
    );
  });

  it('по умолчанию использует средний стиль даты', () => {
    expect(formatDate('ru', date, { timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeZone: 'UTC' }).format(date),
    );
  });

  it('принимает Date, timestamp и строку', () => {
    const opts = { dateStyle: 'short', timeZone: 'UTC' } as const;
    const expected = '05.03.2024';
    expect(formatDate('ru', date, opts)).toBe(expected);
    expect(formatDate('ru', date.getTime(), opts)).toBe(expected);
    expect(formatDate('ru', '2024-03-05T23:30:00.000Z', opts)).toBe(expected);
  });

  it('учитывает часовой пояс', () => {
    const utc = formatDate('ru', date, { dateStyle: 'short', timeZone: 'UTC' });
    const moscow = formatDate('ru', date, { dateStyle: 'short', timeZone: 'Europe/Moscow' });
    expect(utc).toBe('05.03.2024');
    expect(moscow).toBe('06.03.2024');
    expect(moscow).not.toBe(utc);
  });

  it('выводит только время при dateStyle: none', () => {
    const time = formatDate('ru', date, { dateStyle: 'none', timeZone: 'UTC' });
    expect(time).toBe('23:30');
    expect(formatDate('en', date, { dateStyle: 'none', timeStyle: 'short', timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat('en', { timeStyle: 'short', timeZone: 'UTC' }).format(date),
    );
  });

  it('выводит дату и время вместе', () => {
    const value = formatDate('ru', date, { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' });
    expect(value).toBe(
      new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(date),
    );
    expect(value).toContain('05.03.2024');
    expect(value).toContain('23:30');
  });

  it('нормализует локаль', () => {
    expect(formatDate('en-US', date, { dateStyle: 'short', timeZone: 'UTC' })).toBe(
      new Intl.DateTimeFormat('en', { dateStyle: 'short', timeZone: 'UTC' }).format(date),
    );
    expect(formatDate('de-DE', date, { dateStyle: 'short', timeZone: 'UTC' })).toBe('05.03.2024');
  });

  it('невалидные даты дают пустую строку', () => {
    const opts = { dateStyle: 'short', timeZone: 'UTC' } as const;
    expect(formatDate('ru', new Date('invalid'), opts)).toBe('');
    expect(formatDate('ru', 'не дата', opts)).toBe('');
    expect(formatDate('ru', '', opts)).toBe('');
    expect(formatDate('ru', '   ', opts)).toBe('');
    expect(formatDate('ru', Number.NaN, opts)).toBe('');
    expect(formatDate('ru', Number.POSITIVE_INFINITY, opts)).toBe('');
    expect(formatDate('ru', null as unknown as Date, opts)).toBe('');
    expect(formatDate('ru', undefined as unknown as Date, opts)).toBe('');
    expect(formatDate('ru', {} as unknown as Date, opts)).toBe('');
    expect(formatDate('ru', [] as unknown as Date, opts)).toBe('');
  });

  it('неизвестные стили дают пустую строку, невалидный часовой пояс отбрасывается', () => {
    const localMedium = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' }).format(date);
    const garbage = { dateStyle: 'огромный', timeStyle: 'нет', timeZone: 'Mars/Olympus' };
    expect(formatDate('ru', date, garbage as unknown as Parameters<typeof formatDate>[2])).toBe('');
    expect(formatDate('ru', date, { dateStyle: 'short', timeStyle: 'нет' } as unknown as Parameters<typeof formatDate>[2])).toBe('');
    // Невалидный пояс отбрасывается — результат совпадает с форматированием в поясе среды.
    expect(formatDate('ru', date, { dateStyle: 'medium', timeZone: 'Mars/Olympus' })).toBe(localMedium);
    const utcMedium = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
    expect(utcMedium.length).toBeGreaterThan(0);
    expect(localMedium.length).toBeGreaterThan(0);
  });

  it('мусорные опции не роняют функцию', () => {
    const fallback = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' }).format(date);
    expect(formatDate('ru', date, null)).toBe(fallback);
    expect(formatDate('ru', date, undefined)).toBe(fallback);
    expect(formatDate('ru', date, 'bad' as unknown as Parameters<typeof formatDate>[2])).toBe(fallback);
    expect(formatDate('ru', date, [] as unknown as Parameters<typeof formatDate>[2])).toBe(fallback);
  });

  it('детерминирована при одинаковых аргументах', () => {
    const opts = { dateStyle: 'long', timeZone: 'UTC' } as const;
    expect(formatDate('ru', date, opts)).toBe(formatDate('ru', date, opts));
  });
});

describe('formatNumber', () => {
  it('форматирует числа по локали', () => {
    expect(nbspToSpace(formatNumber('ru', 1234567.89))).toBe('1 234 567,89');
    expect(formatNumber('en', 1234567.89)).toBe('1,234,567.89');
    expect(formatNumber('en-US', 0.5)).toBe('0.5');
    expect(nbspToSpace(formatNumber('ru-RU', 0.5))).toBe('0,5');
  });

  it('поддерживает проценты, валюту и параметры Intl', () => {
    expect(nbspToSpace(formatNumber('ru', 0.25, { style: 'percent' }))).toBe('25 %');
    expect(formatNumber('en', 0.25, { style: 'percent' })).toBe('25%');
    expect(formatNumber('ru', 1234.5, { style: 'currency', currency: 'RUB' })).toBe(
      new Intl.NumberFormat('ru', { style: 'currency', currency: 'RUB' }).format(1234.5),
    );
    expect(formatNumber('ru', 1234.5, { minimumFractionDigits: 2, maximumFractionDigits: 2 })).toBe(
      new Intl.NumberFormat('ru', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(1234.5),
    );
  });

  it('неизвестную локаль трактует как ru', () => {
    expect(nbspToSpace(formatNumber('de-DE', 1234.5))).toBe('1 234,5');
  });

  it('отрицательные числа и ноль форматируются корректно', () => {
    expect(formatNumber('en', -42.5)).toBe('-42.5');
    expect(nbspToSpace(formatNumber('ru', -42.5))).toBe('-42,5');
    expect(formatNumber('en', 0)).toBe('0');
    expect(formatNumber('ru', -0)).toBe('0');
  });

  it('невалидные числа дают пустую строку', () => {
    expect(formatNumber('ru', Number.NaN)).toBe('');
    expect(formatNumber('ru', Number.POSITIVE_INFINITY)).toBe('');
    expect(formatNumber('ru', Number.NEGATIVE_INFINITY)).toBe('');
    expect(formatNumber('ru', '42' as unknown as number)).toBe('');
    expect(formatNumber('ru', null as unknown as number)).toBe('');
    expect(formatNumber('ru', undefined as unknown as number)).toBe('');
  });

  it('невалидные опции откатываются к обычному числу', () => {
    const currency = { style: 'currency', currency: 'НЕВАЛЮТА' } as unknown as Intl.NumberFormatOptions;
    expect(nbspToSpace(formatNumber('ru', 1234.5, currency))).toBe('1 234,5');
    const digits = { minimumFractionDigits: 200 } as unknown as Intl.NumberFormatOptions;
    expect(formatNumber('en', 12.5, digits)).toBe('12.5');
    expect(formatNumber('en', 12.5, 'bad' as unknown as Intl.NumberFormatOptions)).toBe('12.5');
    expect(formatNumber('en', 12.5, null)).toBe('12.5');
    expect(formatNumber('en', 12.5, [] as unknown as Intl.NumberFormatOptions)).toBe('12.5');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date(Date.UTC(2025, 0, 15, 12, 0, 0));
  const at = (deltaMs: number) => new Date(now.getTime() + deltaMs);
  const SEC = 1000;
  const MIN = 60 * SEC;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const rel = (locale: Locale, value: number, unit: Intl.RelativeTimeFormatUnit) =>
    new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(value, unit);

  it('только что — 0 секунд', () => {
    expect(formatRelativeTime('ru', now, now)).toBe('сейчас');
    expect(formatRelativeTime('en', now, now)).toBe('now');
  });

  it('секунды, минуты и часы назад', () => {
    expect(formatRelativeTime('ru', at(-5 * SEC), now)).toBe('5 секунд назад');
    expect(formatRelativeTime('ru', at(-5 * MIN), now)).toBe('5 минут назад');
    expect(formatRelativeTime('en', at(-5 * MIN), now)).toBe('5 minutes ago');
    expect(formatRelativeTime('ru', at(-2 * HOUR), now)).toBe(rel('ru', -2, 'hour'));
    expect(formatRelativeTime('en', at(-2 * HOUR), now)).toBe('2 hours ago');
  });

  it('вчера, завтра и дни', () => {
    expect(formatRelativeTime('ru', at(-DAY), now)).toBe('вчера');
    expect(formatRelativeTime('en', at(-DAY), now)).toBe('yesterday');
    expect(formatRelativeTime('ru', at(DAY), now)).toBe('завтра');
    expect(formatRelativeTime('en', at(DAY), now)).toBe('tomorrow');
    expect(formatRelativeTime('ru', at(-3 * DAY), now)).toBe(rel('ru', -3, 'day'));
  });

  it('будущее время', () => {
    expect(formatRelativeTime('ru', at(5 * MIN), now)).toBe(rel('ru', 5, 'minute'));
    expect(formatRelativeTime('en', at(5 * MIN), now)).toBe('in 5 minutes');
    expect(formatRelativeTime('ru', at(2 * HOUR), now)).toBe(rel('ru', 2, 'hour'));
  });

  it('месяцы и годы на больших интервалах', () => {
    expect(formatRelativeTime('ru', at(-31 * DAY), now)).toBe(rel('ru', -1, 'month'));
    expect(formatRelativeTime('en', at(-31 * DAY), now)).toBe(rel('en', -1, 'month'));
    expect(formatRelativeTime('ru', at(-70 * DAY), now)).toBe(rel('ru', -2, 'month'));
    expect(formatRelativeTime('ru', at(-400 * DAY), now)).toBe(rel('ru', -1, 'year'));
    expect(formatRelativeTime('en', at(-800 * DAY), now)).toBe(rel('en', -2, 'year'));
  });

  it('не выдаёт «60 секунд» и «24 часа» из-за округления', () => {
    const almostMinute = formatRelativeTime('ru', at(-59.6 * SEC), now);
    expect(almostMinute).toBe(rel('ru', -1, 'minute'));
    expect(almostMinute).not.toContain('60');

    const almostHour = formatRelativeTime('en', at(-59.6 * MIN), now);
    expect(almostHour).toBe('1 hour ago');

    const almostDay = formatRelativeTime('ru', at(-23.9 * HOUR), now);
    expect(almostDay).toBe('вчера');
  });

  it('граница минуты: ровно 60 секунд — это минута', () => {
    const value = formatRelativeTime('ru', at(-60 * SEC), now);
    expect(value).toBe(rel('ru', -1, 'minute'));
    expect(value).not.toContain('секунд');
  });

  it('принимает now как Date, timestamp и строку', () => {
    const target = at(-10 * MIN);
    const expected = '10 минут назад';
    expect(formatRelativeTime('ru', target, now)).toBe(expected);
    expect(formatRelativeTime('ru', target, now.getTime())).toBe(expected);
    expect(formatRelativeTime('ru', target, now.toISOString())).toBe(expected);
  });

  it('нормализует локаль', () => {
    expect(formatRelativeTime('en-US', at(-5 * MIN), now)).toBe('5 minutes ago');
    expect(formatRelativeTime('de-DE', at(-5 * MIN), now)).toBe('5 минут назад');
  });

  it('невалидные даты и now дают пустую строку', () => {
    expect(formatRelativeTime('ru', new Date('invalid'), now)).toBe('');
    expect(formatRelativeTime('ru', 'не дата', now)).toBe('');
    expect(formatRelativeTime('ru', Number.NaN, now)).toBe('');
    expect(formatRelativeTime('ru', null as unknown as Date, now)).toBe('');
    expect(formatRelativeTime('ru', {} as unknown as Date, now)).toBe('');
    expect(formatRelativeTime('ru', at(-5 * MIN), 'не дата')).toBe('');
    expect(formatRelativeTime('ru', at(-5 * MIN), Number.NaN)).toBe('');
    expect(formatRelativeTime('ru', at(-5 * MIN), {} as unknown as Date)).toBe('');
  });

  it('без now использует текущий момент и не падает', () => {
    const current = Date.now();
    const value = formatRelativeTime('ru', current);
    expect(typeof value).toBe('string');
    expect(value.length).toBeGreaterThan(0);
    expect(() => formatRelativeTime('en', new Date())).not.toThrow();
  });

  it('детерминирована при фиксированных date и now', () => {
    const target = at(-42 * MIN);
    expect(formatRelativeTime('ru', target, now)).toBe(formatRelativeTime('ru', target, now));
    expect(formatRelativeTime('ru', target, now)).toBe('42 минуты назад');
  });
});

describe('createI18n', () => {
  it('нормализует локаль и привязывает методы', () => {
    const i18n = createI18n('en-US');
    expect(i18n.locale).toBe('en');
    expect(i18n.t('common.save')).toBe('Save');
    expect(i18n.t('search.resultsCount', { count: 3 })).toBe('Found: 3');
    expect(i18n.plural(2, EN_FORMS)).toBe('files');
    expect(i18n.formatDate(new Date(Date.UTC(2024, 2, 5, 12, 0)), { dateStyle: 'short', timeZone: 'UTC' })).toBe(
      '3/5/24',
    );
    expect(i18n.formatNumber(1234.5)).toBe('1,234.5');
  });

  it('русский экземпляр работает независимо', () => {
    const ru = createI18n('ru-RU');
    const en = createI18n('en');
    expect(ru.locale).toBe('ru');
    expect(en.locale).toBe('en');
    expect(ru.t('common.cancel')).toBe('Отмена');
    expect(en.t('common.cancel')).toBe('Cancel');
    expect(ru.plural(5, RU_FORMS)).toBe('файлов');
    expect(en.plural(5, EN_FORMS)).toBe('files');
    expect(ru.locale).toBe('ru');
  });

  it('предоставляет список локалей и ключей словаря', () => {
    const i18n = createI18n('ru');
    expect(i18n.supportedLocales).toEqual(['ru', 'en']);
    expect(i18n.keys).toEqual(Object.keys(DICTIONARIES.ru));
    expect(i18n.keys).toContain('common.save');
    expect(i18n.keys).toContain('error.generic');
    expect(i18n.keys.length).toBeGreaterThanOrEqual(100);
  });

  it('мусорная локаль даёт ru без падений', () => {
    for (const garbage of [null, undefined, 42, {}, [], '', 'xx-YY', 'de-DE']) {
      const i18n = createI18n(garbage);
      expect(i18n.locale).toBe('ru');
      expect(i18n.t('common.save')).toBe('Сохранить');
    }
  });

  it('методы экземпляра устойчивы к мусору', () => {
    const i18n = createI18n('ru');
    expect(i18n.t(null as unknown as string)).toBe('');
    expect(i18n.t('unknown.key')).toBe('unknown.key');
    expect(i18n.plural(Number.NaN, null as unknown as PluralForms)).toBe('');
    expect(i18n.formatDate(new Date('invalid'))).toBe('');
    expect(i18n.formatDate(null as unknown as Date)).toBe('');
    expect(i18n.formatNumber(Number.NaN)).toBe('');
    expect(i18n.formatNumber(undefined as unknown as number)).toBe('');
    expect(i18n.formatRelativeTime('bad' as unknown as Date)).toBe('');
    expect(i18n.formatRelativeTime(new Date(), 'bad')).toBe('');
  });

  it('formatRelativeTime экземпляра использует его локаль', () => {
    const now = new Date(Date.UTC(2025, 0, 15, 12, 0));
    const target = new Date(now.getTime() - 5 * 60 * 1000);
    expect(createI18n('ru').formatRelativeTime(target, now)).toBe('5 минут назад');
    expect(createI18n('en').formatRelativeTime(target, now)).toBe('5 minutes ago');
  });
});

describe('форматирование и плюрализация строк интерфейса', () => {
  it('подставляет переменные в новые ключи сайдбара и «Сегодня»', () => {
    expect(t('ru', 'sidebar.tagHint', { tag: 'ideas', count: 3 })).toBe(
      'Показать все страницы с тегом #ideas (3)',
    );
    expect(t('en', 'sidebar.tagHint', { tag: 'ideas', count: 3 })).toBe(
      'Show all pages tagged #ideas (3)',
    );
    expect(t('ru', 'today.checkTask', { text: 'Купить хлеб' })).toBe('Выполнить: Купить хлеб');
    expect(t('en', 'today.uncheckTask', { text: 'Buy bread' })).toBe('Mark as not done: Buy bread');
    expect(t('ru', 'today.tasksEmpty', { date: '2027-01-02' })).toContain('@2027-01-02');
    expect(t('en', 'today.tasksEmpty', { date: '2027-01-02' })).toContain('@2027-01-02');
  });

  it('сводка задач форматируется с числами в обеих локалях', () => {
    const vars = { total: 10, open: 4, done: 5, withDue: 7, withoutDue: 3 };
    const ru = t('ru', 'today.totals', vars);
    const en = t('en', 'today.totals', vars);
    expect(ru).toBe('Всего задач: 10 · открыто 4 · выполнено 5 · с датой 7 · без даты 3');
    expect(en).toBe('Total tasks: 10 · open 4 · done 5 · with due date 7 · without due date 3');
    expect(ru.split('·')).toHaveLength(5);
    expect(en.split('·')).toHaveLength(5);
  });

  it('форматирование даты и числа согласно локали', () => {
    const date = new Date(Date.UTC(2027, 0, 2, 9, 0));
    expect(formatDate('ru', date, { dateStyle: 'short', timeZone: 'UTC' })).toBe('02.01.2027');
    expect(formatDate('en', date, { dateStyle: 'short', timeZone: 'UTC' })).toBe('1/2/27');
    expect(nbspToSpace(formatNumber('ru', 12345.5))).toBe('12 345,5');
    expect(formatNumber('en', 12345.5)).toBe('12,345.5');
  });

  it('plural и t вместе дают согласованную фразу', () => {
    const ruFiles = plural('ru', 5, RU_FORMS);
    expect(t('ru', 'status.selectedOfTotal', { selected: 5, total: 10 }) + ' ' + ruFiles).toBe(
      'Выбрано 5 из 10 файлов',
    );
    expect(
      t('en', 'status.selectedOfTotal', { selected: 5, total: 10 }) + ' ' + plural('en', 5, EN_FORMS),
    ).toBe('5 of 10 selected files');
    for (const n of [1, 2, 5, 21]) {
      expect(`${n} ${plural('ru', n, RU_FORMS)}`).toMatch(
        new RegExp(`^${n} (файл|файла|файлов)$`),
      );
    }
  });
});

describe('псевдолокаль', () => {
  it('распознаёт имя псевдолокали и не меняет Locale/словари', () => {
    expect(PSEUDO_LOCALE).toBe('x-pseudo');
    expect(isPseudoLocale('x-pseudo')).toBe(true);
    expect(isPseudoLocale('X_PSEUDO')).toBe(true);
    expect(isPseudoLocale('x-pseudo-en')).toBe(true);
    expect(isPseudoLocale('en')).toBe(false);
    expect(isPseudoLocale('ru-RU')).toBe(false);
    expect(isPseudoLocale(null)).toBe(false);
    expect(isPseudoLocale(42)).toBe(false);
    expect(normalizeLocale('x-pseudo')).toBe('ru');
    expect(SUPPORTED_LOCALES).toEqual(['ru', 'en']);
  });

  it('заменяет латинские буквы на диакритические и обрамляет маркерами', () => {
    expect(pseudoLocalize('Save')).toBe('⟦Šáṽé⟧');
    expect(pseudoLocalize('Save', { markers: false })).toBe('Šáṽé');
    expect(pseudoLocalize('OK')).toBe('⟦ÓĶ⟧');
    expect(pseudoLocalize('abc XYZ')).toBe('⟦áƀç ẊÝŽ⟧');
  });

  it('сохраняет плейсхолдеры {name} и подстановку можно делать после', () => {
    expect(pseudoLocalize('Found: {count}')).toBe('⟦Ƒóúñð: {count}⟧');
    const pseudo = pseudoLocalize(t('en', 'search.resultsCount', { count: 3 }));
    expect(pseudo).toContain('3');
    expect(pseudo).not.toContain('{count}');
    expect(pseudoLocalize(t('ru', 'status.selectedOfTotal', { selected: 2, total: 5 }))).toContain(
      '2',
    );
  });

  it('кириллица получает точку сверху, цифры и знаки не меняются', () => {
    const pseudo = pseudoLocalize('Сохранить 42!', { markers: false });
    expect(pseudo).toContain('\u0307');
    expect(pseudo).toContain('42!');
    expect(pseudo).not.toBe('Сохранить 42!');
  });

  it('expand увеличивает длину для проверки переполнения', () => {
    const base = pseudoLocalize('Save', { markers: false });
    const expanded = pseudoLocalize('Save', { markers: false, expand: 1 });
    expect(expanded.length).toBeGreaterThan(base.length);
    expect(expanded.length).toBe(base.length * 2);
    const half = pseudoLocalize('Save', { markers: false, expand: 0.5 });
    expect(half.length).toBeGreaterThanOrEqual(base.length);
    expect(pseudoLocalize('Save', { expand: -5 })).toBe('⟦Šáṽé⟧');
    expect(pseudoLocalize('Save', { expand: Number.NaN })).toBe('⟦Šáṽé⟧');
  });

  it('псевдословарь покрывает все ключи и не содержит латиницы без диакритики', () => {
    const dict = pseudoDictionary('en');
    const cyrillic = /[а-яА-ЯёЁ]/;
    expect(Object.keys(dict).sort()).toEqual(Object.keys(DICTIONARIES.en).sort());
    for (const [key, value] of Object.entries(dict)) {
      expect(value, key).not.toBe(DICTIONARIES.en[key]);
      expect(value.startsWith('⟦') && value.endsWith('⟧'), key).toBe(true);
      expect(cyrillic.test(value), key).toBe(false);
    }
    expect(Object.keys(pseudoDictionary('de-DE')).sort()).toEqual(
      Object.keys(DICTIONARIES.ru).sort(),
    );
  });

  it('устойчива к мусорным значениям', () => {
    expect(pseudoLocalize('')).toBe('');
    expect(pseudoLocalize(null)).toBe('');
    expect(pseudoLocalize(undefined)).toBe('');
    expect(pseudoLocalize(42)).toBe('');
    expect(pseudoLocalize({})).toBe('');
    expect(pseudoLocalize('   ')).toBe('   ');
    expect(pseudoLocalize('Hi', null)).toBe('⟦Ĥí⟧');
    expect(pseudoLocalize('Hi', 'bad' as unknown as Parameters<typeof pseudoLocalize>[1])).toBe(
      '⟦Ĥí⟧',
    );
    expect(pseudoLocalize('Hi', [] as unknown as Parameters<typeof pseudoLocalize>[1])).toBe(
      '⟦Ĥí⟧',
    );
  });
});
