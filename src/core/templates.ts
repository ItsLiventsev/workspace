import { tr } from './i18n';
import { newId } from './ids';
import type { Block, Page } from './types';

/** Описание блока шаблона: блок без идентификатора — id назначает вызывающий код. */
export type BlockSpec = Omit<Block, 'id'>;

/** Шаблон страницы: заготовка с заголовком, тегами и структурой блоков. */
export interface PageTemplate {
  /** Идентификатор шаблона (латиницей, в нижнем регистре). */
  id: string;
  /** Название будущей страницы. */
  title: string;
  /** Короткое описание того, что даёт шаблон. */
  hint: string;
  /** Теги, которые получает созданная страница. */
  tags: string[];
  /** Блоки-заготовки без id; при создании страницы каждый блок получает свежий id. */
  blocks: BlockSpec[];
}

/** Готовые шаблоны страниц для быстрого старта. */
export const TEMPLATES: PageTemplate[] = [
  {
    id: 'meeting',
    title: tr("Встреча {{date}}"),
    hint: tr("Цель, повестка, решения и задачи после встречи"),
    tags: [tr("встречи")],
    blocks: [
      { type: 'h1', text: tr("Встреча: тема и дата ({{date}})") },
      { type: 'h2', text: tr("Цель") },
      { type: 'p', text: tr("Зачем собираемся и какой результат нужен по итогам.") },
      { type: 'h2', text: tr("Повестка") },
      { type: 'bullets', text: tr("Пункт 1: обсудить текущий статус") },
      { type: 'bullets', text: tr("Пункт 2: согласовать следующие шаги") },
      { type: 'h2', text: tr("Решения") },
      { type: 'todo', text: tr("Задача: выполнить первое действие после встречи"), checked: false },
    ],
  },
  {
    id: 'notes',
    title: tr("Конспект"),
    hint: tr("Тезисы, цитата и вопросы по материалу"),
    tags: [tr("учёба")],
    blocks: [
      { type: 'h1', text: tr("Конспект: тема") },
      { type: 'p', text: tr("Источник: книга, лекция или статья — автор и глава.") },
      { type: 'h2', text: tr("Ключевые тезисы") },
      { type: 'bullets', text: tr("Тезис 1: главная мысль материала") },
      { type: 'bullets', text: tr("Тезис 2: аргумент или пример") },
      { type: 'quote', text: tr("Цитата, которая запомнилась") },
      { type: 'callout', text: tr("Вопросы к материалу и что разобрать дальше") },
    ],
  },
  {
    id: 'project',
    title: tr("План проекта"),
    hint: tr("Цель, этапы, первые задачи и риски"),
    tags: [tr("проекты")],
    blocks: [
      { type: 'h1', text: tr("План проекта") },
      { type: 'h2', text: tr("Цель и результат") },
      { type: 'p', text: tr("Что должно быть сделано и как поймём, что готово.") },
      { type: 'h2', text: tr("Этапы") },
      { type: 'ordered', text: tr("Этап 1: подготовка и сбор требований") },
      { type: 'ordered', text: tr("Этап 2: основная работа") },
      { type: 'todo', text: tr("Задача: сделать первый шаг"), checked: false },
      { type: 'callout', text: tr("Риски и что делать, если сроки сдвинутся") },
    ],
  },
  {
    id: 'checklist',
    title: tr("Чек-лист дня {{date}}"),
    hint: tr("Главные задачи на день и установка на результат"),
    tags: [tr("планирование")],
    blocks: [
      { type: 'h1', text: tr("Чек-лист дня") },
      { type: 'p', text: tr("{{title}} — укажите главный фокус на сегодня.") },
      { type: 'h2', text: tr("Главное") },
      { type: 'todo', text: tr("Первая задача"), checked: false },
      { type: 'todo', text: tr("Вторая задача"), checked: false },
      { type: 'todo', text: tr("Третья задача"), checked: false },
      { type: 'quote', text: tr("Главное — не сделать всё, а сделать важное.") },
    ],
  },
  {
    id: 'diary',
    title: tr("Дневник {{date}}"),
    hint: tr("События дня, настроение и вывод"),
    tags: [tr("дневник")],
    blocks: [
      { type: 'h1', text: tr("Дневник") },
      { type: 'p', text: tr("{{date}} — место, настроение.") },
      { type: 'h2', text: tr("Что произошло сегодня") },
      { type: 'p', text: tr("Опишите главные события дня своими словами.") },
      { type: 'h2', text: tr("Благодарность и выводы") },
      { type: 'callout', text: tr("Одна мысль, которую хочу сохранить.") },
    ],
  },
  {
    id: 'retro',
    title: tr("Ретроспектива"),
    hint: tr("Что получилось, что не вышло и действия на следующий цикл"),
    tags: [tr("команда")],
    blocks: [
      { type: 'h1', text: tr("Ретроспектива: спринт или неделя") },
      { type: 'h2', text: tr("Что получилось") },
      { type: 'bullets', text: tr("Успех 1: что сработало хорошо") },
      { type: 'h2', text: tr("Что не получилось") },
      { type: 'bullets', text: tr("Проблема 1: что помешало и почему") },
      { type: 'h2', text: tr("Выводы") },
      { type: 'callout', text: tr("Главный урок этого цикла") },
      { type: 'todo', text: tr("Действие на следующий цикл"), checked: false },
    ],
  },
];

