import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONT_SCALE,
  FONT_PX_MAX,
  FONT_PX_MIN,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  MAX_MOTION_MS,
  MAX_ROVING_COUNT,
  REDUCED_MOTION_QUERY,
  WCAG_THRESHOLDS,
  arrowDirection,
  buttonAria,
  clampScale,
  contrastRatio,
  dialogAria,
  evaluateContrast,
  focusActionForKey,
  hasAccessibleName,
  isArrowKey,
  isEscapeKey,
  meetsContrast,
  motionDuration,
  moveFocusIndex,
  normalizeAria,
  normalizeKey,
  overlayKeyAction,
  parseColor,
  prefersReducedMotion,
  relativeLuminance,
  rovingIndexForKey,
  rovingTabIndex,
  rovingTabIndexes,
  scaledFontSize,
  suggestTextColor,
  tabAria,
  tablistAria,
  tabpanelAria,
  toHex,
  trapFocusKey,
  wcagThreshold,
  type Rgb,
} from './a11y';

describe('parseColor', () => {
  it('разбирает короткую и полную hex-запись', () => {
    expect(parseColor('#000')).toEqual({ r: 0, g: 0, b: 0 });
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseColor('#abc')).toEqual({ r: 170, g: 187, b: 204 });
    expect(parseColor('#AABBCC')).toEqual({ r: 170, g: 187, b: 204 });
    expect(parseColor('  #123456  ')).toEqual({ r: 18, g: 52, b: 86 });
  });

  it('игнорирует альфа-канал в #rgba и #rrggbbaa', () => {
    expect(parseColor('#abcd')).toEqual({ r: 170, g: 187, b: 204 });
    expect(parseColor('#11223380')).toEqual({ r: 17, g: 34, b: 51 });
  });

  it('разбирает rgb() и rgba() с запятыми, пробелами и слэшем', () => {
    expect(parseColor('rgb(255, 0, 0)')).toEqual({ r: 255, g: 0, b: 0 });
    expect(parseColor('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3 });
    expect(parseColor('rgb(255 0 128)')).toEqual({ r: 255, g: 0, b: 128 });
    expect(parseColor('rgb(255 0 128 / 50%)')).toEqual({ r: 255, g: 0, b: 128 });
    expect(parseColor('RGB(10,20,30)')).toEqual({ r: 10, g: 20, b: 30 });
  });

  it('понимает проценты и ограничивает каналы диапазоном 0..255', () => {
    expect(parseColor('rgb(100%, 0%, 50%)')).toEqual({ r: 255, g: 0, b: 128 });
    expect(parseColor('rgb(300, -10, 127.6)')).toEqual({ r: 255, g: 0, b: 128 });
    expect(parseColor('rgb(255.4, 0.4, 10.5)')).toEqual({ r: 255, g: 0, b: 11 });
  });

  it('принимает объект Rgb и нормализует его каналы', () => {
    expect(parseColor({ r: 1, g: 2, b: 3 })).toEqual({ r: 1, g: 2, b: 3 });
    expect(parseColor({ r: 300, g: 12.6, b: -1 })).toEqual({ r: 255, g: 13, b: 0 });
    expect(parseColor({ r: Number.NaN, g: 0, b: 0 })).toBeNull();
    expect(parseColor({ r: Number.POSITIVE_INFINITY, g: 0, b: 0 })).toBeNull();
  });

  it('невалидные значения дают null', () => {
    const invalid: unknown[] = [
      '',
      '   ',
      'red',
      '#12',
      '#12345',
      '#1234567',
      '#gggggg',
      '#',
      'rgb()',
      'rgb(1, 2)',
      'rgb(1, 2, 3, 4, 5)',
      'rgb(1 2 3 / )',
      'rgb(1, 2, 3 / 4 / 5)',
      'rgb(a, b, c)',
      'hsl(0, 0%, 0%)',
      'rgb(1,2,3) лишнее',
      null,
      undefined,
      42,
      true,
      {},
      [],
      { r: '1', g: 2, b: 3 },
      { r: 1, g: 2 },
    ];
    for (const value of invalid) {
      expect(parseColor(value), String(value)).toBeNull();
    }
  });

  it('toHex выдаёт #rrggbb и null для мусора', () => {
    expect(toHex('#abc')).toBe('#aabbcc');
    expect(toHex('rgb(1, 2, 3)')).toBe('#010203');
    expect(toHex({ r: 255, g: 255, b: 255 })).toBe('#ffffff');
    expect(toHex('не цвет')).toBeNull();
    expect(toHex(null)).toBeNull();
    expect(toHex({} as Rgb)).toBeNull();
  });
});

describe('relativeLuminance', () => {
  it('даёт 0 для чёрного и 1 для белого', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBe(1);
    expect(relativeLuminance('#fff')).toBeCloseTo(1, 10);
  });

  it('считает яркость по каналам WCAG', () => {
    expect(relativeLuminance('#ff0000')).toBeCloseTo(0.2126, 6);
    expect(relativeLuminance('#00ff00')).toBeCloseTo(0.7152, 6);
    expect(relativeLuminance('#0000ff')).toBeCloseTo(0.0722, 6);
    expect(relativeLuminance('#808080')).toBeCloseTo(0.2159, 3);
  });

  it('невалидный цвет даёт NaN', () => {
    expect(Number.isNaN(relativeLuminance('nope'))).toBe(true);
    expect(Number.isNaN(relativeLuminance(null))).toBe(true);
    expect(Number.isNaN(relativeLuminance({} as Rgb))).toBe(true);
  });
});

describe('contrastRatio', () => {
  it('крайние случаи: чёрный/белый — 21, одинаковые цвета — 1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 10);
    expect(contrastRatio('#abc', '#aabbcc')).toBeCloseTo(1, 10);
  });

  it('симметричен по аргументам', () => {
    expect(contrastRatio('#ff0000', '#000000')).toBeCloseTo(contrastRatio('#000000', '#ff0000'), 10);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(contrastRatio('#ffffff', '#767676'), 10);
  });

  it('даёт известные значения WCAG', () => {
    expect(contrastRatio('#ff0000', '#000000')).toBeCloseTo(5.252, 3);
    expect(contrastRatio('#00ff00', '#000000')).toBeCloseTo(15.304, 3);
    expect(contrastRatio('#0000ff', '#000000')).toBeCloseTo(2.444, 3);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.5422, 3);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.4781, 3);
    expect(contrastRatio('#595959', '#ffffff')).toBeCloseTo(7.0047, 3);
  });

  it('невалидные цвета дают NaN', () => {
    expect(Number.isNaN(contrastRatio('nope', '#fff'))).toBe(true);
    expect(Number.isNaN(contrastRatio('#fff', null))).toBe(true);
    expect(Number.isNaN(contrastRatio(null, undefined))).toBe(true);
  });
});

