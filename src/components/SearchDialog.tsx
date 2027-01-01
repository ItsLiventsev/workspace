import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { allTags, searchGroups, type SearchGroup, type SearchMatch } from '../core/search';

export interface SearchDialogProps {
  pages: Page[];
  open: boolean;
  /** Начальный фильтр по тегу (например, при клике по инлайн-тегу #тег). */
  initialTag?: string;
  onClose: () => void;
  onOpen: (p: Page) => void;
}

const keyOf = (p: Page): string => p.fileName ?? p.id;

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function matchLabel(m: SearchMatch): string {
  if (m.where === 'title') return 'заголовок';
  if (m.where === 'tag') return `тег: ${m.snippet}`;
  return m.snippet;
}

interface FlatRow {
  page: Page;
  match: SearchMatch;
}

export function SearchDialog({ pages, open, initialTag, onClose, onOpen }: SearchDialogProps) {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setTag(initialTag ?? '');
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open, initialTag]);

  if (!open) return null;

  const tags = allTags(pages);
  const { groups, total } = searchGroups(pages, q, tag ? { tag } : undefined);

  const rows: FlatRow[] = [];
  const groupStarts: { group: SearchGroup; start: number }[] = [];
  for (const g of groups) {
    groupStarts.push({ group: g, start: rows.length });
    for (const m of g.matches) rows.push({ page: g.page, match: m });
  }

  const pick = (i: number) => {
    const r = rows[i];
    if (r) {
      onOpen(r.page);
      onClose();
    }
  };

  const onKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, rows.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  };

  const query = q.trim();

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div class="search" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          class="search__input"
          placeholder="Поиск: заголовок, текст, тег…"
          value={q}
          onInput={(e) => {
            setQ(e.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />

        {tags.length > 0 && (
          <div class="search__tags" role="group" aria-label="Фильтр по тегам">
            {tags.map((t) => (
              <button
                type="button"
                key={t}
                class={tag === t ? 'search__tag is-active' : 'search__tag'}
                aria-pressed={tag === t}
                onClick={() => {
                  setTag(tag === t ? '' : t);
                  setActive(0);
                }}
              >
                #{t}
              </button>
            ))}
          </div>
        )}

        {query !== '' && (
          <div class="search__meta">
            {total === 0
              ? 'Ничего не найдено'
              : `${total} ${plural(total, 'совпадение', 'совпадения', 'совпадений')} на ${groups.length} ${plural(
                  groups.length,
                  'странице',
                  'страницах',
                  'страницах',
                )}`}
          </div>
        )}

        <ul class="search__results">
          {rows.length === 0 && <li class="search__empty">Ничего не найдено</li>}
          {groupStarts.map(({ group, start }) => (
            <li key={keyOf(group.page)} class="search__group">
              <div class="search__group-title">{group.page.title || 'Без названия'}</div>
              <ul class="search__matches">
                {group.matches.map((m, mi) => {
                  const i = start + mi;
                  return (
                    <li key={`${keyOf(group.page)}:${mi}`}>
                      <button
                        type="button"
                        class={i === active ? 'search__hit is-active' : 'search__hit'}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => pick(i)}
                      >
                        <span class="search__hit-snip">{matchLabel(m)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
