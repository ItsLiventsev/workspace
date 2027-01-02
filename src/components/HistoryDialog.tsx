import { tr } from '../core/i18n';
import { useEffect, useState } from 'preact/hooks';
import { useModal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import { deleteSnapshot, snapshotsFor, type Snapshot } from '../core/snapshots';
import { diffLines, diffSummary, renderDiffHtml } from '../core/diff';

export interface HistoryDialogProps {
  open: boolean;
  fileName?: string;
  onClose: () => void;
  onRestore: (snap: Snapshot) => void;
  /** Текущее содержимое страницы (markdown) — для сравнения со снимком. */
  currentMd?: string;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function HistoryDialog({ open, fileName, onClose, onRestore, currentMd }: HistoryDialogProps) {
  const [items, setItems] = useState<Snapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(true);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (open && fileName) setItems(snapshotsFor(fileName));
    else setItems([]);
    setSelectedId(null);
    setShowDiff(true);
    setDeleteId(null);
  }, [open, fileName]);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("История версий"),
  });

  if (!open) return null;

  const refresh = () => {
    if (fileName) setItems(snapshotsFor(fileName));
  };

  const selected = selectedId ? items.find((s) => s.id === selectedId) ?? null : null;
  const hasDiff = selected !== null && currentMd !== undefined;
  const diff = hasDiff ? diffLines(selected.md, currentMd) : null;

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{tr("История версий")}</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            {tr("Закрыть")} </button>
        </div>
        <p class="search__hint">
          {tr("Автоснапшоты: не чаще раза в 15 минут, хранится до 5 последних версий.")} </p>
        {items.length === 0 ? (
          <p class="search__empty">{tr("Снапшотов пока нет — они появятся при редактировании.")}</p>
        ) : (
          <ul class="search__results">
            {items.map((s) => (
              <li
                key={s.id}
                class="history__item"
                aria-current={s.id === selectedId ? 'true' : undefined}
                onClick={() => {
                  setSelectedId(s.id);
                  setShowDiff(true);
                }}
              >
                <div class="history__meta">
                  <span class="history__time">{fmtTime(s.time)}</span>
                  <span class="history__preview">{(s.md.split('\n').find((l) => l.trim()) ?? '').slice(0, 70)}</span>
                </div>
                <div class="history__actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    class="sketch__btn"
                    onClick={() => {
                      onRestore(s);
                      onClose();
                    }}
                  >
                    {tr("Восстановить")} </button>
                  <button
                    type="button"
                    class="sketch__btn"
                    onClick={() => setDeleteId(s.id)}
                  >
                    {tr("Удалить")} </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {hasDiff && diff && selected && (
          <div class="history__diff">
            <div class="history__diff-head">
              <span class="history__diff-caption">{tr("Снимок → Текущая версия")}</span>
              <button
                type="button"
                class="editor__link"
                aria-pressed={showDiff}
                onClick={() => setShowDiff((v) => !v)}
              >
                {showDiff ? tr("Скрыть изменения") : tr("Показать изменения")}
              </button>
            </div>
            {showDiff && (
              <>
                <p class="diff__summary">{diffSummary(diff)}</p>
                <div
                  class="diff"
                  dangerouslySetInnerHTML={{ __html: renderDiffHtml(diff) }}
                />
              </>
            )}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={deleteId !== null}
        title={tr("Удалить снапшот")}
        message={tr("Снимок версии будет удалён без возможности восстановления. Продолжить?")}
        confirmLabel={tr("Удалить")}
        onConfirm={() => {
          const id = deleteId;
          setDeleteId(null);
          if (!id) return;
          deleteSnapshot(id);
          if (selectedId === id) setSelectedId(null);
          refresh();
        }}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
