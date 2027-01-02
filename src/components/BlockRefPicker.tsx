import { tr } from '../core/i18n';
import { useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';
import type { Block, Page } from '../core/types';
import { blockExcerpt } from '../core/blockRefs';
import { keyOf } from '../core/pages';

export type BlockRefPickerMode = 'link' | 'transclusion';

export interface BlockRefPickerProps {
  pages: Page[];
  currentPage?: Page;
  mode: BlockRefPickerMode;
  onPick: (target: { page: Page; block: Block }) => void;
  onClose: () => void;
}

/**
 * Простой выбор блока для вставки ссылки `((id))` или трансклюзии `!((id))`.
 * Без новых зависимостей: поиск по названию страницы и тексту блока.
 */
export function BlockRefPicker({
  pages,
  currentPage,
  mode,
  onPick,
  onClose,
}: BlockRefPickerProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleText = mode === 'transclusion' ? tr("Вставить трансклюзию блока") : tr("Вставить ссылку на блок");
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open: true,
    onClose,
    label: titleText,
    initialFocusRef: inputRef,
  });
  const q = query.trim().toLowerCase();
  const currentKey = currentPage ? keyOf(currentPage) : '';

  // Текущая страница — первой, остальные в исходном порядке.
  const ordered = currentPage
    ? [
        ...(pages.some((p) => keyOf(p) === currentKey)
          ? pages.filter((p) => keyOf(p) === currentKey)
          : [currentPage]),
        ...pages.filter((p) => keyOf(p) !== currentKey),
      ]
    : pages;

  const rows: Array<{ page: Page; block: Block }> = [];
  for (const page of ordered) {
    const title = (page.title || tr("Без названия")).toLowerCase();
    for (const block of page.blocks ?? []) {
      const excerpt = blockExcerpt(block, 90);
      if (q && !title.includes(q) && !(block.text ?? '').toLowerCase().includes(q) && !excerpt.toLowerCase().includes(q)) {
        continue;
      }
      rows.push({ page, block });
      if (rows.length >= 200) break;
    }
    if (rows.length >= 200) break;
  }

  return (
    <div
      class="ref-picker__overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} class="ref-picker" tabIndex={-1} {...dialogProps}>
        <div class="ref-picker__head">
          <span class="ref-picker__title">{titleText}</span>
          <button
            type="button"
            class="ref-picker__close"
            aria-label={tr("Закрыть выбор блока")}
            title={tr("Закрыть (Esc)")}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <input
          ref={inputRef}
          class="ref-picker__input"
          placeholder={tr("Поиск страницы или блока…")}
          aria-label={tr("Поиск страницы или блока")}
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <p class="ref-picker__hint">
          {mode === 'transclusion'
            ? tr("Содержимое выбранного блока будет показано внутри текущего как !((id)).")
            : tr("В текст текущего блока будет вставлена ссылка ((id)).")}
        </p>
        <div class="ref-picker__list" role="listbox" aria-label={tr("Блоки страниц")}>
          {rows.length === 0 ? (
            <div class="ref-picker__empty">{tr("Ничего не найдено")}</div>
          ) : (
            rows.map((row) => (
              <button
                type="button"
                key={`${keyOf(row.page)}:${row.block.id}`}
                class="ref-picker__item"
                role="option"
                aria-selected={false}
                title={`${row.page.title || tr("Без названия")} — ${blockExcerpt(row.block, 160)}`}
                onClick={() => onPick(row)}
              >
                <span class="ref-picker__page">{row.page.title || tr("Без названия")}</span>
                <span class="ref-picker__excerpt">{blockExcerpt(row.block, 90)}</span>
                <span class="ref-picker__type">{row.block.type}</span>
              </button>
            ))
          )}
        </div>
        {rows.length >= 200 && (
          <div class="ref-picker__more">{tr("Показаны первые 200 блоков — уточните поиск.")}</div>
        )}
      </div>
    </div>
  );
}
