import type { ComponentChildren, JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import type { Page } from '../core/types';
import type { DayTask } from '../core/heuristics';
import { createI18n, type I18n, type TranslationKey } from '../core/i18n';
import { loadSettings } from '../core/settings';
import { TEMPLATES, applyTemplatePlaceholders } from '../core/templates';
import { keyOf, shortDate } from '../core/pages';
import { tagColorClass } from '../core/tagColor';
import { buildTodayData, dueLabel, pageForTask } from '../core/today';
import { Icon } from './Icon';
import { PageIconView } from './PageIcon';

export interface TodayPanelProps {
  /** Все страницы vault — по ним строится сводка. */
  pages: Page[];
  /** Дата `YYYY-MM-DD`; по умолчанию — сегодня (по `now` или системным часам). */
  date?: string;
  /** Текущее время для даты и шаблонов (удобно для тестов/SSR). */
  now?: Date;
  /** Ключи недавних страниц (`keyOf`: fileName ?? id) в порядке открытия. */
  recentKeys?: string[];
  /** Открыть страницу (клик по строке страницы/задачи без onOpenTask). */
  onOpenPage?: (page: Page) => void;
  /** Клик по задаче (если не задан — открывается страница задачи через onOpenPage). */
  onOpenTask?: (task: DayTask) => void;
  /** Отметить задачу выполненной/невыполненной (чекбокс показывается только с этим пропсом). */
  onToggleTask?: (task: DayTask, checked: boolean) => void;
  /** Быстрое действие «Новая страница». */
  onNewPage?: () => void;
  /** Быстрое действие «Новая доска». */
  onNewBoard?: () => void;
  /** Быстрое действие: создать страницу из шаблона (id из core/templates). */
  onNewFromTemplate?: (templateId: string) => void;
  /** Быстрое действие «Поиск». */
  onOpenSearch?: () => void;
  /** Клик по тегу — открыть поиск с фильтром по тегу. */
  onTagClick?: (tag: string) => void;
  /** Показывать ли строку шаблонов (по умолчанию true, если задан onNewFromTemplate). */
  showTemplates?: boolean;
  /**
   * Интернационализация (необязательно). Без пропса язык берётся из
   * сохранённых настроек (general.language), а при недоступности — ru.
   */
  i18n?: I18n;
}

const PRIORITY_KEY: Record<NonNullable<DayTask['priority']>, TranslationKey> = {
  high: 'today.priority.high',
  med: 'today.priority.med',
  low: 'today.priority.low',
};

type Tone = 'accent' | 'danger' | 'olive' | 'muted';

function CountBadge({ count, tone }: { count: number; tone: Tone }) {
  return <span class={`today-badge today-badge--${tone}`}>{count}</span>;
}

function Section({
  title,
  count,
  tone = 'muted',
  emptyText,
  children,
}: {
  title: string;
  count?: number;
  tone?: Tone;
  emptyText?: string;
  children?: ComponentChildren;
}) {
  const hasChildren = Array.isArray(children)
    ? children.some((c) => c !== null && c !== undefined && c !== false && c !== '')
    : children !== null && children !== undefined && children !== false && children !== '';
  return (
    <section class="today-card">
      <header class="today-card__head">
        <h2 class="today-card__title">{title}</h2>
        {typeof count === 'number' && <CountBadge count={count} tone={tone} />}
      </header>
      {hasChildren ? (
        children
      ) : emptyText ? (
        <p class="today-card__empty">{emptyText}</p>
      ) : null}
    </section>
  );
}

function TaskRow({
  task,
  date,
  onOpen,
  onToggle,
  i18n,
}: {
  task: DayTask;
  date: string;
  onOpen: () => void;
  onToggle?: (checked: boolean) => void;
  i18n: I18n;
}) {
  const t = i18n.t;
  const due = dueLabel(task.due, date);
  const priority = task.priority;
  const checkInner = <span class="today-task__box" aria-hidden="true">{task.checked ? '✓' : ''}</span>;

  return (
    <li class={task.checked ? 'today-task is-checked' : 'today-task'}>
      {onToggle ? (
        <button
          type="button"
          class="today-task__check"
          role="checkbox"
          aria-checked={task.checked}
          aria-label={
            task.checked
              ? t('today.uncheckTask', { text: task.text })
              : t('today.checkTask', { text: task.text })
          }
          onClick={() => onToggle(!task.checked)}
        >
          {checkInner}
        </button>
      ) : (
        <span
          class="today-task__check is-static"
          role="img"
          aria-label={task.checked ? t('today.done') : t('today.notDone')}
        >
          {checkInner}
        </span>
      )}
      <button
        type="button"
        class="today-task__body"
        onClick={onOpen}
        title={task.text}
      >
        <span class="today-task__text">{task.text}</span>
        <span class="today-task__meta">
          <span class="today-task__page">{task.pageTitle || t('tabs.untitled')}</span>
          {due && (
            <span class={task.overdue && !task.checked ? 'today-task__due is-overdue' : 'today-task__due'}>
              {due}
            </span>
          )}
          {priority && (
            <span class={`today-task__priority today-task__priority--${priority}`}>
              !{t(PRIORITY_KEY[priority])}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function PageRow({
  page,
  onOpen,
  i18n,
}: {
  page: Page;
  onOpen?: (p: Page) => void;
  i18n: I18n;
}) {
  const t = i18n.t;
  const title = page.title || t('tabs.untitled');
  return (
    <li class="today-page">
      <button
        type="button"
        class="today-page__row"
        onClick={() => onOpen?.(page)}
        title={title}
      >
        <span class="today-page__icon">
          {page.icon ? (
            <PageIconView icon={page.icon} color={page.iconColor} size={15} />
          ) : page.kind === 'board' ? (
            <Icon name="board" size={15} />
          ) : (
            <Icon name="file" size={15} />
          )}
        </span>
        <span class="today-page__title">{title}</span>
        {page.edited && <span class="today-page__date">{shortDate(page.edited)}</span>}
      </button>
    </li>
  );
}

function PageList({
  pages,
  onOpen,
  i18n,
}: {
  pages: Page[];
  onOpen?: (p: Page) => void;
  i18n: I18n;
}) {
  return (
    <ul class="today-pages">
      {pages.map((p) => (
        <PageRow key={p.fileName ?? p.id} page={p} onOpen={onOpen} i18n={i18n} />
      ))}
    </ul>
  );
}

/**
 * Панель «Сегодня»: задачи на сегодня, просроченные и выполненные,
 * недавние/избранные страницы, теги и быстрые действия.
 * Не зависит от app.tsx — подключается как стартовый экран или вкладка.
 */
export function TodayPanel({
  pages,
  date,
  now,
  recentKeys,
  onOpenPage,
  onOpenTask,
  onToggleTask,
  onNewPage,
  onNewBoard,
  onNewFromTemplate,
  onOpenSearch,
  onTagClick,
  showTemplates = true,
  i18n: i18nProp,
}: TodayPanelProps): JSX.Element {
  const i18n = useMemo(() => {
    if (i18nProp) return i18nProp;
    try {
      return createI18n(loadSettings().general.language);
    } catch {
      return createI18n(undefined);
    }
  }, [i18nProp]);
  const t = i18n.t;
  const nowDate = now ?? new Date();
  const data = buildTodayData(pages, { date, now: nowDate, recentKeys });
  const hasQuickActions = !!(onNewPage || onNewBoard || onOpenSearch);
  const templatesVisible = showTemplates && !!onNewFromTemplate;

  const openTask = (task: DayTask) => {
    if (onOpenTask) {
      onOpenTask(task);
      return;
    }
    const page = pageForTask(pages, task);
    if (page && onOpenPage) onOpenPage(page);
  };

  const renderTasks = (tasks: DayTask[]) =>
    tasks.map((task) => (
      <TaskRow
        key={`${task.pageId}:${task.blockId}`}
        task={task}
        date={data.date}
        onOpen={() => openTask(task)}
        onToggle={onToggleTask ? (checked) => onToggleTask(task, checked) : undefined}
        i18n={i18n}
      />
    ));

  // Не дублируем избранное в «Недавних»: оставляем только те закреплённые,
  // которых ещё нет в списке недавних, чтобы одна страница не повторялась дважды.
  const recentKeySet = new Set(data.recent.map((p) => keyOf(p)));
  const pinnedShown = data.pinned.filter((p) => !recentKeySet.has(keyOf(p)));
  // Список страниц под тегами показываем только когда «Недавние» не выводятся,
  // иначе одни и те же страницы дублировались бы в двух карточках.
  const showTaggedList = data.tagged.length > 0 && data.recent.length === 0;

  const hasTaskCards =
    data.tasks.open.length > 0 ||
    data.tasks.overdue.length > 0 ||
    data.tasks.done.length > 0;

  return (
    <section class="today-panel" id="today" aria-label={t('today.title')}>
      <header class="today-panel__head">
        <div class="today-panel__heading">
          <h1 class="today-panel__title">{t('today.title')}</h1>
          {data.label && <p class="today-panel__date">{data.label}</p>}
        </div>
        {data.totals.total > 0 && (
          <div class="today-panel__summary" aria-label={t('today.summaryLabel')}>
            <span class="today-summary__item">
              <span class="today-summary__label">{t('today.title')}</span>
              <CountBadge count={data.tasks.counts.open} tone="accent" />
            </span>
            <span class="today-summary__item">
              <span class="today-summary__label">{t('today.overdue')}</span>
              <CountBadge count={data.tasks.counts.overdue} tone="danger" />
            </span>
            <span class="today-summary__item">
              <span class="today-summary__label">{t('today.done')}</span>
              <CountBadge count={data.tasks.counts.done} tone="olive" />
            </span>
          </div>
        )}
      </header>

      {(hasQuickActions || templatesVisible) && (
        <section class="today-quick" aria-label={t('common.quickActions')}>
          {hasQuickActions && (
            <div class="today-quick__actions">
              {onNewPage && (
                <button type="button" class="btn btn--primary today-quick__btn" onClick={onNewPage}>
                  <Icon name="plus" size={15} />
                  {t('menu.file.new')}
                </button>
              )}
              {onNewBoard && (
                <button type="button" class="btn today-quick__btn" onClick={onNewBoard}>
                  <Icon name="board" size={15} />
                  {t('sidebar.newBoard')}
                </button>
              )}
              {onOpenSearch && (
                <button type="button" class="btn today-quick__btn" onClick={onOpenSearch}>
                  <Icon name="search" size={15} />
                  {t('common.search')}
                </button>
              )}
            </div>
          )}
          {templatesVisible && onNewFromTemplate && (
            <div class="today-templates">
              <span class="today-templates__label">{t('today.templates')}</span>
              {TEMPLATES.map((tpl) => (
                <button
                  type="button"
                  key={tpl.id}
                  class="template-chip"
                  title={tpl.hint}
                  onClick={() => onNewFromTemplate(tpl.id)}
                >
                  {applyTemplatePlaceholders(tpl.title, { now: nowDate })}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {data.empty && <div class="today-empty">{t('today.empty')}</div>}

      {hasTaskCards && (
        <div class="today-tasks">
          {data.tasks.open.length > 0 && (
            <Section
              title={t('today.tasksToday')}
              count={data.tasks.counts.open}
              tone="accent"
            >
              <ul class="today-tasks__list">{renderTasks(data.tasks.open)}</ul>
            </Section>
          )}
          {data.tasks.overdue.length > 0 && (
            <Section
              title={t('today.overdue')}
              count={data.tasks.counts.overdue}
              tone="danger"
            >
              <ul class="today-tasks__list">{renderTasks(data.tasks.overdue)}</ul>
            </Section>
          )}
          {data.tasks.done.length > 0 && (
            <Section
              title={t('today.doneToday')}
              count={data.tasks.counts.done}
              tone="olive"
            >
              <ul class="today-tasks__list">{renderTasks(data.tasks.done)}</ul>
            </Section>
          )}
        </div>
      )}

      {(data.recent.length > 0 || pinnedShown.length > 0) && (
        <div class="today-grid">
          {data.recent.length > 0 && (
            <Section title={t('today.recent')} count={data.recent.length} tone="muted">
              <PageList pages={data.recent} onOpen={onOpenPage} i18n={i18n} />
            </Section>
          )}
          {pinnedShown.length > 0 && (
            <Section title={t('today.favorites')} count={pinnedShown.length} tone="muted">
              <PageList pages={pinnedShown} onOpen={onOpenPage} i18n={i18n} />
            </Section>
          )}
        </div>
      )}

      {data.tags.length > 0 && (
        <Section title={t('today.tags')} count={data.tags.length} tone="muted">
          <div class="today-tags">
            {data.tags.map((tag) => (
              <button
                type="button"
                key={tag.tag}
                class={`tag-chip tag-chip--clickable ${tagColorClass(tag.tag)}`}
                title={t('today.tagHint', { tag: tag.tag })}
                onClick={() => onTagClick?.(tag.tag)}
              >
                #{tag.tag}
                <span class="tag-chip__count">{tag.count}</span>
              </button>
            ))}
          </div>
          {showTaggedList ? (
            <PageList pages={data.tagged} onOpen={onOpenPage} i18n={i18n} />
          ) : null}
        </Section>
      )}

      {data.totals.total > 0 && (
        <p class="today-totals">
          {t('today.totals', {
            total: data.totals.total,
            open: data.totals.open,
            done: data.totals.done,
            withDue: data.totals.withDue,
            withoutDue: data.totals.withoutDue,
          })}
        </p>
      )}
    </section>
  );
}