describe('пороги и проверка WCAG', () => {
  it('wcagThreshold возвращает пороги AA/AAA для обычного и крупного текста', () => {
    expect(wcagThreshold('AA', 'normal')).toBe(4.5);
    expect(wcagThreshold('AA', 'large')).toBe(3);
    expect(wcagThreshold('AAA', 'normal')).toBe(7);
    expect(wcagThreshold('AAA', 'large')).toBe(4.5);
    expect(WCAG_THRESHOLDS.AA.normal).toBe(4.5);
  });

  it('wcagThreshold по умолчанию AA/normal и устойчив к мусору', () => {
    expect(wcagThreshold(undefined)).toBe(4.5);
    expect(wcagThreshold(null, null)).toBe(4.5);
    expect(wcagThreshold('AAA')).toBe(7);
    expect(wcagThreshold('AAA', 'large')).toBe(4.5);
    expect(wcagThreshold('bb', 'огромный')).toBe(4.5);
  });

  it('meetsContrast корректно классифицирует пограничные цвета', () => {
    expect(meetsContrast('#000000', '#ffffff')).toBe(true);
    expect(meetsContrast('#000000', '#ffffff', 'AAA', 'normal')).toBe(true);
    expect(meetsContrast('#777777', '#ffffff', 'AA', 'normal')).toBe(false);
    expect(meetsContrast('#777777', '#ffffff', 'AA', 'large')).toBe(true);
    expect(meetsContrast('#777777', '#ffffff', 'AAA', 'large')).toBe(false);
    expect(meetsContrast('#777777', '#ffffff', 'AAA', 'normal')).toBe(false);
    expect(meetsContrast('#767676', '#ffffff', 'AA', 'normal')).toBe(true);
    expect(meetsContrast('#767676', '#ffffff', 'AAA', 'normal')).toBe(false);
    expect(meetsContrast('#767676', '#ffffff', 'AAA', 'large')).toBe(true);
    expect(meetsContrast('#595959', '#ffffff', 'AAA', 'normal')).toBe(true);
    expect(meetsContrast('#0000ff', '#000000', 'AA', 'large')).toBe(false);
  });

  it('meetsContrast возвращает false для невалидных цветов', () => {
    expect(meetsContrast('nope', '#fff')).toBe(false);
    expect(meetsContrast('#fff', null)).toBe(false);
    expect(meetsContrast(null, undefined, 'AAA', 'large')).toBe(false);
  });

  it('evaluateContrast отдаёт полный отчёт', () => {
    const report = evaluateContrast('#767676', '#ffffff');
    expect(report.valid).toBe(true);
    expect(report.ratio).toBeCloseTo(4.5422, 3);
    expect(report.aaNormal).toBe(true);
    expect(report.aaLarge).toBe(true);
    expect(report.aaaNormal).toBe(false);
    expect(report.aaaLarge).toBe(true);

    const poor = evaluateContrast('#777777', '#ffffff');
    expect(poor.aaNormal).toBe(false);
    expect(poor.aaLarge).toBe(true);
    expect(poor.aaaNormal).toBe(false);
    expect(poor.aaaLarge).toBe(false);
  });

  it('evaluateContrast помечает невалидные цвета', () => {
    const report = evaluateContrast('bad', '#ffffff');
    expect(report.valid).toBe(false);
    expect(Number.isNaN(report.ratio)).toBe(true);
    expect(report.aaNormal).toBe(false);
    expect(report.aaLarge).toBe(false);
    expect(report.aaaNormal).toBe(false);
    expect(report.aaaLarge).toBe(false);
  });
});

describe('suggestTextColor', () => {
  it('выбирает тёмный текст на светлом фоне и светлый на тёмном', () => {
    expect(suggestTextColor('#ffffff')).toBe('#000000');
    expect(suggestTextColor('#f5f5f5')).toBe('#000000');
    expect(suggestTextColor('#000000')).toBe('#ffffff');
    expect(suggestTextColor('#1a1a1a')).toBe('#ffffff');
  });

  it('выбирает вариант с большим контрастом на средних тонах', () => {
    // Для #777777 чёрный даёт ~4.69, белый ~4.48 — выбирается чёрный.
    expect(suggestTextColor('#777777')).toBe('#000000');
    // Для #595959 белый даёт ~7.0, чёрный ~3.0 — выбирается белый.
    expect(suggestTextColor('#595959')).toBe('#ffffff');
    expect(suggestTextColor('#808080')).toBe('#000000');
  });

  it('использует пользовательские варианты и проверяет их валидность', () => {
    expect(suggestTextColor('#ffffff', { dark: '#111827', light: '#f9fafb' })).toBe('#111827');
    expect(suggestTextColor('#000000', { dark: '#111827', light: '#f9fafb' })).toBe('#f9fafb');
    expect(suggestTextColor('#ffffff', { dark: 'не цвет' })).toBe('#000000');
    expect(suggestTextColor('#000000', { light: 'не цвет' })).toBe('#ffffff');
    // Невалидный тёмный вариант заменяется на #000000, который и побеждает на белом фоне.
    expect(suggestTextColor('#ffffff', { dark: 'не цвет', light: '#fafafa' })).toBe('#000000');
    expect(suggestTextColor('#000000', { dark: 'не цвет', light: '#fafafa' })).toBe('#fafafa');
  });

  it('на невалидном фоне возвращает тёмный вариант по умолчанию', () => {
    expect(suggestTextColor('nope')).toBe('#000000');
    expect(suggestTextColor(null)).toBe('#000000');
    expect(suggestTextColor(null, { dark: '#123456' })).toBe('#123456');
    expect(suggestTextColor('#fff', null)).toBe('#000000');
    expect(suggestTextColor('#fff', 'bad' as unknown as { dark?: string })).toBe('#000000');
  });
});

