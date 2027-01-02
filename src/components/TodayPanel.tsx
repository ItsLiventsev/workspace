import type { ComponentChildren, JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import type { Page } from '../core/types';
import type { DayTask } from '../core/heuristics';
import { createI18n, type I18n, type TranslationKey } from '../core/i18n';
import { loadSettings } from '../core/settings';
import { TEMPLATES, applyTemplatePlaceholders } from '../core/templates';
import { shortDate } from '../core/pages';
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

const PRIORITY_COLOR: Record<NonNullable<DayTask['priority']>, string> = {
  high: 'var(--ws-danger)',
  med: 'var(--hn-ochre)',
  low: 'var(--hn-muted)',
};

type Tone = 'accent' | 'danger' | 'olive' | 'muted';

const TONE_STYLE: Record<Tone, { background: string; color: string }> = {
  accent: { background: 'var(--ws-accent-soft)', color: 'var(--ws-accent)' },
  danger: { background: 'var(--hn-clay-soft)', color: 'var(--hn-clay)' },
  olive: { background: 'var(--hn-olive-soft)', color: 'var(--hn-olive)' },
  muted: { background: 'var(--hn-sunk)', color: 'var(--hn-muted)' },
};

function CountBadge({ count, tone }: { count: number; tone: Tone }) {
  const colors = TONE_STYLE[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '4px 10px',
        borderRadius: 'var(--hn-r-pill)',
        background: colors.background,
        color: colors.color,
        fontSize: '12px',
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      {count}
    </span>
  );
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
    <section
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--hn-sp-2)',
        padding: 'var(--hn-sp-4)',
        borderRadius: 'var(--hn-r-md)',
        border: '1px solid var(--hn-line)',
        background: 'var(--hn-surface)',
        minWidth: 0,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--hn-font)',
            fontSize: '13px',
            fontWeight: 600,
            letterSpacing: '0.02em',
            textTransform: 'uppercase',
            color: 'var(--hn-muted)',
          }}
        >
          {title}
        </h2>
        {typeof count === 'number' && <CountBadge count={count} tone={tone} />}
      </header>
      {hasChildren ? (
        children
      ) : emptyText ? (
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--hn-muted)' }}>{emptyText}</p>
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
  const dueColor = task.overdue && !task.checked ? 'var(--ws-danger)' : 'var(--hn-muted)';
  const priority = task.priority;
  const checkStyle: JSX.CSSProperties = {
    flex: 'none',
    width: '18px',
    height: '18px',
    marginTop: '2px',
    padding: 0,
    borderRadius: '5px',
    border: `1.5px solid ${task.checked ? 'var(--hn-olive)' : 'var(--hn-control-line)'}`,
    background: task.checked ? 'var(--hn-olive)' : 'transparent',
    color: 'var(--hn-bg)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '11px',
    lineHeight: 1,
    cursor: onToggle ? 'pointer' : 'default',
  };

  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '10px',
        padding: '5px 0',
        minWidth: 0,
      }}
    >
      {onToggle ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={task.checked}
          aria-label={
            task.checked
              ? t('today.uncheckTask', { text: task.text })
              : t('today.checkTask', { text: task.text })
          }
          onClick={() => onToggle(!task.checked)}
          style={checkStyle}
        >
          {task.checked ? '✓' : ''}
        </button>
      ) : (
        <span
          role="img"
          aria-label={task.checked ? t('today.done') : t('today.notDone')}
          style={checkStyle}
        >
          {task.checked ? '✓' : ''}
        </span>
      )}
      <button
        type="button"
        onClick={onOpen}
        title={task.text}
        style={{
          flex: 1,
          minWidth: 0,
          padding: 0,
          border: 0,
          background: 'transparent',
          color: 'inherit',
          font: 'inherit',
          textAlign: 'left',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
        }}
      >
        <span
          style={{
            fontSize: '14px',
            color: task.checked ? 'var(--hn-muted)' : 'var(--hn-ink)',
            textDecoration: task.checked ? 'line-through' : 'none',
            overflowWrap: 'anywhere',
          }}
        >
          {task.text}
        </span>
        <span
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            color: 'var(--hn-muted)',
          }}
        >
          <span>{task.pageTitle || t('tabs.untitled')}</span>
          {due && <span style={{ color: dueColor }}>{due}</span>}
          {priority && (
            <span style={{ color: PRIORITY_COLOR[priority], fontWeight: 600 }}>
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
    <li style={{ minWidth: 0 }}>
      <button
        type="button"
        onClick={() => onOpen?.(page)}
        title={title}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '6px 8px',
          border: 0,
          borderRadius: 'var(--hn-r-sm)',
          background: 'transparent',
          color: 'var(--hn-ink)',
          font: 'inherit',
          fontSize: '13.5px',
          textAlign: 'left',
          cursor: onOpen ? 'pointer' : 'default',
          minWidth: 0,
        }}
      >
        <span
          style={{
            flex: 'none',
            display: 'inline-flex',
            width: '18px',
            justifyContent: 'center',
            color: 'var(--hn-muted)',
          }}
        >
          {page.icon ? (
            <PageIconView icon={page.icon} color={page.iconColor} size={15} />
          ) : page.kind === 'board' ? (
            <Icon name="board" size={15} />
          ) : (
            <Icon name="file" size={15} />
          )}
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </span>
        {page.edited && (
          <span style={{ flex: 'none', fontSize: '11.5px', color: 'var(--hn-muted)' }}>
            {shortDate(page.edited)}
          </span>
        )}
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
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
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

  return (
    <section
      class="today-panel"
      id="today"
      aria-label={t('today.title')}
      style={{
        width: '100%',
        maxWidth: '980px',
        margin: '0 auto',
        padding: 'var(--hn-sp-6) var(--hn-sp-4) var(--hn-sp-8)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--hn-sp-4)',
        color: 'var(--hn-ink)',
      }}
    >
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 'var(--hn-sp-3)',
        }}
      >
        <div>
          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--hn-display)',
              fontWeight: 800,
              fontSize: 'clamp(26px, 5vw, 40px)',
              lineHeight: 1.05,
              letterSpacing: '-0.02em',
            }}
          >
            {t('today.title')}
          </h1>
          {data.label && (
            <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: 'var(--hn-muted)' }}>
              {data.label}
            </p>
          )}
        </div>
        <div
          style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}
          aria-label={t('today.summaryLabel')}
        >
          <span style={{ fontSize: '12px', color: 'var(--hn-muted)' }}>{t('today.title')}</span>
          <CountBadge count={data.tasks.counts.open} tone="accent" />
          <span style={{ fontSize: '12px', color: 'var(--hn-muted)' }}>{t('today.overdue')}</span>
          <CountBadge count={data.tasks.counts.overdue} tone="danger" />
          <span style={{ fontSize: '12px', color: 'var(--hn-muted)' }}>{t('today.done')}</span>
          <CountBadge count={data.tasks.counts.done} tone="olive" />
        </div>
      </header>

      {(hasQuickActions || templatesVisible) && (
        <section
          aria-label={t('common.quickActions')}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--hn-sp-3)',
          }}
        >
          {hasQuickActions && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {onNewPage && (
                <button type="button" class="btn btn--primary" onClick={onNewPage}>
                  {t('menu.file.new')}
                </button>
              )}
              {onNewBoard && (
                <button type="button" class="btn" onClick={onNewBoard}>
                  {t('sidebar.newBoard')}
                </button>
              )}
              {onOpenSearch && (
                <button
                  type="button"
                  class="btn"
                  onClick={onOpenSearch}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Icon name="search" size={15} />
                  {t('common.search')}
                </button>
              )}
            </div>
          )}
          {templatesVisible && onNewFromTemplate && (
            <div
              class="start__templates"
              style={{ justifyContent: 'flex-start', marginTop: 0 }}
            >
              <span class="start__templates-label">{t('today.templates')}</span>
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

      {data.empty && (
        <div
          style={{
            padding: 'var(--hn-sp-5)',
            borderRadius: 'var(--hn-r-md)',
            border: '1px dashed var(--hn-line-2)',
            background: 'var(--hn-sunk)',
            color: 'var(--hn-muted)',
            fontSize: '13.5px',
            textAlign: 'center',
          }}
        >
          {t('today.empty')}
        </div>
      )}

      <Section
        title={t('today.tasksToday')}
        count={data.tasks.counts.open}
        tone="accent"
        emptyText={t('today.tasksEmpty', { date: data.date || t('today.datePlaceholder') })}
      >
        {data.tasks.open.length > 0 ? renderTasks(data.tasks.open) : null}
      </Section>

      {data.tasks.overdue.length > 0 && (
        <Section
          title={t('today.overdue')}
          count={data.tasks.counts.overdue}
          tone="danger"
        >
          {renderTasks(data.tasks.overdue)}
        </Section>
      )}

      {data.tasks.done.length > 0 && (
        <Section
          title={t('today.doneToday')}
          count={data.tasks.counts.done}
          tone="olive"
        >
          {renderTasks(data.tasks.done)}
        </Section>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 'var(--hn-sp-4)',
          alignItems: 'start',
        }}
      >
        <Section
          title={t('today.recent')}
          count={data.recent.length}
          tone="muted"
          emptyText={t('today.noPages')}
        >
          {data.recent.length > 0 ? (
            <PageList pages={data.recent} onOpen={onOpenPage} i18n={i18n} />
          ) : null}
        </Section>

        {data.pinned.length > 0 && (
          <Section title={t('today.favorites')} count={data.pinned.length} tone="muted">
            <PageList pages={data.pinned} onOpen={onOpenPage} i18n={i18n} />
          </Section>
        )}
      </div>

      {data.tags.length > 0 && (
        <Section title={t('today.tags')} count={data.tags.length} tone="muted">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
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
          {data.tagged.length > 0 ? (
            <div style={{ marginTop: '4px' }}>
              <PageList pages={data.tagged} onOpen={onOpenPage} i18n={i18n} />
            </div>
          ) : null}
        </Section>
      )}

      {data.totals.total > 0 && (
        <p
          style={{
            margin: 0,
            fontSize: '12px',
            color: 'var(--hn-muted)',
            textAlign: 'center',
          }}
        >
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
