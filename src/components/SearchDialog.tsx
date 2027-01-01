import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { allTags, searchPages, type SearchHit } from '../core/search';

export interface SearchDialogProps {
  pages: Page[];
  open: boolean;
  onClose: () => void;
  onOpen: (p: Page) => void;
}

const keyOf = (p: Page): string => p.fileName ?? p.id;

export function SearchDialog({ pages, open, onClose, onOpen }: SearchDialogProps) {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setTag('');
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const tags = allTags(pages);
  const hits: SearchHit[] = searchPages(pages, q, tag ? { tag } : undefined);

  const pick = (i: number) => {
    const h = hits[i];
    if (h) {
      onOpen(h.page);
      onClose();
    }
  };

  const onKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, hits.length - 1)));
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

        <ul class="search__results">
          {hits.length === 0 && <li class="search__empty">Ничего не найдено</li>}
          {hits.map((h, i) => (
            <li key={keyOf(h.page) + i}>
              <button
                type="button"
                class={i === active ? 'search__hit is-active' : 'search__hit'}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(i)}
              >
                <span class="search__hit-title">{h.page.title || 'Без названия'}</span>
                <span class="search__hit-snip">
                  {h.where === 'title'
                    ? 'заголовок'
                    : h.where === 'tag'
                      ? `тег: ${h.snippet}`
                      : h.snippet}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