export interface PlaceholderContext {
  now?: Date;
  /** Значение для {{title}} (обычно уже подставленный заголовок страницы). */
  title?: string;
}

/**
 * Подставляет плейсхолдеры шаблона: {{date}}, {{time}}, {{datetime}}, {{title}}.
 * Регистр и пробелы внутри фигурных скобок не важны; неизвестные токены остаются как есть.
 */
export function applyTemplatePlaceholders(text: string, ctx: PlaceholderContext = {}): string {
  const now = ctx.now ?? new Date();
  const date = now.toLocaleDateString('ru-RU');
  const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const title = ctx.title ?? '';
  return (text ?? '').replace(/\{\{\s*(date|time|datetime|title)\s*\}\}/gi, (_m, key: string) => {
    switch (key.toLowerCase()) {
      case 'date':
        return date;
      case 'time':
        return time;
      case 'datetime':
        return `${date} ${time}`;
      case 'title':
        return title;
      default:
        return _m;
    }
  });
}

/** Подставляет плейсхолдеры в заголовок и тексты/подписи блоков страницы. */
export function applyPlaceholdersToPage(page: Page, now: Date = new Date()): Page {
  const title = applyTemplatePlaceholders(page.title, { now });
  return {
    ...page,
    title,
    blocks: page.blocks.map((b) => ({
      ...b,
      ...(b.text ? { text: applyTemplatePlaceholders(b.text, { now, title }) } : {}),
      ...(b.caption && (b.type === 'toggle' || b.type === 'callout')
        ? { caption: applyTemplatePlaceholders(b.caption, { now, title }) }
        : {}),
    })),
  };
}

/**
 * Создаёт новую страницу по шаблону.
 * Идентификатор шаблона ищется без учёта регистра; если шаблон не найден,
 * возвращается пустая страница с одним пустым абзацем.
 * Все блоки копируются и получают свежие id, поэтому результат одного вызова
 * не зависит от другого. Плейсхолдеры {{date}}, {{time}}, {{datetime}}, {{title}}
 * подставляются по времени now.
 */
export function createPageFromTemplate(
  id: string,
  now: string = new Date().toISOString(),
): Page {
  const needle = (id ?? '').trim().toLowerCase();
  const tpl = TEMPLATES.find((t) => t.id.toLowerCase() === needle);
  if (!tpl) {
    return {
      id: newId('new-'),
      title: tr("Без названия"),
      tags: [],
      blocks: [{ id: newId(), type: 'p', text: '' }],
      created: now,
      edited: now,
    };
  }
  const page: Page = {
    id: newId('p'),
    title: tpl.title,
    tags: [...tpl.tags],
    blocks: tpl.blocks.map((b) => ({ ...b, id: newId() })),
    created: now,
    edited: now,
  };
  return applyPlaceholdersToPage(page, new Date(now));
}
