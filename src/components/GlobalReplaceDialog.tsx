import { tr } from '../core/i18n';
import type { Page } from '../core/types';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import {
  DEFAULT_REPLACE_UI_STATE,
  formatPreviewSummary,
  formatReplaceReport,
  buildReplacePreview,
  runGlobalReplace,
  type ReplaceStats,
  type ReplaceUiState,
} from '../core/searchUi';
import type { GlobalReplaceScope } from '../core/globalReplace';

export interface GlobalReplaceDialogProps {
  pages: Page[];
  open: boolean;
  onClose: () => void;
  /**
   * Вызывается после подтверждённой замены: новые страницы (вход не мутируется)
   * и статистика. Достаточно одного из onApply/onChange.
   */
  onApply?: (nextPages: Page[], stats: ReplaceStats) => void;
  /** Альтернативный колбэк (синоним onApply) для интеграции через onChange. */
  onChange?: (nextPages: Page[], stats: ReplaceStats) => void;
  /** Начальные значения формы (например, из текущего поиска). */
  initial?: Partial<ReplaceUiState>;
}

const SCOPES: { id: GlobalReplaceScope; label: string }[] = [
  { id: 'all', label: tr("Текст и свойства") },
  { id: 'text', label: tr("Только текст") },
  { id: 'properties', label: tr("Только свойства") },
];

const MAX_PREVIEW_PAGES = 20;
const MAX_FRAGMENTS_PER_PAGE = 3;

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function truncate(text: string, max = 120): string {
  const s = text ?? '';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function GlobalReplaceDialog({
  pages,
  open,
  onClose,
  onApply,
  onChange,
  initial,
}: GlobalReplaceDialogProps) {
  const [state, setState] = useState<ReplaceUiState>({
    ...DEFAULT_REPLACE_UI_STATE,
    ...(initial ?? {}),
  });
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setState({ ...DEFAULT_REPLACE_UI_STATE, ...(initial ?? {}) });
      setConfirming(false);
      setReport(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Общий модальный паттерн: role="dialog", aria-modal, Escape, фокус-ловушка,
  // блокировка прокрутки и возврат фокуса.
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Глобальная замена"),
    panelRef: dialogRef,
    focusDelay: 20,
  });

  if (!open) return null;

  const patch = (next: Partial<ReplaceUiState>) => {
    setState((prev) => ({ ...prev, ...next }));
    setConfirming(false);
    setReport(null);
  };

  const preview = buildReplacePreview(pages, state);
  const canApply = !preview.error && preview.totalMatches > 0;
  const summary = formatPreviewSummary(preview);

  const doApply = () => {
    const result = runGlobalReplace(pages, state);
    const stats: ReplaceStats = {
      replaced: result.replaced,
      affectedPages: result.affectedPages,
      ...(result.error !== undefined ? { error: result.error } : {}),
    };
    setReport(formatReplaceReport(stats));
    setConfirming(false);
    if (!result.error) {
      if (onApply) onApply(result.pages, stats);
      else if (onChange) onChange(result.pages, stats);
    }
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search replace-dialog"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{tr("Глобальная замена")}</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            {tr("Закрыть")} </button>
        </div>

        <input
          type="text"
          class="search__input"
          placeholder={tr("Найти…  (можно /шаблон/flags)")}
          aria-label={tr("Найти")}
          value={state.query}
          onInput={(e) => patch({ query: e.currentTarget.value })}
        />
        <input
          type="text"
          class="search__input"
          placeholder={tr("Заменить на…")}
          aria-label={tr("Заменить на")}
          value={state.replacement}
          onInput={(e) => patch({ replacement: e.currentTarget.value })}
        />

        <div class="search__options" role="group" aria-label={tr("Опции замены")}>
          <label class="search__option">
            <input
              type="checkbox"
              checked={state.caseSensitive}
              onChange={() => patch({ caseSensitive: !state.caseSensitive })}
            />
            <span>{tr("Регистр")}</span>
          </label>
          <label class="search__option">
            <input
              type="checkbox"
              checked={state.wholeWord}
              onChange={() => patch({ wholeWord: !state.wholeWord })}
            />
            <span>{tr("Слово целиком")}</span>
          </label>
          <label class="search__option">
            <input
              type="checkbox"
              checked={state.regex}
              onChange={() => patch({ regex: !state.regex })}
            />
            <span>Regex</span>
          </label>
          <span class="search__scope" role="group" aria-label={tr("Область замены")}>
            {SCOPES.map((s) => (
              <button
                type="button"
                key={s.id}
                class={state.scope === s.id ? 'search__scope-btn is-active' : 'search__scope-btn'}
                aria-pressed={state.scope === s.id}
                onClick={() => patch({ scope: s.id })}
              >
                {s.label}
              </button>
            ))}
          </span>
        </div>

        {preview.error ? (
          <div class="search__error" role="alert">
            {preview.error}
          </div>
        ) : (
          <div class="search__meta">{summary}</div>
        )}

        {preview.items.length > 0 && (
          <ul class="search__results replace-preview">
            {preview.items.slice(0, MAX_PREVIEW_PAGES).map((item) => (
              <li key={item.pageId} class="search__group">
                <div class="search__group-title">
                  {item.pageTitle || tr("Без названия")}{' '}
                  <span class="search__hit-badge">
                    {item.matches} {plural(item.matches, tr("совпадение"), tr("совпадения"), tr("совпадений"))}
                  </span>
                </div>
                <ul class="search__matches">
                  {item.fragments.slice(0, MAX_FRAGMENTS_PER_PAGE).map((frag, fi) => (
                    <li key={fi} class="replace-preview__frag">
                      <div class="replace-preview__where">
                        {frag.kind === 'property'
                          ? tr("свойство «{0}»", frag.propertyKey ?? '')
                          : tr("блок")}
                        {frag.count > 1 ? ` · ${frag.count}` : ''}
                      </div>
                      <div class="search__hit-snip replace-preview__before">
                        {truncate(frag.before)}
                      </div>
                      <div class="search__hit-snip replace-preview__after">
                        {truncate(frag.after)}
                      </div>
                    </li>
                  ))}
                  {item.fragments.length > MAX_FRAGMENTS_PER_PAGE && (
                    <li class="search__empty">
                      {tr("ещё")} {item.fragments.length - MAX_FRAGMENTS_PER_PAGE} {tr("фрагмент(ов)…")} </li>
                  )}
                </ul>
              </li>
            ))}
            {preview.items.length > MAX_PREVIEW_PAGES && (
              <li class="search__empty">
                {tr("…и ещё")} {preview.items.length - MAX_PREVIEW_PAGES}{' '}
                {plural(preview.items.length - MAX_PREVIEW_PAGES, tr("страница"), tr("страницы"), tr("страниц"))}
              </li>
            )}
          </ul>
        )}

        {report && (
          <div class="search__meta replace-report" role="status">
            {report}
          </div>
        )}

        <div class="search__footer">
          <button
            type="button"
            class="sketch__btn is-danger"
            disabled={!canApply}
            onClick={() => setConfirming(true)}
          >
            {tr("Заменить всё")} </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        title={tr("Подтвердить замену")}
        message={tr(
          "Заменить {0} {1} на {2} {3}? Действие изменит страницы без отмены на уровне диалога.",
          preview.totalMatches,
          plural(preview.totalMatches, tr("совпадение"), tr("совпадения"), tr("совпадений")),
          preview.affectedPages,
          plural(preview.affectedPages, tr("странице"), tr("страницах"), tr("страницах")),
        )}
        confirmLabel={tr("Подтвердить замену")}
        onConfirm={doApply}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
