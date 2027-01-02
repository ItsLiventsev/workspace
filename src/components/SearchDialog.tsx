import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';
import { Icon } from './Icon';
import type { Page } from '../core/types';
import {
  allTags,
  searchGroups,
  type SearchGroup,
  type SearchMatch,
} from '../core/search';
import {
  frecencyScore,
  rankPages,
  searchHeadings,
  type FrecencyEntry,
} from '../core/ranking';
import {
  DEFAULT_SEARCH_UI_STATE,
  runSearchView,
  type SearchScopeFilter,
  type SearchUiState,
} from '../core/searchUi';
import { searchPagesInWorker, type WorkerSearchGroup } from '../core/searchWorker';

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
  /** Начальные расширенные опции поиска (регистр/regex/область/свойства). */
  defaultSearchUi?: Partial<SearchUiState>;
  /** Показать переключатели расширенного поиска (по умолчанию true). */
  showAdvanced?: boolean;
  /** Открыть диалог глобальной замены (необязательная кнопка в подвале). */
  onOpenReplace?: () => void;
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
  if (m.where === 'title') return tr("заголовок");
  if (m.where === 'tag') return tr("тег: {0}", m.snippet);
  return m.snippet;
}

type Row =
  | { kind: 'create'; title: string }
  | { kind: 'page'; page: Page; match: SearchMatch; segments?: { text: string; match: boolean }[] };

