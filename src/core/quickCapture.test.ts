import { describe, expect, it } from 'vitest';
import {
  QUICK_CAPTURE_COMMAND,
  QUICK_CAPTURE_HINT,
  QUICK_CAPTURE_WINDOW,
  bodyLinesToBlocks,
  buildPageFromCapture,
  buildQuickCapture,
  buildQuickCaptureMenuTemplate,
  validateQuickCapture,
} from './quickCapture';

function localIso(y: number, m: number, d: number, h = 9, min = 0): string {
  return new Date(y, m - 1, d, h, min, 0, 0).toISOString();
}

const NOW = new Date(2027, 0, 5, 12, 0, 0);

describe('валидация быстрого захвата', () => {
  it('отклоняет пустой и пробельный ввод', () => {
    expect(validateQuickCapture('').ok).toBe(false);
    expect(validateQuickCapture('   \n\t  ').ok).toBe(false);
    const res = buildQuickCapture('   ', NOW);
    expect(res.valid).toBe(false);
    expect(res.title).toBe('');
    expect(res.error).toMatch(/Пустой/);
  });

  it('отклоняет ввод, где после удаления токенов не осталось заголовка', () => {
    const res = buildQuickCapture('#работа @завтра !high //Дела', NOW);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/заголовок/);
    expect(validateQuickCapture('#работа @завтра').ok).toBe(false);
  });

  it('принимает обычный текст', () => {
    expect(validateQuickCapture('Купить молоко').ok).toBe(true);
    expect(validateQuickCapture('   Купить молоко   ')).toEqual({ ok: true });
  });
});

describe('разбор токенов', () => {
  it('извлекает теги #тег в нижнем регистре без повторов', () => {
    const res = buildQuickCapture('Купить молоко #Дом #Продукты #дом', NOW);
    expect(res.valid).toBe(true);
    expect(res.title).toBe('Купить молоко');
    expect(res.tags).toEqual(['дом', 'продукты']);
  });

  it('извлекает срок из @сегодня/@завтра/@послезавтра', () => {
    const today = buildQuickCapture('Позвонить @сегодня', NOW);
    expect(today.due).toBe(localIso(2027, 1, 5));
    const tomorrow = buildQuickCapture('Позвонить @завтра', NOW);
    expect(tomorrow.due).toBe(localIso(2027, 1, 6));
    const after = buildQuickCapture('Позвонить @послезавтра', NOW);
    expect(after.due).toBe(localIso(2027, 1, 7));
  });

  it('извлекает срок из @YYYY-MM-DD, @DD.MM.YYYY и @через N дней', () => {
    expect(buildQuickCapture('Отчёт @2027-02-10', NOW).due).toBe(localIso(2027, 2, 10));
    expect(buildQuickCapture('Отчёт @10.02.2027', NOW).due).toBe(localIso(2027, 2, 10));
    expect(buildQuickCapture('Отчёт @через 3 дня', NOW).due).toBe(localIso(2027, 1, 8));
  });

  it('невалидная дата не становится сроком', () => {
    const res = buildQuickCapture('Отчёт @2027-02-30', NOW);
    expect(res.valid).toBe(true);
    expect(res.due).toBeUndefined();
    expect(res.title).toBe('Отчёт @2027-02-30');
  });

  it('извлекает приоритет !high/!med/!low и русские синонимы', () => {
    expect(buildQuickCapture('Срочно !high', NOW).priority).toBe('high');
    expect(buildQuickCapture('Важно !важно', NOW).priority).toBe('high');
    expect(buildQuickCapture('Обычное !med', NOW).priority).toBe('med');
    expect(buildQuickCapture('Позже !low', NOW).priority).toBe('low');
    expect(buildQuickCapture('Позже !низкий', NOW).priority).toBe('low');
    expect(buildQuickCapture('Текст !неизвестно', NOW).priority).toBeUndefined();
  });

  it('извлекает раздел из //раздел и >раздел', () => {
    const slash = buildQuickCapture('Заметка //Работа', NOW);
    expect(slash.section).toBe('Работа');
    expect(slash.title).toBe('Заметка');
    const angle = buildQuickCapture('>Дом Купить хлеб', NOW);
    expect(angle.section).toBe('Дом');
    expect(angle.title).toBe('Купить хлеб');
  });

  it('разбирает все токены вместе и чистит заголовок', () => {
    const res = buildQuickCapture(
      'Подготовить отчёт !high @завтра #работа //Проекты',
      NOW,
    );
    expect(res.valid).toBe(true);
    expect(res.title).toBe('Подготовить отчёт');
    expect(res.tags).toEqual(['работа']);
    expect(res.priority).toBe('high');
    expect(res.section).toBe('Проекты');
    expect(res.due).toBe(localIso(2027, 1, 6));
    expect(res.bodyBlocks).toEqual([]);
  });

  it('применяет значения по умолчанию из opts', () => {
    const res = buildQuickCapture('Просто заметка', NOW, {
      defaultPriority: 'low',
      defaultSection: 'Входящие',
    });
    expect(res.priority).toBe('low');
    expect(res.section).toBe('Входящие');
  });

  it('строки после заголовка превращает в блоки тела', () => {
    const res = buildQuickCapture(
      'План поездки #дом\n- Купить билеты\n- [ ] Забронировать отель\n- [x] Собрать вещи\nОбычный абзац',
      NOW,
      { idPrefix: 'capture' },
    );
    expect(res.title).toBe('План поездки');
    expect(res.tags).toEqual(['дом']);
    expect(res.bodyBlocks).toEqual([
      { id: 'capture-b1', type: 'bullets', text: 'Купить билеты' },
      { id: 'capture-b2', type: 'todo', text: 'Забронировать отель', checked: false },
      { id: 'capture-b3', type: 'todo', text: 'Собрать вещи', checked: true },
      { id: 'capture-b4', type: 'p', text: 'Обычный абзац' },
    ]);
  });

  it('bodyLinesToBlocks распознаёт заголовки h1/h2 и пропускает пустые строки', () => {
    const blocks = bodyLinesToBlocks(['', '# Заголовок', '## Подзаголовок', '  * Пункт  '], 'b');
    expect(blocks).toEqual([
      { id: 'b-b1', type: 'h1', text: 'Заголовок' },
      { id: 'b-b2', type: 'h2', text: 'Подзаголовок' },
      { id: 'b-b3', type: 'bullets', text: 'Пункт' },
    ]);
  });

  it('игнорирует пустые строки перед заголовком', () => {
    const res = buildQuickCapture('\n\n  Позвонить маме  \n\n', NOW);
    expect(res.title).toBe('Позвонить маме');
    expect(res.valid).toBe(true);
  });

  it('не мутирует и детерминирован при одинаковом now', () => {
    const input = 'Задача @завтра #тег';
    const a = buildQuickCapture(input, NOW);
    const b = buildQuickCapture(input, NOW);
    expect(a).toEqual(b);
  });
});