describe('normalizeAria', () => {
  it('приводит имена к kebab-case и отбрасывает неизвестные ключи', () => {
    expect(
      normalizeAria({
        ariaLabel: '  Поиск ',
        ariaPressed: true,
        role: 'BUTTON',
        id: ' btn-1 ',
        ariaControls: 'panel-1',
        'aria-describedby': '',
        unknown: 'x',
        onClick: 'y',
      }),
    ).toEqual({
      'aria-label': 'Поиск',
      'aria-pressed': true,
      role: 'button',
      id: 'btn-1',
      'aria-controls': 'panel-1',
    });
  });

  it('приводит булевы ARIA-строки к boolean, включая mixed', () => {
    expect(
      normalizeAria({
        'aria-expanded': 'true',
        'aria-selected': 'FALSE',
        'aria-pressed': 'mixed',
        'aria-checked': 'недопустимо',
        'aria-hidden': true,
        'aria-disabled': 'yes',
      }),
    ).toEqual({
      'aria-expanded': true,
      'aria-selected': false,
      'aria-pressed': 'mixed',
      'aria-hidden': true,
    });
  });

  it('нормализует числовые значения, tabindex и hidden', () => {
    expect(
      normalizeAria({
        'aria-label': '   ',
        'aria-describedby': 123,
        tabindex: -1,
        hidden: true,
        'aria-busy': false,
      }),
    ).toEqual({
      'aria-describedby': '123',
      tabindex: -1,
      hidden: true,
      'aria-busy': false,
    });
    expect(normalizeAria({ tabindex: '2' })).toEqual({ tabindex: 2 });
    expect(normalizeAria({ tabindex: 'abc' })).toEqual({});
    expect(normalizeAria({ tabindex: 1.9 })).toEqual({ tabindex: 1 });
    expect(normalizeAria({ tabindex: Number.NaN })).toEqual({});
    expect(normalizeAria({ hidden: 'false' })).toEqual({ hidden: false });
    expect(normalizeAria({ hidden: 'true' })).toEqual({ hidden: true });
    expect(normalizeAria({ id: 0 })).toEqual({ id: '0' });
  });

  it('отбрасывает NaN, бесконечность, пустые строки и null', () => {
    expect(
      normalizeAria({
        'aria-label': null,
        'aria-valuenow': Number.NaN,
        'aria-valuemax': Number.POSITIVE_INFINITY,
        'aria-roledescription': '  ',
        id: null,
        role: '',
      }),
    ).toEqual({});
  });

  it('мусорный вход даёт пустой объект', () => {
    for (const garbage of [null, undefined, 'строка', 42, true, [], () => {}, Symbol('x')]) {
      expect(normalizeAria(garbage)).toEqual({});
    }
  });

  it('не загрязняет прототип и не трогает исходный объект', () => {
    const source = JSON.parse('{"__proto__":"x","aria-label":"ok","constructor":"y"}') as Record<string, unknown>;
    const result = normalizeAria(source);
    expect(result).toEqual({ 'aria-label': 'ok' });
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('hasAccessibleName', () => {
  it('находит имя в aria-label, aria-labelledby, title и тексте', () => {
    expect(hasAccessibleName({ 'aria-label': 'Сохранить' })).toBe(true);
    expect(hasAccessibleName({ ariaLabel: 'Сохранить' })).toBe(true);
    expect(hasAccessibleName({ 'aria-labelledby': 'tab-1' })).toBe(true);
    expect(hasAccessibleName({ title: 'Подсказка' })).toBe(true);
    expect(hasAccessibleName({}, 'Видимый текст')).toBe(true);
    expect(hasAccessibleName(null, 'Видимый текст')).toBe(true);
  });

  it('пустые строки и пробелы не считаются именем', () => {
    expect(hasAccessibleName({ 'aria-label': '   ' })).toBe(false);
    expect(hasAccessibleName({ 'aria-labelledby': ' ' })).toBe(false);
    expect(hasAccessibleName({ title: '\t\n' })).toBe(false);
    expect(hasAccessibleName({}, '   ')).toBe(false);
    expect(hasAccessibleName({})).toBe(false);
  });

  it('безопасно обрабатывает мусор', () => {
    expect(hasAccessibleName(null)).toBe(false);
    expect(hasAccessibleName(undefined)).toBe(false);
    expect(hasAccessibleName('aria-label')).toBe(false);
    expect(hasAccessibleName({ 'aria-label': 42 })).toBe(false);
    expect(hasAccessibleName({}, 42)).toBe(false);
    expect(hasAccessibleName([], '')).toBe(false);
  });
});

describe('buttonAria', () => {
  it('генерирует роль и имя кнопки, в том числе из строки', () => {
    expect(buttonAria('Сохранить')).toEqual({ role: 'button', 'aria-label': 'Сохранить' });
    expect(buttonAria({ label: 'Поиск' })).toEqual({ role: 'button', 'aria-label': 'Поиск' });
    expect(buttonAria()).toEqual({ role: 'button' });
    expect(hasAccessibleName(buttonAria())).toBe(false);
    expect(hasAccessibleName(buttonAria('Закрыть'))).toBe(true);
  });

  it('передаёт состояния pressed, expanded, controls, hasPopup, disabled, describedBy', () => {
    expect(
      buttonAria({
        label: 'Меню',
        pressed: false,
        expanded: true,
        controls: ' panel-1 ',
        hasPopup: 'menu',
        disabled: true,
        describedBy: ' hint ',
      }),
    ).toEqual({
      role: 'button',
      'aria-label': 'Меню',
      'aria-pressed': false,
      'aria-expanded': true,
      'aria-controls': 'panel-1',
      'aria-haspopup': 'menu',
      'aria-disabled': true,
      'aria-describedby': 'hint',
    });
    expect(buttonAria({ pressed: 'mixed' })['aria-pressed']).toBe('mixed');
    expect(buttonAria({ hasPopup: true })['aria-haspopup']).toBe(true);
    expect(buttonAria({ expanded: false })['aria-expanded']).toBe(false);
  });

  it('отбрасывает невалидные и пустые опции', () => {
    expect(
      buttonAria({
        label: '   ',
        pressed: null,
        expanded: 'да' as unknown as boolean,
        controls: '  ',
        hasPopup: 'popup' as unknown as 'menu',
        disabled: false,
        describedBy: '',
        role: '  ',
      }),
    ).toEqual({ role: 'button' });
    expect(buttonAria({ role: 'menuitemcheckbox' }).role).toBe('menuitemcheckbox');
  });

  it('устойчива к мусорному входу', () => {
    expect(buttonAria(null)).toEqual({ role: 'button' });
    expect(buttonAria(42 as unknown as null)).toEqual({ role: 'button' });
    expect(buttonAria([] as unknown as null)).toEqual({ role: 'button' });
  });
});

describe('dialogAria', () => {
  it('генерирует роль, модальность и имя', () => {
    expect(dialogAria('Настройки')).toEqual({
      role: 'dialog',
      'aria-modal': true,
      'aria-label': 'Настройки',
    });
    expect(dialogAria()).toEqual({ role: 'dialog', 'aria-modal': true });
    expect(hasAccessibleName(dialogAria())).toBe(false);
    expect(hasAccessibleName(dialogAria('Настройки'))).toBe(true);
  });

  it('поддерживает labelledBy, describedBy, modal и id', () => {
    expect(
      dialogAria({ labelledBy: 'dlg-title', describedBy: 'dlg-desc', modal: false, id: ' dlg ' }),
    ).toEqual({
      role: 'dialog',
      'aria-modal': false,
      'aria-labelledby': 'dlg-title',
      'aria-describedby': 'dlg-desc',
      id: 'dlg',
    });
    expect(dialogAria('Заголовок')['aria-modal']).toBe(true);
  });

  it('не добавляет пустые атрибуты и устойчива к мусору', () => {
    expect(dialogAria({ label: '  ', labelledBy: '', describedBy: ' ', id: '  ' })).toEqual({
      role: 'dialog',
      'aria-modal': true,
    });
    expect(dialogAria(null)).toEqual({ role: 'dialog', 'aria-modal': true });
    expect(dialogAria(7 as unknown as null)).toEqual({ role: 'dialog', 'aria-modal': true });
  });
});

describe('tabAria, tablistAria, tabpanelAria', () => {
  it('вкладка получает роль, selected и связи', () => {
    expect(
      tabAria({ label: 'Файл', selected: true, controls: 'panel-1', id: 'tab-1' }),
    ).toEqual({
      role: 'tab',
      'aria-selected': true,
      'aria-label': 'Файл',
      'aria-controls': 'panel-1',
      id: 'tab-1',
    });
    expect(tabAria('Вкладка')).toEqual({ role: 'tab', 'aria-selected': false, 'aria-label': 'Вкладка' });
    expect(tabAria()).toEqual({ role: 'tab', 'aria-selected': false });
    expect(tabAria({ selected: false, disabled: true })).toEqual({
      role: 'tab',
      'aria-selected': false,
      'aria-disabled': true,
    });
  });

  it('список вкладок получает роль, имя и ориентацию', () => {
    expect(tablistAria('Открытые вкладки')).toEqual({
      role: 'tablist',
      'aria-label': 'Открытые вкладки',
    });
    expect(tablistAria({ label: 'Разделы', orientation: 'vertical', id: 'tabs' })).toEqual({
      role: 'tablist',
      'aria-label': 'Разделы',
      'aria-orientation': 'vertical',
      id: 'tabs',
    });
    expect(tablistAria({ orientation: 'diagonal' as unknown as 'vertical' })).toEqual({ role: 'tablist' });
    expect(tablistAria()).toEqual({ role: 'tablist' });
  });

  it('панель вкладки получает роль, связь и tabindex', () => {
    expect(tabpanelAria({ id: 'panel-1', labelledBy: 'tab-1', hidden: false })).toEqual({
      role: 'tabpanel',
      id: 'panel-1',
      'aria-labelledby': 'tab-1',
      hidden: false,
      tabindex: 0,
    });
    expect(tabpanelAria('Содержимое')).toEqual({
      role: 'tabpanel',
      'aria-label': 'Содержимое',
      tabindex: 0,
    });
    expect(tabpanelAria({ tabIndex: 5, hidden: true })).toEqual({
      role: 'tabpanel',
      hidden: true,
      tabindex: 5,
    });
    expect(tabpanelAria({ tabIndex: Number.NaN }).tabindex).toBe(0);
    expect(tabpanelAria({ label: ' ', labelledBy: '', id: '' }).tabindex).toBe(0);
    expect(tabpanelAria(null)).toEqual({ role: 'tabpanel', tabindex: 0 });
  });

  it('панель с именем проходит проверку доступного имени', () => {
    expect(hasAccessibleName(tabpanelAria({ labelledBy: 'tab-1' }))).toBe(true);
    expect(hasAccessibleName(tabpanelAria({ label: 'Содержимое' }))).toBe(true);
    expect(hasAccessibleName(tabpanelAria())).toBe(false);
  });
});

describe('normalizeKey', () => {
  it('канонизирует имена специальных клавиш и алиасы', () => {
    expect(normalizeKey('Escape')).toBe('Escape');
    expect(normalizeKey('Esc')).toBe('Escape');
    expect(normalizeKey(' esc ')).toBe('Escape');
    expect(normalizeKey('Tab')).toBe('Tab');
    expect(normalizeKey('Return')).toBe('Enter');
    expect(normalizeKey('Enter')).toBe('Enter');
    expect(normalizeKey('ArrowDown')).toBe('ArrowDown');
    expect(normalizeKey('Down')).toBe('ArrowDown');
    expect(normalizeKey('Left')).toBe('ArrowLeft');
    expect(normalizeKey('Home')).toBe('Home');
    expect(normalizeKey('End')).toBe('End');
    expect(normalizeKey('Delete')).toBe('Delete');
    expect(normalizeKey('Del')).toBe('Delete');
    expect(normalizeKey('Backspace')).toBe('Backspace');
    expect(normalizeKey('PageUp')).toBe('PageUp');
  });

  it('пробел распознаётся как Space', () => {
    expect(normalizeKey(' ')).toBe('Space');
    expect(normalizeKey('Space')).toBe('Space');
    expect(normalizeKey('Spacebar')).toBe('Space');
    expect(normalizeKey({ key: ' ' })).toBe('Space');
  });

  it('буквы приводит к нижнему регистру, а коды клавиш — к символам', () => {
    expect(normalizeKey('A')).toBe('a');
    expect(normalizeKey('a')).toBe('a');
    expect(normalizeKey('Я')).toBe('я');
    expect(normalizeKey('KeyK')).toBe('k');
    expect(normalizeKey({ code: 'KeyK' })).toBe('k');
    expect(normalizeKey({ code: 'Digit7' })).toBe('7');
    expect(normalizeKey({ code: 'NumpadEnter' })).toBe('Enter');
    expect(normalizeKey({ code: 'NumpadAdd' })).toBe('+');
    expect(normalizeKey('F5')).toBe('F5');
  });

  it('принимает событие с полем key и предпочитает его code', () => {
    expect(normalizeKey({ key: 'Esc' })).toBe('Escape');
    expect(normalizeKey({ key: 'ArrowUp' })).toBe('ArrowUp');
    expect(normalizeKey({ key: 'a', code: 'KeyA' })).toBe('a');
    expect(normalizeKey({ key: 'Enter', code: 'NumpadEnter' })).toBe('Enter');
  });

  it('мусорные значения дают пустую строку', () => {
    for (const garbage of [null, undefined, '', '   ', 42, true, {}, [], { key: 5 }, { key: null }]) {
      expect(normalizeKey(garbage), JSON.stringify(garbage)).toBe('');
    }
    expect(normalizeKey({ key: 5, code: 'KeyB' })).toBe('b');
  });
});

describe('Escape и стрелки', () => {
  it('isEscapeKey распознаёт Escape, алиасы и событие', () => {
    expect(isEscapeKey('Escape')).toBe(true);
    expect(isEscapeKey('Esc')).toBe(true);
    expect(isEscapeKey({ key: 'Escape' })).toBe(true);
    expect(isEscapeKey('Enter')).toBe(false);
    expect(isEscapeKey('')).toBe(false);
    expect(isEscapeKey(null)).toBe(false);
    expect(isEscapeKey(42)).toBe(false);
  });

  it('arrowDirection возвращает направление для всех стрелок и алиасов', () => {
    expect(arrowDirection('ArrowUp')).toBe('up');
    expect(arrowDirection('Up')).toBe('up');
    expect(arrowDirection('ArrowDown')).toBe('down');
    expect(arrowDirection('Down')).toBe('down');
    expect(arrowDirection('ArrowLeft')).toBe('left');
    expect(arrowDirection('Left')).toBe('left');
    expect(arrowDirection('ArrowRight')).toBe('right');
    expect(arrowDirection('Right')).toBe('right');
    expect(arrowDirection({ key: 'ArrowDown' })).toBe('down');
    expect(arrowDirection('Home')).toBeNull();
    expect(arrowDirection('Escape')).toBeNull();
    expect(arrowDirection(null)).toBeNull();
  });

  it('isArrowKey отличает стрелки от остальных клавиш', () => {
    expect(isArrowKey('ArrowLeft')).toBe(true);
    expect(isArrowKey('Down')).toBe(true);
    expect(isArrowKey('Tab')).toBe(false);
    expect(isArrowKey('Home')).toBe(false);
    expect(isArrowKey(undefined)).toBe(false);
  });
});

describe('focusActionForKey и overlayKeyAction', () => {
  it('Tab и Shift+Tab дают next и prev', () => {
    expect(focusActionForKey('Tab')).toBe('next');
    expect(focusActionForKey('Tab', { shift: true })).toBe('prev');
    expect(focusActionForKey({ key: 'Tab' }, { shift: false })).toBe('next');
  });

  it('Home и End дают first и last', () => {
    expect(focusActionForKey('Home')).toBe('first');
    expect(focusActionForKey('End')).toBe('last');
    expect(focusActionForKey('Home', { shift: true })).toBe('first');
  });

  it('стрелки учитывают ориентацию', () => {
    expect(focusActionForKey('ArrowDown')).toBe('next');
    expect(focusActionForKey('ArrowUp')).toBe('prev');
    expect(focusActionForKey('ArrowRight')).toBe('next');
    expect(focusActionForKey('ArrowLeft')).toBe('prev');
    expect(focusActionForKey('ArrowDown', { orientation: 'vertical' })).toBe('next');
    expect(focusActionForKey('ArrowRight', { orientation: 'vertical' })).toBeNull();
    expect(focusActionForKey('ArrowRight', { orientation: 'horizontal' })).toBe('next');
    expect(focusActionForKey('ArrowDown', { orientation: 'horizontal' })).toBeNull();
    expect(focusActionForKey('ArrowLeft', { orientation: 'horizontal' })).toBe('prev');
  });

  it('Escape, Enter, буквы и мусор не дают действия перемещения', () => {
    expect(focusActionForKey('Escape')).toBeNull();
    expect(focusActionForKey('Enter')).toBeNull();
    expect(focusActionForKey('a')).toBeNull();
    expect(focusActionForKey('')).toBeNull();
    expect(focusActionForKey(null)).toBeNull();
    expect(focusActionForKey(42)).toBeNull();
  });

  it('overlayKeyAction превращает Escape в close, остальное — в действие фокуса', () => {
    expect(overlayKeyAction('Escape')).toBe('close');
    expect(overlayKeyAction('Esc')).toBe('close');
    expect(overlayKeyAction({ key: 'Escape' })).toBe('close');
    expect(overlayKeyAction('Tab')).toBe('next');
    expect(overlayKeyAction('Tab', { shift: true })).toBe('prev');
    expect(overlayKeyAction('Home')).toBe('first');
    expect(overlayKeyAction('End')).toBe('last');
    expect(overlayKeyAction('ArrowDown')).toBe('next');
    expect(overlayKeyAction('Enter')).toBeNull();
    expect(overlayKeyAction(null)).toBeNull();
  });
});

describe('moveFocusIndex', () => {
  it('двигается по списку и замыкает цикл по умолчанию', () => {
    const indices = [0, 1, 2];
    expect(moveFocusIndex(indices, 0, 'next')).toBe(1);
    expect(moveFocusIndex(indices, 1, 'next')).toBe(2);
    expect(moveFocusIndex(indices, 2, 'next')).toBe(0);
    expect(moveFocusIndex(indices, 0, 'prev')).toBe(2);
    expect(moveFocusIndex(indices, 2, 'prev')).toBe(1);
  });

  it('Home и End прыгают на первый и последний индекс', () => {
    const indices = [0, 2, 5];
    expect(moveFocusIndex(indices, 2, 'first')).toBe(0);
    expect(moveFocusIndex(indices, 0, 'last')).toBe(5);
  });

  it('работает по разреженному списку индексов', () => {
    const indices = [0, 2, 5];
    expect(moveFocusIndex(indices, 0, 'next')).toBe(2);
    expect(moveFocusIndex(indices, 2, 'next')).toBe(5);
    expect(moveFocusIndex(indices, 5, 'next')).toBe(0);
    expect(moveFocusIndex(indices, 0, 'prev')).toBe(5);
    expect(moveFocusIndex(indices, 5, 'prev')).toBe(2);
  });

  it('без цикла упирается в края', () => {
    const indices = [0, 2, 5];
    expect(moveFocusIndex(indices, 5, 'next', { loop: false })).toBe(5);
    expect(moveFocusIndex(indices, 0, 'prev', { loop: false })).toBe(0);
    expect(moveFocusIndex(indices, 2, 'prev', { loop: false })).toBe(0);
    expect(moveFocusIndex(indices, 2, 'next', { loop: false })).toBe(5);
  });

  it('текущий индекс вне списка: next — первый, prev — последний', () => {
    const indices = [1, 4];
    expect(moveFocusIndex(indices, 0, 'next')).toBe(1);
    expect(moveFocusIndex(indices, 0, 'prev')).toBe(4);
    expect(moveFocusIndex(indices, 99, 'next')).toBe(1);
    expect(moveFocusIndex(indices, 99, 'prev')).toBe(4);
    expect(moveFocusIndex(indices, Number.NaN, 'next')).toBe(1);
    expect(moveFocusIndex(indices, Number.NaN, 'prev')).toBe(4);
  });

  it('из одного элемента всегда возвращает его', () => {
    expect(moveFocusIndex([3], 3, 'next')).toBe(3);
    expect(moveFocusIndex([3], 3, 'prev')).toBe(3);
    expect(moveFocusIndex([3], 3, 'first')).toBe(3);
    expect(moveFocusIndex([3], 3, 'last')).toBe(3);
  });

  it('чистит список индексов от мусора и дубликатов', () => {
    const dirty = [2, Number.NaN, -1, 2, 1.5, 0, Number.POSITIVE_INFINITY, 4];
    // После очистки порядок сохраняется: [2, 0, 4].
    expect(moveFocusIndex(dirty, 2, 'next')).toBe(0);
    expect(moveFocusIndex(dirty, 0, 'next')).toBe(4);
    expect(moveFocusIndex(dirty, 0, 'prev')).toBe(2);
    expect(moveFocusIndex(dirty, 4, 'next')).toBe(2);
    expect(moveFocusIndex(dirty, 0, 'first')).toBe(2);
    expect(moveFocusIndex(dirty, 0, 'last')).toBe(4);
  });

  it('пустой или мусорный список даёт -1', () => {
    expect(moveFocusIndex([], 0, 'next')).toBe(-1);
    expect(moveFocusIndex([], 0, 'first')).toBe(-1);
    expect(moveFocusIndex(null as unknown as number[], 0, 'next')).toBe(-1);
    expect(moveFocusIndex(undefined as unknown as number[], 0, 'next')).toBe(-1);
    expect(moveFocusIndex('abc' as unknown as number[], 0, 'next')).toBe(-1);
    expect(moveFocusIndex([Number.NaN, -2, 1.5], 0, 'next')).toBe(-1);
  });

  it('неизвестное действие даёт -1', () => {
    expect(moveFocusIndex([0, 1], 0, 'jump' as unknown as 'next')).toBe(-1);
  });
});

describe('trapFocusKey', () => {
  const indices = [0, 2, 5];

  it('Tab и Shift+Tab ходят по кругу', () => {
    expect(trapFocusKey('Tab', 0, indices)).toBe(2);
    expect(trapFocusKey('Tab', 2, indices)).toBe(5);
    expect(trapFocusKey('Tab', 5, indices)).toBe(0);
    expect(trapFocusKey('Tab', 0, indices, { shift: true })).toBe(5);
    expect(trapFocusKey('Tab', 5, indices, { shift: true })).toBe(2);
  });

  it('Home и End работают как в ловушке, так и в roving-группе', () => {
    expect(trapFocusKey('Home', 5, indices)).toBe(0);
    expect(trapFocusKey('End', 0, indices)).toBe(5);
  });

  it('стрелки двигают фокус с учётом ориентации', () => {
    expect(trapFocusKey('ArrowDown', 0, indices)).toBe(2);
    expect(trapFocusKey('ArrowUp', 2, indices)).toBe(0);
    expect(trapFocusKey('ArrowRight', 0, indices, { orientation: 'horizontal' })).toBe(2);
    expect(trapFocusKey('ArrowDown', 0, indices, { orientation: 'horizontal' })).toBe(-1);
    expect(trapFocusKey('ArrowRight', 0, indices, { orientation: 'vertical' })).toBe(-1);
  });

  it('Escape, Enter, буквы и мусор не обрабатываются', () => {
    expect(trapFocusKey('Escape', 2, indices)).toBe(-1);
    expect(trapFocusKey('Enter', 2, indices)).toBe(-1);
    expect(trapFocusKey('a', 2, indices)).toBe(-1);
    expect(trapFocusKey(null, 2, indices)).toBe(-1);
    expect(trapFocusKey(42, 2, indices)).toBe(-1);
  });

  it('без цикла фокус остаётся на краю', () => {
    expect(trapFocusKey('Tab', 5, indices, { loop: false })).toBe(5);
    expect(trapFocusKey('Tab', 0, indices, { shift: true, loop: false })).toBe(0);
    expect(trapFocusKey('Tab', 2, indices, { loop: false })).toBe(5);
  });

  it('индекс вне списка и пустой список', () => {
    expect(trapFocusKey('Tab', 3, indices)).toBe(0);
    expect(trapFocusKey('Tab', 3, indices, { shift: true })).toBe(5);
    expect(trapFocusKey('Tab', 0, [])).toBe(-1);
    expect(trapFocusKey('Tab', 0, null as unknown as number[])).toBe(-1);
    expect(trapFocusKey('Tab', 0, ['x' as unknown as number])).toBe(-1);
  });

  it('цикл фокуса по полному списку 0..3 проходит все элементы и возвращается', () => {
    const all = [0, 1, 2, 3];
    let current = 0;
    const visited: number[] = [current];
    for (let i = 0; i < all.length; i++) {
      current = trapFocusKey('Tab', current, all);
      visited.push(current);
    }
    expect(visited).toEqual([0, 1, 2, 3, 0]);
  });
});

describe('roving tabindex', () => {
  it('rovingTabIndex выдаёт 0 только активному элементу', () => {
    expect(rovingTabIndex(0, 0)).toBe(0);
    expect(rovingTabIndex(1, 0)).toBe(-1);
    expect(rovingTabIndex(2, 2)).toBe(0);
    expect(rovingTabIndex(0, 2)).toBe(-1);
  });

  it('rovingTabIndex нормализует некорректные значения', () => {
    expect(rovingTabIndex(-1, 0)).toBe(-1);
    expect(rovingTabIndex(Number.NaN, 0)).toBe(-1);
    expect(rovingTabIndex(Number.POSITIVE_INFINITY, 0)).toBe(-1);
    expect(rovingTabIndex(0, Number.NaN)).toBe(0);
    expect(rovingTabIndex(1, Number.NaN)).toBe(-1);
    expect(rovingTabIndex(0, -5)).toBe(0);
    expect(rovingTabIndex(1.9, 1)).toBe(0);
  });

  it('rovingTabIndexes строит массив tabindex с одним нулём', () => {
    expect(rovingTabIndexes(3, 1)).toEqual([-1, 0, -1]);
    expect(rovingTabIndexes(3, 0)).toEqual([0, -1, -1]);
    expect(rovingTabIndexes(4, 3)).toEqual([-1, -1, -1, 0]);
    for (let active = 0; active < 3; active++) {
      const arr = rovingTabIndexes(3, active);
      expect(arr.filter((v) => v === 0)).toHaveLength(1);
      expect(arr[active]).toBe(0);
    }
  });

  it('rovingTabIndexes ограничивает активный индекс диапазоном', () => {
    expect(rovingTabIndexes(3, 10)).toEqual([-1, -1, 0]);
    expect(rovingTabIndexes(3, -5)).toEqual([0, -1, -1]);
    expect(rovingTabIndexes(3, Number.NaN)).toEqual([0, -1, -1]);
    expect(rovingTabIndexes(2.9, 1)).toEqual([-1, 0]);
  });

  it('rovingTabIndexes на некорректном количестве даёт пустой массив', () => {
    expect(rovingTabIndexes(0, 0)).toEqual([]);
    expect(rovingTabIndexes(-3, 1)).toEqual([]);
    expect(rovingTabIndexes(Number.NaN, 1)).toEqual([]);
    expect(rovingTabIndexes(Number.POSITIVE_INFINITY, 1)).toEqual([]);
    expect(rovingTabIndexes('3' as unknown as number, 1)).toEqual([]);
    expect(rovingTabIndexes(MAX_ROVING_COUNT + 1000, 0).length).toBe(MAX_ROVING_COUNT);
  });

  it('движение roving-группы сочетает focusActionForKey и trapFocusKey', () => {
    const indices = [0, 1, 2];
    expect(trapFocusKey('ArrowRight', 2, indices, { orientation: 'horizontal' })).toBe(0);
    expect(trapFocusKey('ArrowLeft', 0, indices, { orientation: 'horizontal' })).toBe(2);
    expect(trapFocusKey('End', 0, indices, { orientation: 'horizontal' })).toBe(2);
  });

  it('rovingIndexForKey двигает индекс по клавишам и замыкает цикл', () => {
    expect(rovingIndexForKey('ArrowRight', 0, 3, { orientation: 'horizontal' })).toBe(1);
    expect(rovingIndexForKey('ArrowLeft', 0, 3, { orientation: 'horizontal' })).toBe(2);
    expect(rovingIndexForKey('ArrowDown', 2, 5, { orientation: 'vertical' })).toBe(3);
    expect(rovingIndexForKey('ArrowUp', 0, 5, { orientation: 'vertical' })).toBe(4);
    expect(rovingIndexForKey('Home', 2, 5)).toBe(0);
    expect(rovingIndexForKey('End', 0, 5)).toBe(4);
    expect(rovingIndexForKey('ArrowDown', 1, 4, { loop: false })).toBe(2);
    expect(rovingIndexForKey('ArrowDown', 3, 4, { loop: false })).toBe(3);
    expect(rovingIndexForKey('ArrowDown', 0, 4, { orientation: 'horizontal' })).toBe(-1);
    expect(rovingIndexForKey('Enter', 0, 4)).toBe(-1);
    expect(rovingIndexForKey('ArrowRight', 0, 0)).toBe(-1);
    expect(rovingIndexForKey('ArrowRight', 0, Number.NaN)).toBe(-1);
  });
});

describe('prefersReducedMotion', () => {
  it('принимает boolean и MediaQueryList', () => {
    expect(prefersReducedMotion(true)).toBe(true);
    expect(prefersReducedMotion(false)).toBe(false);
    expect(prefersReducedMotion({ matches: true })).toBe(true);
    expect(prefersReducedMotion({ matches: false })).toBe(false);
    expect(prefersReducedMotion({ matches: true, media: REDUCED_MOTION_QUERY })).toBe(true);
  });

  it('разбирает строки медиазапроса', () => {
    expect(prefersReducedMotion('(prefers-reduced-motion: reduce)')).toBe(true);
    expect(prefersReducedMotion('(prefers-reduced-motion:reduce)')).toBe(true);
    expect(prefersReducedMotion('(prefers-reduced-motion: no-preference)')).toBe(false);
    expect(prefersReducedMotion('reduce')).toBe(true);
    expect(prefersReducedMotion('REDUCE')).toBe(true);
    expect(prefersReducedMotion('no-preference')).toBe(false);
    expect(prefersReducedMotion({ media: '(prefers-reduced-motion: reduce)' })).toBe(true);
  });

  it('мусорные значения дают false', () => {
    expect(prefersReducedMotion(null)).toBe(false);
    expect(prefersReducedMotion(undefined)).toBe(false);
    expect(prefersReducedMotion(42)).toBe(false);
    expect(prefersReducedMotion({})).toBe(false);
    expect(prefersReducedMotion([])).toBe(false);
    expect(prefersReducedMotion('')).toBe(false);
    expect(prefersReducedMotion('(min-width: 100px)')).toBe(false);
  });

  it('константа запроса соответствует стандартному медиазапросу', () => {
    expect(REDUCED_MOTION_QUERY).toBe('(prefers-reduced-motion: reduce)');
    expect(prefersReducedMotion(REDUCED_MOTION_QUERY)).toBe(true);
  });
});

describe('motionDuration', () => {
  it('возвращает длительность, когда движение не ограничено', () => {
    expect(motionDuration(300, false)).toBe(300);
    expect(motionDuration(300, { matches: false })).toBe(300);
    expect(motionDuration(300, null)).toBe(300);
    expect(motionDuration(300, undefined)).toBe(300);
  });

  it('обнуляет длительность при уменьшенном движении', () => {
    expect(motionDuration(300, true)).toBe(0);
    expect(motionDuration(300, { matches: true })).toBe(0);
    expect(motionDuration(300, '(prefers-reduced-motion: reduce)')).toBe(0);
    expect(motionDuration(300, 'reduce')).toBe(0);
  });

  it('отрицательные и нечисловые значения дают 0', () => {
    expect(motionDuration(-50, false)).toBe(0);
    expect(motionDuration(0, false)).toBe(0);
    expect(motionDuration(Number.NaN, false)).toBe(0);
    expect(motionDuration(Number.POSITIVE_INFINITY, false)).toBe(0);
    expect(motionDuration('300' as unknown as number, false)).toBe(0);
    expect(motionDuration(null as unknown as number, false)).toBe(0);
  });

  it('ограничивает слишком длинные анимации', () => {
    expect(motionDuration(20000, false)).toBe(MAX_MOTION_MS);
    expect(motionDuration(20000, false, 500)).toBe(500);
    expect(motionDuration(300, false, 100)).toBe(100);
    expect(motionDuration(300, false, -1)).toBe(300);
    expect(motionDuration(300, false, Number.NaN)).toBe(300);
  });
});

describe('clampScale', () => {
  it('пропускает значения внутри безопасных порогов', () => {
    expect(FONT_SCALE_MIN).toBeLessThan(1);
    expect(FONT_SCALE_MAX).toBeGreaterThan(1);
    expect(clampScale(1)).toBe(1);
    expect(clampScale(1.5)).toBe(1.5);
    expect(clampScale(FONT_SCALE_MIN)).toBe(FONT_SCALE_MIN);
    expect(clampScale(FONT_SCALE_MAX)).toBe(FONT_SCALE_MAX);
  });

  it('ограничивает значения по краям диапазона', () => {
    expect(clampScale(10)).toBe(FONT_SCALE_MAX);
    expect(clampScale(0.1)).toBe(FONT_SCALE_MIN);
    expect(clampScale(0)).toBe(FONT_SCALE_MIN);
    expect(clampScale(-3)).toBe(FONT_SCALE_MIN);
    expect(clampScale(-0.0001)).toBe(FONT_SCALE_MIN);
  });

  it('NaN, бесконечность и нечисловые значения дают масштаб 1', () => {
    expect(clampScale(Number.NaN)).toBe(DEFAULT_FONT_SCALE);
    expect(clampScale(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampScale(Number.NEGATIVE_INFINITY)).toBe(1);
    expect(clampScale('2' as unknown as number)).toBe(1);
    expect(clampScale(null as unknown as number)).toBe(1);
    expect(clampScale(undefined as unknown as number)).toBe(1);
  });

  it('поддерживает пользовательский диапазон и защищается от перевёрнутых границ', () => {
    expect(clampScale(1.5, 1, 2)).toBe(1.5);
    expect(clampScale(5, 1, 2)).toBe(2);
    expect(clampScale(0.5, 1, 2)).toBe(1);
    expect(clampScale(1.5, 2, 1)).toBe(1.5);
    expect(clampScale(5, 2, 1)).toBe(2);
    expect(clampScale(1.5, Number.NaN, 2)).toBe(1.5);
    expect(clampScale(0.3, 0, 1)).toBe(FONT_SCALE_MIN);
    expect(clampScale(5, 1, Number.POSITIVE_INFINITY)).toBe(FONT_SCALE_MAX);
  });
});

describe('scaledFontSize', () => {
  it('умножает базовый размер на масштаб', () => {
    expect(scaledFontSize(16, 1)).toBe(16);
    expect(scaledFontSize(16, 1.5)).toBe(24);
    expect(scaledFontSize(15, 1.1)).toBe(16.5);
    expect(scaledFontSize(16, 2)).toBe(32);
    expect(scaledFontSize(16, 3)).toBe(48);
  });

  it('ограничивает масштаб и итоговый размер пикселей', () => {
    expect(scaledFontSize(16, 100)).toBe(48);
    expect(scaledFontSize(10, 0.5)).toBe(FONT_PX_MIN);
    expect(scaledFontSize(16, 0.5)).toBe(8);
    expect(scaledFontSize(16, 1, { minPx: 10, maxPx: 20 })).toBe(16);
    expect(scaledFontSize(16, 2, { minPx: 10, maxPx: 20 })).toBe(20);
    expect(scaledFontSize(16, 0.5, { minPx: 10, maxPx: 20 })).toBe(10);
    expect(FONT_PX_MIN).toBeLessThan(FONT_PX_MAX);
  });

  it('некорректные значения откатываются к безопасным по умолчанию', () => {
    expect(scaledFontSize(Number.NaN, 2)).toBe(32);
    expect(scaledFontSize(-10, 2)).toBe(32);
    expect(scaledFontSize('16' as unknown as number, 2)).toBe(32);
    expect(scaledFontSize(16, Number.NaN)).toBe(16);
    expect(scaledFontSize(16, -5)).toBe(8);
    expect(scaledFontSize(Number.NaN, Number.NaN)).toBe(16);
    expect(scaledFontSize(0, 0)).toBe(FONT_PX_MIN);
  });

  it('корректирует перевёрнутые и мусорные границы', () => {
    expect(scaledFontSize(16, 2, { minPx: 50, maxPx: 20 })).toBe(32);
    expect(scaledFontSize(16, 2, { minPx: Number.NaN, maxPx: 20 })).toBe(20);
    expect(scaledFontSize(16, 2, { minPx: -5, maxPx: 0 })).toBe(32);
    expect(scaledFontSize(16, 2, null)).toBe(32);
    expect(scaledFontSize(16, 2, [] as unknown as { minPx?: number })).toBe(32);
  });
});
