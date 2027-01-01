import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { allTags, searchGroups, type SearchGroup, type SearchMatch } from '../core/search';
import {
  frecencyScore,
  rankPages,
  searchHeadings,
  type FrecencyEntry,
} from '../core/ranking';

export interface SearchDialogProps {
  pages: Page[];
  open: boolean;
  /** Начальный фильтр по тегу (например, при клике по инлайн-тегу #тег). */
  initialTag?: string;
  /** Карта frecency (частота/давность открытий) для ранжирования. */
  frecency?: Record<string, FrecencyEntry>;
  onClose: () => void;
  /** Открыть страницу; необязательный blockId — прокрутить к блоку (заголовку). */
  onOpen: (p: Page, blockId?: string) => void;
  /** Создать страницу с таким заголовком (кнопка «Создать…»). */
  onCreate?: (title: string) => void;
  /** Перейти к палитре команд (режим `>`). */
  onOpenPalette?: () => void;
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

type Row =
  | { kind: 'create'; title: string }
  | { kind: 'page'; page: Page; match: SearchMatch };

export function SearchDialog({
  pages,
  open,
  initialTag,
  frecency,
  onClose,
  onOpen,
  onCreate,
  onOpenPalette,
}: SearchDialogProps) {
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

  const raw = q.trim();
  const mode: 'normal' | 'headings' | 'commands' =
    raw.startsWith('#') ? 'headings' : raw.startsWith('>') ? 'commands' : 'normal';
  const modeQuery = mode === 'normal' ? raw : raw.slice(1).trim();
  const frec = frecency ?? {};

  const tags = allTags(pages);

  // ——— Обычный режим: полнотекстовый поиск + ранжирование по заголовку/frecency ———
  const groupsRaw = mode === 'normal' ? searchGroups(pages, modeQuery, tag ? { tag } : undefined) : { groups: [] as SearchGroup[], total: 0 };
  let groups = groupsRaw.groups;
  if (mode === 'normal') {
    if (modeQuery === '') {
      groups = [...groups].sort(
        (a, b) =>
          frecencyScore(frec[b ? keyOf(b.page) : ''], Date.now()) -
          frecencyScore(frec[a ? keyOf(a.page) : ''], Date.now()),
      );
    } else {
      const ranked = rankPages(pages, modeQuery, { frecency: frec });
      const scoreOf = new Map(ranked.map((r) => [keyOf(r.page), r.score]));
      groups = [...groups].sort(
        (a, b) => (scoreOf.get(keyOf(b.page)) ?? 0) - (scoreOf.get(keyOf(a.page)) ?? 0),
      );
    }
  }
  const total = groupsRaw.total;

  const showCreate =
    mode === 'normal' &&
    modeQuery !== '' &&
    !!onCreate &&
    !groups.some((g) => (g.page.title ?? '').trim().toLowerCase() === modeQuery.toLowerCase());

  const rows: Row[] = [];
  if (showCreate) rows.push({ kind: 'create', title: modeQuery });
  const groupStarts: { group: SearchGroup; start: number }[] = [];
  for (const g of groups) {
    groupStarts.push({ group: g, start: rows.length });
    for (const m of g.matches) rows.push({ kind: 'page', page: g.page, match: m });
  }

  // ——— Режим `#`: поиск по заголовкам h1–h3 ———
  const headingHits = mode === 'headings' ? searchHeadings(pages, modeQuery, { frecency: frec, limit: 40 }) : [];

  const rowCount =
    mode === 'headings' ? headingHits.length : mode === 'commands' ? 1 : rows.length;

  const pick = (i: number) => {
    if (mode === 'commands') {
      onOpenPalette?.();
      onClose();
      return;
    }
    if (mode === 'headings') {
      const h = headingHits[i];
      if (!h) return;
      onOpen(h.page, h.blockId);
      onClose();
      return;
    }
    const r = rows[i];
    if (!r) return;
    if (r.kind === 'create') {
      onCreate?.(r.title);
      onClose();
    } else {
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
      setActive((a) => Math.min(a + 1, Math.max(0, rowCount - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div class="search" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          class="search__input"
          placeholder="Поиск…  # — заголовки, > — команды"
          value={q}
          onInput={(e) => {
            setQ(e.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />

        {mode !== 'normal' && (
          <div class="search__mode-hint">
            {mode === 'headings'
              ? 'Режим #: поиск по заголовкам всех страниц'
              : 'Режим >: переход к палитре команд (Ctrl+K)'}
          </div>
        )}

        {mode === 'normal' && tags.length > 0 && (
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

        {mode === 'normal' && modeQuery !== '' && (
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

        {mode === 'headings' && (
          <div class="search__meta">
            {modeQuery === ''
              ? 'Введите название заголовка'
              : `${headingHits.length} ${plural(headingHits.length, 'заголовок', 'заголовка', 'заголовков')}`}
          </div>
        )}

        {mode === 'commands' && (
          <ul class="search__results">
            <li>
              <button
                type="button"
                class={active === 0 ? 'search__create is-active' : 'search__create'}
                onMouseEnter={() => setActive(0)}
                onClick={() => pick(0)}
              >
                Открыть палитру команд (Ctrl+K)
              </button>
            </li>
          </ul>
        )}

        {mode === 'headings' && (
          <ul class="search__results">
            {headingHits.length === 0 && (
              <li class="search__empty">
                {modeQuery === '' ? 'Введите название заголовка' : 'Заголовки не найдены'}
              </li>
            )}
            {headingHits.map((h, i) => (
              <li key={`${keyOf(h.page)}:${h.blockId}`}>
                <button
                  type="button"
                  class={i === active ? 'search__heading-row is-active' : 'search__heading-row'}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(i)}
                >
                  <span class="search__heading-level">{h.level.toUpperCase()}</span>
                  <span class="search__heading-text">{h.text}</span>
                  <span class="search__heading-page">{h.page.title || 'Без названия'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {mode === 'normal' && (
          <ul class="search__results">
            {showCreate && rows[0] && rows[0].kind === 'create' && (
              <li>
                <button
                  type="button"
                  class={active === 0 ? 'search__create is-active' : 'search__create'}
                  onMouseEnter={() => setActive(0)}
                  onClick={() => pick(0)}
                >
                  ＋ Создать страницу «{rows[0].title}»
                </button>
              </li>
            )}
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
        )}
      </div>
    </div>
  );
}
