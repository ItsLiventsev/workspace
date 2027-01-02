import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { rovingIndexForKey } from '../core/a11y';
import type { Page, PageComment } from '../core/types';
import {
  addReply,
  commentAnchorLost,
  commentLink,
  commentsOf,
  deleteComment,
  deleteReply,
  formatCommentTime,
  openComments,
  resolvedComments,
  setCommentResolved,
} from '../core/comments';
import { outgoingLinks, pageAllTags } from '../core/wiki';
import {
  collectPropValues,
  inferPropType,
  loadPropTypes,
  normalizePropValue,
  parseMulti,
  PROP_TYPE_OPTIONS,
  savePropTypes,
  toggleMulti,
  type PropType,
} from '../core/props';
import type { AiSettings } from '../core/ai';
import type { AIPlugin } from '../core/aiPlugins';
import type { AiPanelProps, AiPluginRequest } from './AiPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { lazyWhen } from './Lazy';
import { Icon, type IconName } from './Icon';
import { PageIconView } from './PageIcon';
import { tagColorClass } from '../core/tagColor';

const AiPanel = lazyWhen<AiPanelProps>(() => import('./AiPanel'), 'AiPanel');

export type DockTab = 'comments' | 'outline' | 'links' | 'props' | 'ai';

export interface DockProps {
  tab: DockTab;
  onTab: (t: DockTab) => void;
  onClose: () => void;
  page: Page;
  pages: Page[];
  backlinks: Page[];
  activeCommentId: string | null;
  onSelectComment: (id: string | null) => void;
  onChange: (next: Page) => void;
  onOpenPage: (p: Page) => void;
  onWikiClick: (title: string) => void;
  onScrollToBlock: (id: string) => void;
  onTagClick?: (tag: string) => void;
  ai: AiSettings;
  aiTextOverride?: string;
  onAiApply: (next: Page) => void;
  /** Необязательно: отдельный обработчик полной замены страницы кнопкой ИИ (иначе onAiApply). */
  onAiReplace?: (next: Page) => void;
  /** Необязательно: ключ истории чата ИИ (по умолчанию — id страницы). */
  aiChatStorageKey?: string;
  /** AI-плагины для панели ИИ (uiHook.point === 'ai-action'). */
  aiPlugins?: AIPlugin[];
  /** Запрос запуска AI-плагина из палитры/меню. */
  aiPluginRequest?: AiPluginRequest | null;
  /** Вызывается после обработки запроса AI-плагина. */
  onAiPluginRequestHandled?: () => void;
  onAiClose: () => void;
  onOpenSettings: () => void;
}

const TABS: { id: DockTab; label: string; icon: IconName; hint: string }[] = [
  { id: 'comments', label: tr("Комментарии"), icon: 'comment', hint: tr("Комментарии к фрагментам текста") },
  { id: 'outline', label: tr("Оглавление"), icon: 'list', hint: tr("Оглавление страницы") },
  { id: 'links', label: tr("Связи"), icon: 'link', hint: tr("Ссылки, обратные ссылки и теги") },
  { id: 'props', label: tr("Свойства"), icon: 'sliders', hint: tr("Свойства страницы из frontmatter") },
  { id: 'ai', label: tr("ИИ"), icon: 'sparkles', hint: tr("ИИ-помощник") },
];