describe('шаблон новой страницы', () => {
  it('строит страницу с заголовком, тегами, блоками и properties', () => {
    const { page, capture } = buildPageFromCapture(
      'Поездка #дом !med @завтра //Планы\n- Собрать чемодан',
      NOW,
      { pageId: 'page-1' },
    );
    expect(capture.valid).toBe(true);
    expect(page).not.toBeNull();
    expect(page?.id).toBe('page-1');
    expect(page?.title).toBe('Поездка');
    expect(page?.tags).toEqual(['дом']);
    expect(page?.blocks).toHaveLength(1);
    expect(page?.blocks[0].text).toBe('Собрать чемодан');
    expect(page?.properties).toEqual({
      due: localIso(2027, 1, 6),
      priority: 'med',
      section: 'Планы',
    });
    expect(page?.created).toBe(NOW.toISOString());
    expect(page?.edited).toBe(NOW.toISOString());
  });

  it('генерирует детерминированный id страницы из now', () => {
    const { page } = buildPageFromCapture('Заметка', NOW);
    expect(page?.id).toBe(`qc-${NOW.getTime()}`);
  });

  it('при невалидном вводе возвращает page: null и причину', () => {
    const { page, capture } = buildPageFromCapture('   ', NOW);
    expect(page).toBeNull();
    expect(capture.valid).toBe(false);
    expect(capture.error).toBeTruthy();
  });

  it('без необязательных токенов не добавляет properties', () => {
    const { page } = buildPageFromCapture('Просто текст', NOW, { pageId: 'p' });
    expect(page?.properties).toBeUndefined();
    expect(page?.blocks).toEqual([]);
  });
});

describe('спецификация Electron (без импорта electron)', () => {
  it('содержит команду, ускоритель и окно', () => {
    expect(QUICK_CAPTURE_COMMAND.id).toBe('quick-capture');
    expect(QUICK_CAPTURE_COMMAND.accelerator).toBe('CommandOrControl+Shift+Space');
    expect(QUICK_CAPTURE_COMMAND.type).toBe('normal');
    expect(QUICK_CAPTURE_WINDOW.width).toBeGreaterThan(0);
    expect(QUICK_CAPTURE_WINDOW.alwaysOnTop).toBe(true);
    expect(QUICK_CAPTURE_HINT).toContain('Быстрый захват');
  });

  it('buildQuickCaptureMenuTemplate возвращает пункт меню с меткой и ускорителем', () => {
    const menu = buildQuickCaptureMenuTemplate();
    expect(menu).toHaveLength(1);
    expect(menu[0]).toEqual({
      id: 'quick-capture',
      label: QUICK_CAPTURE_COMMAND.title,
      accelerator: QUICK_CAPTURE_COMMAND.accelerator,
      clickCommand: 'quick-capture',
    });
  });
});