/** Подсвеченный сниппет: сегменты-совпадения оборачиваются в <mark>. */
function Segments({ segments }: { segments: { text: string; match: boolean }[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.match ? (
          <mark key={i} class="search__mark">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

const SCOPE_OPTIONS: { id: SearchScopeFilter; label: string }[] = [
  { id: 'all', label: tr("Везде") },
  { id: 'pages', label: tr("Страницы") },
  { id: 'blocks', label: tr("Блоки") },
];

export function SearchDialog({
  pages,
  open,
  initialTag,
  frecency,
  onClose,
  onOpen,
  onCreate,
  onOpenPalette,
  defaultSearchUi,
  showAdvanced = true,
  onOpenReplace,
}: SearchDialogProps) {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [active, setActive] = useState(0);
  const [ui, setUi] = useState<SearchUiState>({
    ...DEFAULT_SEARCH_UI_STATE,
    ...(defaultSearchUi ?? {}),
  });
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setTag(initialTag ?? '');
      setActive(0);
      setUi({ ...DEFAULT_SEARCH_UI_STATE, ...(defaultSearchUi ?? {}) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTag]);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Поиск"),
    initialFocusRef: inputRef,
    focusDelay: 20,
  });

  const workerQuery = q.trim();
  const canUseWorker =
    open &&
    workerQuery.length >= 2 &&
    !workerQuery.startsWith('#') &&
    !workerQuery.startsWith('>') &&
    !ui.regex &&
    ui.only === 'all' &&
    ui.properties.trim() === '' &&
    !tag;
  const [workerGroups, setWorkerGroups] = useState<WorkerSearchGroup[] | null>(null);
  useEffect(() => {
    if (!canUseWorker) {
      setWorkerGroups(null);
      return undefined;
    }
    let alive = true;
    searchPagesInWorker(pages, workerQuery, { caseSensitive: ui.caseSensitive })
      .then((res) => {
        if (alive) setWorkerGroups(res);
      })
      .catch(() => {
        if (alive) setWorkerGroups(null);
      });
    return () => {
      alive = false;
    };
  }, [canUseWorker, pages, workerQuery, ui.caseSensitive]);

  if (!open) return null;

  const raw = q.trim();
  const mode: 'normal' | 'headings' | 'commands' =
    raw.startsWith('#') ? 'headings' : raw.startsWith('>') ? 'commands' : 'normal';
  const modeQuery = mode === 'normal' ? raw : raw.slice(1).trim();
  const frec = frecency ?? {};

  const tags = allTags(pages);

  // ——— Обычный режим: расширенный поиск v2 + ранжирование ———
  const view =
    mode === 'normal'
      ? runSearchView(pages, raw, ui, tag ? { tag } : {})
      : { groups: [], total: 0, regexError: null, usedSubstringFallback: false };
  let groups: SearchGroup[] = view.groups.map((g) => ({
    page: g.page,
    matches: g.items.map(
      (it): SearchMatch => ({
        where: it.where,
        snippet: it.snippet,
        ...(it.blockId !== undefined ? { blockId: it.blockId } : {}),
      }),
    ),
  }));
  // Сегменты подсветки в порядке групп/совпадений (совпадает с rows после create).
  const segmentByHit = new Map<string, { text: string; match: boolean }[]>();
  for (const g of view.groups) {
    g.items.forEach((it, idx) => {
      segmentByHit.set(`${keyOf(g.page)}:${idx}`, it.segments);
    });
  }

  if (canUseWorker && workerGroups !== null) {
    const pageByKey = new Map(pages.map((p) => [keyOf(p), p]));
    groups = workerGroups
      .map((wg): SearchGroup | null => {
        const page = pageByKey.get(wg.pageKey);
        if (!page) return null;
        return {
          page,
          matches: wg.matches.map(
            (m): SearchMatch => ({
              where: m.where,
              snippet: m.snippet,
              ...(m.blockId !== undefined ? { blockId: m.blockId } : {}),
            }),
          ),
        };
      })
      .filter((g): g is SearchGroup => g !== null);
  }

  if (mode === 'normal' && !ui.regex) {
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
  const total =
    canUseWorker && workerGroups !== null
      ? groups.reduce((sum, g) => sum + g.matches.length, 0)
      : view.total;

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
    g.matches.forEach((m, mi) => {
      const key = `${keyOf(g.page)}:${mi}`;
      rows.push({ kind: 'page', page: g.page, match: m, segments: segmentByHit.get(key) });
    });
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
      onOpen(r.page, r.match.blockId);
      onClose();
    }
  };

  const optId = (i: number) => `search-opt-${i}`;
  const listId = 'search-results-listbox';
  const activeDesc = rowCount > 0 && active < rowCount ? optId(active) : undefined;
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
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(Math.max(0, rowCount - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  };

  const toggle = (key: 'caseSensitive' | 'word' | 'regex') => {
    setUi((prev) => ({ ...prev, [key]: !prev[key] }));
    setActive(0);
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="search__field">
          <Icon name="search" size={16} class="search__field-icon" />
          <input
            ref={inputRef}
            class="search__input"
            role="combobox"
            aria-expanded={rowCount > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeDesc}
            aria-label={tr("Поиск")}
            placeholder={tr("Поиск…  # — заголовки, > — команды")}
            value={q}
            onInput={(e) => {
              setQ(e.currentTarget.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>

        {mode !== 'normal' && (
          <div class="search__mode-hint">
            {mode === 'headings'
              ? tr("Режим #: поиск по заголовкам всех страниц")
              : tr("Режим >: переход к палитре команд (Ctrl+K)")}
          </div>
        )}

        {mode === 'normal' && showAdvanced && (
          <div class="search__options">
            <div class="search__opt-row">
              <span class="search__seg" role="group" aria-label={tr("Область поиска")}>
                {SCOPE_OPTIONS.map((opt) => (
                  <button
                    type="button"
                    key={opt.id}
                    class={ui.only === opt.id ? 'search__seg-btn is-active' : 'search__seg-btn'}
                    aria-pressed={ui.only === opt.id}
                    onClick={() => {
                      setUi((prev) => ({ ...prev, only: opt.id }));
                      setActive(0);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </span>
              <span class="search__toggles" role="group" aria-label={tr("Опции поиска")}>
                <button
                  type="button"
                  class={ui.caseSensitive ? 'search__opt is-active' : 'search__opt'}
                  aria-pressed={ui.caseSensitive}
                  onClick={() => toggle('caseSensitive')}
                >
                  {tr("Регистр")}
                </button>
                <button
                  type="button"
                  class={ui.word ? 'search__opt is-active' : 'search__opt'}
                  aria-pressed={ui.word}
                  onClick={() => toggle('word')}
                >
                  {tr("Слово целиком")}
                </button>
                <button
                  type="button"
                  class={ui.regex ? 'search__opt is-active' : 'search__opt'}
                  aria-pressed={ui.regex}
                  onClick={() => toggle('regex')}
                >
                  Regex
                </button>
              </span>
            </div>
            <input
              type="text"
              class="search__props-input"
              placeholder={tr("Свойства: ключ=значение, ключ!=значение")}
              aria-label={tr("Фильтр по свойствам")}
              value={ui.properties}
              onInput={(e) => {
                setUi((prev) => ({ ...prev, properties: e.currentTarget.value }));
                setActive(0);
              }}
            />
          </div>
        )}

        {mode === 'normal' && view.regexError && (
          <div class="search__error" role="alert">
            {view.regexError}
            {view.usedSubstringFallback && tr(" — поиск выполнен как подстрока.")}
          </div>
        )}

        {mode === 'normal' && tags.length > 0 && (
          <div class="search__tags" role="group" aria-label={tr("Фильтр по тегам")}>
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

        {mode === 'normal' && (modeQuery !== '' || ui.only !== 'all' || ui.properties.trim() !== '') && (
          <div class="search__meta">
            {total === 0
              ? tr("Ничего не найдено")
              : tr(
                  "{0} {1} на {2} {3}",
                  total,
                  plural(total, tr("совпадение"), tr("совпадения"), tr("совпадений")),
                  groups.length,
                  plural(groups.length, tr("странице"), tr("страницах"), tr("страницах")),
                )}
          </div>
        )}

        {mode === 'headings' && (
          <div class="search__meta">
            {modeQuery === ''
              ? tr("Введите название заголовка")
              : `${headingHits.length} ${plural(headingHits.length, tr("заголовок"), tr("заголовка"), tr("заголовков"))}`}
          </div>
        )}

        {mode === 'commands' && (
          <ul class="search__results" id={listId} role="listbox" aria-label={tr("Результаты поиска")}>
            <li role="presentation">
              <button
                type="button"
                id={optId(0)}
                role="option"
                aria-selected={active === 0}
                tabIndex={-1}
                class={active === 0 ? 'search__create is-active' : 'search__create'}
                onMouseEnter={() => setActive(0)}
                onClick={() => pick(0)}
              >
                {tr("Открыть палитру команд (Ctrl+K)")} </button>
            </li>
          </ul>
        )}

        {mode === 'headings' && (
          <ul class="search__results" id={listId} role="listbox" aria-label={tr("Результаты поиска")}>
            {headingHits.length === 0 && (
              <li class="search__empty" role="presentation">
                {modeQuery === '' ? tr("Введите название заголовка") : tr("Заголовки не найдены")}
              </li>
            )}
            {headingHits.map((h, i) => (
              <li key={`${keyOf(h.page)}:${h.blockId}`} role="presentation">
                <button
                  type="button"
                  id={optId(i)}
                  role="option"
                  aria-selected={i === active}
                  tabIndex={-1}
                  class={i === active ? 'search__heading-row is-active' : 'search__heading-row'}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(i)}
                >
                  <span class="search__heading-level">{h.level.toUpperCase()}</span>
                  <span class="search__heading-text">{h.text}</span>
                  <span class="search__heading-page">{h.page.title || tr("Без названия")}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {mode === 'normal' && (
          <ul class="search__results" id={listId} role="listbox" aria-label={tr("Результаты поиска")}>
            {showCreate && rows[0] && rows[0].kind === 'create' && (
              <li role="presentation">
                <button
                  type="button"
                  id={optId(0)}
                  role="option"
                  aria-selected={active === 0}
                  tabIndex={-1}
                  class={active === 0 ? 'search__create is-active' : 'search__create'}
                  onMouseEnter={() => setActive(0)}
                  onClick={() => pick(0)}
                >
                  {tr("＋ Создать страницу «{0}»", rows[0].title)}
                </button>
              </li>
            )}
            {rows.length === 0 && <li class="search__empty" role="presentation">{tr("Ничего не найдено")}</li>}
            {groupStarts.map(({ group, start }) => (
              <li key={keyOf(group.page)} class="search__group" role="presentation">
                <div class="search__group-title">{group.page.title || tr("Без названия")}</div>
                <ul class="search__matches" role="group" aria-label={group.page.title || tr("Без названия")}>
                  {group.matches.map((m, mi) => {
                    const i = start + mi;
                    const seg = segmentByHit.get(`${keyOf(group.page)}:${mi}`);
                    const showBlockBadge = ui.only === 'all' && m.where === 'text' && !!m.blockId;
                    return (
                      <li key={`${keyOf(group.page)}:${mi}`} role="presentation">
                        <button
                          type="button"
                          id={optId(i)}
                          role="option"
                          aria-selected={i === active}
                          tabIndex={-1}
                          class={i === active ? 'search__hit is-active' : 'search__hit'}
                          onMouseEnter={() => setActive(i)}
                          onClick={() => pick(i)}
                        >
                          {m.where === 'text' && seg ? (
                            <span class="search__hit-snip">
                              <Segments segments={seg} />
                            </span>
                          ) : (
                            <span class="search__hit-snip">{matchLabel(m)}</span>
                          )}
                          {showBlockBadge && <span class="search__hit-badge">{tr("блок")}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}

        {mode === 'normal' && onOpenReplace && (
          <div class="search__footer">
            <button
              type="button"
              class="editor__link"
              onClick={() => {
                onOpenReplace();
                onClose();
              }}
            >
              {tr("Заменить по всем страницам…")} </button>
          </div>
        )}
      </div>
    </div>
  );
}
