import { useEffect, useState } from 'preact/hooks';
import type { Page, PageComment } from '../core/types';
import {
  addReply,
  deleteComment,
  deleteReply,
  formatCommentTime,
  openComments,
  resolvedComments,
  setCommentResolved,
} from '../core/comments';
import { outgoingLinks, pageAllTags } from '../core/wiki';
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

/** Редактор дополнительных свойств страницы (ключ → значение из frontmatter .md). */
function PropsEditor({
  page,
  onChange,
}: {
  page: Page;
  onChange: (next: Page) => void;
}) {
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const props = page.properties ?? {};
  const entries = Object.entries(props);

  const setProp = (key: string, value: string) =>
    onChange({ ...page, properties: { ...props, [key]: value } });

  const removeProp = (key: string) => {
    const next = { ...props };
    delete next[key];
    onChange({ ...page, properties: Object.keys(next).length ? next : undefined });
  };

  const addProp = () => {
    const k = newKey.trim();
    if (!k || !/^[\p{L}\p{N}_-]+$/u.test(k)) return;
    onChange({ ...page, properties: { ...props, [k]: newValue.trim() } });
    setNewKey('');
    setNewValue('');
  };

  return (
    <div class="props">
      <div class="props__hint">
        Свойства хранятся во frontmatter <code>.md</code> и переживают синхронизацию.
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
        {entries.map(([k, v]) => (
          <div class="props__row" key={k}>
            <span class="props__key" title={k}>
              {k}
            </span>
            <input
              class="props__value"
              value={v}
              aria-label={`Значение свойства ${k}`}
              onInput={(e) => setProp(k, e.currentTarget.value)}
            />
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
        ))}
      </div>
      <div class="props__add">
        <input
          class="props__new-key"
          placeholder="Название"
          aria-label="Название свойства"
          value={newKey}
          onInput={(e) => setNewKey(e.currentTarget.value)}
        />
        <input
          class="props__new-val"
          placeholder="Значение"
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
  onSelect: () => void;
  onChange: (next: Page) => void;
  page: Page;
}

function CommentCard({ comment, active, compact, onSelect, onChange, page }: CommentCardProps) {
  const [reply, setReply] = useState('');
  const cls = ['dock-comment', active ? 'is-active' : '', compact ? 'dock-comment--resolved' : '']
    .filter(Boolean)
    .join(' ');
  const submitReply = () => {
    const t = reply.trim();
    if (!t) return;
    onChange(addReply(page, comment.id, t));
    setReply('');
  };
  return (
    <article class={cls} data-comment-id={comment.id} onClick={onSelect}>
      {comment.quote ? <blockquote class="dock-comment__quote">{comment.quote}</blockquote> : null}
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
  onAiClose,
  onOpenSettings,
}: DockProps) {
  const open = openComments(page);
  const done = resolvedComments(page);

  // Активный комментарий всегда виден в списке.
  useEffect(() => {
    if (tab !== 'comments' || !activeCommentId) return;
    const el = document.querySelector<HTMLElement>('.dock-comment.is-active');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [tab, activeCommentId]);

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
            {open.length > 0 && (
              <div class="dock-comments">
                {open.map((c) => (
                  <CommentCard
                    key={c.id}
                    comment={c}
                    active={activeCommentId === c.id}
                    page={page}
                    onChange={onChange}
                    onSelect={() => onSelectComment(c.id)}
                  />
                ))}
              </div>
            )}
            {done.length > 0 && (
              <details class="dock-resolved" open>
                <summary class="dock-resolved__summary">Решённые ({done.length})</summary>
                <div class="dock-comments">
                  {done.map((c) => (
                    <CommentCard
                      key={c.id}
                      comment={c}
                      active={activeCommentId === c.id}
                      compact
                      page={page}
                      onChange={onChange}
                      onSelect={() => onSelectComment(c.id)}
                    />
                  ))}
                </div>
              </details>
            )}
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
                {headings.map((b) => (
                  <li key={b.id} class={`dock-outline__item dock-outline__item--${b.type}`}>
                    <button
                      type="button"
                      class="dock-outline__link"
                      onClick={() => onScrollToBlock(b.id)}
                    >
                      {b.text}
                    </button>
                  </li>
                ))}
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
            <PropsEditor page={page} onChange={onChange} />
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
              onOpenSettings={onOpenSettings}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
