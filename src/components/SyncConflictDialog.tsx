import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  diffLines,
  diffSummary,
  renderDiffHtml,
  splitLines,
  type DiffLine,
} from '../core/diff';
import type { SyncConflictDecision, SyncConflictInfo } from '../core/sync';

export interface SyncConflictDialogProps {
  open: boolean;
  /** Описание конфликта из syncWithWebDav (base / local / remote / merged / conflicts). */
  info: SyncConflictInfo | null;
  /** Выбор пользователя: 'local' | 'remote' | 'merged' (с итоговым текстом). */
  onResolve: (decision: SyncConflictDecision) => void;
  /** Закрытие без выбора (Esc / клик по фону). Если не задан — считается выбором local. */
  onCancel?: () => void;
}

type ConflictTab = 'local' | 'remote' | 'base' | 'merged';

const TAB_LABELS: Record<ConflictTab, string> = {
  local: 'Локальная',
  remote: 'Серверная',
  base: 'Базовый снимок',
  merged: 'Объединённая',
};

/** Текст как строки без изменений — для показа base или версии без общего предка. */
function plainDiff(text: string): DiffLine[] {
  return splitLines(text).map((line) => ({ op: 'same' as const, text: line }));
}

function firstLine(text: string): string {
  const line = text.split('\n').find((l) => l.trim() !== '') ?? text.split('\n')[0] ?? '';
  return line.length > 70 ? `${line.slice(0, 70)}…` : line;
}

/**
 * Модальный диалог разрешения конфликта WebDAV-синхронизации.
 * Показывает построчный diff (core/diff.ts) для локальной и серверной версий
 * относительно базового снимка, список пересечений merge3 и объединённый
 * результат (его можно поправить перед применением).
 */
export function SyncConflictDialog({
  open,
  info,
  onResolve,
  onCancel,
}: SyncConflictDialogProps) {
  const [tab, setTab] = useState<ConflictTab>('local');
  const [editedMerged, setEditedMerged] = useState('');

  // При открытии/смене конфликта — на объединённую вкладку (если она есть), иначе на локальную.
  useEffect(() => {
    if (!open || !info) return;
    setEditedMerged(info.merged ?? '');
    setTab(info.merged !== undefined ? 'merged' : 'local');
  }, [open, info]);

  const tabs = useMemo<ConflictTab[]>(() => {
    if (!info) return [];
    const list: ConflictTab[] = ['local', 'remote'];
    if (info.hasBase) list.push('base');
    if (info.merged !== undefined) list.push('merged');
    return list;
  }, [info]);

  const cancel = () => {
    if (onCancel) onCancel();
    else onResolve({ choice: 'local' });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onCancel, onResolve]);

  if (!open || !info) return null;

  const hasBase = info.hasBase && info.base !== undefined;
  const hasMerged = info.merged !== undefined;
  const mergedText = hasMerged ? editedMerged : '';

  const activeDiff: DiffLine[] = (() => {
    if (tab === 'local') {
      return hasBase ? diffLines(info.base as string, info.local) : plainDiff(info.local);
    }
    if (tab === 'remote') {
      if (info.remote === undefined) return [];
      return hasBase ? diffLines(info.base as string, info.remote) : plainDiff(info.remote);
    }
    if (tab === 'base') {
      return hasBase ? plainDiff(info.base as string) : [];
    }
    if (tab === 'merged') {
      if (!hasMerged) return [];
      return hasBase ? diffLines(info.base as string, mergedText) : plainDiff(mergedText);
    }
    return [];
  })();

  const caption =
    tab === 'local'
      ? hasBase
        ? 'Базовый снимок → локальная версия'
        : 'Локальная версия (базовый снимок не сохранён)'
      : tab === 'remote'
        ? hasBase
          ? 'Базовый снимок → серверная версия'
          : 'Серверная версия (базовый снимок не сохранён)'
        : tab === 'base'
          ? 'Базовый снимок (общий предок)'
          : 'Базовый снимок → объединённая версия';

  const emptyText =
    tab === 'base'
      ? 'Базовый снимок для этого файла не сохранён.'
      : tab === 'merged'
        ? 'Объединённая версия недоступна — выберите локальную или серверную.'
        : tab === 'remote' && info.remote === undefined
          ? 'Серверная версия недоступна.'
          : 'Пустой файл.';

  return (
    <div class="search-backdrop" onMouseDown={cancel}>
      <div
        class="search dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Конфликт синхронизации"
        style={{ width: 'min(820px, calc(100% - 32px))', maxWidth: 'none' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>Конфликт синхронизации</strong>
          <button type="button" class="editor__link" aria-label="Закрыть" onClick={cancel}>
            ×
          </button>
        </div>

        <p class="search__hint">
          Файл «{info.path}» изменён и здесь, и на сервере.
          {hasBase
            ? ' Правки сливаются через 3-way merge; при пересечении показаны маркеры конфликта.'
            : ' Базовый снимок не сохранён — выберите, какую версию оставить.'}
        </p>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              class={tab === t ? 'sketch__btn is-active' : 'sketch__btn'}
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>

        {info.conflicts.length > 0 && (
          <div class="history__diff">
            <div class="history__diff-head">
              <span class="history__diff-caption">
                Конфликтующие фрагменты: {info.conflicts.length}
              </span>
            </div>
            <ul class="search__results" style={{ maxHeight: '18vh', margin: 0, paddingLeft: '18px' }}>
              {info.conflicts.map((c, i) => (
                <li key={i} class="history__meta">
                  Строки {c.start + 1}–{Math.max(c.end, c.start + 1)}: локально «{firstLine(c.local)}»,
                  на сервере «{firstLine(c.remote)}»
                </li>
              ))}
            </ul>
          </div>
        )}

        <div class="history__diff">
          <div class="history__diff-head">
            <span class="history__diff-caption">{caption}</span>
          </div>
          {activeDiff.length > 0 ? (
            <>
              <p class="diff__summary">{diffSummary(activeDiff)}</p>
              <div class="diff" dangerouslySetInnerHTML={{ __html: renderDiffHtml(activeDiff) }} />
            </>
          ) : (
            <p class="search__empty">{emptyText}</p>
          )}
        </div>

        {tab === 'merged' && hasMerged && (
          <label class="settings__field">
            <span>Объединённый результат (можно поправить строки с маркерами)</span>
            <textarea
              value={editedMerged}
              onInput={(e) => setEditedMerged(e.currentTarget.value)}
              rows={8}
              style={{
                width: '100%',
                minHeight: '140px',
                fontFamily: 'var(--hn-mono, monospace)',
                fontSize: '12.5px',
                lineHeight: 1.5,
                resize: 'vertical',
              }}
            />
          </label>
        )}

        <div class="settings__row dialog__actions" style={{ flexWrap: 'wrap' }}>
          <button type="button" class="btn" onClick={() => onResolve({ choice: 'local' })}>
            Оставить локальную
          </button>
          <button
            type="button"
            class="btn"
            disabled={info.remote === undefined}
            onClick={() => onResolve({ choice: 'remote' })}
          >
            Взять с сервера
          </button>
          <button
            type="button"
            class="btn btn--primary"
            disabled={!hasMerged}
            onClick={() => onResolve({ choice: 'merged', text: mergedText })}
          >
            Применить объединённую
          </button>
        </div>
      </div>
    </div>
  );
}