/** Редактор дополнительных свойств страницы (ключ → значение из frontmatter .md) с типами. */
function PropsEditor({
  page,
  pages,
  onChange,
}: {
  page: Page;
  pages: Page[];
  onChange: (next: Page) => void;
}) {
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newType, setNewType] = useState<PropType>('text');
  const [types, setTypes] = useState<Record<string, PropType>>(() => loadPropTypes());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const props = page.properties ?? {};
  const entries = Object.entries(props);
  const otherPages = (pages ?? []).filter((p) => p.id !== page.id);

  const setProp = (key: string, value: string) =>
    onChange({ ...page, properties: { ...props, [key]: value } });

  const removeProp = (key: string) => {
    const next = { ...props };
    delete next[key];
    onChange({ ...page, properties: Object.keys(next).length ? next : undefined });
  };

  const typeOf = (key: string, value: string): PropType => types[key] ?? inferPropType(value);

  const setType = (key: string, type: PropType) => {
    const next = { ...types, [key]: type };
    setTypes(next);
    savePropTypes(next);
  };

  const addProp = () => {
    const k = newKey.trim();
    if (!k || !/^[\p{L}\p{N}_-]+$/u.test(k)) return;
    const normalized = normalizePropValue(newType, newValue);
    const value = normalized || (newType === 'checkbox' ? 'false' : '');
    onChange({ ...page, properties: { ...props, [k]: value } });
    setType(k, newType);
    setNewKey('');
    setNewValue('');
  };

  const renderEditor = (k: string, v: string, type: PropType, idx: number) => {
    const listId = `props-opt-${page.id}-${idx}`;
    const aria = tr("Значение свойства {0}", k);
    switch (type) {
      case 'checkbox': {
        const on = v === 'true';
        return (
          <label class="props__check">
            <input
              type="checkbox"
              checked={on}
              aria-label={aria}
              onChange={(e) => setProp(k, e.currentTarget.checked ? 'true' : 'false')}
            />
            <span>{on ? tr("да") : tr("нет")}</span>
          </label>
        );
      }
      case 'date':
        return (
          <input
            type="date"
            class="props__value"
            value={/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''}
            aria-label={aria}
            onInput={(e) => setProp(k, e.currentTarget.value)}
          />
        );
      case 'number':
        return (
          <input
            type="number"
            step="any"
            class="props__value"
            value={v}
            aria-label={aria}
            onInput={(e) => setProp(k, e.currentTarget.value)}
          />
        );
      case 'url':
        return (
          <div class="props__url">
            <input
              type="url"
              class="props__value"
              placeholder="https://…"
              value={v}
              aria-label={aria}
              onInput={(e) => setProp(k, e.currentTarget.value)}
            />
            {/^https?:\/\//i.test(v) && (
              <a
                class="props__open"
                href={v}
                target="_blank"
                rel="noopener noreferrer"
                title={tr("Открыть ссылку")}
                aria-label={tr("Открыть ссылку {0}", k)}
              >
                ↗
              </a>
            )}
          </div>
        );
      case 'select': {
        const options = collectPropValues(otherPages, k, 'select');
        return (
          <>
            <input
              class="props__value"
              list={listId}
              placeholder={tr("Выберите или введите")}
              value={v}
              aria-label={aria}
              onInput={(e) => setProp(k, e.currentTarget.value)}
            />
            <datalist id={listId}>
              {options.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          </>
        );
      }
      case 'multi': {
        const items = parseMulti(v);
        const options = collectPropValues(otherPages, k, 'multi').filter(
          (o) => !items.some((i) => i.toLowerCase() === o.toLowerCase()),
        );
        const draft = drafts[k] ?? '';
        const addDraft = () => {
          const t = draft.trim();
          if (!t) return;
          setProp(k, toggleMulti(v, t));
          setDrafts((d) => ({ ...d, [k]: '' }));
        };
        return (
          <div class="props__multi">
            {items.map((it) => (
              <span class="props__chip" key={it}>
                {it}
                <button
                  type="button"
                  class="props__chip-del"
                  title={tr("Убрать значение")}
                  aria-label={tr("Убрать значение {0}", it)}
                  onClick={() => setProp(k, toggleMulti(v, it))}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              class="props__multi-input"
              list={listId}
              placeholder={tr("+ значение")}
              value={draft}
              aria-label={tr("Добавить значение свойства {0}", k)}
              onInput={(e) => setDrafts((d) => ({ ...d, [k]: e.currentTarget.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addDraft();
                }
              }}
            />
            <datalist id={listId}>
              {options.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          </div>
        );
      }
      default:
        return (
          <input
            class="props__value"
            value={v}
            aria-label={aria}
            onInput={(e) => setProp(k, e.currentTarget.value)}
          />
        );
    }
  };

  return (
    <div class="props">
      <div class="props__hint">
        {tr("Свойства хранятся во frontmatter")} <code>.md</code>{tr(". Тип выбирается у свойства; подсказки значений собираются со всех страниц.")} </div>
      {entries.length === 0 && (
        <div class="dock-empty">
          <p>{tr("Свойств пока нет.")}</p>
          <p class="dock-empty__hint">
            {tr("Добавьте, например, «Статус» или «Приоритет» — они попадут в frontmatter.")} </p>
        </div>
      )}
      <div class="props__list">
        {entries.map(([k, v], idx) => {
          const type = typeOf(k, v);
          return (
            <div class="props__row" key={k}>
              <span class="props__key" title={k}>
                {k}
              </span>
              <select
                class="props__type"
                title={tr("Тип свойства")}
                aria-label={tr("Тип свойства {0}", k)}
                value={type}
                onChange={(e) => setType(k, e.currentTarget.value as PropType)}
              >
                {PROP_TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <div class="props__editor">{renderEditor(k, v, type, idx)}</div>
              <button
                type="button"
                class="props__del"
                title={tr("Удалить свойство")}
                aria-label={tr("Удалить свойство {0}", k)}
                onClick={() => removeProp(k)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <div class="props__add">
        <input
          class="props__new-key"
          placeholder={tr("Название")}
          aria-label={tr("Название свойства")}
          value={newKey}
          onInput={(e) => setNewKey(e.currentTarget.value)}
        />
        <select
          class="props__new-type"
          title={tr("Тип нового свойства")}
          aria-label={tr("Тип нового свойства")}
          value={newType}
          onChange={(e) => setNewType(e.currentTarget.value as PropType)}
        >
          {PROP_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          class="props__new-val"
          placeholder={
            newType === 'date' ? '2027-01-05' : newType === 'checkbox' ? 'true / false' : tr("Значение")
          }
          aria-label={tr("Значение нового свойства")}
          value={newValue}
          onInput={(e) => setNewValue(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addProp();
            }
          }}
        />
        <button type="button" class="props__add-btn" onClick={addProp} disabled={!newKey.trim()}>
          {tr("Добавить")} </button>
      </div>
    </div>
  );
}

interface CommentCardProps {
  comment: PageComment;
  active: boolean;
  compact?: boolean;
  lost?: boolean;
  onSelect: () => void;
  onChange: (next: Page) => void;
  page: Page;
}

function CommentCard({ comment, active, compact, lost, onSelect, onChange, page }: CommentCardProps) {
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const cls = ['dock-comment', active ? 'is-active' : '', compact ? 'dock-comment--resolved' : '']
    .filter(Boolean)
    .join(' ');
  const submitReply = () => {
    const t = reply.trim();
    if (!t) return;
    onChange(addReply(page, comment.id, t));
    setReply('');
  };
  const copyLink = async () => {
    const link = commentLink(window.location.href, comment.id);
    let ok = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
        ok = true;
      }
    } catch {
      /* запасной способ ниже */
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = link;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <article class={cls} data-comment-id={comment.id} onClick={onSelect}>
      {comment.quote ? (
        <blockquote class={lost ? 'dock-comment__quote is-lost' : 'dock-comment__quote'}>
          {comment.quote}
          {lost && (
            <span
              class="dock-comment__lost"
              title={tr("Цитата не найдена в тексте после правок — комментарий остался, но фрагмент изменился")}
            >
              {tr("цитата не найдена")} </span>
          )}
        </blockquote>
      ) : null}
      <p class="dock-comment__text">{comment.text}</p>
      <div class="dock-comment__meta">
        <span class="dock-comment__time">{formatCommentTime(comment.createdAt)}</span>
        <span class="dock-comment__actions">
          {compact ? (
            <button
              type="button"
              class="dock-comment__btn"
              title={tr("Вернуть в работу")}
              onClick={(e) => {
                e.stopPropagation();
                onChange(setCommentResolved(page, comment.id, false));
              }}
            >
              {tr("Вернуть")} </button>
          ) : (
            <button
              type="button"
              class="dock-comment__btn"
              title={tr("Отметить решённым")}
              onClick={(e) => {
                e.stopPropagation();
                onChange(setCommentResolved(page, comment.id, true));
              }}
            >
              {tr("Решить")} </button>
          )}
          <button
            type="button"
            class="dock-comment__btn"
            title={tr("Скопировать ссылку на комментарий")}
            onClick={(e) => {
              e.stopPropagation();
              void copyLink();
            }}
          >
            {copied ? tr("Ссылка ✓") : tr("Ссылка")}
          </button>
          <button
            type="button"
            class="dock-comment__btn dock-comment__btn--danger"
            title={tr("Удалить комментарий")}
            onClick={(e) => {
              e.stopPropagation();
              setConfirmingDelete(true);
            }}
          >
            {tr("Удалить")} </button>
        </span>
      </div>
      <ConfirmDialog
        open={confirmingDelete}
        title={tr("Удалить комментарий")}
        message={tr("Комментарий и его ответы будут удалены без возможности восстановления. Продолжить?")}
        confirmLabel={tr("Удалить")}
        onConfirm={() => {
          setConfirmingDelete(false);
          onChange(deleteComment(page, comment.id));
        }}
        onCancel={() => setConfirmingDelete(false)}
      />

      {(comment.replies ?? []).length > 0 && (
        <ul class="dock-comment__replies">
          {(comment.replies ?? []).map((r) => (
            <li key={r.id} class="dock-comment__reply">
              <span class="dock-comment__reply-text">{r.text}</span>
              <span class="dock-comment__reply-meta">
                {formatCommentTime(r.createdAt)}
                <button
                  type="button"
                  class="dock-comment__reply-del"
                  title={tr("Удалить ответ")}
                  aria-label={tr("Удалить ответ")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(deleteReply(page, comment.id, r.id));
                  }}
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {!compact && (
        <input
          class="dock-comment__reply-input"
          placeholder={tr("Ответить…")}
          value={reply}
          onClick={(e) => e.stopPropagation()}
          onInput={(e) => setReply(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submitReply();
            }
          }}
        />
      )}
    </article>
  );
}

export function Dock({
  tab,
  onTab,
  onClose,
  page,
  pages,
  backlinks,
  activeCommentId,
  onSelectComment,
  onChange,
  onOpenPage,
  onWikiClick,
  onScrollToBlock,
  onTagClick,
  ai,
  aiTextOverride,
  onAiApply,
  onAiReplace,
  aiChatStorageKey,
  aiPlugins,
  aiPluginRequest,
  onAiPluginRequestHandled,
  onAiClose,
  onOpenSettings,
}: DockProps) {
  const open = openComments(page);
  const done = resolvedComments(page);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [activeHeading, setActiveHeading] = useState<string | null>(null);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const filterRef = useRef<HTMLDivElement | null>(null);

  // Подсветка текущего раздела в оглавлении по мере прокрутки страницы.
  useEffect(() => {
    if (tab !== 'outline') return undefined;
    const compute = () => {
      const list = page.blocks.filter(
        (b) =>
          (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') && (b.text ?? '').trim() !== '',
      );
      if (list.length === 0) {
        setActiveHeading(null);
        return;
      }
      const root =
        document.querySelector<HTMLElement>('.blocks') ||
        document.querySelector<HTMLElement>('.preview');
      const scroller = document.querySelector<HTMLElement>('.workspace__main');
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      let current = list[0].id;
      if (root) {
        for (const h of list) {
          const el = root.querySelector<HTMLElement>(`[data-block-id="${h.id}"]`);
          if (!el) continue;
          const y = el.getBoundingClientRect().top - top;
          if (y <= 120) current = h.id;
          else break;
        }
      }
      setActiveHeading(current);
    };
    compute();
    window.addEventListener('scroll', compute, true);
    window.addEventListener('resize', compute);
    return () => {
      window.removeEventListener('scroll', compute, true);
      window.removeEventListener('resize', compute);
    };
  }, [tab, page]);

  // При смене страницы фильтр комментариев сбрасывается.
  useEffect(() => {
    setFilter('all');
  }, [page.id]);

  // Активный комментарий всегда виден в списке (в т.ч. если он решён).
  useEffect(() => {
    if (tab !== 'comments' || !activeCommentId) return;
    const activeComment = commentsOf(page).find((c) => c.id === activeCommentId);
    if (activeComment?.resolved && filter === 'open') setFilter('all');
    const el = document.querySelector<HTMLElement>('.dock-comment.is-active');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [tab, activeCommentId, page, filter]);

  const headings = page.blocks.filter(
    (b) => (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') && (b.text ?? '').trim() !== '',
  );
  const outgoing = outgoingLinks(pages, page);
  const tags = pageAllTags(page);
  const activeDockIdx = TABS.findIndex((t) => t.id === tab);
  const onDockTabKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    const next = rovingIndexForKey(e.key, activeDockIdx, TABS.length, {
      orientation: 'horizontal',
      loop: true,
    });
    if (next < 0 || next >= TABS.length) return;
    e.preventDefault();
    onTab(TABS[next].id);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  const filterIds: Array<typeof filter> = ['all', 'open', 'resolved'];
  const onFilterKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    const next = rovingIndexForKey(e.key, filterIds.indexOf(filter), filterIds.length, {
      orientation: 'horizontal',
      loop: true,
    });
    if (next < 0 || next >= filterIds.length) return;
    e.preventDefault();
    setFilter(filterIds[next]);
    filterRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <aside class="dock" aria-label={tr("Правая панель")}>
      <header class="dock__head">
        <div
          ref={tabsRef}
          class="dock__tabs"
          role="tablist"
          aria-label={tr("Разделы правой панели")}
          onKeyDown={onDockTabKeyDown}
        >
          {TABS.map((t) => (
            <button
              type="button"
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              class={tab === t.id ? 'dock__tab is-active' : 'dock__tab'}
              title={t.hint}
              onClick={() => onTab(t.id)}
            >
              <Icon name={t.icon} size={15} />
              <span class="dock__tab-label">{t.label}</span>
              {t.id === 'comments' && open.length > 0 && (
                <span class="dock__badge">{open.length}</span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          class="dock__close"
          title={tr("Закрыть панель")}
          aria-label={tr("Закрыть панель")}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div class="dock__body" role="tabpanel">
        {tab === 'comments' && (
          <div class="dock-panel dock-panel--comments">
            {open.length === 0 && done.length === 0 && (
              <div class="dock-empty">
                <p>{tr("Комментариев пока нет.")}</p>
                <p class="dock-empty__hint">
                  {tr("Выделите фрагмент текста в заметке и нажмите «Комментировать» — цитата и комментарий появятся здесь.")} </p>
              </div>
            )}
            {(open.length > 0 || done.length > 0) && (
              <div
                ref={filterRef}
                class="dock-filter"
                role="tablist"
                aria-label={tr("Фильтр комментариев")}
                onKeyDown={onFilterKeyDown}
              >
                {(
                  [
                    ['all', tr("Все ({0})", open.length + done.length)],
                    ['open', tr("Открытые ({0})", open.length)],
                    ['resolved', tr("Решённые ({0})", done.length)],
                  ] as [typeof filter, string][]
                ).map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    role="tab"
                    aria-selected={filter === id}
                    tabIndex={filter === id ? 0 : -1}
                    class={filter === id ? 'dock-filter__btn is-active' : 'dock-filter__btn'}
                    onClick={() => setFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {filter !== 'resolved' && open.length > 0 && (
              <div class="dock-comments">
                {open.map((c) => (
                  <CommentCard
                    key={c.id}
                    comment={c}
                    active={activeCommentId === c.id}
                    lost={commentAnchorLost(page, c)}
                    page={page}
                    onChange={onChange}
                    onSelect={() => onSelectComment(c.id)}
                  />
                ))}
              </div>
            )}
            {filter === 'open' && open.length === 0 && (
              <p class="dock-empty__hint">{tr("Открытых комментариев нет — все решены.")}</p>
            )}
            {filter === 'all' && done.length > 0 && (
              <details class="dock-resolved" open>
                <summary class="dock-resolved__summary">{tr("Решённые (")}{done.length})</summary>
                <div class="dock-comments">
                  {done.map((c) => (
                    <CommentCard
                      key={c.id}
                      comment={c}
                      active={activeCommentId === c.id}
                      compact
                      lost={commentAnchorLost(page, c)}
                      page={page}
                      onChange={onChange}
                      onSelect={() => onSelectComment(c.id)}
                    />
                  ))}
                </div>
              </details>
            )}
            {filter === 'resolved' &&
              (done.length > 0 ? (
                <div class="dock-comments">
                  {done.map((c) => (
                    <CommentCard
                      key={c.id}
                      comment={c}
                      active={activeCommentId === c.id}
                      compact
                      lost={commentAnchorLost(page, c)}
                      page={page}
                      onChange={onChange}
                      onSelect={() => onSelectComment(c.id)}
                    />
                  ))}
                </div>
              ) : (
                <p class="dock-empty__hint">{tr("Решённых комментариев нет.")}</p>
              ))}
          </div>
        )}

        {tab === 'outline' && (
          <div class="dock-panel dock-panel--outline">
            {headings.length === 0 ? (
              <div class="dock-empty">
                <p>{tr("Заголовков пока нет.")}</p>
                <p class="dock-empty__hint">
                  {tr("Добавьте заголовки")} <code>#</code>, <code>##</code>, <code>###</code> {tr("— здесь появится оглавление страницы.")} </p>
              </div>
            ) : (
              <ol class="dock-outline">
                {headings.map((b) => {
                  const current = activeHeading === b.id;
                  return (
                    <li
                      key={b.id}
                      class={`dock-outline__item dock-outline__item--${b.type}${current ? ' is-current' : ''}`}
                    >
                      <button
                        type="button"
                        class={current ? 'dock-outline__link is-active' : 'dock-outline__link'}
                        aria-current={current ? 'location' : undefined}
                        onClick={() => {
                          setActiveHeading(b.id);
                          onScrollToBlock(b.id);
                        }}
                      >
                        {b.text}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}

        {tab === 'links' && (
          <div class="dock-panel dock-panel--links">
            <section class="dock-section">
              <h4 class="dock-section__title">{tr("Ссылается на")}</h4>
              {outgoing.length === 0 ? (
                <p class="dock-empty__hint">
                  {tr("Ссылок нет. Наберите")} <code>@</code> {tr("или")} <code>[[</code> {tr("в тексте, чтобы связать со страницей, и")} <code>![[</code> {tr("— чтобы встроить её содержимое.")} </p>
              ) : (
                <ul class="dock-links">
                  {outgoing.map((l) => (
                    <li key={l.title}>
                      <button
                        type="button"
                        class={l.page ? 'dock-link' : 'dock-link is-new'}
                        title={l.page ? tr("Открыть страницу") : tr("Страницы ещё нет — создать")}
                        onClick={() => (l.page ? onOpenPage(l.page) : onWikiClick(l.title))}
                      >
                        {l.page?.icon ? (
                          <PageIconView icon={l.page.icon} color={l.page.iconColor} size={15} />
                        ) : (
                          <Icon name="link" size={14} />
                        )}
                        <span>{l.page ? l.page.title : l.title}</span>
                        {!l.page && <span class="dock-link__badge">{tr("создать")}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section class="dock-section">
              <h4 class="dock-section__title">{tr("Упоминается в")}</h4>
              {backlinks.length === 0 ? (
                <p class="dock-empty__hint">{tr("На эту страницу пока никто не ссылается.")}</p>
              ) : (
                <ul class="dock-links">
                  {backlinks.map((p) => (
                    <li key={p.id}>
                      <button type="button" class="dock-link" onClick={() => onOpenPage(p)}>
                        {p.icon ? (
                          <PageIconView icon={p.icon} color={p.iconColor} size={15} />
                        ) : (
                          <Icon name="file" size={14} />
                        )}
                        <span>{p.title || tr("Без названия")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section class="dock-section">
              <h4 class="dock-section__title">{tr("Теги")}</h4>
              {tags.length === 0 ? (
                <p class="dock-empty__hint">
                  {tr("Тегов нет. Добавьте тег к странице или напишите")} <code>{tr("#тег")}</code> {tr("в тексте.")} </p>
              ) : (
                <div class="dock-tags">
                  {tags.map((t) => (
                    <button
                      type="button"
                      key={t}
                      class={`dock-tag ${tagColorClass(t)}`}
                      title={tr("Найти все страницы с этим тегом")}
                      onClick={() => onTagClick?.(t)}
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'props' && (
          <div class="dock-panel dock-panel--props">
            <PropsEditor page={page} pages={pages} onChange={onChange} />
          </div>
        )}

        {tab === 'ai' && (
          <div class="dock-panel dock-panel--ai">
            <AiPanel
              open
              embedded
              ai={ai}
              page={page}
              textOverride={aiTextOverride}
              onClose={onAiClose}
              onApply={onAiApply}
              onReplace={onAiReplace}
              chatStorageKey={aiChatStorageKey}
              plugins={aiPlugins}
              pluginRequest={aiPluginRequest}
              onPluginRequestHandled={onAiPluginRequestHandled}
              onOpenSettings={onOpenSettings}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
