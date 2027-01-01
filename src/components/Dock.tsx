import { useEffect, useState } from 'preact/hooks';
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
import { AiPanel } from './AiPanel';
import { Icon, type IconName } from './Icon';
import { PageIconView } from './PageIcon';
import { tagColorClass } from '../core/tagColor';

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
  onAiClose: () => void;
  onOpenSettings: () => void;
}

const TABS: { id: DockTab; label: string; icon: IconName; hint: string }[] = [
  { id: 'comments', label: 'Комментарии', icon: 'comment', hint: 'Комментарии к фрагментам текста' },
  { id: 'outline', label: 'Оглавление', icon: 'list', hint: 'Оглавление страницы' },
  { id: 'links', label: 'Связи', icon: 'link', hint: 'Ссылки, обратные ссылки и теги' },
  { id: 'props', label: 'Свойства', icon: 'sliders', hint: 'Свойства страницы из frontmatter' },
  { id: 'ai', label: 'ИИ', icon: 'sparkles', hint: 'ИИ-помощник' },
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
    const aria = `Значение свойства ${k}`;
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
            <span>{on ? 'да' : 'нет'}</span>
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
                title="Открыть ссылку"
                aria-label={`Открыть ссылку ${k}`}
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
              placeholder="Выберите или введите"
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
                  title="Убрать значение"
                  aria-label={`Убрать значение ${it}`}
                  onClick={() => setProp(k, toggleMulti(v, it))}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              class="props__multi-input"
              list={listId}
              placeholder="+ значение"
              value={draft}
              aria-label={`Добавить значение свойства ${k}`}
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
        Свойства хранятся во frontmatter <code>.md</code>. Тип выбирается у свойства; подсказки
        значений собираются со всех страниц.
      </div>
      {entries.length === 0 && (
        <div class="dock-empty">
          <p>Свойств пока нет.</p>
          <p class="dock-empty__hint">
            Добавьте, например, «Статус» или «Приоритет» — они попадут в frontmatter.
          </p>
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
                title="Тип свойства"
                aria-label={`Тип свойства ${k}`}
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
                title="Удалить свойство"
                aria-label={`Удалить свойство ${k}`}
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
          placeholder="Название"
          aria-label="Название свойства"
          value={newKey}
          onInput={(e) => setNewKey(e.currentTarget.value)}
        />
        <select
          class="props__new-type"
          title="Тип нового свойства"
          aria-label="Тип нового свойства"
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
            newType === 'date' ? '2027-01-05' : newType === 'checkbox' ? 'true / false' : 'Значение'
          }
          aria-label="Значение нового свойства"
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
          Добавить
        </button>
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
              title="Цитата не найдена в тексте после правок — комментарий остался, но фрагмент изменился"
            >
              цитата не найдена
            </span>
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
              title="Вернуть в работу"
              onClick={(e) => {
                e.stopPropagation();
                onChange(setCommentResolved(page, comment.id, false));
              }}
            >
              Вернуть
            </button>
          ) : (
            <button
              type="button"
              class="dock-comment__btn"
              title="Отметить решённым"
              onClick={(e) => {
                e.stopPropagation();
                onChange(setCommentResolved(page, comment.id, true));
              }}
            >
              Решить
            </button>
          )}
          <button
            type="button"
            class="dock-comment__btn"
            title="Скопировать ссылку на комментарий"
            onClick={(e) => {
              e.stopPropagation();
              void copyLink();
            }}
          >
            {copied ? 'Ссылка ✓' : 'Ссылка'}
          </button>
          <button
            type="button"
            class="dock-comment__btn dock-comment__btn--danger"
            title="Удалить комментарий"
            onClick={(e) => {
              e.stopPropagation();
              onChange(deleteComment(page, comment.id));
            }}
          >
            Удалить
          </button>
        </span>
      </div>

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
                  title="Удалить ответ"
                  aria-label="Удалить ответ"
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
          placeholder="Ответить…"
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
  onAiClose,
  onOpenSettings,
}: DockProps) {
  const open = openComments(page);
  const done = resolvedComments(page);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [activeHeading, setActiveHeading] = useState<string | null>(null);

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

  return (
    <aside class="dock" aria-label="Правая панель">
      <header class="dock__head">
        <div class="dock__tabs" role="tablist" aria-label="Разделы правой панели">
          {TABS.map((t) => (
            <button
              type="button"
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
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
          title="Закрыть панель"
          aria-label="Закрыть панель"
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
                <p>Комментариев пока нет.</p>
                <p class="dock-empty__hint">
                  Выделите фрагмент текста в заметке и нажмите «Комментировать» — цитата и
                  комментарий появятся здесь.
                </p>
              </div>
            )}
            {(open.length > 0 || done.length > 0) && (
              <div class="dock-filter" role="tablist" aria-label="Фильтр комментариев">
                {(
                  [
                    ['all', `Все (${open.length + done.length})`],
                    ['open', `Открытые (${open.length})`],
                    ['resolved', `Решённые (${done.length})`],
                  ] as [typeof filter, string][]
                ).map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    role="tab"
                    aria-selected={filter === id}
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
              <p class="dock-empty__hint">Открытых комментариев нет — все решены.</p>
            )}
            {filter === 'all' && done.length > 0 && (
              <details class="dock-resolved" open>
                <summary class="dock-resolved__summary">Решённые ({done.length})</summary>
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
                <p class="dock-empty__hint">Решённых комментариев нет.</p>
              ))}
          </div>
        )}

        {tab === 'outline' && (
          <div class="dock-panel dock-panel--outline">
            {headings.length === 0 ? (
              <div class="dock-empty">
                <p>Заголовков пока нет.</p>
                <p class="dock-empty__hint">
                  Добавьте заголовки <code>#</code>, <code>##</code>, <code>###</code> — здесь
                  появится оглавление страницы.
                </p>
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
              <h4 class="dock-section__title">Ссылается на</h4>
              {outgoing.length === 0 ? (
                <p class="dock-empty__hint">
                  Ссылок нет. Наберите <code>@</code> или <code>[[</code> в тексте, чтобы связать
                  со страницей, и <code>![[</code> — чтобы встроить её содержимое.
                </p>
              ) : (
                <ul class="dock-links">
                  {outgoing.map((l) => (
                    <li key={l.title}>
                      <button
                        type="button"
                        class={l.page ? 'dock-link' : 'dock-link is-new'}
                        title={l.page ? 'Открыть страницу' : 'Страницы ещё нет — создать'}
                        onClick={() => (l.page ? onOpenPage(l.page) : onWikiClick(l.title))}
                      >
                        {l.page?.icon ? (
                          <PageIconView icon={l.page.icon} color={l.page.iconColor} size={15} />
                        ) : (
                          <Icon name="link" size={14} />
                        )}
                        <span>{l.page ? l.page.title : l.title}</span>
                        {!l.page && <span class="dock-link__badge">создать</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section class="dock-section">
              <h4 class="dock-section__title">Упоминается в</h4>
              {backlinks.length === 0 ? (
                <p class="dock-empty__hint">На эту страницу пока никто не ссылается.</p>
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
                        <span>{p.title || 'Без названия'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section class="dock-section">
              <h4 class="dock-section__title">Теги</h4>
              {tags.length === 0 ? (
                <p class="dock-empty__hint">
                  Тегов нет. Добавьте тег к странице или напишите <code>#тег</code> в тексте.
                </p>
              ) : (
                <div class="dock-tags">
                  {tags.map((t) => (
                    <button
                      type="button"
                      key={t}
                      class={`dock-tag ${tagColorClass(t)}`}
                      title="Найти все страницы с этим тегом"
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
              onOpenSettings={onOpenSettings}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
